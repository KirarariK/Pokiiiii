// État du compte démo, conservé dans le navigateur (localStorage).
//
// Tout ce module est une maquette de back-office : solde, coffre, tirages,
// rachats et livraisons sont simulés localement. En production, chaque action
// ci-dessous devient un appel à une API authentifiée et l'état fait foi côté
// serveur (en particulier la graine serveur, qui ne doit jamais être lisible).

import { RULES, STORAGE_KEY } from './config.js';
import { eur } from './format.js';
import { cardById, packEdge, packTable, resolveTicket, stockCard } from './catalog.js';
import { progress } from './data/badges.js';
import { giveawayById, isActive, listGiveaways } from './data/giveaways.js';
import { PACKS, RARITIES, packBySlug, rarityByValue } from './data/packs.js';
import { PROOF_FORMAT, TICKETS, isValidClientSeed, newClientSeed, newServerSeed, parseProof, receiptPath, sha256Hex, tableProof, ticketFor } from './fair.js';
import { SHOWCASE_MAX, cleanGiveaways, cleanRetention, freshRetention } from './retention.js';
import { uid } from './rng.js';
import { adjustStock, drawableQty, priceOverride } from './stock.js';

const VERSION = 4;
export const MAX_TX = 500;
const MAX_ROLLS = 300;
const MAX_ARCHIVE = 20;
const LOCK_MS = RULES.buybackLockMinutes * 60_000;
/** Sous ce montant (centimes), un reste de fonds de bonus ne compte plus. */
const BONUS_DUST = 100;
const CHEAPEST_PACK = Math.min(...PACKS.map((p) => p.price));

export const monthKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
const dayKey = (ts = Date.now()) => {
  const d = new Date(ts);
  return `${monthKey(d)}-${String(d.getDate()).padStart(2, '0')}`;
};
/** Délai avant qu'un relèvement ou un retrait de limite prenne effet. */
const LIMIT_DELAY_MS = RULES.limitRaiseDelayHours * 3600_000;

/** Une graine serveur et son empreinte. */
function seedPair() {
  const serverSeed = newServerSeed();
  return { serverSeed, serverHash: sha256Hex(serverSeed) };
}

/**
 * Graines d'un nouveau cycle. `next` est la graine serveur du cycle suivant : son empreinte
 * est affichée dès maintenant, donc AVANT que le joueur choisisse sa prochaine graine client.
 */
function freshSeeds(clientSeed = newClientSeed(), pair = seedPair()) {
  return { ...pair, clientSeed, nonce: 0, since: Date.now(), next: seedPair() };
}

/** Identifiants admis dans un attribut HTML : rien qui puisse en sortir, même si l'état enregistré a été modifié. */
const UID_RE = /^[A-Za-z0-9_-]{1,32}$/;
const CARD_ID_RE = /^[A-Za-z0-9._-]{1,40}$/;

/* === Robustesse : un état relu ne fait jamais tomber une page ======================================
 * Tout ce qui sort du stockage est validé avant d'atteindre l'affichage : un nombre qui n'en est pas un, une date
 * hors de la plage des objets Date (que `Intl` refuse en levant une RangeError), un tableau qui n'en est pas un ne
 * doivent coûter ni une page « Oups » ni un « NaN € ». Ce qui ne peut pas être réparé est écarté ; ce qui peut l'être
 * reprend une valeur par défaut. Aucun champ n'est ajouté à l'état : on nettoie seulement.
 */

/** Horodatage plausible (de 1970 à 2200), bien en deçà des ± 8,64e15 ms que `Date` accepte. */
const TIME_MAX = Date.UTC(2200, 0, 1);
const validTime = (t) => Number.isFinite(t) && t >= 0 && t <= TIME_MAX;
/** Échéance d'un garde-fou (pause, exclusion, changement de limite) : au plus 5 ans devant. */
const FUTURE_MAX_MS = 5 * 365 * 86_400_000;
/** Montant plausible, en centimes (10 milliards d'euros) : au-delà, la page déborderait de chiffres. */
const CENTS_MAX = 1e12;
/** Montant signé lisible, sinon 0. */
const moneyOf = (x) => (Number.isFinite(x) && Math.abs(x) <= CENTS_MAX ? x : 0);
/** Montant positif lisible (centimes, compteurs, points), sinon 0. */
const amountOf = (x) => (Number.isFinite(x) && x >= 0 && x <= CENTS_MAX ? x : 0);
const HASH_RE = /^[0-9a-f]{64}$/;
const MONTH_RE = /^\d{4}-\d{2}$/;
/** Types de mouvement du relevé (voir addTx) : un autre type n'a ni libellé ni icône, la ligne est écartée. */
const TX_TYPES = ['achat', 'depot', 'rachat', 'livraison', 'bonus', 'cashback'];
/** États d'une carte : au coffre, en route, livrée, revendue, évoluée, perdue en Évolution. */
const CARD_STATUSES = ['coffre', 'livraison', 'livree', 'vendue', 'evoluee', 'perdue'];
/** Textes courts d'un état relu : une chaîne, tronquée ; tout autre type donne la valeur par défaut. */
const textOf = (x, max, fallback = '') => (typeof x === 'string' ? x.slice(0, max) : fallback);

/** Tirage mémorisé sur une carte (numéro, ticket, empreinte) : sans cette forme, il est retiré et la fiche n'offre pas de lien. */
const validCardRoll = (r) => r && typeof r === 'object' && Number.isInteger(r.nonce) && r.nonce >= 0 && Number.isInteger(r.ticket) && r.ticket >= 0 && r.ticket < TICKETS && typeof r.hash === 'string' && HASH_RE.test(r.hash);

/** Dates et montants facultatifs d'une carte : ce qui n'est pas lisible est retiré (ou vaut 0 pour une revente). */
function cleanCardFigures(c) {
  for (const key of ['soldAt', 'endedAt', 'lockAt', 'deliveredAt']) if (c[key] != null && !validTime(c[key])) delete c[key];
  if (c.status === 'vendue') c.soldFor = amountOf(c.soldFor);
  else if (c.soldFor != null && !(Number.isFinite(c.soldFor) && c.soldFor >= 0 && c.soldFor <= CENTS_MAX)) delete c.soldFor;
  if (c.soldRate != null && !(Number.isFinite(c.soldRate) && c.soldRate > 0 && c.soldRate <= 1)) delete c.soldRate;
  if (c.bonusShare != null && !(Number.isFinite(c.bonusShare) && c.bonusShare >= 0 && c.bonusShare <= 1)) delete c.bonusShare;
  if (c.ev != null && !(Number.isFinite(c.ev) && c.ev >= 0 && c.ev <= CENTS_MAX)) delete c.ev;
  if (c.roll != null && !validCardRoll(c.roll)) delete c.roll;
  return c;
}

/** Cartes d'un état relu : celles dont la forme est impossible sont écartées plutôt que d'atteindre l'affichage. */
function cleanOwnedCards(list) {
  return list
    .filter((c) => c && typeof c === 'object' && typeof c.uid === 'string' && UID_RE.test(c.uid) && CARD_ID_RE.test(String(c.cardId)) && Object.hasOwn(RARITIES, c.rarity) && CARD_STATUSES.includes(c.status) && Number.isFinite(c.value) && c.value >= 0 && c.value <= CENTS_MAX && validTime(c.at))
    .map(cleanCardExtras)
    .map(cleanCardFigures);
}

/** Mouvements d'un état relu : type connu, montant et date lisibles, les plus récents d'abord et plafonnés. */
function cleanTransactions(list) {
  return list
    .filter((t) => t && typeof t === 'object' && TX_TYPES.includes(t.type) && Number.isFinite(t.amount) && Math.abs(t.amount) <= CENTS_MAX && validTime(t.at))
    .slice(0, MAX_TX)
    .map((t) => ({ ...t, id: typeof t.id === 'string' && UID_RE.test(t.id) ? t.id : uid('t'), label: textOf(t.label, 200) }));
}

const SHIP_STATUSES = ['preparation', 'expediee', 'livree'];
const MAX_SHIPMENTS = 300;
const ADDRESS_FIELDS = ['name', 'line1', 'line2', 'zip', 'city'];

/**
 * Demandes de livraison d'un état relu. Une demande sans identifiant ni adresse est écartée ; les autres champs sont
 * réparés : cartes (uids) = liste d'identifiants, zone connue, frais lisibles, date (celle du premier événement lisible,
 * à défaut maintenant), adresse en textes. Les événements sont affinés plus loin (cleanCollectionState).
 */
function cleanShipments(list) {
  return list
    .filter((s) => s && typeof s === 'object' && typeof s.id === 'string' && UID_RE.test(s.id) && s.address && typeof s.address === 'object')
    .slice(0, MAX_SHIPMENTS)
    .map((s) => {
      const events = (Array.isArray(s.events) ? s.events : []).filter((e) => e && typeof e === 'object' && validTime(e.at)).slice(-MAX_SHIP_EVENTS);
      return {
        ...s,
        uids: (Array.isArray(s.uids) ? s.uids : []).filter((u) => typeof u === 'string' && UID_RE.test(u)).slice(0, 100),
        zone: Object.hasOwn(RULES.shipping, s.zone) ? s.zone : Object.keys(RULES.shipping)[0],
        status: SHIP_STATUSES.includes(s.status) ? s.status : 'preparation',
        fee: amountOf(s.fee),
        at: validTime(s.at) ? s.at : (events[0]?.at ?? Date.now()),
        tracking: textOf(s.tracking, 60),
        events,
        address: Object.fromEntries(ADDRESS_FIELDS.map((k) => [k, textOf(s.address[k], 120)])),
      };
    });
}

/**
 * Réglages d'un état relu : ceux que la version courante connaît (les clés de `base`), chacun du type de son défaut
 * (booléen, durée en minutes, texte court) ; sinon le défaut. Un réglage ajouté plus tard est donc repris tel quel.
 */
function cleanSettings(raw, base) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const out = { ...base };
  for (const [key, def] of Object.entries(base)) {
    const v = src[key];
    if (typeof def === 'boolean' ? typeof v === 'boolean' : typeof def === 'number' ? Number.isFinite(v) && v >= 0 && v <= 1440 : typeof v === 'string' && v.length <= 40) out[key] = v;
  }
  return out;
}

/** Dernière commande d'un état relu (la page d'ouverture la relit) : forme complète, sinon rien. */
function cleanLastOrder(o) {
  if (!o || typeof o !== 'object' || !packBySlug(o.pack) || !Number.isInteger(o.qty) || o.qty < 1 || o.qty > RULES.maxPacksPerOrder || !validTime(o.at) || !Array.isArray(o.uids)) return null;
  return { ...o, pack: o.pack, qty: o.qty, total: amountOf(o.total), at: o.at, uids: o.uids.filter((u) => typeof u === 'string' && UID_RE.test(u)).slice(0, RULES.maxPacksPerOrder) };
}

/**
 * Graines d'un état relu. La graine serveur doit être un texte ; sinon un nouveau cycle commence (les anciens tirages
 * restent lisibles, simplement non vérifiables). Numéro, graine client et date illisibles sont reconstruits.
 */
function cleanFair(raw, rolls) {
  const f = raw && typeof raw === 'object' ? raw : {};
  const seedText = (s) => typeof s === 'string' && s.length > 0 && s.length <= 128;
  const archive = (Array.isArray(f.archive) ? f.archive : [])
    .filter((a) => a && typeof a === 'object' && seedText(a.serverSeed) && typeof a.serverHash === 'string' && a.serverHash.length <= 128)
    .slice(0, MAX_ARCHIVE)
    .map((a) => ({ ...a, clientSeed: textOf(a.clientSeed, 64), nonce: Number.isInteger(a.nonce) && a.nonce >= 0 ? a.nonce : 0, since: validTime(a.since) ? a.since : 0, until: validTime(a.until) ? a.until : 0 }));
  if (!seedText(f.serverSeed)) return { ...freshSeeds(), archive };
  const serverHash = typeof f.serverHash === 'string' && f.serverHash.length <= 128 ? f.serverHash : sha256Hex(f.serverSeed);
  const used = rolls.filter((r) => r.hash === serverHash).reduce((top, r) => Math.max(top, r.nonce + 1), 0);
  const next = f.next && typeof f.next === 'object' && seedText(f.next.serverSeed) && typeof f.next.serverHash === 'string' ? { serverSeed: f.next.serverSeed, serverHash: f.next.serverHash } : seedPair();
  return {
    serverSeed: f.serverSeed,
    serverHash,
    clientSeed: isValidClientSeed(f.clientSeed) ? f.clientSeed : newClientSeed(),
    nonce: Number.isInteger(f.nonce) && f.nonce >= 0 ? Math.max(f.nonce, used) : used,
    since: validTime(f.since) ? f.since : Date.now(),
    next,
    archive,
  };
}

