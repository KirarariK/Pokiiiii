// Récapitulatif d'une ouverture de plusieurs packs, et ligne de garantie de rachat.
//
// Tous les chiffres sont calculés sur l'état du compte (cotes, rachats, achats) : rien
// n'est écrit en dur. Le ton reste sobre : une ouverture qui ne rembourse pas son prix le
// dit en clair, sans couleur d'alerte ni animation.

import { RULES } from '../config.js';
import { cardById, cardRef } from '../catalog.js';
import { rarityOf } from '../collection-lib.js';
import { esc, eur, num, pct, plural } from '../format.js';
import { icon } from '../icons.js';
import { activitySince, buybackOf, ownedByUid } from '../store.js';
import { cardImage, cardTile, rarityBadge } from './card.js';
import { deadlineInline } from './countdown.js';
import { bilanStart, perspectiveOf, ratioLabel } from './opening-logic.js';

const signed = (cents) => `${cents >= 0 ? '+' : '−'}${eur(Math.abs(cents))}`;

/**
 * Ligne de garantie de rachat. L'échéance est une HEURE FIXE (« jusqu'à 14:32 »), pas un
 * chronomètre à la seconde : la règle (taux plein pendant 10 min) ne change pas, seule sa
 * présentation perd son effet de pression. Tout le texte est dans un seul <span> pour que
 * la ponctuation reste collée aux mots.
 */
export function lockLine(lockUntil) {
  const now = Math.round(RULES.buybackRate * 100);
  const later = Math.round(RULES.buybackLaterRate * 100);
  return `<p class="lock">${icon('clock', { size: 16 })}<span>Rachat à ${now}&nbsp;% garanti jusqu'à ${deadlineInline(lockUntil, 'lock__time')} (${RULES.buybackLockMinutes}&nbsp;min après l'achat), puis ${later}&nbsp;%.</span></p>`;
}

/** Ce que rapporte une carte au rachat : le montant déjà crédité si elle est revendue, sinon le rachat d'aujourd'hui. */
const returnedBy = (owned) => (owned.status === 'vendue' ? owned.soldFor ?? 0 : buybackOf(owned));

/**
 * Écart au prix payé, au rachat immédiat : vert seulement s'il est positif.
 * Une cote supérieure au prix dont le rachat ne rembourse pas reste sans couleur ni fête.
 */
function gainHint(gain, value, paid) {
  const rate = Math.round(RULES.buybackRate * 100);
  if (gain >= 0) return `<span class="stat__hint pos">+${eur(gain)} au rachat immédiat, par rapport au prix payé</span>`;
  if (value >= paid) return `<span class="stat__hint">Cote supérieure au prix payé, mais le rachat à ${rate} % rend ${eur(-gain)} de moins</span>`;
  return `<span class="stat__hint">−${eur(-gain)} au rachat immédiat, par rapport au prix payé</span>`;
}

/** Bouton de revente d'une carte, ou son état si elle n'est plus au coffre. */
function sellOrStatus(owned) {
  if (owned.status === 'coffre') return `<button class="btn btn--secondary btn--sm btn--block" type="button" data-sell="${esc(owned.uid)}">Revendre ${eur(buybackOf(owned))}</button>`;
  if (owned.status === 'vendue') return `<span class="tile__status">${icon('check', { size: 14 })}Revendue ${eur(owned.soldFor)}</span>`;
  return `<span class="tile__status">${icon('truck', { size: 14 })}En livraison</span>`;
}

/** La meilleure carte, en grand : sa lueur de rareté, son multiple du prix du pack. */
function featuredHtml({ owned, card }, price) {
  const p = perspectiveOf({ value: owned.value, price, buyback: returnedBy(owned) });
  // Le multiple n'est mis en avant que si le rachat rembourse le pack ; sinon, une part du prix, sans fête.
  const line =
    p.kind === 'win'
      ? `<p class="best__ratio"><strong>${ratioLabel(p.ratio)}</strong> le prix du pack</p>`
      : `<p class="best__ratio best__ratio--low">${pct(p.ratio * 100)} du prix du pack</p>`;
  return `
    <article class="best" data-rarity="${esc(rarityOf(owned))}" aria-label="Meilleure carte de l'ouverture">
      <div class="best__art">${cardImage(card, { hi: true, lazy: false })}</div>
      <div class="best__info">
        <p class="best__eyebrow">${icon('star', { size: 16 })}Meilleure carte de l'ouverture</p>
        ${rarityBadge(rarityOf(owned), 'badge--lg')}
        <h2 class="best__name">${esc(card.name)}</h2>
        <p class="best__meta">${esc(card.set)} · ${esc(cardRef(card))}</p>
        <p class="best__value">${eur(owned.value)}<small>cote indicative</small></p>
        ${line}
        <div class="best__action">${sellOrStatus(owned)}</div>
      </div>
    </article>`;
}

