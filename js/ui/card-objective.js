// « Vise une carte » : où elle sort, à quelle chance, ce que ça coûte en moyenne d'y viser, et la liste de souhaits.
//
// Tout est calculé sur les tables de tirage du moment (js/catalog.js). Le calcul de coût ne pousse pas à jouer :
// il montre au contraire que viser une carte précise coûte presque toujours plus que sa cote.

import { cardRef, dropsOfCard, packCardIds, stockCard } from '../catalog.js';
import { wishPlan } from '../collection-lib.js';
import { PACKS } from '../data/packs.js';
import { esc, eur, num, pctFine } from '../format.js';
import { icon } from '../icons.js';
import { drawableQty, qtyOf } from '../stock.js';
import { isWished, toggleWish } from '../store.js';
import { cardImage } from './card.js';
import { openModal, toast } from './modal.js';

/** Bouton « Je la veux » : ajoute la carte à la liste de souhaits (30 au plus). */
export function wishButton(cardId) {
  const on = isWished(cardId);
  return `<button class="btn btn--secondary wish-btn ${on ? 'is-on' : ''}" type="button" data-wish="${esc(cardId)}" aria-pressed="${on}">${icon('star', { size: 16 })}<span>${on ? 'Dans ma liste de souhaits' : 'Je la veux'}</span></button>`;
}

/** Branche les boutons « Je la veux » d'un conteneur. @param {(cardId: string, wished: boolean) => void} [after] @returns {() => void} débranchement */
export function wireWish(root, after) {
  const onClick = (e) => {
    const btn = e.target.closest('[data-wish]');
    if (!btn) return;
    const res = toggleWish(btn.dataset.wish);
    if (!res.ok) {
      toast(res.message, 'error');
      return;
    }
    btn.classList.toggle('is-on', res.wished);
    btn.setAttribute('aria-pressed', String(res.wished));
    btn.querySelector('span').textContent = res.wished ? 'Dans ma liste de souhaits' : 'Je la veux';
    toast(res.wished ? 'Ajoutée à ta liste de souhaits. On te le dira quand elle sera au coffre.' : 'Retirée de ta liste de souhaits.', 'info');
    after?.(btn.dataset.wish, res.wished);
  };
  root.addEventListener('click', onClick);
  return () => root.removeEventListener('click', onClick);
}

/**
 * Le calcul de coût pour 50 % de chances, sur le pack le moins cher à cet effet.
 * @param {import('../catalog.js').Card} card
 */
export function costSentence(card) {
  const [best] = wishPlan(card);
  if (!best) return '';
  const times = best.ratio >= 1.5 ? ` En moyenne, la décrocher revient à ${num(Math.round(best.mean / 100))} €, soit ${num(Math.round(best.ratio))} fois sa cote (${eur(card.value)}).` : '';
  return `Pour avoir 50 % de chances de la tirer, il faut compter environ <strong>${num(best.packs)} ${best.packs > 1 ? 'packs' : 'pack'} ${esc(best.pack.short)}</strong>, soit <strong>${eur(best.cost)}</strong>.${times} Ce sont des moyennes : le hasard peut faire mieux ou pire, et il ne se rattrape pas.`;
}

/**
 * Bloc « Où elle sort » d'une carte, avec le coût de viser et la liste de souhaits.
 * @param {import('../catalog.js').Card} card
 * @param {{ qty: number, evolutionOnly?: boolean, close?: boolean }} opts  qty : exemplaires au coffre
 */
export function objectiveHtml(card, { qty, evolutionOnly = false, close = true }) {
  const drops = dropsOfCard(card.id, PACKS);
  const closing = close ? ' data-close' : '';
  const where = drops.length
    ? `<ul class="where">${drops
        .map(
          ({ pack, p }) => `<li>
            <a href="#/packs/${pack.slug}"${closing}>${esc(pack.name)}<small>${eur(pack.price)}</small></a>
            <span><strong>${pctFine(p)}</strong><small>1 sur ${num(Math.round(1 / p))}</small></span>
          </li>`,
        )
        .join('')}</ul>
       <p class="small muted objective__cost">${costSentence(card)}</p>`
    : `<p class="muted">${qty ? (evolutionOnly ? `<strong>Évolution seulement</strong> : aucun pack ne la propose en ce moment, on ne peut l'obtenir qu'en misant une carte à l'<a href="#/evolution"${closing}>Évolution</a>.` : 'Aucun pack ne la propose en ce moment : elle est mise de côté pour un lot de giveaway.') : 'Elle ne peut sortir que si elle est au coffre. Mets-la dans ta liste de souhaits : on te le dira quand elle y entrera.'}</p>`;
  const evo = qty && drawableQty(card.id) > 0 ? `<a class="btn btn--ghost" href="#/evolution?cible=${encodeURIComponent(card.id)}"${closing}>${icon('chevrons-up', { size: 16 })}Viser en Évolution</a>` : '';
  return `<h3>Où elle sort</h3>${where}<div class="objective__actions">${wishButton(card.id)}${evo}</div>`;
}

/** Carte au coffre qu'aucune table de pack ne contient : seule l'Évolution permet de l'obtenir. */
export const isEvolutionOnly = (card) => qtyOf(card.id) > 0 && drawableQty(card.id) > 0 && !packCardIds(PACKS).has(card.id);

/**
 * Fiche d'une carte du catalogue ou d'un album : cote, présence au coffre, où elle sort, coût de viser, souhait.
 * @param {import('../catalog.js').Card} card
 * @param {{ onWish?: () => void }} [opts]  rappelée quand la liste de souhaits change
 */
export function openCardInfo(card, { onWish } = {}) {
  const shown = stockCard(card.id) || card;
  const qty = qtyOf(card.id);
  openModal({
    title: shown.name,
    size: 'lg',
    body: `<div class="detail">
      <div class="detail__art"><span class="detail__card">${cardImage(shown, { hi: true, lazy: false })}</span></div>
      <div class="detail__info">
        <p class="muted">${shown.name !== shown.nameEn ? `${esc(shown.nameEn)} · ` : ''}${esc(shown.set)} · ${esc(cardRef(shown))}</p>
        <p class="detail__value">${shown.value ? eur(shown.value) : 'Cote inconnue'}</p>
        <p>${qty ? `<span class="badge badge--stock">${icon('archive', { size: 13 })}×${num(qty)} au coffre</span>` : `<span class="badge badge--out">Pas au coffre</span>`}</p>
        ${objectiveHtml(shown, { qty, evolutionOnly: isEvolutionOnly(card) })}
      </div>
    </div>`,
    onMount: (el) => wireWish(el, () => onWish?.()),
  });
}
