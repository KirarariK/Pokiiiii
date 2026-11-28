// Giveaways de la démonstration.
//
// Un giveaway revient chaque mois : « Brasier », financé par les ventes du pack
// du même nom. Chaque mois a son identifiant (« brasier-2026-11 »), donc sa
// propre participation, qui ne disparaît jamais : l'historique garde les tickets
// du joueur, le tirage et son résultat. Les giveaways passés sont générés par le
// même code que celui du mois, avec leurs lots archivés (cartes réelles, cotes
// indicatives). Rien ici n'est un vrai tirage : les participants sont simulés
// (voir js/data/community.js) ; seule la procédure de tirage est réelle et se
// recalcule dans le navigateur (voir js/giveaway-draw.js).

import { CARDS } from '../catalog.js';
import { qtyOf, setReserved, stockVersion } from '../stock.js';
import { packBySlug } from './packs.js';

/** Combien de mois clos on garde dans l'historique. */
export const HISTORY_MONTHS = 3;

/** Séries de giveaways : une par pack événement. La clé se retrouve dans `pack.giveaway`. */
const SERIES = [
  {
    key: 'brasier',
    title: 'Giveaway Brasier',
    intro: "Jusqu'à sept cartes de type Feu à gagner. Un lot n'est tiré au sort que s'il est débloqué à la clôture. Tu peux participer gratuitement, sans rien acheter : chaque Pack Brasier ouvert pendant le mois ajoute un ticket de plus.",
    pack: 'brasier',
    type: 'Fire',
    count: 7,
    minValue: 40_00,
    maxValue: 220_00,
    /** Part du prix de chaque pack vendu versée à la cagnotte : les lots se débloquent au fil des ventes. */
    fundRate: 0.05,
  },
];

/** Identifiant d'un giveaway mensuel : « série-AAAA-MM ». */
const ID_RE = /^([a-z]+)-(\d{4})-(\d{2})$/;

const pad = (n) => String(n).padStart(2, '0');

/** Identifiant mensuel d'une série pour le mois de la date donnée. */
export const giveawayIdFor = (series, date = new Date()) => `${series}-${date.getFullYear()}-${pad(date.getMonth() + 1)}`;

/** Décompose un identifiant mensuel : { series, year, month } ou null. */
export function parseGiveawayId(id) {
  const m = ID_RE.exec(String(id));
  if (!m) return null;
  const month = Number(m[3]);
  return month >= 1 && month <= 12 ? { series: m[1], year: Number(m[2]), month } : null;
}

/**
 * Lots d'un giveaway : les cartes les plus cotées d'un type.
 * `inVault` ne garde que celles que le site possède encore (giveaway en cours) ;
 * un giveaway passé garde ses lots tels qu'ils ont été attribués : on décale la
 * fenêtre de `skip` cartes pour que chaque mois ait ses propres lots.
 */
function lotsOf(s, inVault, skip = 0) {
  return CARDS.filter((c) => c.type === s.type && c.value >= s.minValue && c.value <= s.maxValue && (!inVault || qtyOf(c.id) > 0))
    .sort((a, b) => b.value - a.value)
    .slice(skip, skip + s.count);
}

/**
 * @typedef {Object} Giveaway
 * @property {string} id         identifiant mensuel (« brasier-2026-11 »)
 * @property {string} series     série (« brasier »), celle de `pack.giveaway`
 * @property {string} title
 * @property {string} month      mois en toutes lettres (« novembre 2026 »)
 * @property {string} intro
 * @property {string|null} pack  pack dont l'ouverture donne des tickets
 * @property {number} start
 * @property {number} end        clôture : les tickets ne comptent plus après
 * @property {number} drawAt     tirage au sort (après la clôture)
 * @property {import('../catalog.js').Card[]} lots  du plus coté au moins coté
 * @property {number} total      valeur totale des lots, en centimes
 * @property {number} fundRate
 * @property {boolean} past      mois clos
 */

const MONTH_NAME = new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric' });

