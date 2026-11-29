// Carnet de défis et de succès.
//
// Principes (ils sont vérifiés par scripts/smoke-retention.mjs) :
//   - aucun défi ne demande de dépenser, de miser une carte ni de jouer l'Évolution : il n'y a pas de
//     type « spend », « stake » ni « evolve » ; la majorité se fait sans rien acheter (kind
//     « explore », « learn », « care ») et les autres (« collect ») ne regardent que ce qu'on
//     possède déjà ;
//   - aucune échéance, aucune série à ne pas casser : un défi non fait n'est jamais « raté », il reste
//     faisable. Les « idées de la semaine » ne sont que trois suggestions qui changent chaque semaine ;
//   - la récompense est un titre ou une médaille, jamais des crédits, de l'XP ni du cashback.
//
// Chaque défi se lit sur un `ctx` (voir js/achievements.js) : jalons notés par le site (`seen`),
// état du compte et collection. Ce fichier ne contient que des données et des fonctions pures.

import { seeded } from '../rng.js';

/** Types de défis admis. Aucun ne passe par la dépense. */
export const KINDS = {
  explore: { label: 'Explorer', icon: 'target' },
  learn: { label: 'Comprendre', icon: 'scan-face' },
  care: { label: 'Prendre soin', icon: 'shield' },
  collect: { label: 'Collection', icon: 'archive' },
};

/**
 * @typedef {Object} Achievement
 * @property {string} id
 * @property {'explore'|'learn'|'care'|'collect'} kind
 * @property {string} name        nom du défi
 * @property {string} text        ce qu'il faut faire, en une phrase
 * @property {string} icon
 * @property {string|null} title  titre cosmétique obtenu (affiché sous le pseudo), ou null
 * @property {boolean} needsCards vrai si le défi dépend de cartes déjà possédées (jamais d'un achat précis)
 * @property {(ctx: any) => { done: boolean, have?: number, goal?: number }} check
 */

const seen = (key, goal = 1) => (ctx) => {
  const have = ctx.seen(key);
  return { done: have >= goal, have: Math.min(have, goal), goal };
};

