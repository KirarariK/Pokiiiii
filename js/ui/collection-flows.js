// Revente et livraison depuis la collection : fenêtres qui disent exactement ce qu'elles engagent.

import { RULES } from '../config.js';
import { rowsOf } from '../collection-lib.js';
import { dayMonthFr, esc, eur, eurShort, pct, plural } from '../format.js';
import { icon } from '../icons.js';
import { bonusStatus, canShip, getState, isPending, ownedByUid, requestShipment, sellCards, shippingFee, shippingInsurance, withdrawable } from '../store.js';
import { cardImage } from './card.js';
import { hourFr, ratePct } from './collection-bits.js';
import { sfx } from './effects.js';
import { confirmDialog, openModal, toast } from './modal.js';
import { openTopup } from './topup.js';

/** Cartes du coffre qu'on peut revendre ou expédier : révélées, encore au coffre. */
export const pickable = (uids, now = Date.now()) =>
  rowsOf(
    uids.map(ownedByUid).filter((o) => o && o.status === 'coffre' && !isPending(o.uid)),
    now,
  );

/** « 2 cartes à 85 % » regroupées par taux, avec l'heure de fin de garantie pour celles qui sont encore à plein tarif. */
export function ratesSentence(rows) {
  const groups = new Map();
  for (const r of rows) groups.set(r.info.rate, [...(groups.get(r.info.rate) || []), r]);
  const parts = [...groups.entries()]
    .sort((a, b) => b[0] - a[0])
    .map(([rate, list]) => {
      const locked = list.filter((r) => r.info.locked);
      const until = locked.length ? ` (garantie de prix jusqu'à ${hourFr(Math.min(...locked.map((r) => r.info.lockUntil)))}${locked.length > 1 ? ' pour la première' : ''})` : '';
      return `${plural(list.length, 'carte', 'cartes')} à ${ratePct(rate)}${until}`;
    });
  return parts.join(', ');
}

/**
 * Revente : liste chaque carte avec son calcul, la somme créditée et les taux appliqués. Le montant est recalculé
 * à la confirmation : si la garantie de prix a pris fin pendant que la fenêtre était ouverte, on le dit au lieu de
 * créditer une autre somme que celle qui était affichée.
 * @param {string[]} uids
 * @param {() => void} done  appelée après une revente
 */
