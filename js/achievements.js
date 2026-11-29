// Carnet de défis : suivi des jalons, évaluation des succès, annonce discrète d'un succès obtenu.
//
// Les défis eux-mêmes sont des données (js/data/achievements.js). Ici, le site note quelques
// gestes (un essai gratuit lancé, une page lue, un tirage vérifié) et déduit le reste de l'état du
// compte. Aucun défi ne passe par la dépense ; aucun n'a d'échéance ; rien n'est « raté ».
//
// Le suivi ne regarde que ce que le joueur fait sur le site, jamais ailleurs, et il reste dans son
// navigateur. Il ne lance aucune notification : un succès s'annonce par un message à l'écran, une fois.

import { ACHIEVEMENTS, achievementById } from './data/achievements.js';
import { PACKS } from './data/packs.js';
import { collectionStats } from './collection-stats.js';
import { OWNED, getState, isLoggedIn, noteSeen, retention, seenCount, subscribe, unlockAchievement } from './store.js';
import { toast } from './ui/modal.js';

/** Pages dont la simple lecture est un jalon (« page:<clé> »), d'après le début de l'adresse. */
const PAGES = { '/transparence': 'transparence', '/faq': 'faq', '/equite': 'equite', '/evolution': 'evolution', '/bilan': 'bilan' };

const AUTH_PAGES = new Set(['evolution', 'bilan']);

/** Ce que les défis peuvent lire : jalons notés, état du compte, collection. */
export function achievementContext() {
  const state = getState();
  let owned = null;
  return {
    seen: seenCount,
    packs: PACKS.map((p) => p.slug),
    get owned() {
      return (owned ??= collectionStats(state.cards, state.pending));
    },
    hasLimit: ['daily', 'weekly', 'monthly'].some((k) => state.limits[k] != null) || Boolean(state.limits.pending),
    revealedSeeds: state.fair.archive.length,
    // Seules comptent les cartes de la vitrine que le joueur possède encore.
    showcase: state.retention.showcase.filter((uid) => state.cards.some((c) => c.uid === uid && OWNED.includes(c.status))).length,
    freeGiveaway: () => Object.values(state.giveaways).some((g) => g.joined),
  };
}

/** Avancement d'un défi : { done, have, goal }. */
export function progressOf(achievement, ctx = achievementContext()) {
  const r = achievement.check(ctx);
  const unlocked = Boolean(retention().achievements[achievement.id]);
  return { have: r.have ?? (r.done ? 1 : 0), goal: r.goal ?? 1, done: unlocked || r.done, unlocked };
}

let running = false;

/**
 * Débloque les succès dont la condition est remplie. Annonce chaque nouveau succès par un message,
 * sauf s'il y en a beaucoup d'un coup (compte ancien) : un seul message les résume.
 * @returns {string[]} identifiants des succès nouvellement débloqués
 */
export function evaluateAchievements() {
  if (running || !isLoggedIn()) return [];
  running = true;
  const fresh = [];
  try {
    const ctx = achievementContext();
    for (const a of ACHIEVEMENTS) {
      if (retention().achievements[a.id]) continue;
      if (a.check(ctx).done && unlockAchievement(a.id)) fresh.push(a.id);
    }
  } finally {
    running = false;
  }
  if (fresh.length > 3) toast(`${fresh.length} succès débloqués : ils figurent dans ton carnet de défis.`, 'success', 5000);
  else
    for (const id of fresh) {
      const a = achievementById(id);
      toast(`Succès débloqué : ${a.name}${a.title ? ` · titre « ${a.title} »` : ''}`, 'success', 5000);
    }
  return fresh;
}

/** Page courante -> jalon de lecture. */
function onRoute() {
  const path = `/${location.hash.replace(/^#/, '').split('?')[0].split('/').filter(Boolean).join('/')}`;
  const page = PAGES[path];
  // Une page réservée aux comptes ne compte que si le joueur y est vraiment entré (sinon il est renvoyé à la connexion).
  if (page && (isLoggedIn() || !AUTH_PAGES.has(page)) && !seenCount(`page:${page}`)) noteSeen(`page:${page}`);
  evaluateAchievements();
}

/** Gestes notés par le site : essai gratuit lancé, fiche de carte ouverte, vérification d'un tirage. */
function onClick(e) {
  if (e.target.closest('[data-trial-spin]')) {
    noteSeen('trial');
    const slug = /^#\/packs\/([a-z]+)/.exec(location.hash)?.[1];
    if (slug && PACKS.some((p) => p.slug === slug)) noteSeen(`trial:${slug}`);
  } else if (e.target.closest('[data-card]') && location.hash.startsWith('#/cartes')) noteSeen('card-view');
}

function onSubmit(e) {
  const form = e.target.closest?.('[data-verify]');
  if (!form) return;
  const { server, client, nonce } = form.elements;
  // Seul un vrai calcul compte : tous les champs remplis.
  if (server?.value.trim() && client?.value.trim() && nonce?.value !== '') noteSeen('verify');
}

/** Lance le suivi. À appeler une fois, au démarrage. */
export function startAchievements() {
  document.addEventListener('click', onClick, true);
  document.addEventListener('submit', onSubmit, true);
  window.addEventListener('hashchange', onRoute);
  subscribe(() => evaluateAchievements());
  onRoute();
}
