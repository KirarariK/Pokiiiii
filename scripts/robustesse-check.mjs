#!/usr/bin/env node
// Contrôles de robustesse, sans navigateur : un état enregistré altéré ne fait tomber aucune page et n'affiche pas « NaN » ;
// un tirage sans preuve d'inclusion n'est jamais déclaré « conforme » sans réserve ; les dates illisibles ne lèvent plus de RangeError.
//   node scripts/robustesse-check.mjs        (appelé aussi par npm run smoke, avant scripts/smoke.mjs)

import './shim-storage.mjs';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { packAvailable, packTable } from '../js/catalog.js';
import { STORAGE_KEY } from '../js/config.js';
import { PACKS } from '../js/data/packs.js';
import { buildJournal, checkRoll } from '../js/fair-check.js';
import { receiptPath } from '../js/fair.js';
import { dateFr, dateTimeFr, dayMonthFr, eur, eurShort, monthYearFr, num, pct, pctFine } from '../js/format.js';
import * as store from '../js/store.js';

const VERIFY = fileURLToPath(new URL('../assets/verify.mjs', import.meta.url));
const runVerify = (file) => spawnSync(process.execPath, [VERIFY, file], { encoding: 'utf8' });
const TIME_LIMIT = 8.64e15;

/** Chemins de tous les nombres illisibles (NaN, ±Infinity) d'une valeur, et de toutes les dates hors plage. */
function badNumbers(value, trail = '$', out = []) {
  if (typeof value === 'number' && !Number.isFinite(value)) out.push(trail);
  else if (value && typeof value === 'object') for (const [k, v] of Object.entries(value)) badNumbers(v, `${trail}.${k}`, out);
  return out;
}
const TIME_KEYS = /^(at|since|until|resume|from|pauseUntil|soldAt|endedAt|lockAt|deliveredAt)$/;
function badTimes(value, trail = '$', out = []) {
  if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      if (TIME_KEYS.test(k) && typeof v === 'number' && !(Math.abs(v) <= TIME_LIMIT)) out.push(`${trail}.${k}`);
      badTimes(v, `${trail}.${k}`, out);
    }
  }
  return out;
}

