// Communauté SIMULÉE pour la démonstration : joueurs fictifs, classements et
// flux d'activité générés de façon déterministe. Rien ici ne correspond à de
// vrais comptes ni à de vraies ouvertures ; l'interface le signale.
// En production, ces fonctions sont remplacées par des appels à l'API.

import { PACKS, packBySlug } from './packs.js';
import { packAvailable } from '../catalog.js';
import { drawFromPack } from '../draw.js';
import { intFrom, seeded } from '../rng.js';

/**
 * Étiquetage de la preuve sociale. Tout ce que ce module produit est simulé : les tirages sont de vrais
 * tirages de la table du pack (mêmes probabilités qu'un achat), mais les joueurs, leurs pseudos et leurs
 * heures sont fictifs. La phrase est affichée en clair (pas dans une infobulle, inactive au toucher).
 */
export const SIMULATED_NOTE = "Ouvertures simulées : de vrais tirages de la table du pack, attribués à des pseudos fictifs. Aucun de ces joueurs n'existe.";
export const SIMULATED_LABEL = 'Simulé';

const PSEUDOS = [
  'Nox', 'Brumeo', 'CapitaineHolo', 'LuneRousse', 'Tibo_TCG', 'Krokmou77', 'PixelBaie', 'Mistral', 'ZenoCartes', 'Odyssee',
  'RaveDeRares', 'Kiwi_Sleeve', 'DocteurFoil', 'Azur', 'PetitTonnerre', 'Sakado', 'MaitreClasseur', 'Brioche', 'VoltFace', 'Soleil_Vert',
  'TopdeckLea', 'Nacre', 'GrandBazar', 'Yuzu', 'Sleevy', 'Kairo', 'MamieHolo', 'Fenouil', 'ArcEnCiel', 'Quartz',
  'Loutre', 'Minuit', 'Boreal', 'Pampa', 'Cactus', 'Ombrelle', 'Tsuki', 'Ravioli', 'Gribouille', 'Zebre',
];

/** Points du premier du classement de dépense simulé : une échelle modeste, sans montant hors de portée. */
const SPEND_TOP = { monthly: 2400, total: 9600 };

/**
 * Classement de dépense simulé. `period` : 'monthly' (repart de zéro chaque mois) ou 'total'.
 * Il n'est montré qu'aux joueurs qui ont choisi d'apparaître dans les classements.
 */
