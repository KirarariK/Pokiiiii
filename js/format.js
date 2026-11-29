// Mise en forme : montants, dates, échappement HTML.

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

/** Échappe une valeur avant insertion dans du HTML. */
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c]);

const EUR = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' });
const EUR0 = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });
const NUM = new Intl.NumberFormat('fr-FR');

/** Nombre fini, sinon 0 : un état enregistré altéré ne doit jamais afficher « NaN € ». */
const finite = (x) => (Number.isFinite(Number(x)) ? Number(x) : 0);

/** Montant en centimes -> « 9,95 € ». */
export const eur = (cents) => EUR.format(finite(cents) / 100);

/** Montant en centimes sans décimales quand il est rond -> « 100 € ». */
export const eurShort = (cents) => (finite(cents) % 100 === 0 ? EUR0.format(finite(cents) / 100) : EUR.format(finite(cents) / 100));

export const num = (n) => NUM.format(finite(n));

/**
 * Espace fine insécable (U+202F) : celle que la typographie française met avant « % », comme Intl avant « € ».
 * Insécable, elle empêche le « % » de passer seul à la ligne suivante.
 */
export const NNBSP = ' ';

/** Pourcentage -> « 5,5 % » (espace fine insécable avant le signe). */
export const pct = (p) => {
  if (!Number.isFinite(Number(p))) return '—';
  // Arrondi au dixième d'abord : 0,07 × 100 vaut 7,000000000000001 en virgule flottante.
  const v = Math.round(p * 10) / 10;
  return `${v.toLocaleString('fr-FR', { minimumFractionDigits: Number.isInteger(v) ? 0 : 1, maximumFractionDigits: 1 })}${NNBSP}%`;
};

/** Probabilité (0 à 1) -> « 12,5 % », « 0,045 % » ou « 0,0019 % » : assez de décimales pour ne jamais afficher zéro. */
export function pctFine(p) {
  if (!Number.isFinite(Number(p))) return '—';
  const v = p * 100;
  const digits = v >= 10 ? 1 : v >= 1 ? 2 : v >= 0.01 ? 3 : 4;
  return `${v.toLocaleString('fr-FR', { minimumFractionDigits: digits, maximumFractionDigits: digits })}${NNBSP}%`;
}

/** Probabilité (0 à 1) -> « 1 sur 38 » ou « 1 sur 38 000 » : calculé, arrondi à l'entier, insécable pour ne pas se couper. */
export const oneIn = (p) => (p > 0 && Number.isFinite(Number(p)) ? `1 sur ${num(Math.max(1, Math.round(1 / p)))}` : '—');

/** Durée écoulée -> « il y a 3 min ». */
export function ago(ts, now = Date.now()) {
  if (!validTime(ts)) return '—';
  const s = Math.max(0, Math.round((now - ts) / 1000));
  if (s < 45) return "à l'instant";
  const m = Math.round(s / 60);
  if (m < 60) return `il y a ${m} min`;
  const h = Math.round(m / 60);
  if (h < 24) return `il y a ${h} h`;
  const d = Math.round(h / 24);
  if (d < 30) return `il y a ${d} j`;
  return `le ${dateFr(ts)}`;
}

/** Limite des objets Date (± 8,64e15 ms) : au-delà, `Intl` lève une RangeError. */
const MAX_TIME = 8.64e15;
const validTime = (ts) => Number.isFinite(ts) && Math.abs(ts) <= MAX_TIME;

/**
 * Met une date en forme avec `format`, mais écrit « 1er » pour le premier du mois (« le 1er juillet 2026 », pas « le 1 juillet »).
 * Seul un jour numérique est touché : un jour sur deux chiffres (« 01/07/2026 ») reste tel quel.
 */
export function formatDate(format, ts) {
  return format
    .formatToParts(ts)
    .map(({ type, value }) => (type === 'day' && value === '1' ? '1er' : value))
    .join('');
}

/** Met une date en forme, ou « — » quand l'horodatage est illisible (état enregistré altéré) : jamais d'exception. */
const dateWith = (format) => (ts) => (validTime(ts) ? formatDate(format, ts) : '—');

/** Jour du mois pour une phrase (« le 1er », « le 2 ») : même règle que les dates complètes. */
export const dayNumber = (n) => (n === 1 ? '1er' : String(n));

const DATE = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
const DATETIME = new Intl.DateTimeFormat('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const DAYMONTH = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long' });
const MONTHYEAR = new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric' });

export const dateFr = dateWith(DATE);
export const dateTimeFr = dateWith(DATETIME);
export const dayMonthFr = dateWith(DAYMONTH);
export const monthYearFr = dateWith(MONTHYEAR);

/** Initiales d'un pseudo pour l'avatar. */
export const initials = (pseudo) => String(pseudo || '?').replace(/[^\p{L}\p{N}]/gu, '').slice(0, 2).toUpperCase() || '?';

/** « 1 carte » / « 3 cartes ». */
export const plural = (n, one, many) => `${num(n)} ${n > 1 ? many : one}`;

/** Hôte autorisé pour les visuels de cartes (le même que dans la politique CSP). */
const IMAGE_HOST = 'images.pokemontcg.io';

/**
 * Adresse d'image sûre : https, hôte attendu, sinon chaîne vide (l'image est alors masquée).
 * Une fiche de carte peut venir d'un inventaire importé : son adresse n'est jamais injectée telle quelle.
 */
export function imgUrl(u) {
  try {
    const url = new URL(String(u));
    return url.protocol === 'https:' && url.hostname === IMAGE_HOST ? url.href : '';
  } catch {
    return '';
  }
}
