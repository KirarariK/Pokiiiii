// Contrôles du lot « textes, réglages, équité » (troisième vérification) :
//   - le journal exporté porte `withheld` (tirages écartés car leur carte est à révéler), et assets/verify.mjs n'écrit jamais
//     « Tout est conforme. » sans avoir contrôlé un tirage, ni quand des tirages manquent au fichier ;
//   - Réglages, limites : la phrase d'un brouillon dit qu'il sera perdu sans « Enregistrer » ; un choix déjà en attente est
//     « Déjà enregistré » (et ne repousse pas l'échéance) ; aucun rerender() nu ne décoche les brouillons des autres groupes ;
//   - accords au singulier : toast d'export du journal, résumé du journal, fenêtre « Vérifier maintenant » ;
//   - flux d'un giveaway : un pseudo ne prend qu'une fois « son ticket gratuit ».
// Appelé par scripts/smoke.mjs : le défaut est une fonction `(check) => Promise`.

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import './shim-storage.mjs';
import { packAvailable } from '../js/catalog.js';
import { RULES } from '../js/config.js';
import { giveawayActivity } from '../js/data/community.js';
import { listGiveaways } from '../js/data/giveaways.js';
import { PACKS } from '../js/data/packs.js';
import { JOURNAL_VERSION, buildJournal } from '../js/fair-check.js';
import { dateTimeFr } from '../js/format.js';
import * as store from '../js/store.js';

const ROOT = new URL('../', import.meta.url);
const VERIFY = fileURLToPath(new URL('assets/verify.mjs', ROOT));
const source = (rel) => fs.readFileSync(new URL(rel, ROOT), 'utf8');
const text = (html) => html.replace(/<[^>]*>/g, ' ').replace(/[\s  ]+/g, ' ').trim();

/** Les vues importent des modules qui s'abonnent à `window` : un faux `window` le temps de l'import, retiré aussitôt. */
async function importViews() {
  const had = 'window' in globalThis;
  if (!had) globalThis.window = { addEventListener() {}, removeEventListener() {} };
  try {
    return { fairness: await import('../js/views/fairness.js'), settings: await import('../js/views/settings.js') };
  } finally {
    if (!had) delete globalThis.window;
  }
}