export function communityRanking(period, now = Date.now()) {
  const d = new Date(now);
  const month = `${d.getFullYear()}-${d.getMonth() + 1}`;
  const next = seeded(period === 'monthly' ? `rank:${month}` : 'rank:total');
  const daysInMonth = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  const progress = period === 'monthly' ? Math.max(0.08, d.getDate() / daysInMonth) : 1;
  const top = SPEND_TOP[period === 'monthly' ? 'monthly' : 'total'];
  const order = PSEUDOS.map((p) => [next(), p]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
  return order.slice(0, 30).map((pseudo, i) => ({
    pseudo,
    points: Math.max(40, Math.round(top * progress * Math.pow(0.82, i) * (0.86 + next() * 0.28))),
  })).sort((a, b) => b.points - a.points);
}

/**
 * Collectionneurs simulés : espèces différentes possédées, albums complétés et cartes rares. Ce classement ne dépend
 * pas de la cote des cartes, donc pas de l'argent dépensé : une carte à 5 € et une carte à 1 000 € comptent
 * pareil. Stable d'un rechargement à l'autre (graine fixe).
 * @returns {Array<{pseudo: string, species: number, albums: number, rares: number}>}
 */
export function communityCollectors() {
  const next = seeded('collectors:v1');
  const order = PSEUDOS.map((p) => [next(), p]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
  return order.slice(0, 30).map((pseudo, i) => {
    const species = Math.max(3, Math.round(120 * Math.pow(0.91, i) * (0.88 + next() * 0.24)));
    return { pseudo, species, albums: Math.floor(species / (30 + next() * 25)), rares: Math.round(species * (0.12 + next() * 0.3)) };
  });
}

const SLOT = 7 * 60_000; // un créneau de 7 minutes contient au plus une ouverture

/**
 * Dernières ouvertures simulées, de la plus récente à la plus ancienne.
 * Stable d'un rechargement à l'autre : chaque créneau horaire donne toujours
 * le même résultat.
 * @param {string|null} slug  limiter à un pack, ou null pour tous
 */
export function recentOpenings(slug, count, now = Date.now()) {
  const out = [];
  let slot = Math.floor(now / SLOT);
  for (let guard = 0; out.length < count && guard < 400; guard++, slot--) {
    const next = seeded(`open:${slug || '*'}:${slot}`);
    if (next() > (slug ? 0.42 : 0.8)) continue;
    const at = slot * SLOT + Math.floor(next() * SLOT);
    if (at > now) continue;
    const pack = slug ? packBySlug(slug) : PACKS[Math.floor(next() * PACKS.length)];
    const pseudo = PSEUDOS[Math.floor(next() * PSEUDOS.length)];
    if (!pack || !packAvailable(pack)) continue;
    const { card, rarity } = drawFromPack(pack, intFrom(next));
    out.push({ at, pseudo, pack, card, rarity });
  }
  return out;
}

const GSLOT = 11 * 60_000;

/**
 * Activité simulée d'un giveaway : inscriptions (gratuites) et ouvertures de packs, de la plus récente à la plus ancienne.
 * Le ticket gratuit est unique par compte : dans le flux, un pseudo ne le prend qu'une fois (sa première apparition, la
 * plus ancienne ; ses autres lignes sont des ouvertures de pack). Les tirages du générateur restent les mêmes : seuls les
 * types changent, jamais les heures ni les pseudos.
 */
export function giveawayActivity(giveaway, count, now = Date.now()) {
  const out = [];
  let slot = Math.floor(Math.min(now, giveaway.end) / GSLOT);
  for (let guard = 0; out.length < count && guard < 400; guard++, slot--) {
    const next = seeded(`gw:${giveaway.id}:${slot}`);
    if (next() > 0.7) continue;
    const at = slot * GSLOT + Math.floor(next() * GSLOT);
    if (at > now || at < giveaway.start) continue;
    const pseudo = PSEUDOS[Math.floor(next() * PSEUDOS.length)];
    out.push({ at, pseudo, type: next() < 0.6 ? 'join' : 'open' });
  }
  // Du plus ancien au plus récent : le premier « ticket gratuit » d'un pseudo reste, les suivants deviennent des ouvertures.
  const joined = new Set();
  for (let i = out.length - 1; i >= 0; i--) {
    if (out[i].type !== 'join') continue;
    if (joined.has(out[i].pseudo)) out[i].type = 'open';
    else joined.add(out[i].pseudo);
  }
  return out;
}

/** Nombre de participants simulés : croît régulièrement pendant le giveaway. Chacun a un ticket gratuit. */
export function giveawayParticipants(giveaway, now = Date.now()) {
  const elapsed = Math.max(0, Math.min(now, giveaway.end) - giveaway.start);
  return 64 + Math.floor(elapsed / (52 * 60_000));
}

/** Packs vendus (simulés) pour un giveaway : le compteur monte régulièrement pendant sa durée. */
export function giveawayTickets(giveaway, now = Date.now()) {
  const elapsed = Math.max(0, Math.min(now, giveaway.end) - giveaway.start);
  // Rythme cohérent avec le modèle économique : environ 500 packs événement par mois.
  return 40 + Math.floor(elapsed / (90 * 60_000));
}

let entriesCache = { key: '', value: null };

/**
 * Participants simulés d'un giveaway, avec leurs tickets : un ticket gratuit chacun, plus les tickets
 * des packs vendus, répartis au hasard (mais toujours de la même façon) entre eux. Le total est donc
 * toujours participants + packs vendus : jamais moins de tickets que de participants.
 * Les noms portent un « # » que ne peut pas contenir un vrai pseudo : aucune collision avec le joueur.
 * @returns {{ entries: Array<{pseudo: string, tickets: number}>, participants: number, packs: number, buyers: number }}
 *   entrées triées par pseudo (ordre des codes, identique partout)
 */
export function simulatedEntries(giveaway, now = Date.now()) {
  const participants = giveawayParticipants(giveaway, now);
  const packs = giveawayTickets(giveaway, now);
  const key = `${giveaway.id}:${participants}:${packs}`;
  if (entriesCache.key === key) return entriesCache.value;
  const names = seeded(`gw-names:${giveaway.id}`);
  const base = PSEUDOS.map((p) => [names(), p]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
  const tickets = new Array(participants).fill(1);
  const owner = seeded(`gw-owners:${giveaway.id}`);
  for (let j = 0; j < packs; j++) tickets[Math.floor(owner() * participants)] += 1;
  const entries = tickets.map((n, k) => ({ pseudo: `${base[k % base.length]}#${Math.floor(k / base.length) + 1}`, tickets: n }));
  entries.sort((a, b) => (a.pseudo < b.pseudo ? -1 : a.pseudo > b.pseudo ? 1 : 0));
  const value = { entries, participants, packs, buyers: tickets.filter((n) => n > 1).length };
  entriesCache = { key, value };
  return value;
}
