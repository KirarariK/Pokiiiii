// Contrôle d'un tirage du journal et export du journal.
//
// `checkRoll` refait, pour un tirage dont la graine serveur a été révélée, tous les calculs de la spécification
// (docs/EQUITE_SPEC.md) et dit, contrôle par contrôle, ce qui est conforme. La page « Équité », le reçu d'un tirage
// et scripts/smoke.mjs s'en servent. `buildJournal` écrit le journal au format lu par assets/verify.mjs, qui refait
// les mêmes contrôles SANS aucun code du site : c'est ce second calcul, indépendant, qui est la vraie preuve.

import { RULES } from './config.js';
import { TICKETS, merkleVerify, sha256Hex, ticketFor } from './fair.js';

/** Format du fichier exporté (assets/verify.mjs refuse un autre nom). */
export const JOURNAL_FORMAT = 'coffreo-journal';
export const JOURNAL_VERSION = 1;

/** Multiplicateur de la roue du cashback pour un ticket, d'après un barème [[multiplicateur, tickets], …]. */
export function wheelFactorOf(ticket, wheel = RULES.cashback.wheel) {
  let cursor = 0;
  let factor = wheel[wheel.length - 1][0];
  for (const [mult, tickets] of wheel) {
    cursor += tickets;
    if (ticket < cursor) {
      factor = mult;
      break;
    }
  }
  return factor;
}

/**
 * @typedef {Object} Check
 * @property {string} id
 * @property {boolean|null} ok     null : information, ni conforme ni en écart
 * @property {string} title        ce qui est contrôlé, en une phrase
 * @property {string} detail       ce qui a été trouvé
 */

/**
 * Les contrôles d'un tirage dont la graine serveur est connue.
 * @param {object} roll  tirage du journal
 * @param {string} seed  graine serveur révélée
 * @returns {{ ok: boolean, checks: Check[] }}
 */
export function checkRoll(roll, seed) {
  const o = roll.outcome || {};
  const checks = [];
  const add = (id, ok, title, detail) => checks.push({ id, ok, title, detail });

  const hash = sha256Hex(seed);
  add('seed', hash === roll.hash, "La graine révélée a bien l'empreinte annoncée avant le tirage", hash === roll.hash ? `SHA-256 de la graine = ${roll.hash}` : `SHA-256 de la graine = ${hash}, empreinte annoncée = ${roll.hash}`);

  const ticket = ticketFor(seed, roll.clientSeed, roll.nonce, roll.game);
  add('ticket', ticket === roll.ticket, 'Le ticket se recalcule à partir des graines', ticket === roll.ticket ? `HMAC-SHA256(graine serveur, « ${roll.clientSeed}:${roll.nonce}:${roll.game} ») donne le ticket ${roll.ticket}` : `le calcul donne ${ticket}, le journal porte ${roll.ticket}`);

  if ('from' in o) {
    const inside = roll.ticket >= o.from && roll.ticket < o.to;
    add('range', inside, 'Le ticket tombe dans la plage de la carte reçue', `plage enregistrée ${o.from} à ${o.to - 1}, ticket ${roll.ticket}`);
    if (typeof o.proof === 'string' && Number.isInteger(o.value) && o.digest) {
      const res = merkleVerify({ id: o.cardId, value: o.value, from: o.from, to: o.to }, o.proof, o.digest);
      add('table', res.ok, 'La carte et sa plage font partie de la table annoncée', res.ok ? `la preuve d'inclusion redonne la racine ${o.digest}, et les plages couvrent tous les tickets, sans trou ni recouvrement` : res.reason);
    } else {
      add('table', null, "Pas de preuve d'inclusion pour ce tirage", "Il date d'avant l'enregistrement des preuves de table : on peut vérifier le ticket, pas que la carte figurait dans la table annoncée.");
    }
  } else if ('win' in o) {
    add('threshold', o.win === roll.ticket < o.winBelow, 'Le résultat découle du ticket', `réussite si le ticket est inférieur à ${o.winBelow} : ticket ${roll.ticket}, ${roll.ticket < o.winBelow ? 'réussite' : 'échec'}`);
  } else if ('factor' in o) {
    const factor = wheelFactorOf(roll.ticket);
    add('wheel', factor === o.factor, 'Le multiplicateur découle du ticket', `le barème de la roue donne ×${factor} pour le ticket ${roll.ticket}`);
  }
  return { ok: checks.every((c) => c.ok !== false), checks };
}

/** Un tirage du journal tel qu'on l'exporte : sans les champs propres à l'affichage du site. */
const exportedRoll = ({ check, ...roll }) => roll;

/**
 * Journal exportable d'un état : les tirages, les graines serveur déjà révélées et le barème de la roue.
 * La graine en cours n'y figure pas : ses tirages se vérifieront après le prochain renouvellement.
 * @param {{ rolls: object[], fair: { archive: Array<{ serverSeed: string, serverHash: string }> } }} state
 */
export function buildJournal(state, now = Date.now()) {
  return {
    format: JOURNAL_FORMAT,
    version: JOURNAL_VERSION,
    exportedAt: new Date(now).toISOString(),
    ticketSpace: TICKETS,
    wheel: RULES.cashback.wheel,
    seeds: state.fair.archive.map((a) => ({ serverSeed: a.serverSeed, serverHash: a.serverHash })),
    rolls: state.rolls.map(exportedRoll),
  };
}
