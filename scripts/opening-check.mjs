#!/usr/bin/env node
// Contrôles de l'ouverture, sans navigateur : rythme de la roulette, mise en perspective chiffrée,
// heure limite fixe, réglages d'ouverture relus du stockage.
//   node scripts/opening-check.mjs        (ou via npm run smoke, qui appelle run())

import './shim-storage.mjs';
import { STORAGE_KEY } from '../js/config.js';
import { clockTime, countdownInline, deadlineInline } from '../js/ui/countdown.js';
import { CHAIN_MIN, bestBefore, bilanStart, chainApplies, isRecord, perspectiveOf, proofHref, ratioLabel, reelPlan, spinEase, stakesOf, timingFor, touchToReveal } from '../js/ui/opening-logic.js';
import { faq } from '../js/data/faq.js';
import fs from 'node:fs';
import * as store from '../js/store.js';

/** @param {(ok: boolean, message: string) => void} check */
export async function run(check) {
  /* Mise en scène : seul un rachat qui rembourse le pack est fêté, et arrête la chaîne. */
  check(stakesOf({ rank: 5, refund: 100, price: 800 }) === 'plain', 'une carte rare dont le rachat ne rembourse pas le pack reste banale');
  check(stakesOf({ rank: 1, refund: 800, price: 800 }) === 'win' && stakesOf({ rank: 3, refund: 900, price: 800 }) === 'big', 'le rachat qui atteint le prix est un gain, gros coup dès le palier ultra rare');
  check(stakesOf({ rank: 5, refund: Number.NaN, price: 800 }) === 'plain', 'un rachat illisible ne fait jamais fêter une carte');

  /* Rythme : la roulette ne change que de durée. */
  const plain = touchToReveal(timingFor('plain', 0));
  const big = touchToReveal(timingFor('big', 5));
  const chain = touchToReveal(timingFor('plain', 0, { chain: true }));
  check(plain >= 3000 && plain <= 4000, `une carte banale : ${(plain / 1000).toFixed(1)} s du toucher à la carte (7,5 s avant)`);
  check(big > plain && big <= 6600, `un gros coup garde du suspense : ${(big / 1000).toFixed(1)} s au plus`);
  check(chain < 2600, `une carte banale en chaîne : ${(chain / 1000).toFixed(1)} s`);
  check(timingFor('big', 5, { chain: true }).spin === timingFor('big', 5).spin, 'la chaîne ne raccourcit jamais un gros coup');
  check(chainApplies(CHAIN_MIN, true) && !chainApplies(CHAIN_MIN - 1, true) && !chainApplies(CHAIN_MIN, false), `la chaîne s'applique dès ${CHAIN_MIN} packs, si le joueur ne l'a pas coupée`);
  let monotone = spinEase(0, 2.6) === 0 && spinEase(1, 2.6) === 1;
  for (let k = 0, prev = 0; k <= 1; k += 0.01) {
    const v = spinEase(k, 2.6);
    monotone &&= v >= prev;
    prev = v;
  }
  check(monotone, 'la décélération va de 0 à 1 sans jamais reculer');
  const reel = reelPlan(false);
  check(reel.win > reel.start && reel.size > reel.win, 'la carte gagnée est après le départ, avec des cartes de chaque côté');

  /* Perspective : tout est calculé. */
  const win = perspectiveOf({ value: 5000, price: 800, buyback: 4500 });
  const near = perspectiveOf({ value: 850, price: 800, buyback: 765 });
  const under = perspectiveOf({ value: 502, price: 800, buyback: 452 });
  check(win.kind === 'win' && win.gain === 3700 && ratioLabel(win.ratio) === '×6,3', 'gain : écart de 37,00 € et multiple ×6,3 calculés');
  check(near.kind === 'near' && near.gain === -35, 'cote au-dessus du prix mais rachat en dessous : ni gain, ni fête');
  check(under.kind === 'under' && under.gain === -348, 'carte sous le prix : écart négatif exact');
  check(bestBefore([{ value: 100, at: 1 }, { value: 900, at: 5 }, { value: 300, at: 9 }], 6) === 900, 'meilleur tirage avant cet achat');
  check(isRecord({ value: 5000, previousBest: 900, wins: true }) && !isRecord({ value: 5000, previousBest: 0, wins: true }) && !isRecord({ value: 5000, previousBest: 900, wins: false }), "record : jamais sans historique, jamais pour une carte qui ne rembourse pas");

  /* Heure limite fixe : la minute est arrondie vers le bas, rien ne défile. */
  const now = new Date(2026, 10, 28, 14, 20, 15).getTime();
  check(clockTime(new Date(2026, 10, 28, 14, 32, 40).getTime(), now) === '14:32', "heure limite arrondie vers le bas : jamais plus tardive que la règle");
  check(clockTime(new Date(2026, 10, 29, 0, 4).getTime(), new Date(2026, 10, 28, 23, 55).getTime()) === 'demain 00:04', 'une échéance après minuit le dit');
  check(!deadlineInline(now, '').includes('role="timer"') && countdownInline(now, 'clock') === deadlineInline(now), 'l\'heure fixe n\'est pas un minuteur (le format « clock » y mène)');

  /* Lien « Vérifier ce tirage » : le reçu du tirage de la carte, pas celui d'un autre cycle de graines. */
  const hash = 'a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f9';
  check(proofHref({ nonce: 7, hash }) === '#/equite/tirage/7?h=a1b2c3d4e5f6', 'lien de vérification : numéro du tirage et début de l\'empreinte de la graine');
  check(proofHref({ nonce: 7 }) === '#/equite/tirage/7' && proofHref({ nonce: 7, hash: '"><x' }) === '#/equite/tirage/7', 'empreinte absente ou illisible : numéro seul, rien d\'injecté dans le lien');
  check(proofHref({ nonce: -1, hash }) === '#/equite' && proofHref({ nonce: '7', hash }) === '#/equite' && proofHref(undefined) === '#/equite', 'numéro illisible : page d\'équité');

  /* Bilan « depuis ton arrivée » : il compte toujours la commande affichée au-dessus. */
  check(bilanStart(5000, 4000) === 4000, 'début de session plus récent que la commande (rechargement) : le bilan part de la commande');
  check(bilanStart(3000, 4000) === 3000 && bilanStart(3000, 0) === 3000 && bilanStart(3000, Number.NaN) === 3000, 'session plus ancienne, ou heure de commande illisible : le début de session');

  /* Garantie de rachat : une heure fixe, jamais un compte à rebours, dans la FAQ comme à l'écran. */
  const resale = faq().find((item) => /revendre ma carte/.test(item.q));
  check(Boolean(resale) && !/compte à rebours/i.test(resale.a) && /heure limite/.test(resale.a), 'la FAQ parle d\'une heure limite, pas d\'un compte à rebours');

  /* Téléphone : les actions de la carte restent collées au bas de l'écran (sticky), cibles de 44 px dans la barre. */
  const css = fs.readFileSync(new URL('../css/opening-plus.css', import.meta.url), 'utf8');
  const view = fs.readFileSync(new URL('../js/views/opening.js', import.meta.url), 'utf8');
  const dock = css.match(/\.opening\[data-phase='revealed'\] \.opening__dock \{[^}]*\}/);
  check(Boolean(dock) && /position:\s*sticky/.test(dock[0]) && /bottom:\s*0/.test(dock[0]) && /\.opening \{[^}]*overflow:\s*clip/.test(css), 'téléphone : la zone d\'actions se colle au bas de l\'écran (overflow clip sur la scène)');
  check(view.includes('class="opening__dock"') && /\.opening__tool:not\(\.opening__tool--skip\) \{ width: 44px; min-width: 44px/.test(css), 'téléphone : la zone d\'actions existe dans la scène, boutons de la barre à 44 px');

  /* Réglages d'ouverture relus du stockage : un état illisible reprend le défaut. */
  const saved = globalThis.localStorage.getItem(STORAGE_KEY);
  try {
    const forged = JSON.parse(JSON.stringify(store.getState()));
    forged.settings.chain = 'oui';
    forged.settings.haptics = { a: 1 };
    globalThis.localStorage.setItem(STORAGE_KEY, JSON.stringify(forged));
    const reloaded = await import(`../js/store.js?reglages=${Date.now()}`);
    const s = reloaded.getState().settings;
    check(s.chain === true && s.haptics === true, 'réglages chaîne et vibrations illisibles : valeur par défaut');
    delete forged.settings.chain;
    delete forged.settings.haptics;
    globalThis.localStorage.setItem(STORAGE_KEY, JSON.stringify(forged));
    const older = (await import(`../js/store.js?ancien=${Date.now()}`)).getState().settings;
    check(older.chain === true && older.haptics === true && older.sound === forged.settings.sound, 'un état enregistré avant ces réglages les reçoit par défaut, le reste est conservé');
  } finally {
    if (saved == null) globalThis.localStorage.removeItem(STORAGE_KEY);
    else globalThis.localStorage.setItem(STORAGE_KEY, saved);
  }
}

// Lancé seul : mêmes contrôles, sortie propre.
if (import.meta.url === `file://${process.argv[1]}`) {
  let failures = 0;
  await run((ok, message) => {
    if (!ok) failures++;
    console.log(`${ok ? '  ok ' : 'ÉCHEC'}  ${message}`);
  });
  console.log(failures ? `\n${failures} contrôle(s) en échec` : '\nTout est bon.');
  process.exit(failures ? 1 : 0);
}