function build(s, now, back) {
  const d = new Date(now);
  const first = new Date(d.getFullYear(), d.getMonth() - back, 1);
  const next = new Date(d.getFullYear(), d.getMonth() - back + 1, 1);
  const lots = lotsOf(s, back === 0, back * 2);
  return {
    id: giveawayIdFor(s.key, first),
    series: s.key,
    title: s.title,
    month: MONTH_NAME.format(first),
    intro: s.intro,
    pack: s.pack,
    start: first.getTime(),
    end: next.getTime() - 1000,
    // Le 4 du mois suivant à 18 h 30, heure locale (sans décalage lié à l'heure d'été).
    drawAt: new Date(next.getFullYear(), next.getMonth(), 4, 18, 30).getTime(),
    lots,
    total: lots.reduce((sum, c) => sum + c.value, 0),
    fundRate: s.fundRate,
    past: back > 0,
  };
}

let cache = { key: '', list: [] };

/**
 * Giveaways connus, le mois en cours d'abord puis les mois clos du plus récent au plus ancien.
 * @returns {Giveaway[]}
 */
export function listGiveaways(now = Date.now()) {
  const d = new Date(now);
  const key = `${stockVersion()}:${d.getFullYear()}-${d.getMonth()}`;
  if (cache.key !== key) {
    const list = [];
    for (let back = 0; back <= HISTORY_MONTHS; back++) for (const s of SERIES) list.push(build(s, now, back));
    cache = { key, list };
  }
  // Un exemplaire de chaque lot en jeu est mis de côté : il ne peut plus sortir d'un pack.
  setReserved('giveaways', cache.list.filter((g) => !g.past).flatMap((g) => g.lots.map((c) => c.id)));
  return cache.list;
}

/**
 * Giveaway d'après son identifiant mensuel (« brasier-2026-11 ») ou, par commodité, d'après sa série
 * (« brasier » : celui du mois en cours, comme `pack.giveaway`).
 * @returns {Giveaway|null}
 */
export function giveawayById(id, now = Date.now()) {
  const list = listGiveaways(now);
  return list.find((g) => g.id === id) || list.find((g) => g.series === id && !g.past) || null;
}

/** Identifiant mensuel en vigueur pour une série (ou le même identifiant s'il en est déjà un). */
export function resolveGiveawayId(id, now = Date.now()) {
  return giveawayById(id, now)?.id ?? null;
}

export const isActive = (g, now = Date.now()) => now >= g.start && now <= g.end;

/**
 * Où en est un giveaway : `active` (les tickets comptent), `closed` (clos, tirage à venir)
 * ou `drawn` (tirage effectué, résultat visible).
 */
export function giveawayPhase(g, now = Date.now()) {
  if (now <= g.end) return 'active';
  return now < g.drawAt ? 'closed' : 'drawn';
}

/**
 * Cagnotte d'un giveaway financé par les ventes de son pack.
 * Chaque pack vendu y verse une part de son prix ; les lots se débloquent du
 * moins coté au plus coté. Le site n'offre donc jamais plus que ce que le pack
 * a déjà rapporté. Un giveaway sans financement (fundRate absent) est entièrement
 * débloqué.
 * @param {Giveaway} g
 * @param {number} tickets  packs vendus à ce jour
 */
export function giveawayPool(g, tickets) {
  const pack = g.pack ? packBySlug(g.pack) : null;
  if (!pack || !g.fundRate) return { funded: false, tickets, pool: g.total, perTicket: 0, unlocked: g.lots.length, next: null, need: new Map() };
  const perTicket = pack.price * g.fundRate;
  const need = new Map();
  let cumulative = 0;
  for (const card of [...g.lots].sort((a, b) => a.value - b.value)) {
    cumulative += card.value;
    need.set(card.id, Math.ceil(cumulative / perTicket));
  }
  const lockedLots = g.lots.filter((c) => need.get(c.id) > tickets).sort((a, b) => need.get(a.id) - need.get(b.id));
  return {
    funded: true,
    tickets,
    pool: Math.min(g.total, Math.floor(tickets * perTicket)),
    perTicket,
    unlocked: g.lots.length - lockedLots.length,
    /** Prochain lot à débloquer et nombre de packs encore nécessaires. */
    next: lockedLots.length ? { card: lockedLots[0], missing: need.get(lockedLots[0].id) - tickets } : null,
    need,
  };
}

/**
 * Lots réellement tirés au sort : ceux que la cagnotte a débloqués, du plus coté au moins coté.
 * Un lot non débloqué à la clôture n'est jamais attribué.
 * @param {Giveaway} g
 * @param {number} packsSold  packs vendus à la clôture
 */
export function drawnLots(g, packsSold) {
  const pool = giveawayPool(g, packsSold);
  return g.lots.filter((c) => !pool.funded || pool.need.get(c.id) <= pool.tickets);
}
