// Logique pure de l'ouverture (aucun accès au DOM, aucune animation) : rythme de la
// roulette, mise en perspective chiffrée d'une carte, choix de la mise en scène.
//
// Tout ce qui est affiché ici est CALCULÉ à partir de la cote, du prix du pack et du
// rachat réels : aucun chiffre n'est écrit en dur, aucune probabilité n'est touchée.
// La roulette ne décide de rien (le tirage est fait à l'achat) : on règle seulement
// le temps qu'on passe sur chaque carte, plus court quand elle ne rembourse pas son pack,
// plus long quand le gain est réel.

import { receiptPath } from '../fair.js';

/** À partir de ce nombre de cartes, l'ouverture en chaîne est proposée (et active d'office). */
export const CHAIN_MIN = 5;

/** L'ouverture en chaîne s'applique-t-elle ? Le réglage du joueur ET une commande assez grande. */
export const chainApplies = (total, setting) => Boolean(setting) && total >= CHAIN_MIN;

/* ----------------------------------------------------------------- mise en scène */

/**
 * Importance d'une carte pour la mise en scène :
 *  - `plain` : son rachat immédiat ne rend pas le prix du pack (la grande majorité des tirages) ;
 *  - `win`   : le rachat rend au moins le prix du pack ;
 *  - `big`   : idem, et c'est une carte d'un palier élevé (ultra rare ou plus).
 * Seules `win` et `big` sont fêtées, et seules elles arrêtent une ouverture en chaîne.
 * @param {{ rank: number, refund: number, price: number }} p  rang de rareté, rachat immédiat et prix du pack (centimes)
 * @returns {'plain'|'win'|'big'}
 */
export function stakesOf({ rank, refund, price }) {
  if (!(refund >= price)) return 'plain';
  return rank >= 3 ? 'big' : 'win';
}

/**
 * Durées de chaque temps d'une ouverture (ms) :
 * `rip` déchirure, `burst` éclat de lumière, `spin` tour de roulette, `land` arrêt avant la
 * révélation, `fly` vol de la carte vers sa place ; `exp` raideur de la décélération.
 * Du toucher à la carte révélée : ≈ 3,7 s pour une carte banale, jamais plus de ≈ 6,5 s pour un gros coup
 * (contre 7,5 s pour toutes les cartes avant).
 */
const TIMING = {
  plain: { rip: 480, burst: 260, spin: 2600, land: 320, fly: 420, exp: 2.6 },
  win: { rip: 520, burst: 300, spin: 3400, land: 620, fly: 560, exp: 2.6 },
  big: { rip: 600, burst: 380, spin: 4300, land: 1000, fly: 640, exp: 2.5 },
  /** Carte banale d'une ouverture en chaîne : roulette courte, aucune pause. */
  chain: { rip: 380, burst: 170, spin: 1500, land: 330, fly: 380, exp: 2.2 },
};

/**
 * Rythme d'une carte.
 * @param {'plain'|'win'|'big'} tier
 * @param {number} rank  rang de rareté (0 à 5)
 * @param {{ chain?: boolean }} [opts]  chain : carte banale d'une ouverture en chaîne
 */
export function timingFor(tier, rank, { chain = false } = {}) {
  if (chain && tier === 'plain') return TIMING.chain;
  // Un palier légendaire ou mythique garde un peu plus de suspense avant la carte.
  if (tier === 'big' && rank >= 4) return { ...TIMING.big, land: 1250 };
  return TIMING[tier];
}

/** Durée du toucher à la carte révélée (ms), sans compter les images à charger. */
export const touchToReveal = (t) => t.rip + t.burst + t.spin + t.land;

/**
 * Bande de la roulette : nombre de cartes, place de la carte gagnée et place du départ.
 * La bande courte (chaîne) parcourt 22 cartes au lieu de 36 : moins d'images à charger.
 */
export const reelPlan = (compact) => (compact ? { size: 32, win: 26, start: 4 } : { size: 44, win: 38, start: 2 });

