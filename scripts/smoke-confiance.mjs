// Contrôles du lot « confiance » : spécification du tirage et vecteur de test, table prouvée (arbre de Merkle),
// vérificateur indépendant assets/verify.mjs, registre des règles, jeu responsable étendu.
// Appelé en fin de scripts/smoke.mjs : `check(ok, message)` est celui du script principal.

import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { packAvailable, packTable } from '../js/catalog.js';
import { BADGES } from '../js/data/badges.js';
import { CHANGELOG, lastReturnChange, returnChanges, rulesFingerprint } from '../js/data/changelog.js';
import { PACKS } from '../js/data/packs.js';
import { TEST_VECTOR, TICKETS, digestToTicket, formatProof, merkleProof, merkleTree, merkleVerify, sha256Hex, tableProof, ticketFor } from '../js/fair.js';
import { buildJournal, checkRoll } from '../js/fair-check.js';
import { RULES, STORAGE_KEY } from '../js/config.js';
import * as store from '../js/store.js';

const VERIFY = fileURLPath('../assets/verify.mjs');

function fileURLPath(rel) {
  return new URL(rel, import.meta.url).pathname;
}

/** Calcul de référence, écrit à part avec node:crypto : HMAC de la graine lue comme texte, puis ticket en entiers exacts. */
const refDigest = (seed, message) => crypto.createHmac('sha256', seed).update(message).digest('hex');
const refTicket = (digest) => Number((BigInt(`0x${digest.slice(0, 13)}`) * BigInt(TICKETS)) >> 52n);

/** Racine de référence d'une table : même définition (docs/EQUITE_SPEC.md), écrite à part avec node:crypto. */
function refRoot(entries) {
  const sha = (text) => crypto.createHash('sha256').update(text).digest('hex');
  let level = entries.map((e) => ({ h: sha(`L|${e.id}|${e.value}|${e.from}|${e.to}`), from: e.from, to: e.to }));
  while (level.length > 1) {
    const next = [];
    for (let i = 0; i < level.length; i += 2) {
      const a = level[i];
      const b = level[i + 1];
      next.push(b ? { h: sha(`N|${a.h}|${b.h}|${a.from}|${b.to}`), from: a.from, to: b.to } : a);
    }
    level = next;
  }
  return level[0].h;
}

const runVerify = (...args) => spawnSync(process.execPath, [VERIFY, ...args], { encoding: 'utf8' });