/** Compte, solde de bonus, points, cumuls : des nombres plausibles, sinon 0 (le défaut). */
function cleanFigures(merged, base) {
  // Chaque bloc suit les clés de l'état neuf : un compteur ajouté plus tard est nettoyé sans qu'on y touche ici.
  const numbers = (block, defaults) => Object.fromEntries(Object.keys(defaults).map((k) => [k, amountOf(block?.[k])]));
  merged.bonus = numbers(merged.bonus, base.bonus);
  merged.points = { ...numbers(merged.points, base.points), month: typeof merged.points?.month === 'string' && MONTH_RE.test(merged.points.month) ? merged.points.month : base.points.month };
  merged.cashback = numbers(merged.cashback, base.cashback);
  merged.totals = numbers(merged.totals, base.totals);
  merged.xp = amountOf(merged.xp);
  merged.balance = moneyOf(merged.balance);
  const u = merged.user;
  merged.user = u && typeof u === 'object' && typeof u.pseudo === 'string' && u.pseudo.trim() ? { ...u, pseudo: u.pseudo.slice(0, 32), since: validTime(u.since) ? u.since : Date.now() } : null;
  merged.session = merged.session === true;
}

/* === fin du bloc robustesse =================================================================== */

/* ======================================================================
 * Lot « collection » : champs additifs de l'état (liste de souhaits, suivi
 * de livraison daté, bilan des Évolutions, identifiant de commande).
 * Chacun a une valeur par défaut et est nettoyé au chargement : un état
 * ancien ou altéré ne casse rien. (Les fonctions publiques sont plus bas.)
 * ==================================================================== */

/** Plafond de la liste de souhaits. */
export const WISH_MAX = 30;
/** Étapes d'une livraison, dans l'ordre. `demande` est enregistrée à la création. */
const SHIP_EVENTS = ['demande', 'preparation', 'expediee', 'livree'];
/** États d'une carte que le joueur possède encore (au coffre, en route, livrée). */
export const OWNED = ['coffre', 'livraison', 'livree'];
const MAX_SHIP_EVENTS = 12;
/** Format du numéro de demande : L-2026-0012. */
const SHIP_NUMBER_RE = /^L-\d{4}-\d{3,6}$/;

const collectionDefaults = () => ({
  /** Cartes que le joueur vise : [{ id, at, notified }]. `notified` : on lui a déjà dit qu'elle est au coffre. */
  wishlist: [],
  /**
   * Bilan durable des Évolutions : tentatives, réussites, dont chiffrées (valued : cotes connues) et réussites parmi elles
   * (valuedWins), cotes misées, cotes gagnées, retour théorique. Les cotes ne portent que sur les tentatives chiffrées.
   */
  evo: { n: 0, wins: 0, valued: 0, valuedWins: 0, staked: 0, gained: 0, theo: 0 },
});

/** Champs facultatifs d'une carte : ce qui n'a pas la forme attendue est retiré, la carte reste. */
function cleanCardExtras(c) {
  if (c.order != null && !UID_RE.test(String(c.order))) delete c.order;
  if (c.from != null && !UID_RE.test(String(c.from))) delete c.from;
  if (c.toId != null && !CARD_ID_RE.test(String(c.toId))) delete c.toId;
  if (c.shipmentId != null && !UID_RE.test(String(c.shipmentId))) delete c.shipmentId;
  if (c.deliveredAt != null && !Number.isFinite(c.deliveredAt)) delete c.deliveredAt;
  return c;
}

const count = amountOf;

/**
 * Nettoie ce que le lot « collection » a ajouté à l'état relu : souhaits, événements de livraison,
 * références de mouvements, bilan des Évolutions. Appelé une fois au chargement.
 * @param {object} s    état fusionné (modifié sur place)
 * @param {object} raw  état tel qu'enregistré (pour savoir si un champ existait déjà)
 */
function cleanCollectionState(s, raw) {
  // Liste de souhaits : identifiants valides, sans doublon, bornée.
  const seen = new Set();
  const wishes = [];
  for (const w of Array.isArray(s.wishlist) ? s.wishlist : []) {
    if (!w || typeof w !== 'object' || !CARD_ID_RE.test(String(w.id)) || seen.has(String(w.id))) continue;
    seen.add(String(w.id));
    wishes.push({ id: String(w.id), at: Number.isFinite(w.at) ? w.at : 0, notified: w.notified === true });
    if (wishes.length >= WISH_MAX) break;
  }
  s.wishlist = wishes;

  // Livraisons : numéro et événements valides ; une demande déjà livrée rend ses cartes (états d'avant le suivi daté).
  s.shipments.forEach((sh) => {
    if (sh.number != null && !SHIP_NUMBER_RE.test(String(sh.number))) delete sh.number;
    sh.events = (Array.isArray(sh.events) ? sh.events : [])
      .filter((e) => e && typeof e === 'object' && SHIP_EVENTS.includes(e.status) && Number.isFinite(e.at))
      .map((e) => ({ status: e.status, at: e.at }))
      .slice(-MAX_SHIP_EVENTS);
  });
  // La date de livraison est celle de l'événement « livrée ». Une demande livrée sans événement (état d'avant le suivi
  // daté) rend ses cartes sans date : on ne reprend pas la date de la demande, qui n'est pas celle de la livraison.
  const delivered = new Map(s.shipments.filter((sh) => sh.status === 'livree').map((sh) => [sh.id, sh.events.findLast((e) => e.status === 'livree')?.at]));
  s.cards.forEach((c) => {
    if (c.status === 'livraison' && delivered.has(c.shipmentId)) {
      c.status = 'livree';
      const at = delivered.get(c.shipmentId);
      if (at != null) c.deliveredAt = at;
    }
  });

  // Mouvements : la référence d'une carte doit avoir la forme d'un identifiant.
  s.tx.forEach((t) => {
    if (t.ref != null && !UID_RE.test(String(t.ref))) delete t.ref;
  });

  // Bilan des Évolutions : chiffres valides, ou reconstruits depuis le journal des tirages (état d'avant ce bilan).
  const e = raw?.evo;
  const done = s.rolls.filter((r) => r.game === 'evolution' && r.outcome && typeof r.outcome === 'object');
  const priced = done.filter((r) => Number.isFinite(r.outcome.staked) && Number.isFinite(r.outcome.targetValue));
  const pricedWins = priced.filter((r) => r.outcome.win === true).length;
  if (e && typeof e === 'object') {
    // Les réussites et les tentatives chiffrées ne dépassent jamais le nombre de tentatives ; les réussites chiffrées,
    // ni l'un ni l'autre. Sans compteur enregistré (état d'avant ce champ) : toutes les réussites si tout est chiffré, sinon le journal.
    const n = Math.floor(count(e.n));
    const wins = Math.min(n, Math.floor(count(e.wins)));
    const valued = Math.min(n, Math.floor(count(e.valued)));
    const valuedWins = Number.isFinite(e.valuedWins) ? Math.floor(count(e.valuedWins)) : valued === n ? wins : pricedWins;
    s.evo = { n, wins, valued, valuedWins: Math.min(valuedWins, wins, valued), staked: count(e.staked), gained: count(e.gained), theo: count(e.theo) };
  } else {
    s.evo = {
      n: done.length,
      wins: done.filter((r) => r.outcome.win === true).length,
      valued: priced.length,
      valuedWins: pricedWins,
      staked: priced.reduce((sum, r) => sum + r.outcome.staked, 0),
      gained: priced.reduce((sum, r) => sum + (r.outcome.win === true ? r.outcome.targetValue : 0), 0),
      theo: priced.reduce((sum, r) => sum + (Number.isFinite(r.outcome.winBelow) ? (r.outcome.winBelow / TICKETS) * r.outcome.targetValue : 0), 0),
    };
  }
}

/* === Confiance : reçus de tirage et preuves de table (lot « confiance ») ============================== */

/** Nombre de tirages gardés dans le journal : au-delà, le plus ancien sort (et ne pourra plus être revérifié). */
export const ROLL_CAPACITY = MAX_ROLLS;

const GAME_RE = /^(pack:[A-Za-z0-9_-]{1,40}|evolution|cashback)$/;
const isTicketBound = (v) => Number.isInteger(v) && v >= 0 && v <= TICKETS;
const isHexText = (v) => typeof v === 'string' && /^[0-9a-f]{1,64}$/.test(v);
/** Champs connus du résultat d'un tirage, avec la forme que chacun doit avoir : une valeur d'une autre forme est retirée (les champs inconnus ne sont pas touchés : jamais affichés tels quels). */
const OUTCOME_FIELDS = {
  cardId: (v) => typeof v === 'string' && CARD_ID_RE.test(v),
  stakeId: (v) => typeof v === 'string' && CARD_ID_RE.test(v),
  targetId: (v) => typeof v === 'string' && CARD_ID_RE.test(v),
  table: isHexText,
  digest: isHexText,
  from: isTicketBound,
  to: isTicketBound,
  value: (v) => Number.isInteger(v) && v >= 0 && v <= CENTS_MAX,
  proof: (v) => typeof v === 'string' && parseProof(v) !== null,
  pv: (v) => Number.isInteger(v) && v >= 1 && v <= 9,
  win: (v) => typeof v === 'boolean',
  winBelow: isTicketBound,
  staked: (v) => Number.isFinite(v) && v >= 0 && v <= CENTS_MAX,
  targetValue: (v) => Number.isFinite(v) && v >= 0 && v <= CENTS_MAX,
  base: (v) => Number.isFinite(v) && v >= 0 && v <= CENTS_MAX,
  amount: (v) => Number.isFinite(v) && v >= 0 && v <= CENTS_MAX,
  factor: (v) => Number.isFinite(v) && v >= 0 && v <= 1000,
};

/**
 * Tirage d'un état relu. Un tirage dont la forme est impossible (jeu, empreinte, graine client, numéro, ticket ou date
 * illisibles) est écarté : il ferait tomber la page qui le lit. Dans les autres, chaque champ du résultat qui n'a pas la forme
 * attendue est retiré, et le contrôle d'équité le signale alors comme un écart plutôt que de l'ignorer. Un tirage plus
 * ancien, sans cote ni chemin de preuve, reste lisible (« conforme, sans preuve d'inclusion »).
 * @returns {object|null}
 */
function cleanRoll(roll) {
  if (!roll || typeof roll !== 'object') return null;
  const { game, hash, clientSeed, nonce, ticket, at } = roll;
  if (typeof game !== 'string' || !GAME_RE.test(game) || typeof hash !== 'string' || !HASH_RE.test(hash) || typeof clientSeed !== 'string' || clientSeed.length > 64) return null;
  if (!(Number.isInteger(nonce) && nonce >= 0 && nonce <= 1e9) || !(Number.isInteger(ticket) && ticket >= 0 && ticket < TICKETS) || !validTime(at)) return null;
  if (typeof roll.id !== 'string' || !UID_RE.test(roll.id)) roll.id = uid('r');
  if (typeof roll.label !== 'string') delete roll.label;
  else roll.label = roll.label.slice(0, 60);
  const o = roll.outcome && typeof roll.outcome === 'object' && !Array.isArray(roll.outcome) ? roll.outcome : {};
  for (const key of Object.keys(o)) if (Object.hasOwn(OUTCOME_FIELDS, key) && !OUTCOME_FIELDS[key](o[key])) delete o[key];
  if ('from' in o && !('to' in o && o.to > o.from)) {
    delete o.from;
    delete o.to;
  } else if ('to' in o && !('from' in o)) delete o.to;
  roll.outcome = o;
  const c = roll.check;
  if (c !== undefined && !(c && typeof c === 'object' && validTime(c.at) && typeof c.ok === 'boolean')) delete roll.check;
  return roll;
}

