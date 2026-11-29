// Petits blocs partagés par les pages de la collection : heure fixe, écart de cote, explication du prix.

import { RULES } from '../config.js';
import { eur } from '../format.js';
import { icon } from '../icons.js';

const HOUR = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit' });

/** Heure locale d'un horodatage : « 17:56 ». Une heure fixe, pas un compte à rebours : rien ne presse. */
export const hourFr = (ts) => HOUR.format(new Date(ts));

/** Part de la cote affichée en pourcentage entier : « 85 % ». */
export const ratePct = (rate) => `${Math.round(rate * 100)} %`;

/** L'écart de cote est-il assez grand pour être affiché ? (au moins 1 %) */
export const moved = (change) => Math.round(Math.abs(change) * 100) >= 1;

/** Écart signé : « −52 % », « +8 % » (espace insécable : le signe % ne reste jamais seul en début de ligne). */
export const changeFr = (change) => `${change < 0 ? '−' : '+'}${Math.round(Math.abs(change) * 100)}\u00a0%`;

/** Pastille « cote à la baisse » : sobre, ni rouge ni alerte. Vide quand la cote n'a pas baissé. */
export function dropBadge(info) {
  if (!moved(info.change) || info.change > 0) return '';
  return `<span class="delta delta--down" title="Cote du jour ${eur(info.current)}, cote au tirage ${eur(info.drawn)}">${icon('arrow-down-left', { size: 13 })}Cote à la baisse ${changeFr(info.change)}</span>`;
}

/**
 * Phrase qui dit sur quelle cote le rachat est calculé et pourquoi : la même règle que le rachat lui-même
 * (heldValue : cote du tirage pendant la garantie, la plus basse des deux ensuite).
 */
export function basisSentence(info) {
  const later = ratePct(RULES.buybackLaterRate);
  if (info.locked) return `Garantie de prix jusqu'à ${hourFr(info.lockUntil)} : le rachat se calcule sur la cote du tirage, à ${ratePct(info.rate)}. Ensuite, ${later} de la plus basse des deux cotes (tirage ou jour).`;
  if (info.base === 'jour') return `Garantie passée : le rachat se calcule sur la plus basse des deux cotes, ici la cote du jour, à ${later}.`;
  if (info.current != null && info.current > info.drawn) return `Garantie passée : le rachat se calcule sur la plus basse des deux cotes, ici celle du tirage (une hausse de la cote du jour ne la relève pas), à ${later}.`;
  return `Garantie passée : le rachat vaut ${later} de la cote.`;
}

/** Les lignes « cote au tirage / cote du jour / rachat » d'une carte au coffre, avec le calcul exact du rachat. */
export function priceLines(info) {
  const row = (label, value) => `<div><dt>${label}</dt><dd>${value}</dd></div>`;
  const lines = [row('Cote au tirage', eur(info.drawn))];
  if (info.current != null) lines.push(row('Cote du jour', `${eur(info.current)}${moved(info.change) ? ` <span class="delta ${info.change < 0 ? 'delta--down' : 'delta--up'}">${changeFr(info.change)}</span>` : ''}`));
  lines.push(row('Rachat', `<strong>${eur(info.buyback)}</strong><small class="calc">${ratePct(info.rate)} de ${eur(info.held)}</small>`));
  return lines.join('');
}