export default async function run(check) {
  console.log('\nConfiance : spécification du tirage et vecteur de test');
  {
    const v = TEST_VECTOR;
    check(crypto.createHash('sha256').update('coffreo-vecteur-de-test').digest('hex') === v.serverSeed, 'vecteur : la graine est le SHA-256 de « coffreo-vecteur-de-test »');
    check(crypto.createHash('sha256').update(v.serverSeed).digest('hex') === v.serverHash && sha256Hex(v.serverSeed) === v.serverHash, "vecteur : l'empreinte de la graine est celle publiée");
    check(refDigest(v.serverSeed, v.message) === v.digest && v.message === `${v.clientSeed}:${v.nonce}:${v.game}`, 'vecteur : le HMAC de node:crypto donne le condensat de la spécification');
    check(refTicket(v.digest) === v.ticket && ticketFor(v.serverSeed, v.clientSeed, v.nonce, v.game) === v.ticket && digestToTicket(v.digest) === v.ticket, `vecteur : le ticket vaut ${v.ticket} (node:crypto en entiers exacts, et le code du site)`);
    const wrong = refTicket(crypto.createHmac('sha256', Buffer.from(v.serverSeed, 'hex')).update(v.message).digest('hex'));
    check(wrong === v.wrongTicket && wrong !== v.ticket, `vecteur : décoder la graine en octets donnerait ${wrong}, pas ${v.ticket} (la clé se lit comme texte)`);
    // Entiers exacts : le ticket du site est toujours celui de l'arithmétique BigInt, y compris aux bornes.
    const edge = ['0'.repeat(64), 'f'.repeat(64), `${'f'.repeat(12)}0${'0'.repeat(51)}`, `1${'0'.repeat(63)}`, `${'0'.repeat(12)}1${'0'.repeat(51)}`];
    let same = edge.every((d) => digestToTicket(d) === refTicket(d));
    for (let i = 0; i < 100_000 && same; i++) {
      const d = crypto.randomBytes(32).toString('hex');
      same = digestToTicket(d) === refTicket(d);
    }
    check(same && digestToTicket('f'.repeat(64)) === TICKETS - 1 && digestToTicket('0'.repeat(64)) === 0, 'ticket : arithmétique entière exacte (100 000 condensats au hasard et les bornes, comparés à BigInt)');
  }

  console.log('\nConfiance : table prouvée (arbre de Merkle)');
  {
    const leaves = [['sv1-1', 450, 0, 300_000], ['sv1-2', 300, 300_000, 600_000], ['sv1-3', 250, 600_000, 800_000], ['sv1-4', 125, 800_000, 950_000], ['sv1-5', 90, 950_000, 1_000_000]].map(([id, value, from, to]) => ({ id, value, from, to }));
    const tree = merkleTree(leaves);
    const ROOT = 'acf4bfa3698db62de0446350b5b27ae62a35abdf5db20ee3eefaa1afe7164d91';
    check(tree.root === ROOT && refRoot(leaves) === ROOT, `vecteur de table : cinq cartes, racine ${ROOT.slice(0, 16)}… (celle de la spécification)`);
    const proofs = leaves.map((_, i) => formatProof(merkleProof(tree, i)));
    check(leaves.every((leaf, i) => merkleVerify(leaf, proofs[i], ROOT).ok), 'vecteur de table : la preuve de chaque carte redonne la racine');
    const flip = (text, at) => `${text.slice(0, at)}${text[at] === '0' ? '1' : '0'}${text.slice(at + 1)}`;
    const forged = [
      ['une cote modifiée', { ...leaves[1], value: 301 }, proofs[1], ROOT],
      ['une plage élargie', { ...leaves[1], to: 600_001 }, proofs[1], ROOT],
      ['une carte remplacée', { ...leaves[1], id: 'sv1-9' }, proofs[1], ROOT],
      ['un caractère du chemin', leaves[1], flip(proofs[1], 5), ROOT],
      ['une borne du chemin', leaves[1], proofs[1].replace(/:(\d+)(,|$)/, (_, n, tail) => `:${Number(n) + 1}${tail}`), ROOT],
      ['une racine différente', leaves[1], proofs[1], flip(ROOT, 3)],
      ['un chemin tronqué', leaves[1], proofs[1].split(',').slice(1).join(','), ROOT],
      ['un chemin illisible', leaves[1], 'zz', ROOT],
    ];
    for (const [what, leaf, proof, root] of forged) check(!merkleVerify(leaf, proof, root).ok, `vecteur de table : ${what} fait échouer la preuve`);
    check(merkleTree([leaves[0]]).root.length === 64 && merkleVerify({ ...leaves[0], to: TICKETS }, '', merkleTree([{ ...leaves[0], to: TICKETS, from: 0 }]).root).ok, 'une table à une seule carte : chemin vide valable');

    // Les huit packs : la racine annoncée est celle d'un calcul séparé, et chaque ticket a une preuve valable.
    const open = PACKS.filter(packAvailable);
    check(open.length === PACKS.length, `${open.length} packs en vente avec le stock de départ`);
    for (const pack of open) {
      const table = packTable(pack);
      const entries = table.drops.map((d) => ({ id: d.card.id, value: d.card.value, from: d.from, to: d.to }));
      const independent = refRoot(entries) === table.digest && table.version === table.digest.slice(0, 12);
      let proven = true;
      const sample = [0, TICKETS - 1, ...Array.from({ length: 200 }, () => crypto.randomInt(TICKETS))];
      for (const ticket of sample) {
        const drop = table.drops.find((d) => ticket >= d.from && ticket < d.to);
        if (!merkleVerify({ id: drop.card.id, value: drop.card.value, from: drop.from, to: drop.to }, tableProof(table, drop), table.digest).ok) proven = false;
      }
      const drop = table.drops[Math.floor(table.drops.length / 2)];
      const proof = tableProof(table, drop);
      const tampered = !merkleVerify({ id: drop.card.id, value: drop.card.value + 1, from: drop.from, to: drop.to }, proof, table.digest).ok && !merkleVerify({ id: drop.card.id, value: drop.card.value, from: drop.from, to: drop.to }, proof, `${'0'.repeat(64)}`).ok;
      check(independent && proven && tampered && table.drops.reduce((sum, d) => sum + d.to - d.from, 0) === TICKETS, `${pack.slug} : racine ${table.version}… recalculée à part, 202 tickets prouvés, altération détectée, plages = ${TICKETS} tickets`);
    }
  }

  console.log('\nConfiance : reçus, verrou de table et vérificateur indépendant');
  {
    const st = () => store.getState();
    store.resetDemo();
    store.signup('Confiance');
    store.deposit(500_00);
    const cheap = PACKS.filter(packAvailable).sort((a, b) => a.price - b.price)[0];

    // Verrou de table : une racine périmée refuse l'achat sans rien tirer ; la bonne (ou son début) l'accepte.
    const root = packTable(cheap).digest;
    const balance = st().balance;
    const rolls = st().rolls.length;
    const stale = store.buyPacks(cheap.slug, 1, `${root.slice(0, 11)}${root[11] === '0' ? '1' : '0'}`);
    check(stale.code === 'table' && stale.root === root && st().balance === balance && st().rolls.length === rolls, 'verrou de table : une racine périmée refuse l’achat, sans débit ni tirage, et donne la racine actuelle');
    check(store.buyPacks(cheap.slug, 1, 'abc').ok, 'verrou de table : une racine trop courte pour engager n’empêche pas l’achat (aucun verrou demandé)');
    const second = store.buyPacks(cheap.slug, 1, packTable(cheap).version);
    check(second.ok, 'verrou de table : la version affichée (début de racine) est acceptée');
    const third = store.buyPacks(cheap.slug, 1, packTable(cheap).digest);
    check(third.ok, 'verrou de table : la racine complète est acceptée');

    // Chaque tirage de pack garde cote, plage et chemin de preuve : la table du tirage se retrouve sans l'archiver.
    const packRolls = st().rolls.filter((r) => r.game.startsWith('pack:'));
    check(packRolls.length === 3 && packRolls.every((r) => Number.isInteger(r.outcome.value) && /^[gd]:/.test(r.outcome.proof) && /^[0-9a-f]{64}$/.test(r.outcome.digest)), 'journal : chaque tirage garde la cote, le chemin de preuve et la racine de sa table');
    const unlocked = packRolls.every((r) => merkleVerify({ id: r.outcome.cardId, value: r.outcome.value, from: r.outcome.from, to: r.outcome.to }, r.outcome.proof, r.outcome.digest).ok);
    check(unlocked, 'journal : la preuve de chaque tirage redonne la racine enregistrée, une table différente pour chaque tirage d’une commande');
    check(new Set(packRolls.map((r) => r.outcome.digest)).size === packRolls.length, 'journal : chaque tirage se fait sur sa propre table (la carte gagnée a quitté le coffre)');

    // Reçu : un tirage dont la graine est révélée est conforme, les autres sont « en cours ».
    const pendingRoll = st().rolls[0];
    check(store.rollByReceipt(pendingRoll.nonce, pendingRoll.hash.slice(0, 12)) === pendingRoll && store.rollByReceipt(9999) === null && store.rollByReceipt('x') === null, 'reçu : le numéro et le début de l’empreinte désignent le tirage');
    store.rotateSeeds('graine-confiance');
    const seed = store.revealedSeed(pendingRoll.hash);
    const report = checkRoll(pendingRoll, seed);
    check(Boolean(seed) && report.ok && report.checks.length === 4 && report.checks.every((c) => c.ok === true), 'reçu : après révélation, les quatre contrôles (graine, ticket, plage, table) sont conformes');
    const forgedRoll = { ...pendingRoll, ticket: (pendingRoll.ticket + 1) % TICKETS };
    check(!checkRoll(forgedRoll, seed).ok && !checkRoll({ ...pendingRoll, hash: 'a'.repeat(64) }, seed).ok, 'reçu : un ticket ou une empreinte modifiés sont signalés');
    // Un tirage d'avant les preuves n'a ni preuve ni marque de format (pv) : toléré, mais « conforme, sans preuve d'inclusion ».
    const noProof = { ...pendingRoll, outcome: { ...pendingRoll.outcome, proof: undefined, value: undefined, pv: undefined } };
    const old = checkRoll(noProof, seed);
    check(old.ok && old.noProof && old.checks.some((c) => c.id === 'table' && c.ok === null), 'reçu : un tirage ancien, sans preuve de table, reste toléré et le dit (« conforme, sans preuve d’inclusion »)');
    // Un tirage récent (marqué pv) dont on retire la preuve n'est plus toléré : c'est un écart.
    check(!checkRoll({ ...pendingRoll, outcome: { ...pendingRoll.outcome, proof: undefined, value: undefined } }, seed).ok, 'reçu : un tirage récent dont la preuve a été retirée est un écart');
    store.recordRollCheck(pendingRoll.id, true);
    check(st().rolls.find((r) => r.id === pendingRoll.id).check?.ok === true, 'reçu : le résultat du contrôle est enregistré');

    // Vérificateur indépendant : même journal, calcul séparé, aucun code du site.
    const ex = runVerify('--exemple');
    check(ex.status === 0 && ex.stdout.includes(String(TEST_VECTOR.ticket)), `assets/verify.mjs --exemple : le vecteur de test donne ${TEST_VECTOR.ticket}`);
    // Un tirage d'évolution et un de roue, pour que le journal couvre les trois jeux.
    store.deposit(200_00);
    for (let i = 0; i < 4; i++) store.buyPacks(cheap.slug, 3);
    const stake = st().cards.find((c) => c.status === 'coffre');
    const target = packTable(PACKS[1]).drops.find((d) => d.card.value >= stake.value * 2 && d.card.value <= stake.value * 6);
    if (target) store.evolve(stake.uid, target.card.id);
    st().cashback.pot = 5_000;
    store.claimCashback('wheel');
    store.rotateSeeds('graine-confiance-2');
    const journal = buildJournal(st());
    const games = new Set(journal.rolls.map((r) => r.game.split(':')[0]));
    check(journal.rolls.length >= 15 && journal.seeds.length === 2 && ['pack', 'cashback'].every((g) => games.has(g)) && !JSON.stringify(journal).includes('"check"'), `journal exporté : ${journal.rolls.length} tirages, ${journal.seeds.length} graines révélées, jeux ${[...games].join(', ')}`);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'coffreo-verify-'));
    const write = (name, data) => {
      const file = path.join(dir, name);
      fs.writeFileSync(file, JSON.stringify(data));
      return file;
    };
    const good = runVerify(write('ok.json', journal));
    check(good.status === 0 && good.stdout.includes('Tout est conforme') && !good.stdout.includes('ÉCART'), `assets/verify.mjs : le journal exporté est conforme (${good.stdout.trim().split('\n').at(-2)})`);
    const mutate = (fn) => {
      const copy = JSON.parse(JSON.stringify(journal));
      fn(copy);
      return runVerify(write(`m${Math.random().toString(36).slice(2)}.json`, copy));
    };
    const firstPack = (j) => j.rolls.find((r) => r.game.startsWith('pack:') && r.outcome.proof);
    check(mutate((j) => { const r = firstPack(j); r.ticket = (r.ticket + 1) % TICKETS; }).status === 1, 'assets/verify.mjs : un ticket modifié dans le fichier est un écart');
    check(mutate((j) => { const r = firstPack(j); r.clientSeed = 'autre-graine'; }).status === 1, 'assets/verify.mjs : une graine client modifiée est un écart');
    check(mutate((j) => { const r = firstPack(j); r.outcome.value += 1; }).status === 1, 'assets/verify.mjs : une cote modifiée casse la preuve de table');
    check(mutate((j) => { const r = firstPack(j); r.outcome.proof = r.outcome.proof.replace(/[0-9a-f]/, (c) => (c === 'a' ? 'b' : 'a')); }).status === 1, 'assets/verify.mjs : un chemin de preuve altéré est un écart');
    check(mutate((j) => { const r = firstPack(j); r.outcome.from = 0; r.outcome.to = TICKETS; }).status === 1, 'assets/verify.mjs : une plage élargie à toute la table est un écart');
    check(mutate((j) => { j.seeds[0].serverSeed = 'f'.repeat(64); }).stdout.includes('en cours'), 'assets/verify.mjs : une graine qui n’a pas l’empreinte annoncée ne vérifie rien (le tirage reste « en cours »)');
    check(mutate((j) => { const r = j.rolls.find((x) => x.game === 'cashback'); if (r) r.outcome.factor = 5; }).status === (journal.rolls.some((r) => r.game === 'cashback' && r.outcome.factor !== 5) ? 1 : 0), 'assets/verify.mjs : un multiplicateur de roue modifié est un écart');
    check(runVerify(path.join(dir, 'absent.json')).status === 2 && runVerify().status === 2 && runVerify(write('bad.json', { format: 'autre' })).status === 2, 'assets/verify.mjs : fichier absent ou étranger refusé (code 2)');
    fs.rmSync(dir, { recursive: true, force: true });

    // État enregistré : les champs de preuve mal formés sont écartés au chargement, sans casser le reste.
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
    saved.rolls[0].outcome = { ...saved.rolls[0].outcome, proof: 'n’importe quoi', value: 'x' };
    saved.rolls[1].check = { at: 'hier', ok: 'oui' };
    saved.rolls[2].check = { at: 123, ok: false };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(saved));
    const reloaded = await import(`../js/store.js?confiance=${Date.now()}`);
    const [r0, r1, r2] = reloaded.getState().rolls;
    check(!('proof' in r0.outcome) && !('value' in r0.outcome) && !('check' in r1) && r2.check?.ok === false && reloaded.getState().rolls.length === saved.rolls.length, 'chargement : preuve, cote ou contrôle mal formés écartés, le journal reste entier');
    store.resetDemo();
  }

  changelogChecks(check);
  await (await import('./smoke-limites.mjs')).default(check);
}

