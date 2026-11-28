// Demande de livraison de cartes du coffre : la fenêtre (destination, adresse, frais)
// partagée entre l'écran d'ouverture et, à terme, la collection.
//
// Le code reprend celui de js/views/collection.js (openShipping) : la collection pourra
// l'importer d'ici au lieu de sa copie locale.

import { RULES } from '../config.js';
import { esc, eur, eurShort, pct, plural } from '../format.js';
import { icon } from '../icons.js';
import { bonusStatus, canShip, ownedByUid, requestShipment, shippingFee, shippingInsurance, withdrawable } from '../store.js';
import { openModal, toast } from './modal.js';
import { openTopup } from './topup.js';

/**
 * Ouvre la fenêtre de demande de livraison.
 * @param {string[]} uids  cartes à expédier (celles qui ne sont plus au coffre sont ignorées)
 * @param {(result: { id: string, fee: number }) => void} [onDone]  appelé une fois la demande enregistrée
 * @returns {boolean} faux si rien n'a pu être ouvert (aucune carte au coffre, ou carte payée avec un bonus)
 */
export function openShipping(uids, onDone) {
  const picked = uids.map(ownedByUid).filter((o) => o && o.status === 'coffre');
  if (!picked.length) return false;
  if (picked.some((o) => !canShip(o))) {
    toast("Une carte payée avec un bonus ne s'expédie qu'une fois le bonus joué. D'ici là, tu peux la garder au coffre ou la revendre.", 'info');
    return false;
  }
  const zones = Object.entries(RULES.shipping);
  const value = picked.reduce((sum, o) => sum + o.value, 0);
  const insurance = shippingInsurance(value);
  const feeLine = (zone) => `${eur(shippingFee(zone, picked.length, value))} · ${RULES.shipping[zone].delay}`;

  openModal({
    title: 'Demander la livraison',
    body: `<form class="form" data-ship-form novalidate>
      <p class="muted">${plural(picked.length, 'carte sera retirée', 'cartes seront retirées')} du coffre, emballée${picked.length > 1 ? 's' : ''} et envoyée${picked.length > 1 ? 's' : ''} en suivi.</p>
      <p class="note note--demo">${icon('info', { size: 16 })}<span><strong>Démonstration :</strong> rien n'est expédié. N'entre pas ta vraie adresse : elle resterait en clair dans ce navigateur.</span></p>
      <div class="field">
        <label for="ship-zone">Destination</label>
        <select class="input" id="ship-zone" name="zone">
          ${zones.map(([key, z]) => `<option value="${key}">${esc(z.label)}</option>`).join('')}
        </select>
      </div>
      <div class="field"><label for="ship-name">Nom complet</label><input class="input" id="ship-name" name="name" autocomplete="name" required maxlength="80"></div>
      <div class="field"><label for="ship-line1">Adresse</label><input class="input" id="ship-line1" name="line1" autocomplete="address-line1" required maxlength="120"></div>
      <div class="field"><label for="ship-line2">Complément <span class="muted">(facultatif)</span></label><input class="input" id="ship-line2" name="line2" autocomplete="address-line2" maxlength="120"></div>
      <div class="field-row">
        <div class="field"><label for="ship-zip">Code postal</label><input class="input" id="ship-zip" name="zip" autocomplete="postal-code" required maxlength="12" inputmode="numeric"></div>
        <div class="field"><label for="ship-city">Ville</label><input class="input" id="ship-city" name="city" autocomplete="address-level2" required maxlength="80"></div>
      </div>
      <p class="fee">${icon('truck', { size: 16 })}<span>Frais et délai : <strong data-fee>${feeLine(zones[0][0])}</strong></span></p>
      ${insurance ? `<p class="small muted">Dont ${eur(insurance)} d'envoi en valeur déclarée : ${pct(RULES.shippingInsurance.rate * 100)} de la cote expédiée au-delà de ${eurShort(RULES.shippingInsurance.from)}.</p>` : ''}
      <p class="small muted">Dans tous les cas, la perte et la casse restent à la charge du vendeur jusqu'à la remise du colis.</p>
      <p class="form__error" data-error role="alert" hidden></p>
    </form>`,
    footer: `<button class="btn btn--secondary" type="button" data-close>Annuler</button>
             <button class="btn btn--primary" type="button" data-ship-confirm>Valider la demande</button>`,
    onMount(el, close) {
      const form = el.querySelector('[data-ship-form]');
      const error = el.querySelector('[data-error]');
      form.zone.addEventListener('change', () => {
        el.querySelector('[data-fee]').textContent = feeLine(form.zone.value);
      });
      const submit = (e) => {
        e?.preventDefault();
        const data = Object.fromEntries(new FormData(form));
        const fee = shippingFee(data.zone, picked.length, value);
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
        const res = requestShipment({ uids: picked.map((o) => o.uid), zone: data.zone, address: data });
        if (!res.ok) {
          error.textContent = res.message;
          error.hidden = false;
          return;
        }
        close();
        toast('Demande de livraison enregistrée.', 'success');
        onDone?.(res);
      };
      form.addEventListener('submit', submit);
      el.querySelector('[data-ship-confirm]').addEventListener('click', submit);
    },
  });
  return true;
}
