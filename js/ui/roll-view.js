// Affichage d'un tirage du journal : résultat en clair, état de vérification, texte du reçu.
// Partagé par la page « Équité » (journal) et par le reçu d'un tirage.

import { cardById } from '../catalog.js';
import { checkRoll } from '../fair-check.js';
import { dateTimeFr, esc, eur, num } from '../format.js';
import { icon } from '../icons.js';
import { getState, revealedSeed } from '../store.js';

/** Tirage « n° 12 · Pack Rosée ». */
export const rollTitle = (roll) => `n° ${num(roll.nonce)} · ${roll.label || roll.game}`;

/**
 * Vrai si ce tirage a donné une carte que le joueur n'a pas encore retournée : le journal et le reçu ne la dévoilent
 * pas avant la révélation (la collection, l'accueil et le bilan non plus).
 */
export function isRollHidden(roll) {
  const { cards, pending } = getState();
  if (!pending.length || !roll?.outcome?.cardId) return false;
  return cards.some((c) => pending.includes(c.uid) && c.roll?.hash === roll.hash && c.roll?.nonce === roll.nonce);
}

/** Résultat d'un tirage, en clair (HTML échappé). */
export function outcomeText(roll) {
  const o = roll.outcome || {};
  if (isRollHidden(roll)) return '<span class="muted">Visible à la révélation</span>';
  if (o.cardId) return esc(cardById(o.cardId)?.name || o.cardId);
  if ('win' in o) return `${o.win ? 'Réussite' : 'Échec'} <span class="muted small">(seuil ${num(o.winBelow)})</span>`;
  if ('amount' in o) return `+${eur(o.amount)} <span class="muted small">(×${Number(o.factor).toLocaleString('fr-FR')})</span>`;
  return '';
}

/** Probabilité d'une carte tirée, d'après la plage enregistrée (null si elle ne l'est pas). */
export const rollOdds = (roll) => {
  const o = roll.outcome || {};
  return 'from' in o && o.to > o.from ? (o.to - o.from) / 1_000_000 : null;
};

/**
 * État de vérification d'un tirage : « pending » tant que sa graine serveur n'est pas révélée, sinon « ok » ou
 * « bad » d'après tous les contrôles refaits à l'instant.
 * @returns {{ state: 'pending'|'ok'|'bad', seed: string|null, report: ReturnType<typeof checkRoll>|null }}
 */
export function rollState(roll) {
  const seed = revealedSeed(roll.hash);
  if (!seed) return { state: 'pending', seed: null, report: null };
  const report = checkRoll(roll, seed);
  return { state: report.ok ? 'ok' : 'bad', seed, report };
}

/** Pastille d'état : « Conforme », « Écart » ou « Graine en cours ». */
export function stateBadge(state) {
  if (state === 'ok') return `<span class="pos nowrap">${icon('circle-check', { size: 15 })} Conforme</span>`;
  if (state === 'bad') return `<span class="neg nowrap">${icon('circle-alert', { size: 15 })} Écart</span>`;
  return `<span class="muted nowrap">${icon('lock', { size: 14 })} Graine en cours</span>`;
}

/**
 * Reçu d'un tirage en texte brut, à coller dans un message ou un forum. La graine serveur n'y figure que si elle est
 * révélée : sinon l'empreinte seule, comme sur le site.
 */
export function receiptText(roll, seed) {
  const o = roll.outcome || {};
  const lines = [`Reçu de tirage Coffreo (démonstration, crédits fictifs)`, `Tirage : ${rollTitle(roll)}`, `Date : ${dateTimeFr(roll.at)}`, `Jeu : ${roll.game}`];
  const hidden = isRollHidden(roll);
  if (o.cardId) lines.push(hidden ? 'Carte : visible à la révélation' : `Carte : ${cardById(o.cardId)?.name || o.cardId} (${o.cardId})`);
  lines.push(`Ticket : ${roll.ticket} sur 1 000 000`);
  if ('from' in o && !hidden) lines.push(`Plage de la carte : ${o.from} à ${o.to - 1}`);
  if (o.digest) lines.push(`Racine de la table : ${o.digest}`);
  lines.push(`Empreinte de la graine serveur : ${roll.hash}`, `Graine client : ${roll.clientSeed}`, `Numéro : ${roll.nonce}`);
  lines.push(seed ? `Graine serveur (révélée) : ${seed}` : 'Graine serveur : pas encore révélée');
  lines.push('Vérification : page « Équité » du site, ou « node verify.mjs journal.json » (spécification exacte : page « Équité », section « Spécification exacte »)');
  return lines.join('\n');
}