/** Racine actuelle de la table du pack si elle diffère de celle que la page a montrée, sinon ''. */
function lockedRoot(pack, expectedRoot) {
  if (typeof expectedRoot !== 'string' || expectedRoot.length < 12) return '';
  const { digest } = packTable(pack);
  return digest.startsWith(expectedRoot.toLowerCase()) ? '' : digest;
}

/* === fin du bloc confiance ================================================================== */

/* === Confiance : garde-fous étendus, état (lot « confiance ») ========================================
 * Limites de dépenses par jour, sur 7 jours et sur 30 jours, limite de recharge sur 30 jours, exclusion
 * longue et activité des 30 derniers jours. Toujours additif : un ancien état, ou un état abîmé, retombe sur
 * des valeurs par défaut sans perdre ce qui protège le joueur (voir salvageLimits).
 */

/** Limites : fenêtre en jours (glissante, aujourd'hui compris) et grandeur comptée. `daily` suit le jour civil (state.day). */
export const LIMIT_KINDS = {
  daily: { days: 1, what: 'spent' },
  weekly: { days: 7, what: 'spent' },
  monthly: { days: 30, what: 'spent' },
  deposit: { days: 30, what: 'deposited' },
};
/** Jours d'activité gardés (le bilan va jusqu'à 30 jours). */
const LEDGER_DAYS = 45;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Clé de jour (heure locale) d'il y a `n` jours. */
function daysAgoKey(n, now = Date.now()) {
  const d = new Date(now);
  d.setDate(d.getDate() - n);
  return dayKey(d.getTime());
}

const emptyLimits = () => ({ daily: null, weekly: null, monthly: null, deposit: null, pauseUntil: 0, pending: null, pend: {}, exclusion: null });

/** Montant de limite relu : null, ou des centimes entiers ≥ 0 ; undefined si la valeur est inutilisable. */
const cleanCents = (x) => (x === null ? null : Number.isFinite(x) && x >= 0 && x <= CENTS_MAX ? Math.round(x) : undefined);

/**
 * Échéance d'un garde-fou relue : un horodatage positif, ramené à 5 ans devant au plus. Une valeur trop lointaine pour
 * un objet Date est donc raccourcie plutôt que supprimée : une pause, une exclusion ou un relèvement de limite ne se
 * perd pas sur un champ mal formé. Une valeur illisible ou négative donne undefined.
 */
const cleanDeadline = (x, now, min = 0) => (Number.isFinite(x) && x >= min ? Math.min(x, now + FUTURE_MAX_MS) : undefined);

/** Garde-fous d'un état relu : chaque champ est validé, ce qui est illisible retombe sur « aucune limite » (jamais sur une valeur exotique). */
function cleanLimits(raw) {
  const out = emptyLimits();
  if (!raw || typeof raw !== 'object') return out;
  for (const kind of Object.keys(LIMIT_KINDS)) {
    const v = cleanCents(raw[kind]);
    if (v !== undefined) out[kind] = v;
  }
  const now = Date.now();
  const pause = cleanDeadline(raw.pauseUntil, now, 1);
  if (pause !== undefined) out.pauseUntil = pause;
  const p = raw.pending;
  const pendingFrom = p && typeof p === 'object' ? cleanDeadline(p.from, now) : undefined;
  if (pendingFrom !== undefined && cleanCents(p.daily) !== undefined) out.pending = { daily: cleanCents(p.daily), from: pendingFrom };
  if (raw.pend && typeof raw.pend === 'object') {
    for (const kind of ['weekly', 'monthly', 'deposit']) {
      const q = raw.pend[kind];
      const from = q && typeof q === 'object' ? cleanDeadline(q.from, now) : undefined;
      if (from !== undefined && cleanCents(q.value) !== undefined) out.pend[kind] = { value: cleanCents(q.value), from };
    }
  }
  const e = raw.exclusion;
  const until = e && typeof e === 'object' ? cleanDeadline(e.until, now, 1) : undefined;
  const resume = e && typeof e === 'object' ? cleanDeadline(e.resume, now) : undefined;
  if (until !== undefined && resume !== undefined) out.exclusion = { until, resume };
  return out;
}

/** Activité par jour d'un état relu : { days: { 'AAAA-MM-JJ': { spent, deposited, received } } }, bornée dans le temps. */
function cleanActivity(raw) {
  const days = {};
  const src = raw && typeof raw === 'object' && raw.days && typeof raw.days === 'object' ? raw.days : {};
  const oldest = daysAgoKey(LEDGER_DAYS);
  const newest = dayKey(Date.now() + 86_400_000);
  const cents = (x) => (Number.isFinite(x) && x > 0 && x <= CENTS_MAX ? Math.round(x) : 0);
  for (const [key, v] of Object.entries(src)) {
    if (!DAY_RE.test(key) || key < oldest || key > newest || !v || typeof v !== 'object') continue;
    days[key] = { spent: cents(v.spent), deposited: cents(v.deposited), received: cents(v.received) };
  }
  return { days };
}

/** Activité reconstruite une fois depuis le journal des mouvements, pour un état enregistré avant le registre d'activité. */
function rebuildActivity(tx) {
  const days = {};
  const field = { achat: 'spent', depot: 'deposited', rachat: 'received' };
  for (const t of Array.isArray(tx) ? tx : []) {
    if (!t || typeof t !== 'object' || !Object.hasOwn(field, t.type) || !validTime(t.at) || !Number.isFinite(t.amount)) continue;
    const key = dayKey(t.at);
    (days[key] ||= { spent: 0, deposited: 0, received: 0 })[field[t.type]] += Math.abs(t.amount);
  }
  return cleanActivity({ days });
}

/* === fin du bloc garde-fous (état) ============================================================ */

function fresh() {
  return {
    v: VERSION,
    user: null, // { pseudo, since }
    session: false,
    balance: 0, // centimes
    /** Fonds de bonus compris dans le solde, mises restant à faire, total des mises exigées (voir « Bonus »). */
    bonus: { balance: 0, wagerLeft: 0, required: 0 },
    cards: [], // cartes obtenues (voir buyPacks et evolve)
    pending: [], // uid des cartes achetées mais pas encore révélées
    lastOrder: null,
    ...collectionDefaults(),
    tx: [],
    shipments: [],
    points: { month: monthKey(), monthly: 0, total: 0 },
    xp: 0,
    /** Cagnotte de cashback (centimes, avec décimales) et total déjà versé. */
    cashback: { pot: 0, paid: 0 },
    /**
     * Cumuls durables : mises en packs, cotes misées en Évolution, marge théorique, achats, rachats,
     * frais de livraison, nombre de recharges. Le journal `tx` est plafonné : il ne sert qu'à l'affichage.
     */
    totals: { wagered: 0, staked: 0, theo: 0, bought: 0, sold: 0, fees: 0, deposits: 0 },
    /** Dépense en packs du jour (heure locale), pour la limite quotidienne. */
    day: { key: dayKey(), spent: 0 },
    /** Participations, par identifiant mensuel (« brasier-2026-11 ») : { joined (ticket gratuit), packs (tickets de packs) }. */
    giveaways: {},
    /** Succès débloqués, jalons, titre, vitrine et visibilité dans les classements (voir js/retention.js). */
    retention: freshRetention(),
    /** pending : relèvement ou retrait de la limite quotidienne demandé, qui ne prend effet qu'à l'échéance `from` (limits.pend : les autres limites). */
    limits: emptyLimits(),
    /** Dépenses, recharges et reventes par jour sur les 45 derniers jours : bilan 7 et 30 jours, limites glissantes. */
    activity: { days: {} },
    /**
     * instant : le joueur a déjà accepté l'ouverture immédiate, on n'affiche plus la confirmation d'achat.
     * chain : ouverture en chaîne dès 5 packs (les cartes banales défilent seules) ; haptics : vibrations à la révélation.
     */
    settings: { sound: true, motion: true, fast: false, realityCheck: 30, instant: false, chain: true, haptics: true },
    fair: { ...freshSeeds(), archive: [] },
    rolls: [], // journal des tirages (voir logRoll)
  };
}

/**
 * Objet d'une clé de premier niveau dans un texte JSON peut-être tronqué : on lit le bloc `"clé":{…}` à accolades
 * équilibrées (en sautant les chaînes). Un stockage coupé en cours d'écriture ne fait ainsi pas perdre les garde-fous.
 */
function extractObject(raw, key) {
  const start = raw.indexOf(`"${key}":{`);
  if (start < 0) return null;
  const open = start + key.length + 3;
  let depth = 0;
  let inString = false;
  for (let i = open; i < raw.length; i++) {
    const c = raw[i];
    if (inString) {
      if (c === '\\') i++;
      else if (c === '"') inString = false;
    } else if (c === '"') inString = true;
    else if (c === '{') depth++;
    else if (c === '}' && --depth === 0) {
      try {
        return JSON.parse(raw.slice(open, i + 1));
      } catch {
        return null;
      }
    }
  }
  return null;
}

/** Garde-fous (limites, pause, exclusion) et activité d'un état illisible ou d'un ancien schéma : ils ne se perdent pas avec le reste. */
function salvageLimits(raw) {
  const out = fresh();
  try {
    let old;
    try {
      old = JSON.parse(raw);
    } catch {
      // Texte tronqué ou abîmé : on récupère les blocs qui restent lisibles.
      old = typeof raw === 'string' ? { limits: extractObject(raw, 'limits'), activity: extractObject(raw, 'activity'), day: extractObject(raw, 'day') } : null;
    }
    out.limits = cleanLimits(old?.limits);
    out.activity = cleanActivity(old?.activity);
    const d = old?.day;
    if (d && typeof d.key === 'string' && DAY_RE.test(d.key) && Number.isFinite(d.spent) && d.spent >= 0 && d.spent <= CENTS_MAX) out.day = { key: d.key, spent: Math.round(d.spent) };
  } catch {
    // Rien de récupérable.
  }
  return out;
}

