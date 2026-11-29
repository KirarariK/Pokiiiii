// Bilan honnête de la collection : dépensé, reçu, valeur des cartes et écart, par pack et par commande.

import { bilan } from '../collection-lib.js';
import { PACKS } from '../data/packs.js';
import { dateFr, esc, eur, num, pct, plural } from '../format.js';
import { icon } from '../icons.js';
import { getState } from '../store.js';
import { emptyState, note } from './blocks.js';

/** Montant signé : « +98,00 € », « −516,00 € ». */
export const signed = (cents) => `${cents < 0 ? '−' : '+'}${eur(Math.abs(cents))}`;

/** Tableau de détail (par pack ou par commande) : une ligne par ensemble de cartes. */
function table(items, label) {
  return `<div class="table-wrap"><table class="table table--stack table--bilan">
    <thead><tr><th>${label.head}</th><th class="num">Cartes</th><th class="num">Dépensé</th><th class="num">Reventes</th><th class="num">Au coffre (rachat)</th><th class="num">Expédiées (cote)</th><th class="num">Écart</th></tr></thead>
    <tbody>${items
      .map(
        (b) => `<tr>
          <th data-label="${label.head}" scope="row">${label.cell(b)}</th>
          <td class="num" data-label="Cartes">${num(b.count)}</td>
          <td class="num" data-label="Dépensé">${eur(b.spent)}</td>
          <td class="num" data-label="Reventes">${eur(b.sold)}</td>
          <td class="num" data-label="Au coffre (rachat)">${eur(b.vault)}</td>
          <td class="num" data-label="Expédiées (cote)">${eur(b.shipped)}</td>
          <td class="num" data-label="Écart"><strong>${signed(b.gap)}</strong></td>
        </tr>`,
      )
      .join('')}</tbody>
  </table></div>`;
}

/**
 * Contenu de l'onglet « Bilan ».
 * @param {{ ordersShown?: number }} [opts]
 */
export function bilanPanel({ ordersShown = 8 } = {}) {
  const b = bilan();
  const { totals } = getState();
  if (!b.count) {
    return emptyState({ iconName: 'receipt', title: 'Pas encore de bilan', text: b.hidden ? `${plural(b.hidden, 'carte attend', 'cartes attendent')} d'être révélée${b.hidden > 1 ? 's' : ''} : le bilan se fait une fois les cartes vues.` : 'Il apparaîtra dès ta première ouverture de pack.' });
  }
  const returns = PACKS.map((p) => p.target * 100);
  const lo = Math.round(Math.min(...returns));
  const hi = Math.round(Math.max(...returns));
  const orders = b.orders.slice(0, ordersShown);
  return `
  <section class="panel panel--pad bilan">
    <div class="section__head"><h2>${icon('receipt', { size: 22 })}<span>Dépensé, reçu, écart</span></h2></div>
    <p class="muted">Calculé sur ${b.count > 1 ? `les ${num(b.count)} cartes tirées` : 'la carte tirée'} en pack que tu as ${b.count > 1 ? 'vues' : 'vue'}, avec les cotes et les taux d'aujourd'hui. Le résultat peut être négatif : c'est le but, tu vois ce que les packs ont rendu.</p>
    <dl class="kv bilan__sum">
      <div><dt>Dépensé en packs</dt><dd>${signed(-b.spent)}</dd></div>
      <div><dt>Reçu en reventes</dt><dd>${signed(b.sold)}</dd></div>
      <div><dt>Rachat des cartes encore au coffre <small class="muted">si tu les revendais maintenant</small></dt><dd>${signed(b.vault)}</dd></div>
      <div class="bilan__total"><dt>Écart</dt><dd><strong>${signed(b.gap)}</strong></dd></div>
      ${b.shipped ? `<div><dt>Cartes expédiées <small class="muted">à leur cote : elles ne sont plus rachetables</small></dt><dd>${eur(b.shipped)}</dd></div><div><dt>Écart en les comptant à leur cote</dt><dd>${signed(b.gapWithShipped)}</dd></div>` : ''}
    </dl>
    <ul class="bilan__notes small muted">
      ${totals.fees ? `<li>Frais de livraison payés : ${eur(totals.fees)} (hors de l'écart ci-dessus).</li>` : ''}
      ${b.hidden ? `<li>${plural(b.hidden, 'carte non révélée', 'cartes non révélées')} : ${b.hidden > 1 ? 'ni leur prix ni leur valeur ne sont comptés' : 'ni son prix ni sa valeur ne sont comptés'}.</li>` : ''}
      <li>Les cartes obtenues en Évolution sont rattachées au pack d'où sortait la carte misée ; une carte perdue en Évolution compte pour zéro.</li>
      <li>Un pack rend en moyenne de ${pct(lo)} à ${pct(hi)} de son prix en revendant aussitôt : sur la durée, l'écart est négatif. <a href="#/transparence">Jeu responsable</a></li>
    </ul>
  </section>

  <section class="panel panel--pad">
    <div class="section__head"><h2>${icon('package', { size: 22 })}<span>Par pack</span></h2></div>
    ${table(b.packs, { head: 'Pack', cell: (x) => esc(x.pack.name) })}
  </section>

  <section class="panel panel--pad">
    <div class="section__head"><h2>${icon('list', { size: 22 })}<span>Par commande</span></h2></div>
    ${table(orders, { head: 'Commande', cell: (x) => `${dateFr(x.at)} <small class="muted">${x.count} × ${esc(x.pack.short)} · ${eur(x.pack.price)}</small>` })}
    ${b.orders.length > ordersShown ? `<button class="btn btn--secondary" type="button" data-more-orders>${icon('chevron-down', { size: 16 })}Afficher plus de commandes</button>` : ''}
  </section>
  ${note('Bilan calculé dans ce navigateur à partir de ton historique : rien n\'est envoyé ailleurs. Crédits fictifs.', 'demo')}`;
}
