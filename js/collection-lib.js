// Collection : calculs purs (filtres, tris, doublons, albums, bilan, relevé de compte, CSV).
//
// Rien ici n'écrit dans l'état ni ne produit de HTML : les pages (collection, albums, livraisons,
// solde, évolution) s'en servent, et `scripts/smoke-collection.mjs` les vérifie hors navigateur.
// Tout chiffre affiché vient d'un calcul sur l'état ou sur le coffre, jamais d'une valeur écrite en dur.

import { RULES } from './config.js';
import { cardById, dropsOfCard, stockCards } from './catalog.js';
import { fold } from './catalogue.js';
import { PACKS, packBySlug, rarityByValue } from './data/packs.js';
import { TICKETS } from './fair.js';
import { drawableQty } from './stock.js';
import { OWNED, getState, shipmentNumber, valueInfo } from './store.js';

/* ------------------------------------------------------------------ libellés */

/** Types de cartes, tels que fournis par l'API, avec leur nom français. */
const TYPE_LABELS = { Fire: 'Feu', Water: 'Eau', Grass: 'Plante', Lightning: 'Électrik', Psychic: 'Psy', Darkness: 'Ténèbres', Fighting: 'Combat', Metal: 'Métal', Dragon: 'Dragon', Fairy: 'Fée', Colorless: 'Incolore' };
export const typeLabel = (type) => TYPE_LABELS[type] || type || 'Autre';

/** Origine d'une carte : l'identifiant du pack, ou « evolution ». */
export const originLabel = (slug) => packBySlug(slug)?.name || (slug === 'evolution' ? 'Évolution' : 'Origine inconnue');

/**
 * Rareté d'une carte du joueur, sur UNE échelle : sa cote au tirage (rarityByValue, la même que pour l'Évolution).
 * Le palier propre au pack d'où elle sort (owned.rarity) reste affiché en détail : il change d'un pack à l'autre.
 */
export const rarityOf = (owned) => rarityByValue(owned.value);

/* ---------------------------------------------------------------- lignes */

/**
 * Cartes du joueur avec leur fiche et leur prix du jour : { owned, card, info }.
 * Les cartes dont la fiche n'est plus connue sont écartées (rien à afficher).
 */
export function rowsOf(cards, now = Date.now()) {
  const rows = [];
  for (const owned of cards) {
    const card = cardById(owned.cardId);
    if (card) rows.push({ owned, card, info: valueInfo(owned, now) });
  }
  return rows;
}

/** Cote affichée d'une ligne : la cote retenue pour le rachat quand la carte est au coffre, sinon celle du tirage. */
export const rowValue = ({ owned, info }) => (owned.status === 'coffre' ? info.held : owned.value);

/** Texte de recherche d'une carte, mis en cache. */
const haystacks = new Map();
function haystack(card) {
  let h = haystacks.get(card.id);
  if (!h) {
    h = fold(`${card.name} ${card.nameEn} ${card.set} ${card.code} ${card.number}`);
    haystacks.set(card.id, h);
  }
  return h;
}

/**
 * Filtre des lignes. f : { q, set, type, origin, rarity } (chaîne vide ou absente = pas de filtre).
 * La recherche porte sur le nom (français et imprimé), l'extension et la référence.
 */
export function filterRows(rows, f = {}) {
  const q = fold(String(f.q || '').trim());
  return rows.filter(
    ({ owned, card }) =>
      (!q || haystack(card).includes(q)) && (!f.set || card.setId === f.set) && (!f.type || card.type === f.type) && (!f.origin || owned.pack === f.origin) && (!f.rarity || rarityOf(owned) === f.rarity),
  );
}

/** Numéro de carte comparable (« 12 » avant « 101 », « SWSH141 » à la suite). */
const numberKey = (card) => Number.parseInt(card.number, 10) || 0;

export const SORTS = {
  recent: { label: 'Plus récentes', fn: (a, b) => b.owned.at - a.owned.at },
  old: { label: 'Plus anciennes', fn: (a, b) => a.owned.at - b.owned.at },
  high: { label: 'Cote décroissante', fn: (a, b) => rowValue(b) - rowValue(a) || b.owned.at - a.owned.at },
  low: { label: 'Cote croissante', fn: (a, b) => rowValue(a) - rowValue(b) || b.owned.at - a.owned.at },
  name: { label: 'Nom (A à Z)', fn: (a, b) => a.card.name.localeCompare(b.card.name, 'fr') || b.owned.at - a.owned.at },
  set: { label: 'Extension et numéro', fn: (a, b) => a.card.set.localeCompare(b.card.set, 'fr') || numberKey(a.card) - numberKey(b.card) || a.card.number.localeCompare(b.card.number) },
};