function load() {
  let raw = null;
  try {
    raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return fresh();
    const data = JSON.parse(raw);
    const lists = ['cards', 'tx', 'shipments', 'rolls', 'pending'];
    if (!data || data.v !== VERSION || !data.fair?.serverSeed || !Number.isFinite(data.balance) || lists.some((k) => !Array.isArray(data[k]))) return salvageLimits(raw);
    const base = fresh();
    const merged = {
      ...base,
      ...data,
      bonus: { ...base.bonus, ...data.bonus },
      points: { ...base.points, ...data.points },
      cashback: { ...base.cashback, ...data.cashback },
      totals: { ...base.totals, ...data.totals },
      day: { ...base.day, ...data.day },
      limits: cleanLimits(data.limits),
      // Réglages : seuls les réglages connus, chacun du bon type (un réglage ajouté après coup reprend son défaut).
      settings: cleanSettings(data.settings, base.settings),
    };
    // Robustesse : chaque liste et chaque nombre relus sont validés avant d'atteindre une page (voir le bloc « Robustesse »).
    merged.cards = cleanOwnedCards(merged.cards);
    merged.tx = cleanTransactions(merged.tx);
    merged.activity = data.activity == null ? rebuildActivity(merged.tx) : cleanActivity(data.activity);
    merged.rolls = merged.rolls.map(cleanRoll).filter(Boolean).slice(0, MAX_ROLLS);
    merged.shipments = cleanShipments(merged.shipments);
    merged.fair = cleanFair(data.fair, merged.rolls);
    merged.lastOrder = cleanLastOrder(data.lastOrder);
    cleanFigures(merged, base);
    // Bloc « fidélité » : participations aux giveaways (anciens identifiants convertis), succès, vitrine, visibilité.
    merged.giveaways = cleanGiveaways(merged.giveaways);
    merged.retention = cleanRetention(merged.retention, merged.cards);
    // « À révéler » : seulement des cartes que le joueur possède et dont la fiche existe. Un identifiant fantôme (stockage
    // abîmé, fiche retirée du catalogue) bloquerait les achats pour de bon : la page pack renvoie vers une ouverture vide.
    const ownedKnown = new Set(merged.cards.filter((c) => OWNED.includes(c.status) && cardById(c.cardId) && packBySlug(c.pack)).map((c) => c.uid));
    merged.pending = [...new Set(merged.pending.filter((u) => typeof u === 'string' && UID_RE.test(u) && ownedKnown.has(u)))];
    if (!DAY_RE.test(String(merged.day.key)) || !Number.isFinite(merged.day.spent) || merged.day.spent < 0 || merged.day.spent > CENTS_MAX) merged.day = base.day;
    cleanCollectionState(merged, data);
    if (data.totals?.bought == null) {
      // État enregistré avant les compteurs durables : on les reconstruit une fois depuis le journal (déjà nettoyé).
      const tx = merged.tx;
      const sum = (type, since = 0) => tx.filter((t) => t.type === type && t.at >= since).reduce((s, t) => s + Math.abs(t.amount), 0);
      const midnight = new Date();
      midnight.setHours(0, 0, 0, 0);
      merged.totals.bought = sum('achat');
      merged.totals.sold = sum('rachat');
      merged.totals.fees = sum('livraison');
      merged.totals.deposits = tx.filter((t) => t.type === 'depot').length;
      merged.day = { key: dayKey(), spent: sum('achat', midnight.getTime()) };
    }
    return merged;
  } catch {
    return salvageLimits(raw);
  }
}

let state = load();
const listeners = new Set();
// Lots des giveaways en cours mis de côté dès le départ : les tables affichées et tirées sont les mêmes.
listGiveaways();

function commit() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Stockage indisponible (navigation privée, quota) : la session reste en mémoire,
    // mais le joueur doit le savoir, sinon un rechargement annulerait ses achats sans prévenir.
    globalThis.dispatchEvent?.(new Event('coffreo:storage-failed'));
  }
  // Copie : un abonné peut se désabonner ou en ajouter un autre pendant la notification.
  [...listeners].forEach((fn) => fn(state));
}

export const getState = () => state;

// Un autre onglet a écrit : on relit son état au lieu de l'écraser à la prochaine action.
globalThis.addEventListener?.('storage', (e) => {
  if (e.key !== STORAGE_KEY || e.newValue == null) return;
  state = load();
  [...listeners].forEach((fn) => fn(state));
});

/** S'abonne aux changements d'état. Retourne la fonction de désabonnement. */
export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

const fail = (code, message) => ({ ok: false, code, message });

/* ------------------------------------------------------------------ lecture */

export const isLoggedIn = () => Boolean(state.user && state.session);

/** Cartes actuellement au coffre, de la plus récente à la plus ancienne. */
export const vaultCards = () => state.cards.filter((c) => c.status === 'coffre').sort((a, b) => b.at - a.at);

export const ownedByUid = (id) => state.cards.find((c) => c.uid === id) || null;

/** Fin de la garantie de prix d'une carte (horodatage). Une carte gagnée en Évolution hérite de celle de la carte misée. */
export const lockEnd = (owned) => (owned.lockAt ?? owned.at) + LOCK_MS;

/**
 * Cote retenue pour une carte du joueur. Pendant la garantie : celle du tirage. Ensuite : la plus
 * basse des deux, tirage ou cote du jour. Sans cela, une carte dont la cote baisse resterait
 * rachetable à son ancien prix sans limite de durée : une option de vente gratuite.
 */
export function heldValue(owned, now = Date.now()) {
  if (now < lockEnd(owned)) return owned.value;
  const current = priceOverride(owned.cardId) ?? cardById(owned.cardId)?.value;
  return current > 0 ? Math.min(owned.value, current) : owned.value;
}

/** Taux de rachat applicable : plein tarif pendant la garantie, tarif différé ensuite. */
export const buybackRate = (owned, now = Date.now()) => (now < lockEnd(owned) ? RULES.buybackRate : RULES.buybackLaterRate);

/** Montant crédité si la carte est revendue maintenant, en centimes. */
export const buybackOf = (owned, now = Date.now()) => Math.round(heldValue(owned, now) * buybackRate(owned, now));

/** Dépenses en packs depuis un instant donné, en centimes. */
const spentSince = (ts) => state.tx.filter((t) => t.type === 'achat' && t.at >= ts).reduce((sum, t) => sum - t.amount, 0);

/** Dépenses en packs depuis minuit (heure locale), en centimes. */
export const spentToday = (now = Date.now()) => (state.day.key === dayKey(now) ? state.day.spent : 0);

/** Bilan depuis un instant donné (rappel de session) : dépensé, reçu en reventes, net. */
export function activitySince(ts) {
  const spent = spentSince(ts);
  const received = state.tx.filter((t) => t.type === 'rachat' && t.at >= ts).reduce((sum, t) => sum + t.amount, 0);
  return { spent, received, net: received - spent };
}

/** Part d'assurance des frais de livraison, d'après la cote totale expédiée (centimes). */
export function shippingInsurance(value) {
  const { from, rate } = RULES.shippingInsurance;
  return Math.round(Math.max(0, value - from) * rate);
}

/** Frais de livraison : forfait de la zone, supplément par carte, assurance selon la cote expédiée. */
export function shippingFee(zone, count, value = 0) {
  const z = RULES.shipping[zone];
  if (!z || count <= 0) return 0;
  return z.base + z.perExtraCard * (count - 1) + shippingInsurance(value);
}

/** Chiffres clés du profil. */
export function stats() {
  // Une carte pas encore révélée n'est ni comptée ni montrée (pas de spoiler), et la meilleure carte
  // est une carte que le joueur possède encore : pas une carte revendue ou perdue en Évolution.
  const hidden = new Set(state.pending);
  const best = state.cards.reduce((top, c) => (OWNED.includes(c.status) && !hidden.has(c.uid) && (!top || c.value > top.value) ? c : top), null);
  const vault = vaultCards().filter((c) => !hidden.has(c.uid));
  const now = Date.now();
  return {
    // Un pack n'est « ouvert » qu'une fois ses cartes révélées : les cartes en attente ne comptent pas encore.
    packsOpened: state.cards.filter((c) => packBySlug(c.pack) && !hidden.has(c.uid)).length,
    spent: state.totals.bought,
    received: state.totals.sold,
    best,
    vaultCount: vault.length,
    vaultValue: vault.reduce((s, c) => s + c.value, 0),
    vaultBuyback: vault.reduce((s, c) => s + buybackOf(c, now), 0),
  };
}

/**
 * Le compte vu du site (vue gérant) : ce qui est entré, ce qui est ressorti,
 * et ce que le site doit encore au joueur sous forme de cartes.
 */
export function houseLedger() {
  const value = (status) => state.cards.filter((c) => c.status === status).reduce((s, c) => s + c.value, 0);
  const sales = state.totals.bought;
  const buybacks = state.totals.sold;
  const cashback = state.cashback.paid;
  return {
    sales,
    buybacks,
    cashback,
    bonuses: state.tx.filter((t) => t.type === 'bonus').reduce((sum, t) => sum + t.amount, 0),
    bonusLeft: state.bonus.balance,
    shippingFees: state.totals.fees,
    staked: state.totals.staked,
    theo: Math.round(state.totals.theo),
    /** Résultat de caisse : ventes − rachats − cashback (les cartes encore dues ne sont pas comptées). */
    cash: sales - buybacks - cashback,
    vault: value('coffre'),
    shipped: value('livraison'),
  };
}

/** Points du mois en cours (remis à zéro le 1er). */
export function monthlyPoints() {
  return state.points.month === monthKey() ? state.points.monthly : 0;
}

/** Badge atteint et avancement vers le suivant. */
export const badgeProgress = () => progress(state.xp);

/** Montant de la cagnotte de cashback qu'on peut encaisser, en centimes entiers. */
export const cashbackPot = () => Math.floor(state.cashback.pot);
export const cashbackAvailable = () => cashbackPot() >= RULES.cashback.minimum;

/* Bonus --------------------------------------------------------------------
 * Le solde réunit l'argent du joueur et les fonds de bonus (bonus.balance).
 * Tant qu'un bonus reste à jouer (bonus.wagerLeft > 0) :
 *   - un achat est payé avec l'argent du joueur d'abord, le bonus ensuite ;
 *   - une carte garde la part de son prix payée en bonus (bonusShare) : sa
 *     revente retourne aux fonds de bonus dans la même proportion, et elle ne
 *     peut pas être expédiée ;
 *   - l'argent du joueur, lui, reste retirable à tout moment.
 * Le bonus prend fin de trois façons :
 *   - joué : les mises exigées sont faites, ses fonds deviennent retirables ;
 *   - épuisé : moins d'un euro de fonds de bonus et aucune carte payée avec ;
 *   - bloqué : le solde ne permet plus d'acheter un pack et le coffre est vide.
 * Dans les deux derniers cas, le reliquat de fonds de bonus est repris.
 */

/** Vrai tant qu'un bonus reste à jouer. */
const bonusActive = () => state.bonus.wagerLeft > 0;

/** Part du solde qu'on pourrait retirer : l'argent du joueur, hors fonds de bonus encore en jeu. */
export const withdrawable = () => Math.max(0, state.balance - state.bonus.balance);

/** Bonus en cours, pour l'affichage : fonds, mises restantes, avancement (0 à 1). */
export function bonusStatus() {
  const { balance, wagerLeft, required } = state.bonus;
  return { active: wagerLeft > 0, balance, wagerLeft, progress: required > 0 ? Math.min(1, Math.max(0, 1 - wagerLeft / required)) : 1 };
}

/** Une carte payée en partie avec un bonus ne s'expédie qu'une fois le bonus joué. */
export const canShip = (owned) => !(bonusActive() && owned.bonusShare > 0);

/* ------------------------------------------------------------------ interne */

function addTx(type, amount, label, ref) {
  state.tx.unshift({ id: uid('t'), type, amount, label, at: Date.now(), ...(ref ? { ref } : {}) });
  if (state.tx.length > MAX_TX) state.tx.length = MAX_TX;
}

function addPoints(cents) {
  const pts = Math.floor((cents / 100) * RULES.pointsPerEuro);
  if (pts <= 0) return;
  if (state.points.month !== monthKey()) state.points = { ...state.points, month: monthKey(), monthly: 0 };
  state.points.monthly += pts;
  state.points.total += pts;
}

/** Part d'une mise qui compte pour jouer un bonus, selon la marge du jeu (1 = en entier). */
export const wagerWeight = (edge) => Math.min(1, edge / RULES.bonus.fullWeightEdge);

/**
 * Enregistre une mise. Tout ce que le site rend au joueur (XP, cashback) est
 * calculé sur la MARGE théorique de cette mise, jamais sur son montant brut :
 * la fidélité ne peut pas coûter plus que ce que le joueur rapporte.
 * Le cashback est de l'argent retirable : il ne se calcule que sur la part de la mise payée avec
 * l'argent du joueur. La part payée avec des fonds de bonus fait gagner de l'XP et des points,
 * mais pas de cagnotte (sinon un bonus joué en perdant rapporterait quand même de l'argent propre).
 * @param {number} cents  montant misé
 * @param {number} edge   marge théorique du jeu (0 à 1)
 * @param {boolean} money vrai si la mise est payée avec le solde (elle fait alors avancer le déblocage des bonus)
 * @param {number} [bonusPart] part de la mise financée par des fonds de bonus, en centimes (sans cashback)
 */
