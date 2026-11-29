// Bilan d'une période : ce qui a été dépensé, reçu, et ce que la théorie attendait.
//
// Tout se calcule sur les cartes du joueur (durables : chaque tirage garde son prix, sa cote et la
// cote moyenne que la table du pack donnait ce jour-là) et sur le journal des mouvements (plafonné).
// Aucun chiffre n'est écrit en dur. Fonctions pures : l'état, le prix et le rachat sont passés en paramètres.

import { dropTable, expectedValue } from './catalog.js';
import { RULES } from './config.js';
import { packBySlug } from './data/packs.js';
import { OWNED } from './store.js';


/** Clé de jour en heure locale. */
export const dayOf = (ts) => {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** Début d'une période de `days` jours civils (aujourd'hui compris), ou 0 pour « depuis le début ». */
export const periodStart = (days, now = Date.now()) => {
  if (!(days > 0)) return 0;
  // Comme les limites de dépenses : « 7 jours » = aujourd'hui et les 6 jours civils précédents, pour que les deux
  // chiffres (limite et bilan) portent sur la même fenêtre.
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - (days - 1));
  return d.getTime();
};

const finite = (n) => (Number.isFinite(n) ? n : 0);

/** Variance de la cote d'une carte tirée dans un pack, sur sa table du moment (centimes au carré). */
export function packVariance(pack) {
  const drops = dropTable(pack);
  const mean = drops.reduce((s, d) => s + d.card.value * d.p, 0);
  return drops.reduce((s, d) => s + d.p * (d.card.value - mean) ** 2, 0);
}

/** Part des tirages (0 à 1) qui s'écartent au moins autant que `z` écarts-types, des deux côtés (loi normale). */
export function twoSidedTail(z) {
  const x = Math.abs(z) / Math.SQRT2;
  // Approximation d'Abramowitz et Stegun (7.1.26) de la fonction d'erreur, précise à 1,5e-7.
  const t = 1 / (1 + 0.3275911 * x);
  const erf = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
  return 1 - erf;
}

/**
 * Bilan d'une période. Les cartes achetées dont la révélation n'a pas eu lieu (`state.pending`) sont exclues des
 * deux côtés, comme dans le bilan de la collection : ni leur prix ni leur cote, pour ne rien laisser deviner
 * (`hidden` dit combien elles sont). Une carte gardée est suivie jusqu'au bout : une carte misée en Évolution compte
 * pour la carte obtenue à sa place, et seules celles qui sont encore au coffre sont revendables.
 *
 * @param {{ cards: any[], tx: any[], pending?: string[], user?: {since: number} }} state
 * @param {{ since?: number, until?: number, buyback?: (card: any) => number }} [opts]
 *   `buyback` : ce que rendrait la revente d'une carte aujourd'hui (centimes), pour valoriser ce qu'on garde
 */