/** @param {(ok: boolean, message: string) => void} check */
export async function run(check) {
  const previous = localStorage.getItem(STORAGE_KEY);
  let n = 0;

  console.log('\nRobustesse : formats, dates et montants illisibles');
  {
    const junk = [Number.NaN, undefined, null, 'abc', {}, [], 9e15, -9e15, 1e300, Infinity, -Infinity];
    const dates = [dateFr, dateTimeFr, dayMonthFr, monthYearFr];
    const thrown = [];
    for (const fn of dates) for (const v of junk) {
      try {
        if (fn(v) !== '—') thrown.push(`${fn.name}(${String(v)}) ne rend pas « — »`);
      } catch (e) {
        thrown.push(`${fn.name}(${String(v)}) : ${e.message}`);
      }
    }
    check(thrown.length === 0, `dateFr, dateTimeFr, dayMonthFr, monthYearFr : une date illisible ou hors plage donne « — », jamais d'exception${thrown.length ? ` (${thrown[0]})` : ''}`);
    check([dateFr, dateTimeFr, dayMonthFr].every((fn) => fn(Date.UTC(2026, 10, 28, 12)).includes('28')) && monthYearFr(Date.UTC(2026, 10, 28, 12)).includes('2026') && dateFr(Date.UTC(2026, 10, 28, 12)).includes('2026') && dateFr(0).includes('1970'), 'une date valable reste mise en forme (l\'époque 0 comprise)');
    check([eur, eurShort, num].every((fn) => junk.every((v) => !/NaN|Infinity|undefined/.test(fn(v)))) && eur('abc') === eur(0), 'eur, eurShort, num : une valeur illisible vaut 0, jamais « NaN »');
    check(pct(Number.NaN) === '—' && pctFine(undefined) === '—' && pct(5.5).includes(' %') && pctFine(0.125).includes(' %'), 'pct, pctFine : « — » si illisible, espace fine insécable avant « % » sinon');
  }

  console.log('\nRobustesse : états enregistrés altérés');
  {
    store.resetDemo();
    store.signup('Robuste');
    store.deposit(300_00);
    const cheap = PACKS.filter(packAvailable).sort((a, b) => a.price - b.price)[0];
    store.buyPacks(cheap.slug, 4);
    store.markRevealed(store.getState().pending.slice());
    const stake = store.getState().cards.find((c) => c.status === 'coffre');
    const target = packTable(PACKS[1]).drops.find((d) => d.card.value >= stake.value * 2 && d.card.value <= stake.value * 6);
    if (target) store.evolve(stake.uid, target.card.id);
    store.getState().cashback.pot = 5_000;
    store.claimCashback('wheel');
    store.sellCards([store.getState().cards.find((c) => c.status === 'coffre').uid]);
    store.rotateSeeds('graine-robuste');
    store.buyPacks(cheap.slug, 1); // un tirage de la graine en cours : il garde son numéro
    const s0 = JSON.parse(localStorage.getItem(STORAGE_KEY));
    // Une demande de livraison, fabriquée à la main : le bonus de bienvenue retiendrait une vraie demande.
    const shipped = s0.cards.find((c) => c.status === 'coffre');
    shipped.status = 'livraison';
    shipped.shipmentId = 'sRobuste1';
    s0.shipments = [{ id: 'sRobuste1', number: 'L-2026-0001', uids: [shipped.uid], zone: 'fr', fee: 490, at: Date.now(), status: 'preparation', events: [{ status: 'demande', at: Date.now() }, { status: 'preparation', at: Date.now() }], address: { name: 'N', line1: 'L', zip: '75001', city: 'Paris' } }];
    const base = JSON.stringify(s0);
    const sold = s0.cards.find((c) => c.status === 'vendue');
    const packRolls = s0.rolls.filter((r) => r.game.startsWith('pack:'));
    check(Boolean(sold) && packRolls.length >= 4 && packRolls.every((r) => r.outcome.pv === 1) && s0.rolls.filter((r) => !r.game.startsWith('pack:')).every((r) => !('pv' in r.outcome)), `tirages neufs : les ${packRolls.length} tirages de pack portent la marque de format pv:1 (preuve d'inclusion obligatoire), les autres jeux non`);

    /** Recharge l'état après une mutation du texte enregistré : un module neuf relit le stockage, comme un rechargement de page. */
    const reload = async (mutate) => {
      const s = JSON.parse(base);
      mutate(s);
      localStorage.setItem(STORAGE_KEY, JSON.stringify(s));
      return (await import(`../js/store.js?robustesse=${++n}`)).getState();
    };
    const sane = (st) => badNumbers(st).length === 0 && badTimes(st).length === 0;
    const pass = async (label, mutate, verify = () => true) => {
      let st;
      try {
        st = await reload(mutate);
      } catch (e) {
        check(false, `${label} : le chargement lève « ${e.message} »`);
        return null;
      }
      check(sane(st) && verify(st), label);
      return st;
    };

    check(sane((await reload(() => {}))) , 'état sain : rechargé tel quel, aucun nombre ni date illisible');

    // Dates hors de la plage des objets Date (que Intl refuse) : les entrées inutilisables sont écartées, les autres gardées.
    await pass('cartes : une date hors plage (9e15) écarte la carte, les autres restent', (s) => { s.cards[0].at = 9e15; }, (st) => st.cards.length === s0.cards.length - 1);
    await pass('cartes : revente sans montant lisible (soldFor « abc ») vaut 0, date de revente illisible retirée', (s) => { for (const c of s.cards) if (c.status === 'vendue') { c.soldFor = 'abc'; c.soldAt = 9e15; c.soldRate = {}; } }, (st) => st.cards.filter((c) => c.status === 'vendue').every((c) => c.soldFor === 0 && !('soldAt' in c) && !('soldRate' in c)));
    await pass('cartes : valeur géante, négative ou état inconnu écartent la carte', (s) => { s.cards[0].value = 1e300; s.cards[1].value = -5; s.cards[2].status = '__proto__'; }, (st) => st.cards.length === s0.cards.length - 3);
    await pass('cartes : la trace de tirage mal formée est retirée, la carte reste', (s) => { s.cards.forEach((c) => { c.roll = { nonce: 'x', ticket: {}, hash: 5 }; }); }, (st) => st.cards.length === s0.cards.length && st.cards.every((c) => !('roll' in c)));
    await pass('mouvements : date illisible, montant illisible ou type inconnu écartent la ligne', (s) => { s.tx[0].at = 'q'; s.tx[1].amount = 'x'; s.tx[2].type = '__proto__'; s.tx[3].at = -9e15; }, (st) => st.tx.length === s0.tx.length - 4);
    await pass('mouvements : libellé et identifiant illisibles remplacés par un texte et un identifiant valables', (s) => { s.tx.forEach((t) => { t.label = { a: 1 }; t.id = 5; }); }, (st) => st.tx.every((t) => typeof t.label === 'string' && typeof t.id === 'string'));
    await pass('livraisons : uids qui n\'est pas un tableau, date hors plage, frais et zone illisibles réparés', (s) => { Object.assign(s.shipments[0], { uids: 'abc', at: 9e15, fee: 'q', zone: '__proto__', events: 'abc', tracking: { a: 1 } }); }, (st) => st.shipments.length === 1 && Array.isArray(st.shipments[0].uids) && st.shipments[0].fee === 0 && st.shipments[0].zone === 'fr' && Array.isArray(st.shipments[0].events) && st.shipments[0].tracking === '');
    await pass('livraisons : adresse en textes, quoi qu\'il y ait dedans', (s) => { s.shipments[0].address = { name: { a: 1 }, line1: [], line2: 5, zip: 7, city: null }; }, (st) => Object.values(st.shipments[0].address).every((v) => typeof v === 'string'));
    await pass('totaux, bonus, cagnotte, points, XP : un nombre illisible ou géant vaut 0, jamais « NaN »', (s) => {
      s.totals = { wagered: 'x', staked: null, theo: {}, bought: 1e300, sold: -5, fees: 'q', deposits: [] };
      s.bonus = { balance: 'x', wagerLeft: {}, required: null };
      s.cashback = { pot: 'x', paid: 1e300 };
      s.points = { month: {}, monthly: 'x', total: null };
      s.xp = 1e300;
    }, (st) => Object.values(st.totals).every((v) => v === 0) && Object.values(st.bonus).every((v) => v === 0) && st.cashback.pot === 0 && st.cashback.paid === 0 && st.xp === 0 && st.points.monthly === 0 && /^\d{4}-\d{2}$/.test(st.points.month));
    await pass('solde géant : ramené à 0', (s) => { s.balance = 1e300; }, (st) => st.balance === 0);
    await pass('compte : date de création illisible ou géante remplacée, pseudo illisible = compte absent', (s) => { s.user.since = 1e300; }, (st) => Number.isFinite(st.user.since) && st.user.since < Date.now() + 1000);
    await pass('compte : pseudo qui n\'est pas un texte', (s) => { s.user = { pseudo: { a: 1 }, since: 'q' }; }, (st) => st.user === null);
    // « À révéler » : un identifiant sans carte possédée et connue (stockage abîmé, fiche ou pack retirés) bloquerait les achats
    // pour de bon (la page pack renvoie vers une ouverture vide). Il est écarté au chargement, les vraies cartes sont gardées.
    const real = s0.cards.filter((c) => c.status === 'coffre');
    await pass('à révéler : un identifiant fantôme ou la carte d\'un autre état (vendue, inconnue) est écarté au chargement, la vraie carte reste', (s) => {
      const sold = s.cards.find((c) => c.status === 'vendue');
      s.pending = ['abc123', 'zzzzzz', sold.uid, real[0].uid];
      s.cards.find((c) => c.uid === real[1].uid).pack = 'pack-disparu';
      s.pending.push(real[1].uid);
    }, (st) => st.pending.length === 1 && st.pending[0] === real[0].uid);
    await pass('à révéler : un même identifiant n\'est compté qu\'une fois', (s) => { s.pending = [real[0].uid, real[0].uid]; }, (st) => st.pending.length === 1);
    await pass('dernière commande illisible : abandonnée', (s) => { s.lastOrder = { pack: '__proto__', qty: 'x', total: {}, at: 'q', uids: 5 }; }, (st) => st.lastOrder === null);
    await pass('réglages illisibles : valeurs par défaut', (s) => { s.settings = { sound: 'x', motion: null, fast: {}, realityCheck: 'q', instant: 5, chain: 'oui', haptics: [] }; }, (st) => Object.entries(st.settings).every(([k, v]) => (k === 'realityCheck' ? Number.isFinite(v) && v > 0 : typeof v === 'boolean')));

    // Garde-fous : une échéance trop lointaine est raccourcie, jamais supprimée (un garde-fou ne se perd pas sur un champ mal formé).
    const horizon = Date.now() + 6 * 365 * 86_400_000;
    for (const [label, mutate, read] of [
      ['pause à 9e15', (s) => { s.limits.pauseUntil = 9e15; }, (st) => st.limits.pauseUntil],
      ['pause à 1e300', (s) => { s.limits.pauseUntil = 1e300; }, (st) => st.limits.pauseUntil],
      ['exclusion à 9e15', (s) => { s.limits.exclusion = { until: 9e15, resume: 0 }; }, (st) => st.limits.exclusion?.until],
      ['exclusion à 1e300', (s) => { s.limits.exclusion = { until: 1e300, resume: 1e300 }; }, (st) => st.limits.exclusion?.until],
      ['changement de limite quotidienne en attente à 1e300', (s) => { s.limits.pending = { daily: 100, from: 1e300 }; }, (st) => st.limits.pending?.from],
      ['changement de limite hebdomadaire en attente à 9e15', (s) => { s.limits.pend = { weekly: { value: 100, from: 9e15 } }; }, (st) => st.limits.pend.weekly?.from],
    ]) {
      await pass(`garde-fous : ${label} reste actif, raccourci à moins de 5 ans`, mutate, (st) => {
        const t = read(st);
        return Number.isFinite(t) && t > Date.now() && t < horizon;
      });
    }
    await pass('garde-fous : limites géantes ou illisibles retombent sur « aucune »', (s) => { s.limits = { daily: 1e300, weekly: 'x', monthly: -5, deposit: {}, pauseUntil: 'q', pending: 5, pend: [], exclusion: 'e' }; }, (st) => ['daily', 'weekly', 'monthly', 'deposit'].every((k) => st.limits[k] === null) && st.limits.pauseUntil === 0 && st.limits.exclusion === null);
    await pass('activité et dépense du jour géantes : écartées', (s) => { s.activity = { days: { [s.day.key]: { spent: 1e300, deposited: 1e300, received: 1e300 } } }; s.day.spent = 1e300; }, (st) => Object.values(st.activity.days).every((d) => d.spent === 0 && d.deposited === 0 && d.received === 0) && st.day.spent === 0);

    // Graines : un texte, des empreintes, un numéro entier ; ce qui manque est reconstruit.
    await pass('graines : archive illisible, graine suivante et numéro illisibles reconstruits', (s) => { s.fair.archive = [{ serverSeed: 5, serverHash: null }, null, 'x', { serverHash: {} }]; s.fair.next = { serverSeed: 5 }; s.fair.nonce = 'x'; s.fair.clientSeed = {}; s.fair.since = 9e15; }, (st) => st.fair.archive.length === 0 && typeof st.fair.next.serverHash === 'string' && typeof st.fair.next.serverSeed === 'string' && Number.isInteger(st.fair.nonce) && typeof st.fair.clientSeed === 'string');
    await pass('graines : un numéro trop bas ne rejoue jamais un numéro déjà tiré', (s) => { s.fair.nonce = 0; }, (st) => st.fair.nonce >= Math.max(...st.rolls.filter((r) => r.hash === st.fair.serverHash).map((r) => r.nonce + 1), 0));

    // Journal des tirages : un tirage impossible est écarté ; dans les autres, un résultat mal formé devient un écart, jamais une page cassée.
    const rollCount = s0.rolls.length;
    for (const [label, field, bad] of [
      ['jeu qui n\'est pas un texte', 'game', 5],
      ['jeu inconnu', 'game', 'pack:'],
      ['empreinte qui n\'est pas un texte', 'hash', 5],
      ['empreinte trop courte', 'hash', 'abc'],
      ['date hors plage', 'at', 9e15],
      ['date illisible', 'at', 'q'],
      ['ticket géant', 'ticket', 1e300],
      ['numéro géant', 'nonce', 1e300],
      ['graine client en objet', 'clientSeed', { a: 1 }],
    ]) {
      await pass(`tirages : ${label} écarte ce tirage seulement`, (s) => { s.rolls[0][field] = bad; }, (st) => st.rolls.length === rollCount - 1);
    }
    await pass('tirages : libellé et identifiant illisibles réparés, le tirage reste', (s) => { s.rolls[0].label = { a: 1 }; s.rolls[0].id = 5; }, (st) => st.rolls.length === rollCount && typeof st.rolls[0].id === 'string' && !('label' in st.rolls[0]));
    const damaged = await pass('tirages : résultat qui n\'est pas un objet', (s) => { s.rolls.forEach((r, i) => { r.outcome = [5, 'x', null, [], 7][i % 5]; }); }, (st) => st.rolls.every((r) => r.outcome && typeof r.outcome === 'object' && !Array.isArray(r.outcome)));
    if (damaged) {
      const rolls = damaged.rolls;
      const seed = damaged.fair.archive[0]?.serverSeed;
      let verdicts = [];
      try {
        verdicts = rolls.filter((r) => damaged.fair.archive.some((a) => a.serverHash === r.hash)).map((r) => checkRoll(r, damaged.fair.archive.find((a) => a.serverHash === r.hash).serverSeed));
      } catch (e) {
        check(false, `tirages : le contrôle d'un résultat absent lève « ${e.message} »`);
      }
      check(Boolean(seed) && verdicts.length > 0 && verdicts.every((v) => v.ok === false), 'tirages : un résultat retiré du journal est un écart au contrôle, pas une exception');
    }
    await pass('tirages : champs du résultat de mauvaise forme retirés (cote, preuve, plage, seuil, montants)', (s) => { s.rolls.forEach((r) => { Object.assign(r.outcome, { value: 'abc', proof: 'g:zz:5,x', digest: {}, from: 'a', to: {}, staked: 'x', targetValue: 1e300, winBelow: 'y', win: 'x', factor: 'z', amount: 'w', cardId: {}, pv: 'x' }); }); }, (st) => st.rolls.every((r) => !['value', 'proof', 'digest', 'from', 'to', 'staked', 'targetValue', 'winBelow', 'win', 'factor', 'amount', 'cardId', 'pv'].some((k) => k in r.outcome)));

    // Volumes : un stockage gonflé à la main est ramené aux plafonds du site (journaux, demandes, événements).
    await pass('volumes : journaux et demandes gonflés ramenés aux plafonds', (s) => {
      s.rolls = Array.from({ length: 2000 }, (_, i) => ({ ...s.rolls[i % s.rolls.length], id: `r${i}` }));
      s.tx = Array.from({ length: 3000 }, (_, i) => ({ ...s.tx[i % s.tx.length], id: `t${i}` }));
      s.shipments = Array.from({ length: 1000 }, (_, i) => ({ ...s.shipments[0], id: `s${i}`, events: Array.from({ length: 5000 }, (_, k) => ({ status: 'preparation', at: 1000 + k })) }));
    }, (st) => st.rolls.length === store.ROLL_LIMIT && st.tx.length === store.TX_LIMIT && st.shipments.length === 300 && st.shipments.every((x) => x.events.length <= 12));

    // Rendu des pages : la liste des livraisons et les documents légaux ne lèvent rien, même sur un état altéré.
    {
      const live = store.getState();
      const saved = { ...live };
      const swap = (st) => { for (const k of Object.keys(live)) delete live[k]; Object.assign(live, st); };
      const { default: shipments } = await import('../js/views/shipments.js');
      const hostile = await reload((s) => { Object.assign(s.shipments[0], { uids: 'abc', at: 9e15, fee: 'q', zone: 'constructor', events: [null, 5, { status: 'livree', at: 'a' }], tracking: [] }); s.shipments[0].address.name = { a: 1 }; });
      swap(hostile);
      let html = '';
      try {
        html = shipments.render();
      } catch (e) {
        check(false, `page Livraisons : le rendu lève « ${e.message} »`);
      }
      swap(saved);
      check(html.includes('Demande') && !/NaN|undefined|\[object|Invalid/.test(html), 'page Livraisons : une demande altérée (uids, date, frais, zone, événements) s\'affiche sans « NaN » ni exception');

      // Un texte hostile n'atteint jamais la page sous forme de balise : pseudo, adresse, suivi, libellés passent par esc().
      const poison = '<img src=x onerror=alert(1)>';
      const poisoned = await reload((s) => {
        s.user.pseudo = poison.slice(0, 28);
        Object.assign(s.shipments[0].address, { name: poison, line1: poison, city: poison });
        s.shipments[0].tracking = poison;
        s.tx.forEach((t) => { t.label = poison; });
        s.rolls.forEach((r) => { r.label = poison; });
      });
      const { default: bilan } = await import('../js/views/bilan.js');
      const { default: giveaways } = await import('../js/views/giveaways.js');
      for (const [name, state, view] of [
        ['Livraisons', poisoned, shipments],
        ['Bilan', poisoned, bilan],
        ['Bilan (état altéré)', await reload((s) => { s.user.since = 'q'; s.cards.forEach((c) => { c.soldFor = 'abc'; c.soldAt = 9e15; c.ev = '5'; }); s.totals.fees = 'x'; s.tx.forEach((t, i) => { t.at = [9e15, 'q', 5][i % 3]; }); s.bonus = { balance: 'x', wagerLeft: {}, required: null }; }), bilan],
        ['Giveaways', await reload((s) => { s.giveaways = { 'brasier-2026-11': 5, constructor: { joined: true }, '__proto__': { joined: true, packs: 1e300 } }; s.user.since = 1e300; }), giveaways],
      ]) {
        swap(state);
        let page = '';
        try {
          page = view.render({ params: {}, query: {}, navigate() {} });
        } catch (e) {
          check(false, `page ${name} : le rendu lève « ${e.message} »`);
        }
        swap(saved);
        check(page.length > 200 && !/NaN|undefined|\[object|Invalid|Infinity/.test(page) && !page.includes('<img src=x'), `page ${name} : état altéré ou texte hostile, sans « NaN », sans exception, sans balise injectée`);
      }
      const { default: legal } = await import('../js/views/legal.js');
      const docs = ['__proto__', 'constructor', 'toString', 'hasOwnProperty', 'inconnu'];
      let legalOk = true;
      for (const doc of docs) {
        try {
          legalOk &&= legal.render({ params: { doc } }).includes('Document introuvable') && legal.title({ params: { doc } }) === 'Document introuvable';
        } catch {
          legalOk = false;
        }
      }
      check(legalOk, 'page Documents légaux : « __proto__ », « constructor » et autres noms hérités donnent « Document introuvable », sans exception');

      // Ouverture : la file « à révéler » fait foi. Sans dernière commande, ou avec une commande qui n'est pas la sienne, la
      // commande est reconstruite depuis les cartes à révéler (sinon : « Rien à ouvrir » et des achats bloqués sans issue).
      const { orderCards } = await import('../js/ui/opening-order.js');
      // Trois cartes d'une même commande (même numéro), toutes à révéler : fabriquées à partir d'une vraie carte du coffre.
      const lead = { ...s0.cards.find((c) => c.status === 'coffre' && c.order && PACKS.some((p) => p.slug === c.pack)), order: 'oRobuste1' };
      const mates = [0, 1, 2].map((i) => ({ ...lead, uid: `cRobuste${i}`, at: lead.at + i }));
      for (const [label, mutate] of [
        ['sans dernière commande', (s) => { s.lastOrder = null; }],
        ['commande qui ne couvre pas la file', (s) => { s.lastOrder.uids = s.lastOrder.uids.slice(0, 1); }],
      ]) {
        swap(await reload((s) => { s.cards.push(...mates.map((c) => ({ ...c }))); s.pending = mates.map((c) => c.uid); mutate(s); }));
        let found = null;
        try {
          found = orderCards();
        } catch (e) {
          check(false, `ouverture : orderCards lève « ${e.message} » (${label})`);
        }
        swap(saved);
        check(Boolean(found) && found.pack?.slug === lead.pack && found.queue.length === mates.length && found.queue.every((q) => found.session.some((o) => o.uid === q.uid)) && found.order.qty === found.session.length && found.order.total > 0, `ouverture : ${label}, la commande est reconstruite depuis les ${mates.length} cartes à révéler (jamais « Rien à ouvrir »)`);
      }
    }

    // Reçus : le numéro est un entier décimal sans fantaisie, et le lien d'un reçu illisible renvoie au journal.
    {
      const live = await reload(() => {});
      const real = live.rolls[0];
      const loadedStore = await import(`../js/store.js?robustesse=${n}`);
      const hostileNumbers = ['0x1', '1e1', '+1', '00', '%20', ' ', '', '-1', '1.5', 'NaN', 'Infinity', '٣', '0b1', '1_0'];
      check(hostileNumbers.every((x) => loadedStore.rollByReceipt(x) === null), 'reçu : « 0x1 », « 1e1 », « +1 », « 00 », « %20 », « -1 », « 1.5 » et autres numéros fantaisistes ne désignent aucun tirage');
      check(loadedStore.rollByReceipt(String(real.nonce), real.hash.slice(0, 12)) === real && loadedStore.rollByReceipt(real.nonce) !== null, 'reçu : le numéro en chiffres décimaux désigne le tirage');
      check(receiptPath(real) === `/equite/tirage/${real.nonce}?h=${real.hash.slice(0, 12)}` && ['x', null, { nonce: 'x', hash: 5 }, { nonce: 1, hash: 'abc' }, { nonce: -1, hash: 'a'.repeat(64) }].every((r) => receiptPath(r) === '/equite'), 'reçu : le lien porte le numéro et le début de l\'empreinte ; un tirage illisible renvoie au journal');
    }
  }

  console.log('\nRobustesse : tirage sans preuve d\'inclusion');
  {
    store.resetDemo();
    store.signup('Preuve');
    store.deposit(200_00);
    const cheap = PACKS.filter(packAvailable).sort((a, b) => a.price - b.price)[0];
    store.buyPacks(cheap.slug, 3);
    store.rotateSeeds('graine-preuve');
    const st = store.getState();
    const journal = buildJournal(st);
    const seedOf = (roll) => journal.seeds.find((s) => s.serverHash === roll.hash)?.serverSeed;
    const packs = journal.rolls.filter((r) => r.game.startsWith('pack:'));
    check(packs.length === 3 && packs.every((r) => r.outcome.pv === 1 && typeof r.outcome.proof === 'string'), 'tirages neufs : marque pv:1 et preuve d\'inclusion enregistrées');

    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'coffreo-robuste-'));
    const verify = (mutate) => {
      const copy = JSON.parse(JSON.stringify(journal));
      mutate(copy);
      const file = path.join(dir, `j${Math.random().toString(36).slice(2)}.json`);
      fs.writeFileSync(file, JSON.stringify(copy));
      return runVerify(file);
    };
    const old = (j) => j.rolls.filter((r) => r.game.startsWith('pack:')).forEach((r) => { delete r.outcome.proof; delete r.outcome.value; delete r.outcome.pv; });
    const full = verify(() => {});
    check(full.status === 0 && full.stdout.includes('Tout est conforme.') && !full.stdout.includes('sans preuve'), 'verify.mjs : un journal complet est « Tout est conforme. »');
    const legacy = verify(old);
    check(legacy.status === 0 && legacy.stdout.includes("conforme, sans preuve d'inclusion") && legacy.stdout.includes("3 conforme(s) sans preuve d'inclusion") && !legacy.stdout.includes('Tout est conforme') && legacy.stdout.includes('Réserve'), 'verify.mjs : des tirages d\'avant les preuves sont « conformes, sans preuve d\'inclusion », comptés à part, sans « Tout est conforme. » (aucun écart : code 0)');
    const one = verify((j) => { const r = j.rolls.find((x) => x.game.startsWith('pack:')); delete r.outcome.proof; delete r.outcome.value; delete r.outcome.pv; });
    check(one.status === 0 && !one.stdout.includes('Tout est conforme') && one.stdout.includes("1 conforme(s) sans preuve d'inclusion"), 'verify.mjs : un seul tirage sans preuve suffit à retirer « Tout est conforme. »');
    const stripped = verify((j) => { const r = j.rolls.find((x) => x.game.startsWith('pack:')); delete r.outcome.proof; delete r.outcome.value; });
    check(stripped.status === 1 && stripped.stdout.includes('ÉCART') && stripped.stdout.includes("preuve d'inclusion absente"), 'verify.mjs : un tirage récent (marque pv) dont la preuve est retirée est un écart, pas une tolérance');
    const noPlage = verify((j) => { const r = j.rolls.find((x) => x.game.startsWith('pack:')); delete r.outcome.from; delete r.outcome.to; });
    check(noPlage.status === 1 && noPlage.stdout.includes('plage de la carte absente'), 'verify.mjs : une plage retirée est un écart');
    const noOutcome = verify((j) => { j.rolls.forEach((r) => { r.outcome = null; }); });
    check(noOutcome.status === 1 && !noOutcome.stdout.includes('Tout est conforme'), 'verify.mjs : un résultat retiré est un écart, pas un tirage « conforme »');
    check(verify((j) => { j.rolls.unshift(null, 5); j.seeds.unshift(null); }).status === 1, 'verify.mjs : une entrée de journal illisible est un écart (code 1), pas une exception');
    fs.rmSync(dir, { recursive: true, force: true });

    // Le même verdict côté site : « conforme, sans preuve d'inclusion » est distinct de « conforme », et un tirage marqué sans preuve est un écart.
    const roll = packs[0];
    const seed = seedOf(roll);
    const stripOld = { ...roll, outcome: { ...roll.outcome, proof: undefined, value: undefined, pv: undefined } };
    const stripNew = { ...roll, outcome: { ...roll.outcome, proof: undefined, value: undefined } };
    const complete = checkRoll(roll, seed);
    const legacySite = checkRoll(stripOld, seed);
    const strippedSite = checkRoll(stripNew, seed);
    check(complete.ok && !complete.noProof && complete.checks.every((c) => c.ok === true), 'site : un tirage complet est conforme, sans réserve');
    check(legacySite.ok && legacySite.noProof && legacySite.checks.some((c) => c.id === 'table' && c.ok === null && /ancien format/.test(c.title)), 'site : un tirage d\'avant les preuves est « conforme, sans preuve d\'inclusion » (noProof), à part');
    check(!strippedSite.ok && !strippedSite.noProof && strippedSite.checks.some((c) => c.id === 'table' && c.ok === false), 'site : un tirage récent dont la preuve est retirée est un écart');
    check(!checkRoll({ ...roll, outcome: {} }, seed).ok && !checkRoll({ ...roll, outcome: null }, seed).ok, 'site : un résultat absent est un écart, pas une exception');
  }

  // Le stockage retrouve ce qu'il contenait avant ces essais (utile quand le script est appelé depuis un autre).
  if (previous == null) localStorage.removeItem(STORAGE_KEY);
  else localStorage.setItem(STORAGE_KEY, previous);
}

// Lancé seul : mêmes contrôles, avec son propre compte des échecs.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  let failures = 0;
  await run((ok, message) => {
    if (!ok) failures++;
    console.log(`${ok ? '  ok ' : 'ÉCHEC'}  ${message}`);
  });
  console.log(failures ? `\n${failures} contrôle(s) de robustesse en échec` : '\nRobustesse : tout est conforme.');
  process.exit(failures ? 1 : 0);
}