function recordWager(cents, edge, money, bonusPart = 0) {
  const margin = cents * edge;
  const ownMoney = Math.max(0, cents - bonusPart);
  state.cashback.pot += ownMoney * edge * badgeProgress().current.cashback;
  state.xp += (margin / 100) * RULES.xpPerEuroOfMargin;
  state.totals.theo += margin;
  if (money) {
    state.totals.wagered += cents;
    if (state.bonus.wagerLeft > 0) state.bonus.wagerLeft = Math.max(0, state.bonus.wagerLeft - Math.round(cents * wagerWeight(edge)));
  } else state.totals.staked += cents;
}

/** Crédite un bonus : il s'ajoute au solde mais reste non retirable tant qu'il n'a pas été joué. */
function addBonus(cents, label) {
  if (cents <= 0) return;
  const toWager = cents * RULES.bonus.wagering;
  state.balance += cents;
  state.bonus.balance += cents;
  state.bonus.wagerLeft += toWager;
  state.bonus.required += toWager;
  addTx('bonus', cents, label);
}

/**
 * Débite le solde : l'argent du joueur part en premier, les fonds de bonus ensuite.
 * @returns {number} part du débit payée avec des fonds de bonus, en centimes
 */
function debit(cents) {
  const fromBonus = Math.min(state.bonus.balance, Math.max(0, cents - withdrawable()));
  state.balance -= cents;
  state.bonus.balance -= fromBonus;
  return fromBonus;
}

/** Clôt le bonus s'il a été joué, épuisé ou bloqué (voir plus haut). À appeler après chaque mouvement. */
function settleBonus() {
  const b = state.bonus;
  const vault = state.cards.filter((c) => c.status === 'coffre');
  const held = vault.some((c) => c.bonusShare > 0);
  if (!b.wagerLeft && !b.balance && !b.required && !held) return;
  if (b.wagerLeft > 0) {
    const exhausted = b.balance < BONUS_DUST && !held;
    const blocked = state.balance < CHEAPEST_PACK && !vault.length;
    if (!exhausted && !blocked) return;
    if (b.balance > 0) {
      state.balance -= b.balance;
      addTx('bonus', -b.balance, 'Bonus clos : reliquat repris');
    }
  }
  state.bonus = { balance: 0, wagerLeft: 0, required: 0 };
  state.cards.forEach((c) => {
    if (c.bonusShare) delete c.bonusShare;
  });
}

/**
 * Consomme un tirage vérifiable : le ticket dépend de la graine serveur, de la
 * graine client, du compteur et du jeu. Le compteur avance à chaque appel.
 */
function nextRoll(game) {
  const f = state.fair;
  const roll = { game, nonce: f.nonce, hash: f.serverHash, clientSeed: f.clientSeed, ticket: ticketFor(f.serverSeed, f.clientSeed, f.nonce, game) };
  f.nonce += 1;
  return roll;
}

function logRoll(roll, label, outcome) {
  state.rolls.unshift({ id: uid('r'), at: Date.now(), label, outcome, ...roll });
  if (state.rolls.length > MAX_ROLLS) state.rolls.length = MAX_ROLLS;
}

/**
 * Pourquoi le compte est suspendu, ou null : l'exclusion volontaire (en cours, terminée sans reprise demandée, ou reprise
 * différée) passe avant la pause courte. { kind: 'exclusion', state: 'active'|'ended'|'resuming', until, resume? } ou
 * { kind: 'pause', until }.
 */
export function suspension(now = Date.now()) {
  const ex = exclusionStatus(now);
  if (ex.state !== 'none') return { kind: 'exclusion', ...ex };
  if (state.limits.pauseUntil > now) return { kind: 'pause', until: state.limits.pauseUntil };
  return null;
}

/** Pause ou exclusion volontaire en cours (ou exclusion terminée dont la reprise n'est pas encore effective). */
const paused = () => suspension() !== null;

/** Phrase de refus d'une action suspendue : dit si c'est une pause ou une exclusion, et ce que le joueur peut faire. */
export function suspendedMessage(what) {
  const s = suspension();
  if (s?.kind === 'exclusion') {
    if (s.state === 'ended') return `Ton exclusion est terminée, mais ton compte reste suspendu tant que tu n'as pas demandé la reprise (Paramètres) : ${what}.`;
    if (s.state === 'resuming') return `Ta reprise est demandée mais pas encore effective : ${what}.`;
    return `Ton exclusion volontaire est en cours : ${what}.`;
  }
  return `Ton compte est en pause : ${what}.`;
}

/**
 * Pourquoi une action suspendue (pause ou exclusion) serait refusée tout de suite, ou null. Les pages le lisent AVANT leur
 * confirmation ou leur clic pour désactiver le bouton et dire pourquoi ; les actions du store s'en servent aussi, donc le
 * texte est le même partout (voir aussi purchaseBlock pour l'achat).
 * @returns {{ code: 'pause', message: string }|null}
 */
const suspendedBlock = (what, after = '') => (paused() ? { code: 'pause', message: `${suspendedMessage(what)}${after}` } : null);

/** Évolution refusée d'avance (pause ou exclusion), sinon null. */
export const evolveBlock = () => suspendedBlock('les évolutions sont suspendues');

/** Roue du cashback refusée d'avance (pause ou exclusion), sinon null. L'encaissement tel quel reste possible. */
export const wheelBlock = () => suspendedBlock('la roue est suspendue', ' Tu peux encaisser ta cagnotte telle quelle.');

/** Participation à un giveaway refusée d'avance (pause ou exclusion), sinon null. */
export const giveawayBlock = () => suspendedBlock('les participations sont suspendues');

/** Applique un relèvement de limite arrivé à échéance. */
function settleLimits(now = Date.now()) {
  settleMoreLimits(now);
  const p = state.limits.pending;
  if (!p || now < p.from) return;
  state.limits.daily = p.daily;
  state.limits.pending = null;
}

/* ------------------------------------------------------------------- compte */

const PSEUDO = /^[\p{L}\p{N}_-]{3,16}$/u;

export function signup(pseudo) {
  const name = String(pseudo || '').trim();
  if (!PSEUDO.test(name)) return fail('pseudo', 'Choisis un pseudo de 3 à 16 caractères (lettres, chiffres, tiret ou underscore).');
  if (state.user) return fail('exists', `Un compte démo existe déjà sur cet appareil (${state.user.pseudo}). Connecte-toi, ou réinitialise la démo dans les paramètres.`);
  state.user = { pseudo: name, since: Date.now() };
  state.session = true;
  addBonus(RULES.welcomeCredit, 'Crédit de bienvenue (démo)');
  commit();
  return { ok: true };
}

export function login(pseudo) {
  const name = String(pseudo || '').trim();
  if (!state.user) return fail('unknown', "Aucun compte démo sur cet appareil : passe par l'inscription.");
  if (state.user.pseudo.toLowerCase() !== name.toLowerCase()) return fail('unknown', 'Aucun compte démo à ce nom sur cet appareil.');
  state.session = true;
  commit();
  return { ok: true };
}

export function logout() {
  state.session = false;
  commit();
}

/** Après un retour au stock de départ : les cartes que le joueur détient n'y sont plus disponibles. */
export function holdBackOwnedCards() {
  state.cards.filter((c) => c.status === 'coffre').forEach((c) => adjustStock(c.cardId, -1));
}

/** Efface toutes les données locales du compte démo (le thème choisi est conservé à part). */
export function resetDemo() {
  // Les cartes encore au coffre au nom du joueur redeviennent disponibles.
  state.cards.filter((c) => c.status === 'coffre').forEach((c) => adjustStock(c.cardId, 1));
  // Les garde-fous survivent : une pause ou une limite ne se lève pas en effaçant le compte.
  // L'activité aussi : sans elle, effacer le compte remettrait à zéro les limites sur 7 et 30 jours.
  const { limits, day, activity } = state;
  state = { ...fresh(), limits, day, activity };
  commit();
}

/* -------------------------------------------------------------------- solde */

/** Vrai tant qu'aucune recharge n'a été faite (compteur durable, indépendant du journal plafonné). */
export const isFirstDeposit = () => state.totals.deposits === 0;

/** Recharge fictive du solde. Le tout premier dépôt ouvre droit à un bonus à jouer. */
export function deposit(cents) {
  if (!isLoggedIn()) return fail('auth', 'Connecte-toi pour recharger ton solde.');
  if (!Number.isInteger(cents) || cents < RULES.topupMin || cents > RULES.topupMax) return fail('amount', `Une recharge va de ${RULES.topupMin / 100} € à ${RULES.topupMax / 100} €.`);
  if (paused()) return fail('pause', suspendedMessage('les recharges sont suspendues'));
  const depositBreach = depositLimitMessage(cents);
  if (depositBreach) return fail('limit', depositBreach);
  const first = isFirstDeposit();
  state.totals.deposits += 1;
  state.balance += cents;
  addTx('depot', cents, 'Recharge (crédit fictif)');
  noteActivity('deposited', cents);
  let bonus = 0;
  if (first) {
    bonus = Math.min(RULES.bonus.firstDepositMax, Math.round(cents * RULES.bonus.firstDepositRate));
    addBonus(bonus, 'Bonus de premier dépôt');
  }
  commit();
  return { ok: true, bonus };
}

/* -------------------------------------------------------------------- packs */

/**
 * Achète et tire `qty` packs. Les cartes rejoignent le coffre tout de suite ;
 * elles restent « à révéler » tant que l'animation d'ouverture n'a pas eu lieu.
 * @param {string} [expectedRoot]  racine (ou début de racine, 12 caractères au moins) de la table que la page a montrée :
 *   si la table a changé depuis, l'achat est refusé (code « table ») et rien n'est tiré.
 * @param {{ strictPending?: boolean }} [options]  strictPending : refuse (code « pending ») tant que des cartes attendent
 *   d'être révélées, pour qu'un achat n'écrase jamais la liste « à révéler » ni la dernière commande.
 */