export async function sellFlow(uids, done) {
  const now = Date.now();
  const rows = pickable(uids, now);
  if (!rows.length) return;
  const total = rows.reduce((s, r) => s + r.info.buyback, 0);
  const lower = rows.filter((r) => r.info.base === 'jour').length;
  const ok = await confirmDialog({
    title: rows.length > 1 ? 'Revendre ces cartes ?' : 'Revendre cette carte ?',
    confirm: `Revendre pour ${eur(total)}`,
    body: `<p>${plural(rows.length, 'carte quittera', 'cartes quitteront')} ton coffre et <strong>${eur(total)}</strong> seront crédités sur ton solde.</p>
      <ul class="sell-list">
        ${rows
          .map(
            ({ card, info }) => `<li>
              <span class="sell-list__name"><b>${esc(card.name)}</b><small>${esc(card.set)}</small></span>
              <span class="sell-list__calc">${ratePct(info.rate)} de ${eur(info.held)}</span>
              <strong>${eur(info.buyback)}</strong>
            </li>`,
          )
          .join('')}
      </ul>
      <p class="small muted">${ratesSentence(rows)}.${lower ? ` ${plural(lower, 'carte a', 'cartes ont')} une cote du jour plus basse que celle du tirage : c'est elle qui sert de base.` : ''}</p>
      <p class="small muted">La revente est définitive.</p>`,
  });
  if (!ok) return;
  // Le taux a pu changer pendant que la fenêtre était ouverte : on ne crédite jamais une autre somme que celle affichée.
  const again = pickable(uids);
  const total2 = again.reduce((s, r) => s + r.info.buyback, 0);
  if (total2 !== total) {
    toast(`Le montant a changé pendant que tu hésitais (${eur(total)} → ${eur(total2)}) : vérifie-le avant de confirmer.`, 'info', 6000);
    await sellFlow(uids, done);
    return;
  }
  const res = sellCards(again.map((r) => r.owned.uid));
  if (!res.ok) {
    toast(res.message, 'error');
    return;
  }
  sfx.coins();
  toast(`${plural(res.count, 'carte revendue', 'cartes revendues')} : +${eur(res.total)}.`, 'success');
  done?.();
}

/** Détail des frais d'une destination, ligne par ligne : la somme égale shippingFee. */
function feeLines(zone, n, value) {
  const z = RULES.shipping[zone];
  const base = z.base;
  const extra = z.perExtraCard * Math.max(0, n - 1);
  const insurance = shippingInsurance(value);
  return { base, extra, insurance, total: shippingFee(zone, n, value), z };
}

/**
 * Demande de livraison : les cartes expédiées, le détail des frais en tête, le solde après frais,
 * et ce que coûte une carte de plus.
 * @param {string[]} uids
 * @param {() => void} done  appelée après une demande
 */
export function openShipping(uids, done) {
  const rows = pickable(uids);
  if (!rows.length) return;
  if (rows.some((r) => !canShip(r.owned))) {
    toast("Une carte payée avec un bonus ne s'expédie qu'une fois le bonus joué. D'ici là, tu peux la garder au coffre ou la revendre.", 'info');
    return;
  }
  const zones = Object.entries(RULES.shipping);
  const n = rows.length;
  const value = rows.reduce((sum, r) => sum + r.owned.value, 0);
  const shown = rows.slice(0, 8);

  openModal({
    title: 'Demander la livraison',
    body: `<form class="form" data-ship-form novalidate>
      <div class="ship-cards" aria-label="Cartes expédiées">
        ${shown.map(({ card }) => `<span class="ship-cards__img" title="${esc(card.name)}">${cardImage(card)}</span>`).join('')}
        ${rows.length > shown.length ? `<span class="ship-cards__more">+${rows.length - shown.length}</span>` : ''}
      </div>
      <p class="muted">${plural(n, 'carte sera retirée', 'cartes seront retirées')} du coffre, emballée${n > 1 ? 's' : ''} et envoyée${n > 1 ? 's' : ''} en suivi. Cote expédiée : <strong>${eur(value)}</strong>.</p>
      <div class="field">
        <label for="ship-zone">Destination</label>
        <select class="input" id="ship-zone" name="zone">
          ${zones.map(([key, z]) => `<option value="${key}">${esc(z.label)}</option>`).join('')}
        </select>
      </div>
      <dl class="kv ship-fees" aria-live="polite">
        <div><dt>Forfait</dt><dd data-fee="base"></dd></div>
        <div><dt>Cartes supplémentaires</dt><dd data-fee="extra"></dd></div>
        <div data-fee-row="insurance"><dt>Envoi en valeur déclarée</dt><dd data-fee="insurance"></dd></div>
        <div class="ship-fees__total"><dt>Frais de livraison</dt><dd><strong data-fee="total"></strong></dd></div>
        <div><dt>Solde après frais</dt><dd data-fee="after"></dd></div>
        <div><dt>Délai annoncé</dt><dd data-fee="delay"></dd></div>
      </dl>
      <p class="small muted" data-fee-more></p>
      <p class="small muted" data-fee-insurance-note hidden>Envoi en valeur déclarée : ${pct(RULES.shippingInsurance.rate * 100)} de la cote expédiée au-delà de ${eurShort(RULES.shippingInsurance.from)}. Dans tous les cas, la perte et la casse restent à la charge du vendeur jusqu'à la remise du colis.</p>
      <p class="note note--demo">${icon('info', { size: 16 })}<span><strong>Démonstration :</strong> rien n'est expédié. N'entre pas ta vraie adresse : elle resterait en clair dans ce navigateur.</span></p>
      <div class="field"><label for="ship-name">Nom complet</label><input class="input" id="ship-name" name="name" autocomplete="name" required maxlength="80"></div>
      <div class="field"><label for="ship-line1">Adresse</label><input class="input" id="ship-line1" name="line1" autocomplete="address-line1" required maxlength="120"></div>
      <div class="field"><label for="ship-line2">Complément <span class="muted">(facultatif)</span></label><input class="input" id="ship-line2" name="line2" autocomplete="address-line2" maxlength="120"></div>
      <div class="field-row">
        <div class="field"><label for="ship-zip">Code postal</label><input class="input" id="ship-zip" name="zip" autocomplete="postal-code" required maxlength="12" inputmode="numeric"></div>
        <div class="field"><label for="ship-city">Ville</label><input class="input" id="ship-city" name="city" autocomplete="address-level2" required maxlength="80"></div>
      </div>
      <p class="form__error" data-error role="alert" hidden></p>
    </form>`,
    footer: `<button class="btn btn--secondary" type="button" data-close>Annuler</button>
             <button class="btn btn--primary" type="button" data-ship-confirm>Valider la demande</button>`,
    onMount(el, close) {
      const form = el.querySelector('[data-ship-form]');
      const error = el.querySelector('[data-error]');
      const set = (key, text) => {
        el.querySelector(`[data-fee="${key}"]`).textContent = text;
      };
      const paint = () => {
        const f = feeLines(form.zone.value, n, value);
        set('base', eur(f.base));
        set('extra', n > 1 ? `${n - 1} × ${eur(f.z.perExtraCard)} = ${eur(f.extra)}` : 'aucune');
        set('insurance', eur(f.insurance));
        el.querySelector('[data-fee-row="insurance"]').hidden = !f.insurance;
        el.querySelector('[data-fee-insurance-note]').hidden = !f.insurance;
        set('total', eur(f.total));
        set('after', eur(getState().balance - f.total));
        set('delay', f.z.delay);
        el.querySelector('[data-fee-more]').textContent = `Une carte de plus ajoute ${eur(f.z.perExtraCard)} de frais : regrouper tes envois coûte moins cher que d'expédier carte par carte.`;
      };
      form.zone.addEventListener('change', paint);
      paint();
      const submit = (e) => {
        e?.preventDefault();
        const data = Object.fromEntries(new FormData(form));
        const fee = shippingFee(data.zone, n, value);
        // Les frais se règlent avec l'argent du joueur, pas avec des fonds de bonus.
        if (withdrawable() < fee) {
          if (bonusStatus().active) {
            error.textContent = `Les frais de livraison se règlent hors bonus : il te manque ${eur(fee - withdrawable())} d'argent déposé.`;
            error.hidden = false;
            return;
          }
          close();
          openTopup({ need: fee - withdrawable() });
          return;
        }
        const res = requestShipment({ uids: rows.map((r) => r.owned.uid), zone: data.zone, address: data });
        if (!res.ok) {
          error.textContent = res.message;
          error.hidden = false;
          return;
        }
        close();
        toast(`Demande de livraison enregistrée, le ${dayMonthFr(Date.now())}.`, 'success');
        done?.();
      };
      form.addEventListener('submit', submit);
      el.querySelector('[data-ship-confirm]').addEventListener('click', submit);
    },
  });
}