/**
 * @param {{ session: object[], pack: object, order: object, lockUntil: number, sessionStart: number }} p
 *   session : cartes de la commande, dans l'ordre du tirage
 */
export function summaryHtml({ session, pack, order, lockUntil, sessionStart }) {
  const rows = session.map((o) => ({ owned: ownedByUid(o.uid) || o, card: cardById(o.cardId) })).filter((r) => r.card);
  if (!rows.length) return '';
  const kept = rows.filter((r) => r.owned.status === 'coffre');
  const totalValue = rows.reduce((s, r) => s + r.owned.value, 0);
  const keptBuyback = kept.reduce((s, r) => s + buybackOf(r.owned), 0);
  // La meilleure carte : à cote égale, la première tirée.
  const best = rows.reduce((top, r) => (!top || r.owned.value > top.owned.value ? r : top), null);
  const others = rows.filter((r) => r !== best).sort((a, b) => b.owned.value - a.owned.value);
  const locked = Date.now() < lockUntil;
  // Ce que rend le rachat de toute la commande, au tarif du moment (cartes déjà revendues : le montant crédité).
  const immediate = rows.reduce((s, r) => s + returnedBy(r.owned), 0);
  const gain = immediate - order.total;
  // Le bilan « depuis ton arrivée » compte toujours la commande affichée juste au-dessus, même si le début de
  // session est plus récent qu'elle (rechargement, stockage de l'onglet indisponible).
  const since = activitySince(bilanStart(sessionStart, order.at));

  return `
  <section class="summary">
    <header class="page-head">
      <span class="page-head__ico">${icon(gain >= 0 ? 'party-popper' : 'package-open', { size: 24 })}</span>
      <div class="page-head__text">
        <h1 tabindex="-1" data-focus>Ton ouverture</h1>
        <p class="page-head__lead">${num(order.qty)} × ${esc(pack.name)} · payé ${eur(order.total)}</p>
      </div>
    </header>

    ${featuredHtml(best, pack.price)}

    <div class="stats">
      <div class="stat"><span class="stat__label">${icon('receipt', { size: 16 })}Payé</span><strong class="stat__value">${eur(order.total)}</strong><span class="stat__hint">${num(order.qty)} × ${eur(pack.price)}</span></div>
      <div class="stat"><span class="stat__label">${icon('gem', { size: 16 })}Cote totale</span><strong class="stat__value">${eur(totalValue)}</strong>${gainHint(gain, totalValue, order.total)}</div>
      <div class="stat"><span class="stat__label">${icon('hand-coins', { size: 16 })}Rachat des cartes gardées</span><strong class="stat__value">${eur(keptBuyback)}</strong><span class="stat__hint">${Math.round((locked ? RULES.buybackRate : RULES.buybackLaterRate) * 100)} % de la cote</span></div>
    </div>

    ${
      others.length
        ? `<div class="tile-grid tile-grid--5">${others.map(({ owned, card }) => cardTile(card, { rarity: rarityOf(owned), value: owned.value, extra: sellOrStatus(owned) })).join('')}</div>`
        : ''
    }

    ${locked && kept.length ? lockLine(lockUntil) : ''}

    <div class="summary__actions">
      ${kept.length > 1 ? `<button class="btn btn--secondary" type="button" data-sell-all>${icon('hand-coins', { size: 18 })}Tout revendre — ${eur(keptBuyback)}</button>` : ''}
      <a class="btn btn--primary" href="#/collection">${icon('archive', { size: 18 })}Voir ma collection</a>
      <a class="btn btn--secondary" href="#/packs/${esc(pack.slug)}">${icon('package', { size: 18 })}Revoir le ${esc(pack.name)}</a>
    </div>
    <p class="opening__arm opening__arm--page" data-arm-note role="status"></p>

    <section class="bilan panel panel--pad" aria-labelledby="bilan-title">
      <h2 id="bilan-title" class="bilan__title">${icon('scale', { size: 18 })}Bilan</h2>
      <dl class="kv">
        <div><dt>Cette ouverture</dt><dd>${plural(order.qty, 'pack', 'packs')} pour ${eur(order.total)} · rachat de toutes les cartes ${eur(immediate)} · <strong>${signed(gain)}</strong></dd></div>
        <div><dt>Depuis ton arrivée</dt><dd>dépensé ${eur(since.spent)} · reçu en reventes ${eur(since.received)} · <strong>${signed(since.net)}</strong></dd></div>
      </dl>
      <p class="muted small">Ces montants sont calculés sur tes achats et tes reventes. Une limite de dépenses ou une pause se règlent dans les <a href="#/parametres">paramètres</a>.</p>
    </section>

    <p class="center small muted">${icon('shield-check', { size: 14 })} Chaque tirage est vérifiable : <a href="#/equite">voir mes tickets</a></p>
  </section>`;
}