export function buyPacks(slug, qty, expectedRoot = null, { strictPending = false } = {}) {
  const pack = packBySlug(slug);
  if (!pack) return fail('pack', 'Pack introuvable.');
  if (!isLoggedIn()) return fail('auth', 'Connecte-toi pour acheter un pack.');
  if (!Number.isInteger(qty) || qty < 1 || qty > RULES.maxPacksPerOrder) return fail('qty', `Entre 1 et ${RULES.maxPacksPerOrder} packs par achat.`);

  const now = Date.now();
  const total = pack.price * qty;
  const blocked = purchaseBlock(total, now);
  if (blocked) return fail(blocked.code, blocked.message);
  // Des cartes attendent encore leur révélation : un nouvel achat écraserait la liste « à révéler » et la dernière commande.
  // La page pack demande ce refus (`strictPending`) : il tient même si l'état a changé dans un autre onglet pendant que sa
  // fenêtre de confirmation était ouverte.
  if (strictPending && state.pending.length > 0) return fail('pending', pendingMessage(state.pending.length));
  // Les lots des giveaways en cours sont mis de côté avant tout tirage.
  listGiveaways(now);
  if (state.balance < total) return fail('balance', 'Solde insuffisant.');

  if (!packTable(pack).ok) return fail('stock', "Ce pack est en rupture : le coffre ne permet plus de le composer.");
  // Verrou de table : si la page a montré une racine (ou sa version courte), le premier tirage se fait sur cette table-là ou pas du tout.
  const shownRoot = lockedRoot(pack, expectedRoot);
  if (shownRoot) return { ...fail('table', "La table de ce pack a changé depuis que tu l'as vue. Elle est mise à jour : relis-la, puis relance l'achat."), root: shownRoot };

  // Chaque carte gagnée quitte le coffre aussitôt : la table du tirage suivant en tient compte.
  // Si le coffre ne suit plus en cours de route, la commande s'arrête au dernier pack tiré.
  const pulls = [];
  const edge = packEdge(pack);
  // Identifiant de commande : il rattache chaque carte à l'achat dont elle sort (bilan par commande).
  const orderId = uid('o');
  for (let i = 0; i < qty; i++) {
    const table = packTable(pack);
    if (!table.ok) break;
    const roll = nextRoll(`pack:${pack.slug}`);
    const drop = resolveTicket(pack, roll.ticket);
    adjustStock(drop.card.id, -1);
    // `ev` : cote moyenne d'une carte de cette table (centimes), gardée pour comparer plus tard le réel à l'attendu (bilan).
    // Elle n'est pas arrondie au centime entier : à 8 € le pack, un arrondi de 0,44 c fait passer le retour attendu de
    // 76,0 % à 76,1 % dans le bilan alors que la page du pack (packReturn) dit 76,0 %. Au millième de centime, l'écart disparaît.
    pulls.push({ uid: uid('c'), cardId: drop.card.id, pack: pack.slug, order: orderId, rarity: drop.rarity, value: drop.card.value, ev: Math.round(table.ev * 1000) / 1000, at: now + i, status: 'coffre', roll: { nonce: roll.nonce, ticket: roll.ticket, hash: roll.hash } });
    // Cote et chemin de preuve : avec eux, n'importe qui recalcule la racine de la table de ce tirage (voir js/fair.js).
    logRoll(roll, pack.name, { pv: PROOF_FORMAT, cardId: drop.card.id, table: table.version, digest: table.digest, from: drop.from, to: drop.to, value: drop.card.value, proof: tableProof(table, drop) });
  }
  const bought = pulls.length;
  const paid = pack.price * bought;

  // La part payée en bonus est portée par le moins de cartes possible (les dernières tirées) :
  // un petit reste de bonus ne retient pas toute une commande au coffre.
  const bonusPaid = debit(paid);
  let fromBonus = bonusPaid;
  for (let i = pulls.length - 1; i >= 0 && fromBonus > 0; i--) {
    const part = Math.min(pack.price, fromBonus);
    pulls[i].bonusShare = part / pack.price;
    fromBonus -= part;
  }
  state.cards.push(...pulls);
  state.pending = pulls.map((p) => p.uid);
  state.lastOrder = { pack: pack.slug, qty: bought, total: paid, at: now, uids: pulls.map((p) => p.uid) };
  addTx('achat', -paid, `${bought} × ${pack.name}`);
  state.totals.bought += paid;
  if (state.day.key !== dayKey(now)) state.day = { key: dayKey(now), spent: 0 };
  state.day.spent += paid;
  noteActivity('spent', paid, now);
  addPoints(paid);
  recordWager(paid, edge, true, bonusPaid);
  settleBonus();

  // Un pack événement ouvert pendant le mois donne un ticket du giveaway de ce mois.
  const giveaway = pack.giveaway ? giveawayById(pack.giveaway, now) : null;
  if (giveaway && isActive(giveaway, now)) {
    const entry = giveawayEntry(giveaway.id);
    state.giveaways[giveaway.id] = { joined: entry.joined, packs: entry.packs + bought };
  }

  commit();
  return { ok: true, pulls, short: qty - bought };
}

/** Marque des cartes comme révélées (fin de l'animation d'ouverture). */
export function markRevealed(uids) {
  const set = new Set(uids);
  const before = state.pending.length;
  state.pending = state.pending.filter((id) => !set.has(id));
  if (state.pending.length !== before) commit();
}

/* ------------------------------------------------------------------- coffre */

/** Rachat d'une ou plusieurs cartes du coffre, au taux en vigueur pour chacune. */
export function sellCards(uids) {
  if (!isLoggedIn()) return fail('auth', 'Connecte-toi pour revendre une carte.');
  const targets = state.cards.filter((c) => uids.includes(c.uid) && c.status === 'coffre');
  if (!targets.length) return fail('none', 'Aucune carte à revendre.');
  const now = Date.now();
  const bonus = bonusActive();
  let total = 0;
  let toBonus = 0;
  for (const owned of targets) {
    const credit = buybackOf(owned, now);
    if (bonus && owned.bonusShare > 0) toBonus += Math.round(credit * owned.bonusShare);
    owned.soldRate = buybackRate(owned, now);
    owned.status = 'vendue';
    owned.soldFor = credit;
    owned.soldAt = now;
    adjustStock(owned.cardId, 1);
    total += credit;
    const card = cardById(owned.cardId);
    addTx('rachat', credit, `Rachat — ${card ? card.name : 'carte'}`, owned.uid);
  }
  state.balance += total;
  state.totals.sold += total;
  noteActivity('received', total, now);
  state.bonus.balance += toBonus;
  state.pending = state.pending.filter((id) => !uids.includes(id));
  settleBonus();
  commit();
  return { ok: true, total, count: targets.length };
}

/** Demande d'expédition de cartes du coffre. Les frais sont prélevés sur le solde. */
export function requestShipment({ uids, zone, address }) {
  if (!isLoggedIn()) return fail('auth', 'Connecte-toi pour demander une livraison.');
  if (!RULES.shipping[zone]) return fail('zone', 'Zone de livraison inconnue.');
  const targets = state.cards.filter((c) => uids.includes(c.uid) && c.status === 'coffre');
  if (!targets.length) return fail('none', 'Aucune carte à expédier.');
  const required = ['name', 'line1', 'zip', 'city'];
  if (required.some((k) => !String(address?.[k] || '').trim())) return fail('address', "Complète l'adresse de livraison.");
  if (targets.some((c) => !canShip(c))) return fail('bonus', "Une carte payée avec un bonus ne s'expédie qu'une fois le bonus joué. D'ici là, tu peux la garder au coffre ou la revendre.");
  const fee = shippingFee(zone, targets.length, targets.reduce((sum, c) => sum + c.value, 0));
  // Les frais couvrent un coût réel (port, assurance) : ils se règlent hors fonds de bonus.
  if (withdrawable() < fee) return fail('balance', bonusActive() ? 'Les frais de livraison se règlent hors bonus : ton solde retirable est insuffisant.' : 'Solde insuffisant pour régler les frais de livraison.');

  const id = uid('s');
  const now = Date.now();
  state.balance -= fee;
  state.totals.fees += fee;
  targets.forEach((c) => {
    c.status = 'livraison';
    c.shipmentId = id;
  });
  state.shipments.unshift({
    id,
    number: nextShipmentNumber(now),
    uids: targets.map((c) => c.uid),
    zone,
    fee,
    at: now,
    status: 'preparation',
    // La demande entre aussitôt en préparation : les deux premières étapes portent la même date.
    events: [{ status: 'demande', at: now }, { status: 'preparation', at: now }],
    address: Object.fromEntries(['name', 'line1', 'line2', 'zip', 'city'].map((k) => [k, String(address[k] || '').trim().slice(0, 120)])),
  });
  state.pending = state.pending.filter((pid) => !uids.includes(pid));
  addTx('livraison', -fee, `Frais de livraison (${targets.length} carte${targets.length > 1 ? 's' : ''})`);
  settleBonus();
  commit();
  return { ok: true, id, fee };
}

/**
 * Avancement d'une livraison (espace admin) : état et numéro de suivi.
 * Chaque changement d'état est daté dans `events`, et l'état « livrée » se propage aux cartes
 * du joueur : elles quittent « En livraison » (et y reviennent si l'admin corrige son erreur).
 */
export function updateShipment(id, { status, tracking }) {
  const shipment = state.shipments.find((s) => s.id === id);
  if (!shipment) return fail('none', 'Livraison introuvable.');
  const now = Date.now();
  if (['preparation', 'expediee', 'livree'].includes(status) && status !== shipment.status) {
    shipment.status = status;
    shipment.events = [...(shipment.events || []), { status, at: now }].slice(-MAX_SHIP_EVENTS);
    state.cards.filter((c) => c.shipmentId === id).forEach((c) => {
      if (status === 'livree' && c.status === 'livraison') {
        c.status = 'livree';
        c.deliveredAt = now;
      } else if (status !== 'livree' && c.status === 'livree') {
        c.status = 'livraison';
        delete c.deliveredAt;
      }
    });
  }
  shipment.tracking = String(tracking || '').trim().slice(0, 60);
  commit();
  return { ok: true };
}

/* ---------------------------------------------------------------- évolution */

/** Marge du site sur une évolution : elle grandit avec le multiplicateur visé. */
export function evolutionEdge(multiplier) {
  const { minRatio, edgeMin, edgeSlope, edgeMax } = RULES.evolution;
  return Math.min(edgeMax, edgeMin + edgeSlope * Math.max(0, multiplier - minRatio));
}

/** Chance de réussite (0 à 1) d'une évolution, d'après les deux cotes en centimes. */
export function evolutionChance(stakeValue, targetValue) {
  const multiplier = targetValue / stakeValue;
  return Math.min(RULES.evolution.maxChance, (1 - evolutionEdge(multiplier)) / multiplier);
}

/**
 * Mise une carte du coffre pour tenter d'obtenir la carte visée.
 * Réussite : la carte misée est consommée, la carte visée rejoint le coffre.
 * Échec : la carte misée est perdue.
 */
export function evolve(stakeUid, targetId) {
  if (!isLoggedIn()) return fail('auth', 'Connecte-toi pour tenter une évolution.');
  const blocked = evolveBlock();
  if (blocked) return fail(blocked.code, blocked.message);
  listGiveaways();
  const stake = ownedByUid(stakeUid);
  const target = stockCard(targetId);
  if (!stake || stake.status !== 'coffre') return fail('stake', "Cette carte n'est plus dans ton coffre.");
  if (!target || drawableQty(targetId) < 1) return fail('target', "La carte visée n'est plus au coffre : choisis-en une autre.");
  const now = Date.now();
  const staked = heldValue(stake, now);
  if (target.value < staked * RULES.evolution.minRatio) return fail('target', 'La carte visée doit valoir nettement plus que la carte misée.');

  const chance = evolutionChance(staked, target.value);
  const winBelow = Math.round(chance * TICKETS);
  const roll = nextRoll('evolution');
  const win = roll.ticket < winBelow;
  let gained = null;

  // Dans les deux cas, la carte misée retourne au coffre du site.
  adjustStock(stake.cardId, 1);
  if (win) {
    adjustStock(target.id, -1);
    stake.status = 'evoluee';
    stake.endedAt = now;
    stake.toId = target.id;
    gained = { uid: uid('c'), cardId: target.id, pack: 'evolution', rarity: rarityByValue(target.value), value: target.value, at: now, status: 'coffre', from: stake.uid, lockAt: stake.lockAt ?? stake.at, roll: { nonce: roll.nonce, ticket: roll.ticket, hash: roll.hash } };
    // La carte obtenue hérite de la part de bonus de la carte misée.
    if (stake.bonusShare > 0) gained.bonusShare = stake.bonusShare;
    state.cards.push(gained);
  } else {
    stake.status = 'perdue';
    stake.endedAt = now;
    stake.toId = target.id;
  }
  state.pending = state.pending.filter((id) => id !== stake.uid);
  // La part de bonus portée par la carte misée ne génère pas de cashback (voir recordWager).
  const stakedBonus = bonusActive() && stake.bonusShare > 0 ? Math.round(staked * stake.bonusShare) : 0;
  recordWager(staked, evolutionEdge(target.value / staked), false, stakedBonus);
  // Cotes en centimes au moment du tirage : elles servent au bilan réel contre théorique (voir evolutionLog).
  logRoll(roll, 'Évolution', { win, winBelow, stakeId: stake.cardId, targetId: target.id, staked, targetValue: target.value });
  recordEvolution({ win, staked, targetValue: target.value, chance });
  settleBonus();
  commit();
  return { ok: true, win, chance, winBelow, ticket: roll.ticket, receipt: receiptPath(roll), gained };
}

/* ----------------------------------------------------------------- cashback */

/** Multiplicateur de la roue pour un ticket donné (barème `RULES.cashback.wheel`). */
export function wheelFactor(ticket) {
  let cursor = 0;
  let factor = 1;
  for (const [mult, tickets] of RULES.cashback.wheel) {
    cursor += tickets;
    factor = mult;
    if (ticket < cursor) break;
  }
  return factor;
}

/**
 * Encaisse la cagnotte de cashback.
 * mode 'cash'  : le montant de la cagnotte, tel quel ;
 * mode 'wheel' : la cagnotte multipliée par un tirage de la roue, dont la
 *                moyenne vaut exactement ×1 (aucun coût en plus pour le site).
 */
