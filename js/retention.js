// État « fidélité » du compte : succès débloqués, jalons notés par le site, titre affiché,
// vitrine de profil, visibilité dans les classements, et participation aux giveaways.
//
// Tout ce que ce module range dans le magasin (js/store.js) est additif, avec une valeur par
// défaut, et NETTOYÉ à la lecture : un état ancien, abîmé ou modifié à la main ne doit jamais
// atteindre l'affichage ni casser la page (même principe que cleanOwnedCards dans store.js).
// Rien ici ne touche à l'argent : pas de crédits, d'XP ni de cashback.

import { ACHIEVEMENTS } from './data/achievements.js';

const UID_RE = /^[A-Za-z0-9_-]{1,32}$/;
const SEEN_KEY_RE = /^[a-z0-9:_-]{1,40}$/;
const GIVEAWAY_ID_RE = /^([a-z]{1,20})-(\d{4})-(\d{2})$/;
const PERIOD_RE = /^(\d{4})-(0[1-9]|1[0-2])$/;

/** Cartes épinglées au plus sur la vitrine du profil. */
export const SHOWCASE_MAX = 6;
/** Jalons conservés au plus (bornes de taille d'un état modifié à la main). */
const SEEN_MAX = 80;
const GIVEAWAYS_MAX = 24;

const IDS = new Set(ACHIEVEMENTS.map((a) => a.id));

/** Valeur par défaut du bloc. */
export function freshRetention() {
  return {
    /** Succès débloqués : { [id]: horodatage }. */
    achievements: {},
    /** Jalons notés par le site (essais lancés, pages lues…) : { [clé]: nombre }. Descriptifs, jamais récompensés. */
    seen: {},
    /** Titre affiché sous le pseudo : l'identifiant d'un succès débloqué, ou null. */
    title: null,
    /** Apparaître dans les classements (faux par défaut : participation volontaire). */
    rankPublic: false,
    /** Cartes épinglées sur la vitrine du profil (uid, au plus SHOWCASE_MAX). */
    showcase: [],
  };
}

const isObject = (x) => x && typeof x === 'object' && !Array.isArray(x);

/**
 * Bloc relu : seules les formes attendues survivent.
 * @param {unknown} raw     bloc lu dans le stockage
 * @param {Array<{uid: string}>} cards  cartes déjà nettoyées : la vitrine ne garde que des cartes qui existent
 */
export function cleanRetention(raw, cards = []) {
  const out = freshRetention();
  if (!isObject(raw)) return out;
  if (isObject(raw.achievements)) {
    for (const [id, at] of Object.entries(raw.achievements)) {
      if (IDS.has(id) && Number.isFinite(at) && at > 0) out.achievements[id] = at;
    }
  }
  if (isObject(raw.seen)) {
    for (const [key, n] of Object.entries(raw.seen).slice(0, SEEN_MAX)) {
      if (SEEN_KEY_RE.test(key) && Number.isFinite(n) && n >= 0) out.seen[key] = Math.min(1_000_000, Math.floor(n));
    }
  }
  if (typeof raw.title === 'string' && out.achievements[raw.title]) out.title = raw.title;
  out.rankPublic = raw.rankPublic === true;
  if (Array.isArray(raw.showcase)) {
    const mine = new Set(cards.map((c) => c.uid));
    const kept = [];
    for (const uid of raw.showcase) {
      if (typeof uid === 'string' && UID_RE.test(uid) && mine.has(uid) && !kept.includes(uid)) kept.push(uid);
      if (kept.length >= SHOWCASE_MAX) break;
    }
    out.showcase = kept;
  }
  return out;
}

/**
 * Participations aux giveaways : { [identifiant mensuel]: { joined, packs } }.
 * Un état enregistré avant les identifiants mensuels (« brasier » avec une période et un nombre de
 * tickets) est converti une fois : ses tickets restent attachés à leur mois.
 */
export function cleanGiveaways(raw) {
  const out = {};
  if (!isObject(raw)) return out;
  for (const [key, g] of Object.entries(raw).slice(0, GIVEAWAYS_MAX * 2)) {
    if (!isObject(g)) continue;
    let id = key;
    if (!GIVEAWAY_ID_RE.test(key)) {
      // Ancien format : « brasier » + période « 2026-11 ».
      const period = PERIOD_RE.exec(String(g.period));
      if (!/^[a-z]{1,20}$/.test(key) || !period) continue;
      id = `${key}-${g.period}`;
    }
    const packsRaw = g.packs ?? g.tickets;
    const packs = Number.isFinite(packsRaw) && packsRaw > 0 ? Math.min(1_000_000, Math.floor(packsRaw)) : 0;
    const kept = { joined: g.joined === true, packs };
    // Deux formats pour le même mois : on garde le plus généreux pour le joueur.
    const known = out[id];
    out[id] = known ? { joined: known.joined || kept.joined, packs: Math.max(known.packs, kept.packs) } : kept;
  }
  return Object.fromEntries(Object.entries(out).slice(0, GIVEAWAYS_MAX));
}