/** Lignes triées (copie). */
export const sortRows = (rows, key) => [...rows].sort((SORTS[key] || SORTS.recent).fn);

/** Valeurs distinctes d'un critère parmi des lignes, pour remplir un filtre : [{ value, label, count }]. */
export function facets(rows, pick) {
  const seen = new Map();
  for (const row of rows) {
    const [value, label] = pick(row);
    const entry = seen.get(value) || { value, label, count: 0 };
    entry.count += 1;
    seen.set(value, entry);
  }
  return [...seen.values()].sort((a, b) => a.label.localeCompare(b.label, 'fr'));
}

/* ----------------------------------------------------------------- doublons */

/** Regroupe les exemplaires d'une même carte : [{ cardId, rows }] dans l'ordre de première apparition. */
export function groupCopies(rows) {
  const groups = new Map();
  for (const row of rows) {
    const g = groups.get(row.card.id);
    if (g) g.rows.push(row);
    else groups.set(row.card.id, { cardId: row.card.id, rows: [row] });
  }
  return [...groups.values()];
}

/**
 * Doublons à sélectionner en gardant un exemplaire par carte : celui dont la cote retenue est la plus haute
 * (à égalité, le plus ancien, puisque les plus récents sont encore au taux de garantie).
 * @returns {string[]} identifiants des exemplaires en trop
 */
export function duplicatesToSelect(rows) {
  const out = [];
  for (const { rows: copies } of groupCopies(rows)) {
    if (copies.length < 2) continue;
    const keep = [...copies].sort((a, b) => b.info.held - a.info.held || a.owned.at - b.owned.at)[0];
    copies.forEach((r) => r !== keep && out.push(r.owned.uid));
  }
  return out;
}

/* -------------------------------------------------------- albums et souhaits */

/**
 * Cartes qu'on peut encore trouver ou qu'on a déjà : celles que le joueur possède, plus celles qui sont au coffre et
 * peuvent en sortir. Une carte à révéler (`state.pending`) EXISTE (elle a quitté le coffre à l'achat, mais elle est dans
 * le « possible » de son extension, comme avant l'achat) sans être POSSÉDÉE : elle n'ajoute rien à `copies` avant d'avoir
 * été retournée. Ainsi rien de ce que le site affiche (total d'une extension, progression, album complet, succès) ne
 * bouge à cause d'elle avant la révélation, y compris quand elle était le dernier exemplaire du coffre : sans cela, le
 * total de son extension baisserait d'une carte et désignerait l'extension (voire ferait paraître l'album complet).
 * `hidden` : l'entrée n'existe que par une carte à révéler (aucun exemplaire révélé, plus rien au coffre). Le détail
 * d'un album ne la montre pas : une tuile « Pas au coffre » à son emplacement désignerait la carte avant la révélation.
 * Une carte que le coffre n'a plus et que personne ne détient (révélé) ne compte pas : elle serait inatteignable.
 * @returns {Map<string, { card: object, copies: number, inVault: number, hidden: boolean }>}
 */
export function reachablePool() {
  const { cards, pending } = getState();
  const waiting = new Set(pending);
  const pool = new Map();
  const add = (id) => {
    if (pool.has(id)) return pool.get(id);
    const card = cardById(id);
    if (!card) return null;
    const entry = { card, copies: 0, inVault: drawableQty(id), hidden: false };
    pool.set(id, entry);
    return entry;
  };
  const withWaiting = new Set();
  for (const c of cards) {
    if (!OWNED.includes(c.status)) continue;
    const entry = add(c.cardId);
    if (!entry) continue;
    if (waiting.has(c.uid)) withWaiting.add(c.cardId);
    else entry.copies += 1;
  }
  for (const card of stockCards()) if (drawableQty(card.id) > 0) add(card.id);
  for (const id of withWaiting) {
    const entry = pool.get(id);
    entry.hidden = entry.copies === 0 && entry.inVault === 0;
  }
  return pool;
}

/**
 * Avancement par extension et par type, calculé sur le coffre réel et sur ce que le joueur possède.
 * Chaque ensemble : { key, name, code?, total, owned, entries, started, ratio }, `entries` : cartes de l'ensemble.
 * @param {{ featuredType?: string }} [opts]  type du thème choisi : mis en avant en tête des types
 */