/** @type {Achievement[]} */
export const ACHIEVEMENTS = [
  { id: 'essai', kind: 'explore', icon: 'sparkles', name: 'Premier essai', text: 'Lance un essai gratuit sur la page d’un pack : mêmes probabilités qu’un vrai tirage, sans solde.', title: 'Curieux', needsCards: false, check: seen('trial') },
  { id: 'essai-trois', kind: 'explore', icon: 'sparkles', name: 'Trois essais', text: 'Fais trois essais gratuits pour voir à quoi ressemble un pack sur la durée.', title: 'Observateur', needsCards: false, check: seen('trial', 3) },
  {
    id: 'essai-gamme',
    kind: 'explore',
    icon: 'package',
    name: 'Toute la gamme, à l’essai',
    text: 'Essaie chaque pack une fois, en mode essai : un tour complet de la gamme, sans solde.',
    title: 'Éclaireur',
    needsCards: false,
    check: (ctx) => {
      const have = ctx.packs.filter((slug) => ctx.seen(`trial:${slug}`) > 0).length;
      return { done: have >= ctx.packs.length, have, goal: ctx.packs.length };
    },
  },
  { id: 'cherche-carte', kind: 'explore', icon: 'library', name: 'Chercher une carte', text: 'Ouvre la fiche d’une carte et lis d’où elle sort, avec quelle probabilité.', title: null, needsCards: false, check: seen('card-view') },
  { id: 'evolution-vue', kind: 'explore', icon: 'chevrons-up', name: 'Regarder l’Évolution', text: 'Ouvre la page Évolution et lis ses règles. Aucune carte n’est à miser pour ce défi.', title: null, needsCards: false, check: seen('page:evolution') },
  { id: 'giveaway-gratuit', kind: 'explore', icon: 'gift', name: 'Participer sans acheter', text: 'Prends le ticket gratuit d’un giveaway : il pèse autant qu’un ticket de pack.', title: null, needsCards: false, check: (ctx) => ({ done: ctx.freeGiveaway(), have: ctx.freeGiveaway() ? 1 : 0, goal: 1 }) },

  { id: 'transparence', kind: 'learn', icon: 'scale', name: 'Lire la transparence', text: 'Parcours la page Transparence : ce que vaut un pack en moyenne, et ce que la démo ne fait pas.', title: 'Lecteur', needsCards: false, check: seen('page:transparence') },
  { id: 'faq', kind: 'learn', icon: 'circle-help', name: 'Passer par la FAQ', text: 'Ouvre la FAQ.', title: null, needsCards: false, check: seen('page:faq') },
  { id: 'equite', kind: 'learn', icon: 'shield-check', name: 'Visiter l’équité', text: 'Ouvre la page Équité prouvable et lis le principe.', title: null, needsCards: false, check: seen('page:equite') },
  { id: 'verifier', kind: 'learn', icon: 'scan-face', name: 'Vérifier un tirage', text: 'Recalcule un ticket avec le vérificateur de la page Équité.', title: 'Vérificateur', needsCards: false, check: seen('verify') },
  { id: 'graine', kind: 'learn', icon: 'key-round', name: 'Révéler une graine', text: 'Renouvelle tes graines : l’ancienne graine serveur est alors révélée et tes tirages deviennent vérifiables.', title: null, needsCards: false, check: (ctx) => ({ done: ctx.revealedSeeds > 0, have: Math.min(1, ctx.revealedSeeds), goal: 1 }) },
  { id: 'giveaway-verifie', kind: 'learn', icon: 'fingerprint', name: 'Vérifier un tirage de giveaway', text: 'Recalcule le tirage d’un giveaway terminé, dans ton navigateur.', title: 'Notaire', needsCards: false, check: seen('giveaway-verify') },

  { id: 'limite', kind: 'care', icon: 'shield', name: 'Garde-fou posé', text: 'Fixe une limite de dépenses (par jour, sur 7 jours ou sur 30 jours) dans les paramètres.', title: 'Prévoyant', needsCards: false, check: (ctx) => ({ done: ctx.hasLimit, have: ctx.hasLimit ? 1 : 0, goal: 1 }) },
  { id: 'bilan', kind: 'care', icon: 'calendar-check', name: 'Faire le point', text: 'Ouvre ton bilan : ce que tu as dépensé, reçu, et ce que la théorie attendait.', title: 'Lucide', needsCards: false, check: seen('page:bilan') },
  { id: 'export', kind: 'care', icon: 'download', name: 'Mes données chez moi', text: 'Exporte tes mouvements et tes tirages en fichier CSV depuis le bilan.', title: null, needsCards: false, check: seen('export') },
  { id: 'visibilite', kind: 'care', icon: 'eye', name: 'Choisir sa visibilité', text: 'Décide si tu apparais ou non dans les classements : les deux choix valent le défi.', title: null, needsCards: false, check: seen('rank-choice') },

  { id: 'especes-10', kind: 'collect', icon: 'library', name: 'Dix espèces', text: 'Possède des cartes de dix espèces différentes (la cote des cartes ne compte pas).', title: 'Collectionneur', needsCards: true, check: (ctx) => ({ done: ctx.owned.species >= 10, have: Math.min(10, ctx.owned.species), goal: 10 }) },
  { id: 'types-5', kind: 'collect', icon: 'flame', name: 'Cinq types', text: 'Possède des cartes de cinq types différents.', title: null, needsCards: true, check: (ctx) => ({ done: ctx.owned.types >= 5, have: Math.min(5, ctx.owned.types), goal: 5 }) },
  { id: 'album-quart', kind: 'collect', icon: 'archive', name: 'Un album à 25 %', text: 'Atteins 25 % d’un album : les cartes que tu possèdes parmi celles qui peuvent encore sortir de son extension (au moins 8 cartes possibles).', title: null, needsCards: true, check: (ctx) => ({ done: ctx.owned.bestAlbum >= 0.25, have: Math.round(Math.min(0.25, ctx.owned.bestAlbum) * 100), goal: 25 }) },
  { id: 'album-complet', kind: 'collect', icon: 'trophy', name: 'Un album complet', text: 'Complète un album : toutes les cartes de son extension qui peuvent sortir (au moins 8 cartes possibles).', title: 'Archiviste', needsCards: true, check: (ctx) => ({ done: ctx.owned.completed >= 1, have: Math.min(1, ctx.owned.completed), goal: 1 }) },
  { id: 'vitrine', kind: 'collect', icon: 'star', name: 'Une vitrine', text: 'Épingle trois cartes sur ta vitrine de profil.', title: null, needsCards: true, check: (ctx) => ({ done: ctx.showcase >= 3, have: Math.min(3, ctx.showcase), goal: 3 }) },
];

const BY_ID = new Map(ACHIEVEMENTS.map((a) => [a.id, a]));

export const achievementById = (id) => BY_ID.get(id) || null;

/** Titres qu'un joueur peut afficher sous son pseudo, d'après ses succès débloqués. */
export const titlesOf = (unlocked) => ACHIEVEMENTS.filter((a) => a.title && unlocked[a.id]).map((a) => ({ id: a.id, title: a.title }));

/* ------------------------------------------------------------ idées de la semaine */

/** Semaine ISO d'une date (heure locale), « 2026-W48 » : le jeudi de la semaine donne l'année. */
export function isoWeek(now = Date.now()) {
  const d = new Date(now);
  const day = (d.getDay() + 6) % 7; // lundi = 0
  const thursday = new Date(d.getFullYear(), d.getMonth(), d.getDate() - day + 3);
  const firstThursday = new Date(thursday.getFullYear(), 0, 4);
  const week = 1 + Math.round(((thursday - firstThursday) / 86_400_000 - 3 + ((firstThursday.getDay() + 6) % 7)) / 7);
  return `${thursday.getFullYear()}-W${String(week).padStart(2, '0')}`;
}

/**
 * Trois idées pour la semaine, tirées de la réserve selon le numéro de semaine : les mêmes toute la
 * semaine, d'autres la suivante. Ce n'est qu'une suggestion : rien n'expire, un défi non fait reste
 * faisable ensuite. Les défis qui demandent des cartes ne sont jamais proposés.
 * @returns {Achievement[]}
 */
export function weeklyIdeas(now = Date.now()) {
  const next = seeded(`ideas:${isoWeek(now)}`);
  const pool = ACHIEVEMENTS.filter((a) => !a.needsCards);
  const order = pool.map((a) => [next(), a]).sort((x, y) => x[0] - y[0]);
  return order.slice(0, 3).map((x) => x[1]);
}
