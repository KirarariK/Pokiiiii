// Ce que la collection d'un joueur contient : espèces différentes, types, avancement des albums, cartes rares.
// Sert au carnet de défis et au classement « Collection ». Chaque carte compte pour une : une carte à 30 € et une
// carte à 1 000 € comptent pareil, donc ces mesures ne suivent pas l'argent dépensé. Seule la rareté se lit sur la
// cote (une échelle unique, voir rarityByValue) : une carte est « rare » ou mieux à partir d'un seuil de cote, pas
// d'après le palier du pack d'où elle sort.
//
// Un album est une extension. Il ne compte que ce qui peut exister dans la démo : les cartes que
// le coffre possède encore plus celles que le joueur détient déjà (prendre tout le catalogue
// rendrait chaque album inachevable). Une extension de moins de ALBUM_MIN cartes n'est pas un album.
// Une carte à révéler EXISTE (elle reste dans le « possible » de son extension, même si c'était le dernier
// exemplaire du coffre) sans être POSSÉDÉE : tant qu'elle n'est pas retournée, ni le total d'un album, ni sa
// progression, ni « album complet » ne bougent à cause d'elle (voir reachablePool dans collection-lib.js).

import { cardById, stockCards } from './catalog.js';
import { RARITIES, rarityByValue } from './data/packs.js';
import { OWNED } from './store.js';

/** Taille minimale d'un album : en dessous, « compléter » une extension ne voudrait rien dire. */
export const ALBUM_MIN = 8;
/** Rang de rareté à partir duquel une carte compte comme « rare » (voir RARITIES). */
const RARE_RANK = RARITIES.rare.rank;

/** Une carte est « rare » ou mieux selon sa cote, comme partout (rarityOf dans collection-lib.js). */
const isRare = (cents) => RARITIES[rarityByValue(cents)].rank >= RARE_RANK;

/**
 * Cote (centimes) à partir de laquelle une carte est « rare » ou mieux, lue sur rarityByValue pour ne pas la copier ici.
 * Recherche par dichotomie : rarityByValue ne monte qu'avec la cote.
 */
export const RARE_FROM = (() => {
  let lo = 0;
  let hi = 100_000_00;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (isRare(mid)) hi = mid;
    else lo = mid + 1;
  }
  return lo;
})();

const SUFFIX = /^(.*?)(-GX|-EX| ex| EX| GX| V-UNION| VMAX| VSTAR| V| BREAK| LV\.X| ★| δ| ◇| E4| GL| FB| G| C| 4| LEGEND| Prime| Star)$/;
const PREFIX = /^(?:M|Dark|Light|Radiant|Shining|Alolan|Galarian|Hisuian|Paldean|Mega|Crystal) /;

/**
 * Espèce d'une carte d'après son nom anglais : on retire les suffixes (ex, V, VMAX…), les formes
 * (Dark, Radiant…) et le dresseur (« Cynthia's »). Une carte de duo compte pour la première espèce.
 */
export function speciesOf(nameEn) {
  let base = String(nameEn).split(' & ')[0].trim();
  for (let i = 0; i < 3; i++) {
    const m = base.match(SUFFIX);
    if (!m || !m[1]) break;
    base = m[1];
  }
  return base.replace(PREFIX, '').replace(/^.+?['’]s /, '').trim();
}

/**
 * Cartes que le joueur possède encore (au coffre, en livraison ou livrées : la même définition que partout, OWNED)
 * et qu'il a déjà vues. Une carte achetée dont la révélation n'a pas eu lieu (`pending`) ne compte nulle part :
 * ni dans le classement ni dans les défis, sinon elles se trahiraient avant d'être retournées.
 * @param {Array<{uid?: string, status: string}>} cards
 * @param {string[]} [pending]  uid des cartes pas encore révélées
 */
export function heldCards(cards, pending = []) {
  const hidden = new Set(pending);
  return cards.filter((c) => OWNED.includes(c.status) && !hidden.has(c.uid));
}

/**
 * @param {Array<{cardId: string, status: string}>} cards  cartes du joueur (état du magasin)
 * @param {string[]} [pending]  uid des cartes pas encore révélées : elles ne comptent pas
 * @returns {{ species: number, types: number, albums: Array<{setId: string, name: string, owned: number, total: number, ratio: number}>, completed: number, bestAlbum: number, cards: number, rares: number }}
 */
export function collectionStats(cards, pending = []) {
  const held = heldCards(cards, pending);
  const species = new Set();
  const types = new Set();
  const ownedIds = new Set();
  for (const c of held) {
    const card = cardById(c.cardId);
    if (!card) continue;
    species.add(speciesOf(card.nameEn));
    if (card.type) types.add(card.type);
    ownedIds.add(card.id);
  }
  // Cartes possibles par extension : le coffre + ce que le joueur possède, cartes à révéler comprises (elles ont quitté
  // le coffre à l'achat : sans elles, l'extension perdrait une carte possible avant même la révélation).
  const possible = new Map();
  const add = (card) => {
    if (!possible.has(card.setId)) possible.set(card.setId, { name: card.set, ids: new Set() });
    possible.get(card.setId).ids.add(card.id);
  };
  for (const card of stockCards()) add(card);
  for (const c of cards) {
    if (!OWNED.includes(c.status)) continue;
    const card = cardById(c.cardId);
    if (card) add(card);
  }
  const albums = [];
  for (const [setId, { name, ids }] of possible) {
    if (ids.size < ALBUM_MIN) continue;
    let owned = 0;
    for (const id of ids) if (ownedIds.has(id)) owned += 1;
    if (owned) albums.push({ setId, name, owned, total: ids.size, ratio: owned / ids.size });
  }
  albums.sort((a, b) => b.ratio - a.ratio || b.owned - a.owned || a.name.localeCompare(b.name, 'fr'));
  return {
    species: species.size,
    types: types.size,
    albums,
    completed: albums.filter((a) => a.owned === a.total).length,
    bestAlbum: albums.length ? albums[0].ratio : 0,
    cards: held.length,
    /** Cartes de rareté « rare » ou mieux, la rareté se lisant sur la cote de la carte (et non sur le palier de son pack). */
    rares: held.filter((c) => isRare(c.value)).length,
  };
}