export function albumProgress({ featuredType } = {}) {
  const pool = reachablePool();
  const bySet = new Map();
  const byType = new Map();
  const put = (map, key, name, extra, entry) => {
    let g = map.get(key);
    if (!g) {
      g = { key, name, ...extra, total: 0, owned: 0, entries: [] };
      map.set(key, g);
    }
    g.total += 1;
    if (entry.copies > 0) g.owned += 1;
    g.entries.push(entry);
  };
  for (const entry of pool.values()) {
    put(bySet, entry.card.setId, entry.card.set, { code: entry.card.code }, entry);
    put(byType, entry.card.type, typeLabel(entry.card.type), {}, entry);
  }
  const finish = (g) => {
    g.entries.sort((a, b) => numberKey(a.card) - numberKey(b.card) || a.card.number.localeCompare(b.card.number));
    g.started = g.owned > 0;
    g.ratio = g.total ? g.owned / g.total : 0;
    return g;
  };
  const sets = [...bySet.values()].map(finish).sort((a, b) => Number(b.started) - Number(a.started) || b.ratio - a.ratio || b.total - a.total || a.name.localeCompare(b.name, 'fr'));
  const types = [...byType.values()].map(finish).sort((a, b) => Number(b.key === featuredType) - Number(a.key === featuredType) || Number(b.started) - Number(a.started) || b.total - a.total);
  return { sets, types, total: pool.size, owned: [...pool.values()].filter((e) => e.copies > 0).length };
}

/** Nombre de packs à ouvrir pour avoir au moins `target` de chances de tirer une carte dont la probabilité par pack est p. */
export function packsForChance(p, target = 0.5) {
  if (!(p > 0)) return Infinity;
  if (p >= 1) return 1;
  return Math.max(1, Math.ceil(Math.log(1 - target) / Math.log(1 - p)));
}

/**
 * Où sort une carte et ce que ça coûte d'y viser, pack par pack (du moins cher au plus cher pour 50 % de chances).
 * Chaque ligne : { pack, p, packs (pour 50 %), cost (centimes), mean (coût moyen d'une carte), ratio (coût moyen / cote) }.
 */
export function wishPlan(card) {
  return dropsOfCard(card.id, PACKS)
    .map(({ pack, p }) => {
      const packs = packsForChance(p);
      const mean = pack.price / p;
      return { pack, p, packs, cost: packs * pack.price, mean, ratio: card.value > 0 ? mean / card.value : 0 };
    })
    .sort((a, b) => a.cost - b.cost);
}

/* ------------------------------------------------------------------- bilan */

const GAP_MS = 20;

/**
 * Bilan honnête de la collection, calculé sur l'état : ce qui a été dépensé en packs, ce que les cartes ont rendu ou
 * valent aujourd'hui, et l'écart, y compris quand il est négatif. Les cartes non révélées sont exclues des deux côtés
 * (ni leur prix ni leur valeur), pour ne rien laisser deviner.
 *
 * Chaque carte tirée d'un pack est suivie jusqu'à son issue :
 *   vendue → ce qu'elle a rapporté ; au coffre → son rachat d'aujourd'hui ; expédiée → sa cote (elle n'est plus rachetable) ;
 *   évoluée → l'issue de la carte obtenue à sa place ; perdue en Évolution → 0.
 * Les cartes issues d'une Évolution sont donc comptées dans le pack d'où sortait la carte misée.
 *
 * @returns {{ spent, sold, vault, shipped, gap, gapWithShipped, count, packs, orders, lost, evolved, hidden }}
 */