export function claimCashback(mode) {
  if (!isLoggedIn()) return fail('auth', 'Connecte-toi pour encaisser ton cashback.');
  const base = cashbackPot();
  if (base < RULES.cashback.minimum) return fail('low', 'Ta cagnotte est encore trop petite pour être encaissée.');
  const blocked = mode === 'wheel' ? wheelBlock() : null;
  if (blocked) return fail(blocked.code, blocked.message);
  let factor = 1;
  let roll = null;
  if (mode === 'wheel') {
    roll = nextRoll('cashback');
    factor = wheelFactor(roll.ticket);
  }
  const amount = Math.round(base * factor);
  state.cashback.pot -= base;
  state.cashback.paid += amount;
  state.balance += amount;
  addTx('cashback', amount, roll ? `Cashback (roue ×${factor.toLocaleString('fr-FR')})` : 'Cashback');
  if (roll) logRoll(roll, 'Roue du cashback', { base, factor, amount });
  commit();
  return { ok: true, base, factor, amount, ticket: roll?.ticket ?? null, receipt: roll ? receiptPath(roll) : null };
}

/* ------------------------------------------------------------------- équité */

/**
 * Renouvelle les graines : la graine serveur en cours est révélée (archivée) et celle
 * dont l'empreinte était déjà affichée (`fair.next`) prend le relais. Le site ne peut donc
 * pas fabriquer une graine serveur après avoir vu la nouvelle graine client. C'est aussi le
 * seul moyen de changer de graine client : on ne la choisit pas en connaissant la graine serveur.
 */
export function rotateSeeds(clientSeed) {
  const next = String(clientSeed || '').trim() || newClientSeed();
  if (!isValidClientSeed(next)) return fail('seed', 'La graine client doit faire 4 à 64 caractères, sans espace ni deux-points.');
  const { archive, next: committed, ...current } = state.fair;
  state.fair = { ...freshSeeds(next, committed), archive: [{ ...current, until: Date.now() }, ...archive].slice(0, MAX_ARCHIVE) };
  commit();
  return { ok: true };
}

/** Graine serveur révélée correspondant à une empreinte, si elle a été renouvelée depuis. */
export const revealedSeed = (hash) => state.fair.archive.find((a) => a.serverHash === hash)?.serverSeed || null;

/* === Confiance : reçu d'un tirage (début) ============================================================ */

/**
 * Tirage désigné par l'adresse d'un reçu : numéro du tirage et début de l'empreinte de sa graine serveur
 * (le numéro seul ne suffit pas, il repart de 0 à chaque renouvellement des graines). Sans empreinte, le plus récent.
 */
export function rollByReceipt(nonce, hashPrefix = '') {
  // Un numéro s'écrit en chiffres décimaux, sans zéro de tête : « 0x1 », « 1e1 », « +1 », « 00 » ou « %20 » (= 0 pour Number) ne désignent rien.
  if (!/^(0|[1-9]\d{0,8})$/.test(String(nonce))) return null;
  const n = Number(nonce);
  const prefix = String(hashPrefix || '').toLowerCase();
  return state.rolls.find((r) => r.nonce === n && (!prefix || String(r.hash).startsWith(prefix))) || null;
}

/** Garde le résultat du contrôle d'un tirage (date et verdict) : le reçu s'en souvient d'une visite à l'autre. */
export function recordRollCheck(rollId, ok) {
  const roll = state.rolls.find((r) => r.id === rollId);
  if (!roll || (roll.check && roll.check.ok === ok)) return;
  roll.check = { at: Date.now(), ok: Boolean(ok) };
  commit();
}

/* === fin du bloc reçu ================================================================================= */

/* ---------------------------------------------------------------- giveaways */

/**
 * Participation à un giveaway : par identifiant mensuel (« brasier-2026-11 ») ou, par commodité, par série
 * (« brasier » : celui du mois en cours). Chaque mois garde ses tickets pour toujours : l'historique les montre.
 *   - `free`    : 1 si le joueur a pris le ticket gratuit (aucun achat), sinon 0 ;
 *   - `packs`   : un ticket par pack événement ouvert pendant le mois ;
 *   - `tickets` : le total, tous de même poids.
 */
export function giveawayEntry(id) {
  const key = giveawayById(id)?.id ?? id;
  const g = state.giveaways[key];
  const joined = Boolean(g?.joined);
  const packs = g?.packs ?? 0;
  return { joined, free: joined ? 1 : 0, packs, tickets: packs + (joined ? 1 : 0) };
}

/** Prend (ou relâche) le ticket gratuit d'un giveaway en cours. Les tickets de packs, eux, viennent des achats. */
export function updateGiveaway(id, patch) {
  if (!isLoggedIn()) return fail('auth', 'Connecte-toi pour participer.');
  const blocked = giveawayBlock();
  if (blocked) return fail(blocked.code, blocked.message);
  const g = giveawayById(id);
  if (!g) return fail('giveaway', 'Giveaway introuvable.');
  if (!isActive(g)) return fail('closed', 'Ce giveaway est clos : les tickets ne comptent plus.');
  const entry = giveawayEntry(g.id);
  state.giveaways[g.id] = { joined: typeof patch?.joined === 'boolean' ? patch.joined : entry.joined, packs: entry.packs };
  commit();
  return { ok: true };
}

/* ------------------------------------------------------- fidélité : carnet, vitrine */
// Bloc « retention » : succès débloqués, jalons descriptifs (essais lancés, pages lues…), titre affiché,
// vitrine de profil, visibilité dans les classements. Rien de ceci ne touche au solde, à l'XP ni au cashback.

/** Lecture seule : l'état du carnet (succès, jalons, titre, vitrine, visibilité). */
export const retention = () => state.retention;

/** Nombre de fois qu'un jalon a été noté (0 s'il ne l'a jamais été). */
export const seenCount = (key) => state.retention.seen[key] || 0;

/**
 * Note un jalon (un essai lancé, une page lue…). Sans effet si la clé n'est pas admise.
 * @param {string} key  minuscules, chiffres, « : », « _ » et « - » seulement
 */
export function noteSeen(key, by = 1) {
  if (!/^[a-z0-9:_-]{1,40}$/.test(key)) return false;
  const seen = state.retention.seen;
  if (!(key in seen) && Object.keys(seen).length >= 80) return false;
  seen[key] = Math.min(1_000_000, (seen[key] || 0) + by);
  commit();
  return true;
}

/** Débloque un succès. @returns {boolean} vrai s'il vient d'être débloqué */
export function unlockAchievement(id) {
  const known = cleanRetention({ achievements: { [id]: Date.now() } });
  if (!known.achievements[id] || state.retention.achievements[id]) return false;
  state.retention.achievements[id] = known.achievements[id];
  commit();
  return true;
}

/** Choisit le titre affiché sous le pseudo (un succès débloqué), ou aucun. */
export function setTitle(id) {
  if (id != null && !state.retention.achievements[id]) return fail('title', "Ce titre n'est pas encore débloqué.");
  state.retention.title = id ?? null;
  commit();
  return { ok: true };
}

/** Apparaître (ou non) dans les classements. Faux par défaut : la participation est volontaire. */
export function setRankPublic(on) {
  state.retention.rankPublic = on === true;
  commit();
  return { ok: true };
}

/** Cartes épinglées sur la vitrine du profil : seules celles que le joueur possède encore et a déjà vues, six au plus. */
export function setShowcase(uids) {
  const mine = new Set(state.cards.filter((c) => OWNED.includes(c.status) && !state.pending.includes(c.uid)).map((c) => c.uid));
  const kept = [];
  for (const uid of Array.isArray(uids) ? uids : []) if (mine.has(uid) && !kept.includes(uid)) kept.push(uid);
  if (kept.length > SHOWCASE_MAX) return fail('showcase', `La vitrine contient ${SHOWCASE_MAX} cartes au plus.`);
  state.retention.showcase = kept;
  commit();
  return { ok: true };
}

/* --------------------------------------------------------------- paramètres */

export function setSetting(key, value) {
  if (!(key in state.settings)) return;
  state.settings[key] = value;
  commit();
}

/** Limite en vigueur et, s'il y en a un, le changement en attente. */
export function dailyLimit(now = Date.now()) {
  settleLimits(now);
  return { daily: state.limits.daily, pending: state.limits.pending };
}

/**
 * Limite de dépenses quotidienne en centimes, ou null pour la retirer.
 * Une baisse s'applique tout de suite. Un relèvement ou un retrait attend
 * `RULES.limitRaiseDelayHours` : on ne lève pas un garde-fou sur un coup de tête.
 * @returns {{ ok: true, from: number|null }} `from` : échéance du changement s'il est différé
 */
export const setDailyLimit = (cents) => setLimit('daily', cents);

/* === Confiance : garde-fous étendus, actions (lot « confiance ») ================================== */

/** Libellés des limites, en fin de « limite … » : « quotidienne », « sur 7 jours », « sur 30 jours »... */
export const LIMIT_LABELS = { daily: 'quotidienne', weekly: 'sur 7 jours', monthly: 'sur 30 jours', deposit: 'de recharge sur 30 jours' };

/** Ajoute un montant à l'activité du jour (dépensé, rechargé, reçu en reventes), et oublie ce qui a plus de 45 jours. */
function noteActivity(field, cents, now = Date.now()) {
  if (!(cents > 0)) return;
  const days = state.activity.days;
  const today = (days[dayKey(now)] ||= { spent: 0, deposited: 0, received: 0 });
  today[field] += Math.round(cents);
  const oldest = daysAgoKey(LEDGER_DAYS, now);
  for (const key of Object.keys(days)) if (key < oldest) delete days[key];
}

/** Dépensé, rechargé, reçu en reventes et bilan net sur les `days` derniers jours (aujourd'hui compris), en centimes. */
export function activityOver(days, now = Date.now()) {
  const from = daysAgoKey(days - 1, now);
  const to = dayKey(now);
  let spent = 0;
  let deposited = 0;
  let received = 0;
  for (const [key, v] of Object.entries(state.activity.days)) {
    if (key < from || key > to) continue;
    spent += v.spent;
    deposited += v.deposited;
    received += v.received;
  }
  return { spent, deposited, received, net: received - spent };
}

/** Changements de limite en attente (autres que la quotidienne, gardée dans `limits.pending`) arrivés à échéance. */
function settleMoreLimits(now) {
  for (const [kind, q] of Object.entries(state.limits.pend)) {
    if (now < q.from) continue;
    state.limits[kind] = q.value;
    delete state.limits.pend[kind];
  }
  const e = state.limits.exclusion;
  if (e && e.resume && now >= e.resume && now >= e.until) state.limits.exclusion = null;
}

/** Changement de limite en attente : { value, from } ou null. */
const pendingOf = (kind) => (kind === 'daily' ? (state.limits.pending ? { value: state.limits.pending.daily, from: state.limits.pending.from } : null) : state.limits.pend[kind] || null);

function setPending(kind, change) {
  if (kind === 'daily') state.limits.pending = change ? { daily: change.value, from: change.from } : null;
  else if (change) state.limits.pend[kind] = change;
  else delete state.limits.pend[kind];
}

/**
 * Où en sont les limites : pour chacune, la valeur en vigueur, ce qui est déjà compté, ce qu'il reste et le
 * changement en attente. `daily` suit le jour civil ; les autres fenêtres sont glissantes (aujourd'hui compris).
 */
export function limitsStatus(now = Date.now()) {
  settleLimits(now);
  const out = {};
  for (const [kind, def] of Object.entries(LIMIT_KINDS)) {
    const limit = state.limits[kind];
    const used = kind === 'daily' ? spentToday(now) : activityOver(def.days, now)[def.what];
    out[kind] = { limit, used, left: limit == null ? null : Math.max(0, limit - used), pending: pendingOf(kind) };
  }
  return out;
}

