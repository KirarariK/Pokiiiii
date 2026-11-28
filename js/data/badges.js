// Progression : l'expérience (XP) débloque des badges, un par type.
// L'XP est indexée sur la marge théorique du site (RULES.xpPerEuroOfMargin) :
// un euro misé sur un pack à 20-25 % de marge rapporte 2 à 2,5 XP.
// Chaque badge fixe la part de cette marge qui revient au joueur en cashback.

import { RULES } from '../config.js';

export const BADGES = [
  { id: 'bourgeon', name: 'Badge Bourgeon', theme: 'plante', icon: 'leaf', xp: 0, cashback: 0.04 },
  { id: 'onde', name: 'Badge Onde', theme: 'eau', icon: 'droplet', xp: 50, cashback: 0.05 },
  { id: 'braise', name: 'Badge Braise', theme: 'feu', icon: 'flame', xp: 150, cashback: 0.06 },
  { id: 'foudre', name: 'Badge Foudre', theme: 'electrik', icon: 'zap', xp: 400, cashback: 0.07 },
  { id: 'givre', name: 'Badge Givre', theme: 'glace', icon: 'snowflake', xp: 1000, cashback: 0.08 },
  { id: 'eclat', name: 'Badge Éclat', theme: 'fee', icon: 'sparkles', xp: 2500, cashback: 0.09 },
  { id: 'esprit', name: 'Badge Esprit', theme: 'psy', icon: 'eye', xp: 6000, cashback: 0.1 },
  { id: 'ombre', name: 'Badge Ombre', theme: 'tenebres', icon: 'moon', xp: 15000, cashback: 0.11 },
  { id: 'ecaille', name: 'Badge Écaille', theme: 'dragon', icon: 'crown', xp: 40000, cashback: 0.12 },
];

/** Badge atteint, badge suivant et avancement (0 à 1) vers celui-ci. */
export function progress(xp) {
  let index = 0;
  BADGES.forEach((b, i) => {
    if (xp >= b.xp) index = i;
  });
  const current = BADGES[index];
  const next = BADGES[index + 1] || null;
  const ratio = next ? (xp - current.xp) / (next.xp - current.xp) : 1;
  return { current, next, index, ratio: Math.min(1, Math.max(0, ratio)) };
}

/* ---- Ce que ces taux valent vraiment (jamais écrit en dur : calculé sur les marges des packs en vente) ---- */

/** Fourchette { low, high } d'un calcul fait avec la plus petite puis la plus grande marge des packs (0 à 1). */
const span = (edges, f) => {
  const values = edges.map(f);
  return { low: Math.min(...values), high: Math.max(...values) };
};

/**
 * Cashback rendu pour 1 € dépensé en packs, à un badge donné : part de la marge reversée × marge du pack.
 * @param {{ cashback: number }} badge
 * @param {number[]} edges  marges (0 à 1) des packs en vente
 */
export const cashbackPerEuro = (badge, edges) => span(edges, (edge) => edge * badge.cashback);

/** XP gagnée pour 1 € dépensé en packs : l'XP suit la marge du site, pas le prix. */
export const xpPerEuro = (edges) => span(edges, (edge) => edge * RULES.xpPerEuroOfMargin);

/** Dépense en packs, en euros, qu'il faut pour gagner `xp` points d'XP : { low, high } selon le pack ouvert. */
export function spendForXp(xp, edges) {
  const rate = xpPerEuro(edges);
  return { low: xp / rate.high, high: xp / rate.low };
}