/**
 * Décélération de la roulette (k de 0 à 1 -> avancement de 0 à 1). Une puissance modérée :
 * les deux ou trois dernières cartes passent une à une sous le repère, sans ramper pendant
 * une seconde sur les derniers pixels comme avec une puissance 4.
 */
export const spinEase = (k, exp) => 1 - Math.pow(1 - Math.min(1, Math.max(0, k)), exp);

/* ----------------------------------------------------------------- perspective */

/** « ×3,4 » (une décimale sous 10, aucune au-delà). */
export function ratioLabel(ratio) {
  if (!Number.isFinite(ratio)) return '×0';
  if (ratio >= 10) return `×${Math.round(ratio).toLocaleString('fr-FR')}`;
  return `×${(Math.round(ratio * 10) / 10).toLocaleString('fr-FR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}`;
}

/**
 * Situation d'une carte face au prix payé pour son pack.
 *  - `win`   : le rachat immédiat rend au moins le prix payé ;
 *  - `near`  : la cote dépasse le prix, mais le rachat (cote × taux) rend moins que lui ;
 *  - `under` : la cote est sous le prix.
 * `gain` est l'écart du rachat immédiat au prix payé (centimes, négatif = perte).
 * @param {{ value: number, price: number, buyback: number }} p
 */
export function perspectiveOf({ value, price, buyback }) {
  const kind = buyback >= price ? 'win' : value >= price ? 'near' : 'under';
  return { kind, ratio: price > 0 ? value / price : 0, gain: buyback - price, value, price, buyback };
}

/**
 * Meilleure cote parmi les cartes obtenues AVANT un instant donné (tous statuts : une carte
 * revendue compte, on parle de ce qu'on a tiré). 0 s'il n'y en a pas.
 * @param {{ value: number, at: number }[]} cards
 * @param {number} before  horodatage de l'achat en cours
 */
export function bestBefore(cards, before) {
  let best = 0;
  for (const c of cards) if (c.at < before && c.value > best) best = c.value;
  return best;
}

/**
 * Nouveau record personnel ? Il faut un record à battre (la toute première carte d'un compte
 * n'en est pas un), une carte qui rembourse son pack (jamais pour une carte sous le prix),
 * et une cote strictement supérieure.
 * @param {{ value: number, previousBest: number, wins: boolean }} p
 */
export const isRecord = ({ value, previousBest, wins }) => wins && previousBest > 0 && value > previousBest;

/* ----------------------------------------------------------------- bilan */

/**
 * Début du bilan « depuis ton arrivée » d'un récapitulatif : celui de la session, ramené à l'heure de la commande
 * quand celle-ci est plus ancienne. Le bilan compte ainsi toujours la commande affichée juste au-dessus, même après
 * un rechargement (début de session plus récent que l'achat). Une heure de commande illisible (0) est ignorée.
 * @param {number} sessionStart  début de la session (ms)
 * @param {number} orderAt       heure de la commande (ms)
 */
export const bilanStart = (sessionStart, orderAt) => (Number.isFinite(orderAt) && orderAt > 0 && orderAt < sessionStart ? orderAt : sessionStart);

/* ----------------------------------------------------------------- preuve */

/**
 * Lien « Vérifier ce tirage » d'une carte : le reçu de SON tirage (`?h=` désigne la graine serveur par le début de son
 * empreinte : après un renouvellement des graines, un même numéro existe dans plusieurs cycles). Sans numéro lisible,
 * la page d'équité ; sans empreinte lisible, le numéro seul (le reçu le plus récent de ce numéro).
 * @param {{ nonce?: unknown, hash?: unknown } | undefined | null} roll  tirage enregistré avec la carte
 */
export function proofHref(roll) {
  const nonce = roll?.nonce;
  if (!Number.isInteger(nonce) || nonce < 0) return '#/equite';
  if (typeof roll.hash === 'string' && /^[0-9a-f]{12,}$/i.test(roll.hash)) return `#${receiptPath({ nonce, hash: roll.hash })}`;
  return `#/equite/tirage/${nonce}`;
}