export function bilan(state, { since = 0, until = Date.now(), buyback = () => 0 } = {}) {
  const inRange = (ts) => Number.isFinite(ts) && ts >= since && ts <= until;
  const rate = RULES.buybackRate;
  const hiddenUids = new Set(Array.isArray(state.pending) ? state.pending : []);

  // Tirages en pack de la période : ce qui a été payé et la cote moyenne attendue de chacun.
  const inPeriod = state.cards.filter((c) => packBySlug(c.pack) && inRange(c.at));
  const draws = inPeriod.filter((c) => !hiddenUids.has(c.uid));
  let estimated = 0;
  const perPack = new Map();
  let spent = 0;
  let value = 0;
  let expected = 0;
  let below = 0;
  for (const c of draws) {
    const pack = packBySlug(c.pack);
    const ev = Number.isFinite(c.ev) ? c.ev : (estimated++, expectedValue(pack));
    spent += pack.price;
    value += finite(c.value);
    expected += ev;
    if (Math.round(finite(c.value) * rate) < pack.price) below += 1;
    const row = perPack.get(pack.slug) || { pack, n: 0, spent: 0, value: 0, expected: 0 };
    row.n += 1;
    row.spent += pack.price;
    row.value += finite(c.value);
    row.expected += ev;
    perPack.set(pack.slug, row);
  }

  // Écart entre la cote tirée et la cote attendue, en écarts-types : la dispersion se lit sur les tables des packs ouverts.
  let variance = 0;
  for (const row of perPack.values()) variance += row.n * packVariance(row.pack);
  const sigma = Math.sqrt(variance);
  const z = sigma > 0 ? (value - expected) / sigma : 0;

  // Reventes de la période (toutes cartes confondues) et cartes encore gardées.
  const sold = state.cards.filter((c) => c.status === 'vendue' && inRange(c.soldAt));
  const received = sold.reduce((s, c) => s + finite(c.soldFor), 0);
  // Ce qu'il reste de chaque tirage : la carte elle-même, ou celle qu'une Évolution a donnée à sa place.
  const child = new Map();
  for (const c of state.cards) if (c.from) child.set(c.from, c);
  const finalOf = (c) => {
    let cur = c;
    for (let i = 0; i < 50 && cur.status === 'evoluee' && child.has(cur.uid); i += 1) cur = child.get(cur.uid);
    return cur;
  };
  const kept = draws.map(finalOf).filter((c) => OWNED.includes(c.status));
  const sellable = kept.filter((c) => c.status === 'coffre');
  const held = kept;
  const heldValue = held.reduce((s, c) => s + finite(c.value), 0);
  // Une carte expédiée ou livrée n'est plus revendable : elle compte pour sa cote, pas pour un rachat.
  const heldBuyback = sellable.reduce((s, c) => s + finite(buyback(c)), 0);
  const evolutions = state.cards.filter((c) => (c.status === 'perdue' || c.status === 'evoluee') && inRange(c.endedAt));

  const movements = state.tx.filter((t) => inRange(t.at));
  const sum = (type) => movements.filter((t) => t.type === type).reduce((s, t) => s + finite(t.amount), 0);

  // Jours d'activité : jours distincts où il s'est passé quelque chose sur le compte. Un simple décompte,
  // sans objectif, sans récompense et sans « série ».
  const days = new Set();
  for (const c of state.cards) {
    for (const ts of [c.at, c.soldAt, c.endedAt]) if (inRange(ts)) days.add(dayOf(ts));
  }
  for (const t of movements) days.add(dayOf(t.at));

  // Courbe : net de caisse (reventes reçues − packs payés) événement après événement.
  const events = [];
  for (const c of draws) events.push([c.at, -(packBySlug(c.pack)?.price || 0)]);
  for (const c of sold) events.push([c.soldAt, finite(c.soldFor)]);
  events.sort((a, b) => a[0] - b[0]);
  let running = 0;
  const curve = events.map(([at, delta]) => ({ at, net: (running += delta) }));

  return {
    since,
    until,
    draws: draws.length,
    spent,
    value,
    expected,
    estimated,
    /** Retour attendu : ce que la théorie rendait pour ces tirages, revente aussitôt. */
    expectedReturn: spent ? (expected * rate) / spent : 0,
    /** Retour du tirage : ce qu'aurait rendu la revente aussitôt des cartes tirées. */
    drawnReturn: spent ? (value * rate) / spent : 0,
    below,
    sigma,
    z,
    /** Part des joueurs que le hasard écarte au moins autant de l'attendu (loi normale, fiable avec une vingtaine de tirages). */
    tail: sigma > 0 ? twoSidedTail(z) : 1,
    perPack: [...perPack.values()].sort((a, b) => b.spent - a.spent),
    received,
    soldCount: sold.length,
    net: received - spent,
    heldCount: held.length,
    heldValue,
    /** Parmi les cartes gardées, celles qui sont encore au coffre (les seules qu'on puisse revendre). */
    sellableCount: sellable.length,
    heldBuyback,
    /** Cartes à révéler : elles ne sont comptées nulle part tant qu'elles n'ont pas été retournées. */
    hidden: inPeriod.length - draws.length,
    evolutions: evolutions.length,
    evolutionWins: evolutions.filter((c) => c.status === 'evoluee').length,
    deposits: sum('depot'),
    cashback: sum('cashback'),
    /** Frais de livraison payés sur la période (positif) : le relevé du solde les compte, le net de caisse non. */
    shipping: Math.abs(sum('livraison')),
    activeDays: days.size,
    curve,
    /** Nombre de mouvements du journal pris en compte (le journal est plafonné : voir MAX_TX dans le magasin). */
    movements: movements.length,
  };
}

/* ------------------------------------------------------------------ export CSV */

/** Une cellule de tableur : guillemets doublés, et une formule (=, +, -, @) neutralisée par une apostrophe. */
const cell = (v) => {
  let s = String(v ?? '');
  if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+([.,]\d+)?$/.test(s)) s = `'${s}`;
  return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const euros = (cents) => (finite(cents) / 100).toFixed(2).replace('.', ',');
const iso = (ts) => (Number.isFinite(ts) ? new Date(ts).toISOString() : '');

/** CSV des mouvements du compte (séparateur « ; », décimales avec virgule : s'ouvre tel quel dans un tableur français). */
export function movementsCsv(tx) {
  const rows = [['date', 'type', 'detail', 'montant_eur']];
  for (const t of [...tx].sort((a, b) => a.at - b.at)) rows.push([iso(t.at), t.type, t.label, euros(t.amount)]);
  return rows.map((r) => r.map(cell).join(';')).join('\r\n');
}

/**
 * CSV des tirages : une ligne par carte, avec le ticket pour pouvoir le vérifier sur la page Équité.
 * @param {any[]} cards
 * @param {(id: string) => any} cardById
 * @param {string[]} [pending]  uid des cartes pas encore révélées, laissées de côté
 */
export function drawsCsv(cards, cardById, pending = []) {
  const rows = [['date', 'origine', 'carte', 'nom', 'prix_pack_eur', 'cote_eur', 'cote_attendue_eur', 'statut', 'revendue_eur', 'date_revente', 'numero_tirage', 'ticket']];
  const hidden = new Set(pending);
  // Les cartes pas encore révélées sont absentes du fichier : elles s'y ajouteront une fois retournées.
  for (const c of [...cards].filter((x) => !hidden.has(x.uid)).sort((a, b) => a.at - b.at)) {
    const pack = packBySlug(c.pack);
    rows.push([
      iso(c.at),
      pack ? pack.name : c.pack === 'evolution' ? 'Évolution' : c.pack,
      c.cardId,
      cardById(c.cardId)?.name ?? '',
      pack ? euros(pack.price) : '',
      euros(c.value),
      Number.isFinite(c.ev) ? euros(c.ev) : '',
      c.status,
      c.status === 'vendue' ? euros(c.soldFor) : '',
      c.status === 'vendue' ? iso(c.soldAt) : '',
      c.roll?.nonce ?? '',
      c.roll?.ticket ?? '',
    ]);
  }
  return rows.map((r) => r.map(cell).join(';')).join('\r\n');
}