export function bilan(now = Date.now()) {
  const { cards, pending } = getState();
  const hidden = new Set(pending);
  const child = new Map();
  for (const c of cards) if (c.from) child.set(c.from, c);

  /** Issue d'une carte : { sold, vault, shipped } en centimes. */
  const outcome = (c, depth = 0) => {
    const out = { sold: 0, vault: 0, shipped: 0 };
    if (depth > 50) return out;
    if (c.status === 'vendue') out.sold = Number.isFinite(c.soldFor) ? c.soldFor : 0;
    else if (c.status === 'coffre') out.vault = valueInfo(c, now).buyback;
    else if (c.status === 'livraison' || c.status === 'livree') out.shipped = c.value;
    else if (c.status === 'evoluee') {
      const next = child.get(c.uid);
      if (next) return outcome(next, depth + 1);
    }
    return out;
  };

  const empty = () => ({ count: 0, spent: 0, sold: 0, vault: 0, shipped: 0, lost: 0, evolved: 0, cards: [] });
  const add = (bucket, c, price) => {
    const o = outcome(c);
    bucket.count += 1;
    bucket.spent += price;
    bucket.sold += o.sold;
    bucket.vault += o.vault;
    bucket.shipped += o.shipped;
    if (c.status === 'perdue') bucket.lost += 1;
    if (c.status === 'evoluee') bucket.evolved += 1;
    bucket.cards.push(c);
  };

  const origin = cards.filter((c) => packBySlug(c.pack) && !hidden.has(c.uid));
  const total = empty();
  const byPack = new Map();
  for (const c of origin) {
    const pack = packBySlug(c.pack);
    if (!byPack.has(pack.slug)) byPack.set(pack.slug, { pack, ...empty() });
    add(byPack.get(pack.slug), c, pack.price);
    add(total, c, pack.price);
  }

  // Commandes : l'identifiant d'achat ; pour les cartes d'avant, des cartes du même pack tirées à la suite.
  const orders = new Map();
  let legacy = null;
  for (const c of [...origin].sort((a, b) => a.at - b.at)) {
    let id = c.order;
    if (!id) {
      if (!legacy || legacy.pack !== c.pack || c.at - legacy.at > GAP_MS) legacy = { id: `avant-${c.uid}`, pack: c.pack, at: c.at };
      legacy.at = c.at;
      id = legacy.id;
    }
    if (!orders.has(id)) orders.set(id, { id, pack: packBySlug(c.pack), at: c.at, ...empty() });
    add(orders.get(id), c, packBySlug(c.pack).price);
  }

  const gap = (b) => b.sold + b.vault - b.spent;
  const net = (b) => ({ ...b, gap: gap(b), gapWithShipped: gap(b) + b.shipped });
  return {
    ...net(total),
    packs: [...byPack.values()].map(net).sort((a, b) => b.spent - a.spent),
    orders: [...orders.values()].map(net).sort((a, b) => b.at - a.at),
    hidden: cards.filter((c) => packBySlug(c.pack) && hidden.has(c.uid)).length,
  };
}

/** Bilan en une ligne pour un ensemble de cartes d'une même commande ou d'un même pack : « 80 € → 65 € ». */
export const bilanReturn = (b) => b.sold + b.vault + b.shipped;

/* --------------------------------------------------------------- livraison */

/** Date obtenue en ajoutant `n` jours ouvrés (hors week-ends) à un horodatage. Les jours fériés ne sont pas retirés. */
export function businessDaysAfter(ts, n) {
  const d = new Date(ts);
  let left = n;
  while (left > 0) {
    d.setDate(d.getDate() + 1);
    const day = d.getDay();
    if (day !== 0 && day !== 6) left -= 1;
  }
  return d.getTime();
}

/** Fenêtre de livraison estimée d'une demande : { from, to } en horodatages, d'après le délai annoncé de la zone. */
export function shipmentWindow(s) {
  const m = /(\d+)\s*(?:à|-|–)\s*(\d+)/.exec(RULES.shipping[s.zone]?.delay || '');
  if (!m) return null;
  return { from: businessDaysAfter(s.at, Number(m[1])), to: businessDaysAfter(s.at, Number(m[2])) };
}

/** Étapes d'une demande, dans l'ordre. */
export const SHIP_STEPS = [
  { key: 'demande', label: 'Demande reçue' },
  { key: 'preparation', label: 'En préparation' },
  { key: 'expediee', label: 'Expédiée' },
  { key: 'livree', label: 'Livrée' },
];

/** Étape atteinte (index dans SHIP_STEPS) selon l'état de la demande. */
const REACHED = { preparation: 1, expediee: 2, livree: 3 };

/** Frise d'une demande : chaque étape avec sa date quand elle est connue. */
export function shipmentTimeline(s) {
  const reached = REACHED[s.status] ?? 1;
  return SHIP_STEPS.map((step, i) => {
    const event = (s.events || []).findLast((e) => e.status === step.key);
    return { ...step, done: i <= reached, current: i === reached, at: event?.at ?? (step.key === 'demande' ? s.at : null) };
  });
}