/**
 * La limite de dépenses la plus serrée parmi celles qui sont fixées (jour, 7 jours, 30 jours), ou null s'il n'y en a
 * aucune. { kind, limit, used, left, pending } : c'est elle qui dit ce qu'il reste à dépenser. À égalité de ce qu'il
 * reste, la fenêtre la plus longue l'emporte (un jour à zéro qui coïncide avec les 7 jours ne rouvre pas demain).
 */
export function tightestLimit(now = Date.now()) {
  const status = limitsStatus(now);
  let best = null;
  for (const kind of ['daily', 'weekly', 'monthly']) {
    const { limit, used, left, pending } = status[kind];
    if (limit == null) continue;
    // À égalité, la fenêtre la plus longue l'emporte : c'est elle qui retient les achats le plus longtemps.
    if (!best || left <= best.left) best = { kind, limit, used, left, pending };
  }
  return best;
}

/**
 * Message de refus si un achat dépasserait une limite de dépenses (jour, 7 jours, 30 jours), sinon ''. Il cite la limite
 * la plus serrée, celle que montrent aussi la barre d'état, l'accueil et la page pack (voir tightestLimit).
 */
function spendLimitMessage(total, now) {
  const tight = tightestLimit(now);
  if (!tight || tight.left >= total) return '';
  return `Cet achat dépasserait ta limite de dépenses ${LIMIT_LABELS[tight.kind]} : il te reste ${eur(tight.left)}.`;
}

/**
 * Pourquoi un achat de `total` centimes serait refusé tout de suite : compte en pause ou exclu, ou limite de dépenses
 * dépassée. null si rien ne s'y oppose. Les pages l'appellent AVANT leur confirmation pour ne jamais promettre un
 * tirage qui n'aura pas lieu ; buyPacks s'en sert aussi, donc le texte est le même partout.
 * @returns {{ code: 'pause'|'limit', message: string }|null}
 */
export function purchaseBlock(total, now = Date.now()) {
  if (paused()) return { code: 'pause', message: suspendedMessage('les achats sont suspendus') };
  settleLimits(now);
  const message = spendLimitMessage(total, now);
  return message ? { code: 'limit', message } : null;
}

/** Phrase qui renvoie vers l'ouverture quand des cartes attendent d'être révélées (page pack, refus du store). */
export const pendingMessage = (n) => `Tu as encore ${n} ${n > 1 ? 'cartes' : 'carte'} à révéler : termine d'abord ton ouverture.`;

/** Message de refus si une recharge dépasserait la limite de recharge (30 jours glissants), sinon ''. */
function depositLimitMessage(cents) {
  const { limit, used, left } = limitsStatus().deposit;
  return limit != null && used + cents > limit ? `Cette recharge dépasserait ta limite ${LIMIT_LABELS.deposit} : il te reste ${eur(left)}.` : '';
}

/** Passer de la limite en vigueur à la nouvelle desserre-t-il le garde-fou (relèvement, ou retrait d'une limite posée) ? Alors le changement est différé. */
export const isLooserLimit = (current, next) => current != null && (next == null || next > current);

/**
 * Fixe une limite (centimes, ou null pour la retirer) : dépenses par jour (`daily`), sur 7 jours (`weekly`), sur 30 jours
 * (`monthly`), recharges sur 30 jours (`deposit`). Une baisse s'applique tout de suite ; un relèvement ou un retrait
 * attend `RULES.limitRaiseDelayHours`, et une nouvelle demande remplace celle qui attendait.
 * @returns {{ ok: true, from: number|null }} `from` : échéance du changement s'il est différé
 */
export function setLimit(kind, cents) {
  if (!LIMIT_KINDS[kind]) return fail('kind', 'Limite inconnue.');
  if (cents != null && !Number.isFinite(cents)) return fail('amount', 'Montant de limite invalide.');
  const now = Date.now();
  settleLimits(now);
  const next = cents == null ? null : Math.max(0, Math.round(cents));
  const current = state.limits[kind];
  const looser = isLooserLimit(current, next);
  if (looser) setPending(kind, { value: next, from: now + LIMIT_DELAY_MS });
  else {
    state.limits[kind] = next;
    setPending(kind, null);
  }
  commit();
  return { ok: true, from: looser ? pendingOf(kind).from : null };
}

/**
 * Exclusion volontaire : suspend achats, recharges, Évolution, roue et participations (comme une pause) pour plusieurs
 * semaines ou mois, sans retour en arrière. Elle ne se raccourcit pas, se prolonge, et ne se lève pas en réinitialisant la
 * démo. À son terme, la reprise est une décision du joueur (`resumeAfterExclusion`), effective après `RULES.limitRaiseDelayHours`.
 * @param {number} days
 */
export function setExclusion(days) {
  if (!(days > 0) || !Number.isFinite(days)) return fail('exclusion', "Une exclusion se prolonge, elle ne se raccourcit pas.");
  const now = Date.now();
  settleLimits(now);
  const until = Math.max(state.limits.exclusion?.until ?? 0, now + days * 86_400_000);
  state.limits.exclusion = { until, resume: 0 };
  commit();
  return { ok: true, until };
}

/**
 * État de l'exclusion : « none » (aucune), « active » (en cours), « ended » (terminée, le joueur n'a pas encore demandé
 * la reprise : le compte reste suspendu) ou « resuming » (reprise demandée, effective à `resume`).
 */
export function exclusionStatus(now = Date.now()) {
  settleLimits(now);
  const e = state.limits.exclusion;
  if (!e) return { state: 'none' };
  if (now < e.until) return { state: 'active', until: e.until };
  if (!e.resume) return { state: 'ended', until: e.until };
  return { state: 'resuming', until: e.until, resume: e.resume };
}

const exclusionBlocks = () => exclusionStatus().state !== 'none';

/** Reprise après une exclusion terminée : elle ne prend effet qu'après `RULES.limitRaiseDelayHours`, pour ne pas rejouer sur un coup de tête. */
export function resumeAfterExclusion() {
  if (exclusionStatus().state !== 'ended') return fail('resume', "Il n'y a pas d'exclusion terminée à lever.");
  state.limits.exclusion.resume = Date.now() + LIMIT_DELAY_MS;
  commit();
  return { ok: true, from: state.limits.exclusion.resume };
}

/* === fin du bloc garde-fous (actions) ============================================================ */

/**
 * Met le compte en pause pendant `hours` heures : achats, recharges, Évolution, roue et
 * participations sont suspendus. Une pause se prolonge mais ne se lève pas avant son terme.
 */
export function setPause(hours) {
  if (!(hours > 0) || !Number.isFinite(hours)) return fail('pause', "Une pause ne se lève pas avant son terme.");
  state.limits.pauseUntil = Math.max(state.limits.pauseUntil, Date.now() + hours * 3600_000);
  commit();
  return { ok: true };
}

/* ======================================================================
 * Lot « collection » : lecture et actions (cote du jour, cartes non
 * révélées, liste de souhaits, numéros de demande, bilan des Évolutions)
 * ==================================================================== */

/** Journal des mouvements : nombre de lignes conservées au plus (au-delà, les plus anciennes disparaissent). */
export const TX_LIMIT = MAX_TX;

/** Journal des tirages : nombre de tirages conservés au plus (toutes parties confondues). */
export const ROLL_LIMIT = MAX_ROLLS;

/** Une carte achetée dont la révélation n'a pas eu lieu : la collection la montre de dos. */
export const isPending = (uid) => state.pending.includes(uid);

/** Cartes au coffre déjà révélées : celles qu'on peut montrer, compter, revendre ou miser. */
export const revealedVault = () => vaultCards().filter((c) => !state.pending.includes(c.uid));

/**
 * Tout ce qu'il faut pour expliquer le prix d'une carte, avec les mêmes règles que le rachat (heldValue) :
 *   drawn   cote au tirage ;
 *   current cote du jour (celle du site, ou null si la carte n'est plus connue) ;
 *   held    cote retenue pour le rachat : celle du tirage pendant la garantie, la plus basse des deux ensuite ;
 *   locked  la garantie de prix court encore ;
 *   rate    taux de rachat applicable ;
 *   buyback montant crédité si la carte est revendue maintenant (centimes) ;
 *   change  écart de la cote du jour depuis le tirage (−0,5 = −50 %) ;
 *   base    'tirage' ou 'jour' : la cote sur laquelle le rachat est calculé.
 */
export function valueInfo(owned, now = Date.now()) {
  const raw = priceOverride(owned.cardId) ?? cardById(owned.cardId)?.value;
  const current = raw > 0 ? raw : null;
  const locked = now < lockEnd(owned);
  const held = heldValue(owned, now);
  const rate = buybackRate(owned, now);
  return {
    drawn: owned.value,
    current,
    held,
    locked,
    lockUntil: lockEnd(owned),
    rate,
    buyback: Math.round(held * rate),
    change: current ? current / owned.value - 1 : 0,
    base: held < owned.value ? 'jour' : 'tirage',
  };
}

/** Numéro d'une demande de livraison : « L-2026-0012 » (rang dans l'année pour les demandes d'avant la numérotation). */
export function shipmentNumber(s) {
  if (typeof s.number === 'string' && SHIP_NUMBER_RE.test(s.number)) return s.number;
  const year = new Date(s.at).getFullYear();
  const rank = state.shipments.filter((o) => new Date(o.at).getFullYear() === year && o.at <= s.at).length;
  return `L-${year}-${String(rank).padStart(4, '0')}`;
}

function nextShipmentNumber(now) {
  const year = new Date(now).getFullYear();
  const rank = state.shipments.filter((o) => new Date(o.at).getFullYear() === year).length + 1;
  return `L-${year}-${String(rank).padStart(4, '0')}`;
}

/** Cartes de la liste de souhaits : [{ id, at, notified }], de la plus récente à la plus ancienne. */
export const wishlist = () => [...state.wishlist].sort((a, b) => b.at - a.at);

export const isWished = (id) => state.wishlist.some((w) => w.id === id);

/** Ajoute ou retire une carte de la liste de souhaits. */
export function toggleWish(id) {
  if (!isLoggedIn()) return fail('auth', 'Connecte-toi pour tenir une liste de souhaits.');
  if (!CARD_ID_RE.test(String(id))) return fail('card', 'Carte inconnue.');
  const at = state.wishlist.findIndex((w) => w.id === id);
  if (at >= 0) {
    state.wishlist.splice(at, 1);
    commit();
    return { ok: true, wished: false };
  }
  if (state.wishlist.length >= WISH_MAX) return fail('full', `Ta liste est pleine (${WISH_MAX} cartes) : retire-en une pour en ajouter.`);
  // Déjà au coffre à l'ajout : le joueur le voit, inutile de le lui annoncer ensuite.
  state.wishlist.push({ id: String(id), at: Date.now(), notified: drawableQty(id) > 0 });
  commit();
  return { ok: true, wished: true };
}

/**
 * Cartes de la liste qui sont entrées au coffre depuis la dernière vérification : une seule annonce par arrivée.
 * La carte qui quitte le coffre est « réarmée » : elle sera annoncée de nouveau à son prochain retour.
 * @returns {string[]} identifiants des cartes à annoncer
 */
export function wishAlerts() {
  const fresh = [];
  let changed = false;
  for (const w of state.wishlist) {
    const here = drawableQty(w.id) > 0;
    if (here && !w.notified) {
      w.notified = true;
      fresh.push(w.id);
      changed = true;
    } else if (!here && w.notified) {
      w.notified = false;
      changed = true;
    }
  }
  if (changed) commit();
  return fresh;
}

/** Cumule une tentative d'Évolution dans le bilan durable (appelée par evolve). */
function recordEvolution({ win, staked, targetValue, chance }) {
  const e = state.evo;
  e.n += 1;
  e.valued += 1;
  e.staked += staked;
  e.theo += chance * targetValue;
  if (win) {
    e.wins += 1;
    e.valuedWins += 1;
    e.gained += targetValue;
  }
}

/** Bilan des Évolutions : tentatives, réussites, cotes misées et gagnées, retour théorique (cotes en centimes). */
export const evolutionTotals = () => ({ ...state.evo });
