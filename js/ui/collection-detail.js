// Fiche d'une carte de la collection : prix du jour et calcul du rachat, coût du pack d'origine,
// filiation d'Évolution et état de livraison.

import { cardById, cardRef } from '../catalog.js';
import { originLabel, rarityOf, shipmentNumber, shipmentState } from '../collection-lib.js';
import { RARITIES, packBySlug } from '../data/packs.js';
import { dateFr, esc, eur, num } from '../format.js';
import { icon } from '../icons.js';
import { bonusStatus, canShip, getState, isPending, ownedByUid, valueInfo } from '../store.js';
import { cardImage, rarityBadge } from './card.js';
import { basisSentence, priceLines, ratePct } from './collection-bits.js';
import { openShipping, sellFlow } from './collection-flows.js';
import { attachTilt } from './effects.js';
import { openModal } from './modal.js';
import { receiptHref } from './roll-view.js';

/** Lien vers la fiche d'une autre carte du joueur (la fenêtre se ferme, la page ouvre la fiche). */
const cardLink = (owned, label) => `<a href="#/collection?carte=${encodeURIComponent(owned.uid)}" data-close>${esc(label)}</a>`;

/** Lignes de filiation : d'où vient la carte si elle sort d'une Évolution, ce qu'elle est devenue sinon. */
function lineage(owned, state) {
  const name = (c) => cardById(c.cardId)?.name || 'carte';
  const lines = [];
  const parent = owned.from ? ownedByUid(owned.from) : null;
  if (parent) lines.push(`<div><dt>Issue de</dt><dd>${cardLink(parent, name(parent))} <span class="muted">(misée, cote ${eur(parent.value)})</span></dd></div>`);
  const child = state.cards.find((c) => c.from === owned.uid);
  if (owned.status === 'evoluee') lines.push(`<div><dt>A évolué en</dt><dd>${child ? `${cardLink(child, name(child))} <span class="muted">(cote ${eur(child.value)})</span>` : 'une carte plus cotée'}</dd></div>`);
  if (owned.status === 'perdue') {
    const aimed = owned.toId ? cardById(owned.toId) : null;
    lines.push(`<div><dt>Perdue en Évolution</dt><dd>${aimed ? `elle visait ${esc(aimed.name)}` : 'la tentative a échoué'}</dd></div>`);
  }
  return lines.join('');
}

/**
 * Ouvre la fiche d'une carte du joueur.
 * @param {string} uid
 * @param {() => void} done  appelée après une revente ou une demande de livraison
 */
export function openCardDetail(uid, done) {
  const owned = ownedByUid(uid);
  const card = owned && cardById(owned.cardId);
  // Une carte pas encore révélée n'a pas de fiche : on ne la montre pas.
  if (!card || isPending(uid)) return;
  const state = getState();
  const pack = packBySlug(owned.pack);
  const inVault = owned.status === 'coffre';
  const info = valueInfo(owned);
  const shipment = owned.shipmentId ? state.shipments.find((s) => s.id === owned.shipmentId) : null;
  let untilt = () => {};

  openModal({
    title: card.name,
    size: 'lg',
    body: `<div class="detail detail--coll" data-rarity="${esc(rarityOf(owned))}">
      <div class="detail__art"><span class="detail__card" data-tilt>${cardImage(card, { hi: true, lazy: false })}<span class="holo" aria-hidden="true"></span></span></div>
      <div class="detail__info">
        <p class="detail__rarity">${rarityBadge(rarityOf(owned), 'badge--lg')}<small class="muted">rareté selon la cote</small></p>
        ${inVault ? `<dl class="kv kv--price">${priceLines(info)}</dl><p class="small muted">${basisSentence(info)}</p>` : ''}
        <dl class="kv">
          <div><dt>Extension</dt><dd>${esc(card.set)}</dd></div>
          <div><dt>Référence</dt><dd>${esc(cardRef(card))}</dd></div>
          <div><dt>Rareté imprimée</dt><dd>${esc(card.tcgRarity)}</dd></div>
          <div><dt>Nom imprimé</dt><dd>${esc(card.nameEn)}</dd></div>
          <div><dt>Obtenue le</dt><dd>${dateFr(owned.at)} · ${esc(originLabel(owned.pack))}</dd></div>
          ${pack ? `<div><dt>Palier du pack</dt><dd>${esc(RARITIES[owned.rarity]?.label || '')} <span class="muted">(propre à ${esc(pack.short)})</span></dd></div>` : ''}
          ${pack ? `<div><dt>Coût du pack</dt><dd>${eur(pack.price)} <span class="muted">→ cette carte ${eur(owned.value)}</span></dd></div>` : ''}
          ${owned.roll ? `<div><dt>Tirage</dt><dd>ticket n° ${num(owned.roll.ticket)} · <a href="${receiptHref(owned.roll)}" data-close>vérifier</a></dd></div>` : ''}
          ${lineage(owned, state)}
          ${owned.status === 'vendue' ? `<div><dt>Revendue</dt><dd>${eur(owned.soldFor)} le ${dateFr(owned.soldAt)}${owned.soldRate ? ` <span class="muted">(${ratePct(owned.soldRate)})</span>` : ''}</dd></div>` : ''}
          ${owned.status === 'livraison' || owned.status === 'livree' ? `<div><dt>Livraison</dt><dd>${esc(shipmentState(shipment, dateFr))}${shipment ? ` · ${esc(shipmentNumber(shipment))}` : ''} · <a href="#/livraisons" data-close>suivre</a></dd></div>` : ''}
        </dl>
        <a class="detail__where" href="#/cartes?q=${encodeURIComponent(card.name)}" data-close>${icon('library', { size: 15 })}Voir où elle sort</a>
      </div>
    </div>`,
    footer: inVault
      ? `<a class="btn btn--ghost" href="#/evolution?carte=${encodeURIComponent(owned.uid)}" data-close>${icon('chevrons-up', { size: 16 })}Faire évoluer</a>
         ${canShip(owned) ? `<button class="btn btn--secondary" type="button" data-detail-ship>${icon('truck', { size: 16 })}Faire livrer</button>` : `<span class="muted small">${icon('truck', { size: 14 })} Livraison possible une fois le bonus joué : encore ${eur(bonusStatus().wagerLeft)} de mises</span>`}
         <button class="btn btn--primary" type="button" data-detail-sell>${icon('hand-coins', { size: 16 })}Revendre ${eur(info.buyback)}</button>`
      : '',
    onMount(el, close) {
      untilt = attachTilt(el.querySelector('[data-tilt]'), 12);
      el.querySelector('[data-detail-sell]')?.addEventListener('click', async () => {
        close();
        await sellFlow([uid], done);
      });
      el.querySelector('[data-detail-ship]')?.addEventListener('click', () => {
        close();
        openShipping([uid], done);
      });
    },
    onClose: () => untilt(),
  });
}
