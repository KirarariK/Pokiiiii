// Rail des cartes d'une ouverture de plusieurs packs : une case par carte, vide tant que la
// carte n'est pas révélée, puis une miniature à la couleur de sa rareté avec sa cote.
// Toucher une miniature rouvre la carte (revente, livraison).

import { RARITIES } from '../data/packs.js';
import { rarityOf } from '../collection-lib.js';
import { esc, eur, imgUrl } from '../format.js';
import { icon } from '../icons.js';

/** Libellé lu par un lecteur d'écran pour une case révélée. */
function labelOf(i, total, owned, card) {
  const status = owned.status === 'vendue' ? ', revendue' : owned.status === 'livraison' ? ', en livraison' : '';
  return `Carte ${i + 1} sur ${total} : ${card.name}, ${RARITIES[rarityOf(owned)]?.label.toLowerCase() ?? ''}, cote ${eur(owned.value)}${status}. Ouvrir la carte.`;
}

/**
 * Contenu d'une case du rail.
 * @param {number} i  place de la carte dans l'ouverture (à partir de 0)
 * @param {number} total
 * @param {object | null} owned  carte possédée, ou null tant qu'elle n'est pas révélée
 * @param {object | null} card   fiche du catalogue
 */
export function slotInner(i, total, owned, card) {
  if (!owned || !card) {
    return `<span class="rail__empty" aria-hidden="true">${i + 1}</span><span class="sr-only">Carte ${i + 1} sur ${total} : pas encore révélée</span>`;
  }
  const tag =
    owned.status === 'vendue'
      ? `<span class="rail__tag">${icon('check', { size: 11 })}Revendue</span>`
      : owned.status === 'livraison'
        ? `<span class="rail__tag">${icon('truck', { size: 11 })}Livraison</span>`
        : '';
  return `<button class="rail__btn" type="button" data-rail="${i}" aria-label="${esc(labelOf(i, total, owned, card))}">
    <img src="${esc(imgUrl(card.img))}" alt="" width="245" height="342" draggable="false" decoding="async">
    <span class="rail__val" aria-hidden="true">${eur(owned.value)}</span>${tag}
  </button>`;
}

/** Attributs de la case : sa rareté (couleur) et son état. */
export function slotAttrs(owned) {
  if (!owned) return { rarity: '', state: '' };
  return { rarity: rarityOf(owned), state: owned.status === 'coffre' ? 'kept' : owned.status };
}

/**
 * Le rail entier.
 * @param {{ owned: object | null, card: object | null }[]} slots  une entrée par carte de l'ouverture
 */
export function railHtml(slots) {
  const total = slots.length;
  return slots
    .map(({ owned, card }, i) => {
      const a = slotAttrs(owned);
      return `<li class="rail__slot ${owned ? 'is-revealed' : ''}" data-slot="${i}" ${a.rarity ? `data-rarity="${esc(a.rarity)}"` : ''} ${a.state ? `data-state="${esc(a.state)}"` : ''}>${slotInner(i, total, owned, card)}</li>`;
    })
    .join('');
}