/** Registre des règles : aucune règle ne change sans entrée datée (garde-fou), et les chiffres du registre sont ceux du code. */
function changelogChecks(check) {
  console.log('\nConfiance : registre des règles et des retours');
  const ids = CHANGELOG.map((e) => e.id);
  check(CHANGELOG.length >= 5 && new Set(ids).size === ids.length, `registre : ${CHANGELOG.length} entrées, identifiants uniques`);
  check(CHANGELOG.every((e, i) => /^\d{4}-\d{2}-\d{2}$/.test(e.date) && !Number.isNaN(Date.parse(e.date)) && (i === 0 || e.date <= CHANGELOG[i - 1].date)), 'registre : dates valables, du plus récent au plus ancien');
  check(CHANGELOG.every((e) => e.title && e.details?.length && ['retour', 'regle', 'equite', 'transparence'].includes(e.kind)), 'registre : chaque entrée a un titre, un type et ce qui change');
  check(CHANGELOG.filter((e) => e.fingerprint).length === 1 && Boolean(CHANGELOG[0].fingerprint), 'registre : seule la dernière entrée porte une empreinte');
  check(rulesFingerprint() === CHANGELOG[0].fingerprint, `registre : les règles en vigueur (${rulesFingerprint().slice(0, 12)}…) sont celles de la dernière entrée — sinon publier le changement (node scripts/rules-fingerprint.mjs)`);

  // Les retours du registre sont ceux du code : l'entrée la plus récente qui en parle donne les cibles actuelles.
  const lastReturns = CHANGELOG.find((e) => e.retours);
  check(PACKS.every((p) => lastReturns.retours[p.slug]?.[1] === p.target), `registre : les retours de « ${lastReturns.title} » sont les cibles des ${PACKS.length} packs`);
  check(CHANGELOG.every((e) => !e.retours || Object.entries(e.retours).every(([slug, [from, to]]) => PACKS.some((p) => p.slug === slug) && to > 0 && to < 1 && (from === null || (from > 0 && from < 1)))), 'registre : retours avant et après cohérents (entre 0 et 100 %, packs connus)');
  // Chaînage : l'« avant » d'une entrée est l'« après » de la précédente pour le même pack.
  const withReturns = CHANGELOG.filter((e) => e.retours);
  check(withReturns.every((e, i) => i === withReturns.length - 1 || Object.entries(e.retours).every(([slug, [from]]) => from === withReturns[i + 1].retours[slug]?.[1])), 'registre : chaque « avant » est l’« après » de l’entrée précédente');

  // Le garde-fou réagit : toucher une cible, un taux, une marge ou un barème change l'empreinte.
  const base = rulesFingerprint();
  const touch = (obj, key, delta) => {
    const was = obj[key];
    obj[key] = typeof was === 'number' ? was + delta : was;
    const changed = rulesFingerprint() !== base;
    obj[key] = was;
    return changed;
  };
  check(touch(PACKS[0], 'target', 0.01) && touch(RULES, 'buybackRate', 0.01) && touch(RULES, 'buybackLaterRate', -0.01) && touch(RULES.evolution, 'edgeMin', 0.01) && touch(RULES.bonus, 'wagering', 1) && touch(RULES.cashback.wheel[0], 1, 1000) && touch(BADGES[0], 'cashback', 0.01), "garde-fou : une cible, un taux de rachat, la marge d'Évolution, le bonus, la roue ou le cashback modifiés changent l'empreinte");
  check(rulesFingerprint() === base, 'garde-fou : les valeurs sont restituées après l’essai');
  const change = lastReturnChange('rosee');
  check(change?.from === 0.83 && change.to === 0.76 && returnChanges('rosee').length >= 4, 'registre : dernier changement du retour du Pack Rosée lu depuis le registre (83 % → 76 %)');
}
