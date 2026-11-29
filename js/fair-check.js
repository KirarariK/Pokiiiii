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
 * Un tirage de pack a-t-il sa preuve d'inclusion complète (chemin, cote et racine) ?
 * @param {object} o  résultat enregistré du tirage
 */
export const hasInclusionProof = (o) => Boolean(o) && typeof o.proof === 'string' && Number.isInteger(o.value) && typeof o.digest === 'string';

/**
 * Les contrôles d'un tirage dont la graine serveur est connue.
 *
 * Trois verdicts, jamais confondus : écart (`ok` faux), conforme, et « conforme, sans preuve d'inclusion » (`noProof` vrai).
 * Ce dernier ne concerne que les tirages de pack d'AVANT l'enregistrement des preuves (pas de marque `pv`) : le ticket
 * se recalcule, mais rien ne prouve que la carte figurait dans la table annoncée. Un tirage marqué `pv` dont la preuve
 * manque (ou a été retirée du journal) est, lui, un écart.
 * @param {object} roll  tirage du journal
 * @param {string} seed  graine serveur révélée
 * @returns {{ ok: boolean, noProof: boolean, checks: Check[] }}
 */
export function checkRoll(roll, seed) {
  const o = roll.outcome && typeof roll.outcome === 'object' ? roll.outcome : {};
  const game = typeof roll.game === 'string' ? roll.game : '';
  const checks = [];
  const add = (id, ok, title, detail) => checks.push({ id, ok, title, detail });

  const hash = sha256Hex(seed);
  add('seed', hash === roll.hash, "La graine révélée a bien l'empreinte annoncée avant le tirage", hash === roll.hash ? `SHA-256 de la graine = ${roll.hash}` : `SHA-256 de la graine = ${hash}, empreinte annoncée = ${roll.hash}`);

  const ticket = ticketFor(seed, roll.clientSeed, roll.nonce, game);
  add('ticket', ticket === roll.ticket, 'Le ticket se recalcule à partir des graines', ticket === roll.ticket ? `HMAC-SHA256(graine serveur, « ${roll.clientSeed}:${roll.nonce}:${game} ») donne le ticket ${roll.ticket}` : `le calcul donne ${ticket}, le journal porte ${roll.ticket}`);

  // Le résultat attendu dépend du jeu, pas de ce que le journal veut bien contenir : un résultat retiré est un écart.
  if (game.startsWith('pack:')) {
    if (!(Number.isInteger(o.from) && Number.isInteger(o.to))) {
      add('range', false, 'Le ticket tombe dans la plage de la carte reçue', 'la plage de la carte est absente ou illisible dans le journal');
    } else {
      const inside = roll.ticket >= o.from && roll.ticket < o.to;
      add('range', inside, 'Le ticket tombe dans la plage de la carte reçue', `plage enregistrée ${o.from} à ${o.to - 1}, ticket ${roll.ticket}`);
      if (hasInclusionProof(o)) {
        const res = merkleVerify({ id: o.cardId, value: o.value, from: o.from, to: o.to }, o.proof, o.digest);
        add('table', res.ok, 'La carte et sa plage font partie de la table annoncée', res.ok ? `la preuve d'inclusion redonne la racine ${o.digest}, et les plages couvrent tous les tickets, sans trou ni recouvrement` : res.reason);
      } else if (Number.isInteger(o.pv) || typeof o.proof === 'string') {
        add('table', false, "La preuve d'inclusion est absente ou incomplète", Number.isInteger(o.pv) ? "Ce tirage date du format qui exige une preuve d'inclusion (cote, chemin et racine de la table) : elle manque, ou a été retirée du journal." : 'Le chemin de preuve est enregistré sans la cote ou la racine qui permettent de le refaire.');
      } else {
        add('table', null, "Pas de preuve d'inclusion (ancien format)", "Ce tirage date d'avant l'enregistrement des preuves de table : on peut vérifier le ticket, mais pas que la carte figurait dans la table annoncée. Il est donc « conforme, sans preuve d'inclusion », pas « conforme ».");
      }
    }
  } else if (game === 'evolution') {
    const known = typeof o.win === 'boolean' && Number.isInteger(o.winBelow);
    add('threshold', known && o.win === roll.ticket < o.winBelow, 'Le résultat découle du ticket', known ? `réussite si le ticket est inférieur à ${o.winBelow} : ticket ${roll.ticket}, ${roll.ticket < o.winBelow ? 'réussite' : 'échec'}` : 'le résultat ou le seuil de la tentative est absent du journal');
  } else if (game === 'cashback') {
    const factor = wheelFactorOf(roll.ticket);
    add('wheel', factor === o.factor, 'Le multiplicateur découle du ticket', Number.isFinite(o.factor) ? `le barème de la roue donne ×${factor} pour le ticket ${roll.ticket}` : 'le multiplicateur est absent du journal');
  }
  const ok = checks.every((c) => c.ok !== false);
  return { ok, noProof: ok && checks.some((c) => c.id === 'table' && c.ok === null), checks };
}

/** Un tirage du journal tel qu'on l'exporte : sans les champs propres à l'affichage du site. */
const exportedRoll = ({ check, ...roll }) => roll;

/**
 * Journal exportable d'un état : les tirages, les graines serveur déjà révélées et le barème de la roue.
 * La graine en cours n'y figure pas : ses tirages se vérifieront après le prochain renouvellement.
 * `withheld` (champ additif, la version ne change pas) : nombre de tirages que l'appelant a laissés hors du fichier parce
 * que leur carte n'est pas encore retournée. Le fichier ne dit ni lesquels ni quelles cartes : seulement qu'il en manque,
 * pour que le vérificateur ne conclue pas « Tout est conforme. » sur un journal volontairement incomplet.
 * @param {{ rolls: object[], fair: { archive: Array<{ serverSeed: string, serverHash: string }> } }} state
 * @param {number} [now]
 * @param {number} [withheld]  tirages écartés de `state.rolls` (cartes à révéler)
 */
export function buildJournal(state, now = Date.now(), withheld = 0) {
  return {
    format: JOURNAL_FORMAT,
    version: JOURNAL_VERSION,
    exportedAt: new Date(now).toISOString(),
    ticketSpace: TICKETS,
    wheel: RULES.cashback.wheel,
    seeds: state.fair.archive.map((a) => ({ serverSeed: a.serverSeed, serverHash: a.serverHash })),
    rolls: state.rolls.map(exportedRoll),
    withheld: Number.isInteger(withheld) && withheld > 0 ? withheld : 0,
  };
}