export default async function d2TextesReglagesEquite(check) {
  console.log('\nTextes, réglages, équité : journal et vérificateur, brouillons de limites, accords au singulier, flux de giveaway');
  const views = await importViews();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'coffreo-d2-'));
  const runVerify = (journal) => {
    const file = path.join(dir, `j${Math.random().toString(36).slice(2)}.json`);
    fs.writeFileSync(file, JSON.stringify(journal));
    const res = spawnSync(process.execPath, [VERIFY, file], { encoding: 'utf8' });
    return { status: res.status, out: res.stdout };
  };

  // Journal et vérificateur : « Tout est conforme. » demande au moins un tirage contrôlé et rien d'écarté.
  {
    store.resetDemo();
    store.signup('Reserve');
    store.deposit(200_00);
    const cheap = PACKS.filter(packAvailable).sort((a, b) => a.price - b.price)[0];
    store.buyPacks(cheap.slug, 3);
    store.rotateSeeds('graine-d2');
    const state = store.getState();
    const full = buildJournal(state);
    check(full.withheld === 0 && full.version === JOURNAL_VERSION && JOURNAL_VERSION === 1 && full.rolls.length === 3, 'journal : `withheld` vaut 0 par défaut, la version du format ne change pas');
    check(buildJournal(state, Date.now(), 2).withheld === 2 && buildJournal(state, Date.now(), -1).withheld === 0 && buildJournal(state, Date.now(), 1.5).withheld === 0 && buildJournal(state, Date.now(), 'x').withheld === 0, 'journal : `withheld` ne prend que le nombre de tirages écartés (entier positif)');
    const complete = runVerify(full);
    check(complete.status === 0 && complete.out.includes('Tout est conforme.') && !complete.out.includes('Réserve'), 'verify.mjs : un journal complet (withheld 0) reste « Tout est conforme. »');
    const part = runVerify({ ...full, rolls: full.rolls.slice(0, 2), withheld: 1 });
    check(part.status === 0 && !part.out.includes('Tout est conforme') && /Réserve : 1 tirage dont la carte est à révéler n'est pas dans ce fichier/.test(part.out), 'verify.mjs : un tirage écarté (withheld 1) est une réserve, pas « Tout est conforme. »');
    const parts = runVerify({ ...full, rolls: full.rolls.slice(0, 1), withheld: 2 });
    check(!parts.out.includes('Tout est conforme') && /Réserve : 2 tirages dont la carte est à révéler ne sont pas dans ce fichier/.test(parts.out), 'verify.mjs : la réserve s’accorde au nombre de tirages écartés');
    const ignored = runVerify({ ...full, withheld: 'beaucoup' });
    check(ignored.out.includes('Tout est conforme.'), 'verify.mjs : un `withheld` illisible est ignoré (champ additif, jamais une erreur)');
    const empty = runVerify({ ...full, rolls: [], seeds: [], withheld: 0 });
    check(empty.status === 0 && !empty.out.includes('Tout est conforme') && empty.out.includes("Aucun tirage à contrôler dans ce fichier : rien n'a été vérifié."), 'verify.mjs : un journal sans aucun tirage ne dit jamais « Tout est conforme. »');
    const emptyWithheld = runVerify({ ...full, rolls: [], seeds: [], withheld: 1 });
    check(!emptyWithheld.out.includes('Tout est conforme') && emptyWithheld.out.includes('Réserve : 1 tirage') && emptyWithheld.out.includes('Aucun tirage à contrôler'), 'verify.mjs : tout écarté (export sans aucun tirage) : la réserve et « rien n’a été vérifié »');
    // Seuls des tirages « en cours » : rien n'a été contrôlé non plus, et la phrase n'est pas écrite (comme avant).
    const waiting = runVerify({ ...full, seeds: [] });
    check(waiting.status === 0 && !waiting.out.includes('Tout est conforme'), 'verify.mjs : des tirages sans graine révélée ne sont toujours pas « conformes »');
    const spec = source('docs/EQUITE_SPEC.md');
    check(/`withheld`/.test(spec) && /Aucun tirage\s+à contrôler dans ce fichier/.test(spec), 'docs/EQUITE_SPEC.md : `withheld` et le journal vide sont documentés');
  }

  // Accords au singulier : export du journal, résumé de la page Équité, fenêtre « Vérifier maintenant ».
  {
    const { exportMessage } = views.fairness;
    const one = exportMessage({ rolls: [1], seeds: [] }, 1);
    check(/Journal exporté : 1 tirage, 0 graine révélée\./.test(one) && /1 tirage dont la carte est à révéler n'est pas dans le fichier : il y sera/.test(one) && !/1 tirages|0 graines|1 graines/.test(one), `export du journal, un tirage : « ${one.slice(0, 60)}… »`);
    const many = exportMessage({ rolls: [1, 2, 3], seeds: [1, 2] }, 2);
    check(/Journal exporté : 3 tirages, 2 graines révélées\./.test(many) && /2 tirages dont la carte est à révéler ne sont pas dans le fichier : ils y seront/.test(many), 'export du journal, plusieurs : « 3 tirages, 2 graines révélées », « ne sont pas », « ils y seront »');
    const none = exportMessage({ rolls: [], seeds: [] }, 1);
    check(/aucun tirage à contrôler/.test(none) && !/node verify\.mjs/.test(none), 'export du journal, aucun tirage retenu : pas de « Contrôle-le avec verify.mjs », on dit qu’il n’y a rien à contrôler');

    store.resetDemo();
    store.signup('Accord');
    store.deposit(200_00);
    const cheap = PACKS.filter(packAvailable).sort((a, b) => a.price - b.price)[0];
    store.buyPacks(cheap.slug, 1);
    // Le résumé du journal, sans ses balises (elles séparent « conforme » de la virgule).
    const summary = () => (/data-journal-summary>([\s\S]*?)<\/p>/.exec(views.fairness.default.render())?.[1] || '').replace(/<[^>]*>/g, '');
    check(summary() === '1 tirage enregistré : 0 conforme, 1 en attente de la révélation de sa graine.', `page Équité, un tirage non vérifié : « ${summary()} »`);
    store.markRevealed(store.getState().pending.slice());
    store.buyPacks(cheap.slug, 2);
    check(summary() === '3 tirages enregistrés : 0 conforme, 3 en attente de la révélation de leur graine.', 'page Équité, plusieurs tirages non vérifiés : « de leur graine »');

    const verifyNow = source('js/ui/verify-now.js');
    check(/1 tirage devient vérifiable/.test(verifyNow) && /tirages deviennent vérifiables/.test(verifyNow) && !/tirage\$\{pending > 1 \? 's' : ''\} deviennent/.test(verifyNow), '« Vérifier maintenant » : « 1 tirage devient vérifiable », « 3 tirages deviennent vérifiables »');
  }

  // Réglages, limites : le brouillon dit qu'il sera perdu ; un choix déjà en attente n'est pas à enregistrer de nouveau.
  {
    const draft = views.settings.limitDraftText;
    const lost = draft(null, null, 20_00);
    check(/choix pas encore enregistré/.test(lost) && /sera perdu/.test(lost) && /tout de suite/.test(lost) && /« Enregistrer »/.test(lost), `brouillon de limite : « ${lost} »`);
    const later = draft(20_00, null, 100_00);
    check(later.includes(`${RULES.limitRaiseDelayHours} heures`) && /sera perdu/.test(later), 'brouillon d’un relèvement : le délai de 48 h et « sera perdu »');
    const from = new Date(2026, 11, 1, 12, 30).getTime();
    const waiting = { value: 100_00, from };
    check(draft(20_00, waiting, 100_00) === `Déjà enregistré : ce changement prendra effet le ${dateTimeFr(from)}.`, 'limite choisie = changement déjà en attente : « Déjà enregistré : ce changement prendra effet le … »');
    check(draft(20_00, { value: null, from }, null).startsWith('Déjà enregistré') && draft(20_00, waiting, 50_00).includes('pas encore enregistré') && /annule/.test(draft(20_00, waiting, 20_00)), 'retrait déjà en attente : « Déjà enregistré » ; un autre choix reste un brouillon ; revenir à la limite actuelle annule');
    check(draft(null, null, null) === '' && draft(20_00, null, 20_00) === '', 'rien à dire quand le choix ne change rien');

    // Le bouton « Enregistrer » est désactivé pour un choix déjà en attente, et rerender() ne décoche pas les autres groupes.
    const settings = source('js/views/settings.js');
    check(/isAlreadyPending\(limit, pending, chosen\)/.test(settings) && /isAlreadyPending\(limit, pending, value\)\) return/.test(settings), 'réglages : « Enregistrer » inactif, et refusé en code, pour un choix déjà en attente (l’échéance n’est pas repoussée)');
    const bare = settings.split('\n').filter((line) => /(^|[^.\w])rerender\(\)/.test(line) && !/^\s*(\/\/|\*)/.test(line) && !/const rerenderKeepingDrafts/.test(line));
    check(/const rerenderKeepingDrafts = \(saved\)/.test(settings) && bare.length === 1, `réglages : un seul rerender() nu, dans rerenderKeepingDrafts (les brouillons des autres groupes survivent à un enregistrement) (${bare.length})`);
  }

  // Flux d'un giveaway : un pseudo ne prend qu'une fois « son ticket gratuit » (ses autres lignes sont des ouvertures de pack).
  {
    const g = listGiveaways().find((x) => !x.past) || listGiveaways()[0];
    let windows = 0;
    let dup = 0;
    let order = true;
    for (let t = g.start + 6 * 3_600_000; t < Math.min(g.end, g.start + 12 * 86_400_000); t += 37 * 60_000) {
      const feed = giveawayActivity(g, 14, t);
      windows++;
      const joins = feed.filter((e) => e.type === 'join').map((e) => e.pseudo);
      if (new Set(joins).size !== joins.length) dup++;
      if (feed.some((e, i) => i > 0 && e.at > feed[i - 1].at)) order = false;
    }
    check(windows > 100 && dup === 0, `flux d’un giveaway : aucun pseudo ne prend deux fois son ticket gratuit (${windows} fenêtres, ${dup} doublon(s))`);
    check(order, 'flux d’un giveaway : toujours de la plus récente à la plus ancienne');
    const feed = giveawayActivity(g, 14, g.start + 3 * 86_400_000);
    check(feed.length === 14 && feed.some((e) => e.type === 'join') && feed.some((e) => e.type === 'open'), 'flux d’un giveaway : des inscriptions et des ouvertures de pack, comme avant');
  }

  store.resetDemo();
}
