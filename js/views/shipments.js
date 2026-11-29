// Suivi des demandes de livraison : numéro de demande, frise datée, fenêtre de livraison estimée,
// cartes expédiées avec leur cote et détail des frais.
//
// C'est une démonstration : l'état vient de l'espace admin de cet appareil (onglet Livraisons), rien n'est expédié.
// Chaque date affichée est celle d'un événement enregistré ; la fenêtre estimée est calculée en jours ouvrés
// depuis la demande, d'après le délai annoncé de la zone (jours fériés non retirés).

import { RULES } from '../config.js';
import { cardById } from '../catalog.js';
import { shipmentNumber, shipmentTimeline, shipmentWindow } from '../collection-lib.js';
import { dateFr, dateTimeFr, dayMonthFr, dayNumber, esc, eur, plural } from '../format.js';
import { icon } from '../icons.js';
import { getState, ownedByUid, shippingInsurance } from '../store.js';
import { emptyState, note, pageHead } from '../ui/blocks.js';
import { cardImage } from '../ui/card.js';

/** État de la demande -> libellé et icône du badge. */
const STATUS = {
  preparation: { label: 'En préparation', icon: 'hourglass' },
  expediee: { label: 'Expédiée', icon: 'truck' },
  livree: { label: 'Livrée', icon: 'circle-check' },
};

/** « entre le 12 et le 15 décembre » : la fenêtre d'une demande pas encore livrée. */
function windowSentence(s) {
  const w = shipmentWindow(s);
  if (!w || s.status === 'livree') return '';
  const a = new Date(w.from);
  const z = new Date(w.to);
  const from = a.getMonth() === z.getMonth() ? dayNumber(a.getDate()) : dayMonthFr(w.from);
  return `Livraison estimée entre le ${from} et le ${dayMonthFr(w.to)} <small class="muted">(${esc(RULES.shipping[s.zone].delay)} depuis la demande)</small>`;
}

/** Détail des frais d'une demande : forfait, cartes en plus, valeur déclarée. Vide si la somme ne retombe pas sur les frais payés. */
function feeBreakdown(s, owned) {
  const z = RULES.shipping[s.zone];
  if (!z) return '';
  const row = (label, value) => `<div><dt>${label}</dt><dd>${value}</dd></div>`;
  const extra = z.perExtraCard * Math.max(0, owned.length - 1);
  const insurance = shippingInsurance(owned.reduce((sum, o) => sum + o.value, 0));
  if (z.base + extra + insurance !== s.fee) return row('Frais payés', `<strong>${eur(s.fee)}</strong>`);
  return [
    row('Forfait', eur(z.base)),
    extra ? row(plural(owned.length - 1, 'carte en plus', 'cartes en plus'), eur(extra)) : '',
    insurance ? row('Envoi en valeur déclarée', eur(insurance)) : '',
    row('Frais payés', `<strong>${eur(s.fee)}</strong>`),
  ].join('');
}

function shipmentCard(s) {
  const owned = s.uids.map(ownedByUid).filter(Boolean);
  const zone = RULES.shipping[s.zone];
  const status = STATUS[s.status] || STATUS.preparation;
  const steps = shipmentTimeline(s);
  const eta = windowSentence(s);
  const delivered = steps.at(-1);
  return `<article class="panel panel--pad shipment" id="demande-${esc(s.id)}">
    <header class="shipment__head">
      <div>
        <h2>Demande ${esc(shipmentNumber(s))}</h2>
        <p class="muted small">Faite le ${dateFr(s.at)} · ${plural(owned.length, 'carte', 'cartes')} · ${esc(zone?.label || s.zone)}</p>
      </div>
      <span class="badge badge--info">${icon(status.icon, { size: 13 })}${status.label}</span>
    </header>
    ${eta ? `<p class="shipment__eta">${icon('calendar', { size: 18 })}<span>${eta}</span></p>` : s.status === 'livree' && delivered?.at ? `<p class="shipment__eta is-done">${icon('circle-check', { size: 18 })}<span>Livrée le ${dateFr(delivered.at)}</span></p>` : ''}
    <ol class="track" aria-label="Avancement de la demande">
      ${steps
        .map(
          (step) => `<li class="track__step ${step.done ? 'is-done' : ''} ${step.current ? 'is-current' : ''}" ${step.current ? 'aria-current="step"' : ''}>
            <span class="track__dot"></span>
            <span class="track__label">${step.label}</span>
            <small class="track__date">${step.at ? dateTimeFr(step.at) : step.done ? '—' : 'à venir'}</small>
          </li>`,
        )
        .join('')}
    </ol>
    <ul class="ship-items">
      ${owned
        .map((o) => {
          const card = cardById(o.cardId);
          return card
            ? `<li><a class="ship-item" href="#/collection?carte=${encodeURIComponent(o.uid)}"><span class="ship-item__img">${cardImage(card)}</span><span class="ship-item__txt"><strong>${esc(card.name)}</strong><small class="muted">${esc(card.set)}</small><small>cote ${eur(o.value)}</small></span></a></li>`
            : '';
        })
        .join('')}
    </ul>
    <dl class="kv ship-fees">${feeBreakdown(s, owned)}</dl>
    ${s.tracking ? `<p class="small">${icon('truck', { size: 14 })} Suivi : <strong>${esc(s.tracking)}</strong> <span class="muted">(saisi dans l'espace admin de démonstration : aucun transporteur réel)</span></p>` : '<p class="small muted">Pas encore de numéro de suivi : il apparaît à l\'expédition.</p>'}
    <p class="small muted">${icon('map-pin', { size: 14 })} ${esc(s.address.name)}, ${esc(s.address.line1)}${s.address.line2 ? `, ${esc(s.address.line2)}` : ''}, ${esc(s.address.zip)} ${esc(s.address.city)}</p>
  </article>`;
}

export default {
  nav: 'collection',
  title: 'Mes livraisons',
  auth: true,
  render() {
    const { shipments } = getState();
    const head = pageHead({ icon: 'truck', title: 'Mes livraisons', lead: "Chaque demande a son numéro, ses étapes datées et une fenêtre de livraison estimée en jours ouvrés. Quand la demande est livrée, ses cartes quittent « Livraisons » dans ta collection." });
    if (!shipments.length) {
      return `${head}${emptyState({
        iconName: 'truck',
        title: 'Aucune livraison en cours',
        text: 'Depuis ta collection, sélectionne des cartes puis choisis « Livrer ».',
        action: '<a class="btn btn--primary" href="#/collection">Ma collection</a>',
      })}`;
    }
    return `
    ${head}
    ${note("Suivi de démonstration : l'état de chaque demande est mis à jour depuis l'espace admin de cet appareil. Aucune carte n'est expédiée.", 'demo')}
    <div class="stack">${shipments.map(shipmentCard).join('')}</div>`;
  },
};