/** Libellé court de l'état d'une demande, pour une carte en livraison : « En préparation », « Expédiée le 3 décembre ». */
export function shipmentState(s, fmt) {
  if (!s) return 'En préparation';
  const at = (s.events || []).findLast((e) => e.status === s.status)?.at;
  if (s.status === 'expediee') return at ? `Expédiée le ${fmt(at)}` : 'Expédiée';
  if (s.status === 'livree') return at ? `Livrée le ${fmt(at)}` : 'Livrée';
  return 'En préparation';
}

export { shipmentNumber };

/* ----------------------------------------------------------------- relevé */

/** Familles de mouvements du filtre du relevé. */
export const TX_FILTERS = [
  { key: 'all', label: 'Tout', types: null },
  { key: 'depot', label: 'Recharges', types: ['depot', 'bonus'] },
  { key: 'achat', label: 'Packs', types: ['achat'] },
  { key: 'rachat', label: 'Reventes', types: ['rachat'] },
  { key: 'livraison', label: 'Livraison', types: ['livraison'] },
  { key: 'cashback', label: 'Cashback', types: ['cashback'] },
];

/**
 * Mouvements (du plus récent au plus ancien) avec le solde après chaque opération. Le solde actuel est celui du
 * haut de la liste : on remonte le journal en retranchant chaque montant.
 */
export function withBalances(tx, balance) {
  let after = balance;
  return tx.map((t) => {
    const row = { ...t, after };
    after -= t.amount;
    return row;
  });
}

/** Clé « 2026-11 » d'un horodatage (heure locale). */
export const monthOf = (ts) => {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};

/**
 * Résumé d'un mois : dépensé (packs et livraison), reçu (reventes et cashback), recharges et net.
 * Les bonus ne sont pas de l'argent du joueur : ils n'entrent pas dans le net.
 */
export function monthSummary(tx, month) {
  const sum = (types) => tx.filter((t) => monthOf(t.at) === month && types.includes(t.type)).reduce((s, t) => s + Math.abs(t.amount), 0);
  const spent = sum(['achat', 'livraison']);
  const received = sum(['rachat', 'cashback']);
  return { month, spent, received, deposits: sum(['depot']), net: received - spent };
}

/** Mois présents dans le journal, du plus récent au plus ancien. */
export const monthsOf = (tx) => [...new Set(tx.map((t) => monthOf(t.at)))].sort().reverse();

const csvText = (v) => {
  // Une cellule qui commencerait par = + - @ serait lue comme une formule par un tableur : on la préfixe.
  let s = String(v ?? '').replace(/\r?\n/g, ' ');
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[;"]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const csvEuros = (cents) => (cents / 100).toFixed(2).replace('.', ',');
const pad2 = (n) => String(n).padStart(2, '0');

/** Relevé au format CSV (séparateur « ; », virgule décimale, ouvrable dans un tableur français). Lignes : mouvements avec solde après. */
export function transactionsCsv(rows, labels) {
  const head = ['Date', 'Heure', 'Opération', 'Détail', 'Montant (EUR)', 'Solde après (EUR)'];
  const lines = rows.map((t) => {
    const d = new Date(t.at);
    return [`${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`, `${pad2(d.getHours())}:${pad2(d.getMinutes())}`, csvText(labels[t.type] || t.type), csvText(t.label), csvEuros(t.amount), csvEuros(t.after)].join(';');
  });
  return `﻿${[head.join(';'), ...lines].join('\r\n')}\r\n`;
}

/* --------------------------------------------------------------- Évolution */

/**
 * Journal des tentatives d'Évolution, de la plus récente à la plus ancienne (celles que le journal des tirages
 * a gardées). Les cotes manquent pour les tentatives d'avant le suivi : elles n'entrent pas dans le retour réel.
 */
export function evolutionJournal() {
  return getState()
    .rolls.filter((r) => r.game === 'evolution' && r.outcome && typeof r.outcome === 'object')
    .map((r) => ({
      id: r.id,
      at: r.at,
      ticket: r.ticket,
      win: r.outcome.win === true,
      chance: Number.isFinite(r.outcome.winBelow) ? r.outcome.winBelow / TICKETS : null,
      stake: cardById(r.outcome.stakeId),
      target: cardById(r.outcome.targetId),
      staked: Number.isFinite(r.outcome.staked) ? r.outcome.staked : null,
      targetValue: Number.isFinite(r.outcome.targetValue) ? r.outcome.targetValue : null,
    }));
}
