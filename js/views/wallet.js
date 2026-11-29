// Solde : recharge, part retirable, bonus à jouer et historique des mouvements.

import { RULES } from '../config.js';
import { TX_FILTERS, monthSummary, monthsOf, transactionsCsv, withBalances } from '../collection-lib.js';
import { dateTimeFr, esc, eur, monthYearFr, plural } from '../format.js';
import { icon } from '../icons.js';
import { LIMIT_LABELS, TX_LIMIT, bonusStatus, getState, monthKey, spentToday, subscribe, tightestLimit, withdrawable } from '../store.js';
import { focusAdded } from '../ui/announce.js';
import { emptyState, note, pageHead, statTile } from '../ui/blocks.js';
import { openModal, toast } from '../ui/modal.js';

const PAGE = 50;

/** Réglages du relevé : famille de mouvements, mois du résumé, nombre de lignes affichées. */
const ui = { filter: 'all', month: '', shown: PAGE };

const TYPES = {
  depot: { label: 'Recharge', icon: 'arrow-down-left' },
  bonus: { label: 'Bonus', icon: 'gift' },
  cashback: { label: 'Cashback', icon: 'hand-coins' },
  achat: { label: 'Achat de packs', icon: 'package' },
  rachat: { label: 'Revente', icon: 'hand-coins' },
  livraison: { label: 'Livraison', icon: 'truck' },
};

/** Libellés des opérations, pour l'affichage et l'export. */
const LABELS = () => Object.fromEntries(Object.entries(TYPES).map(([k, v]) => [k, v.label]));

/** Mouvements de la famille choisie, avec le solde après chaque opération (calculé sur le journal complet). */
function filteredRows() {
  const { tx, balance } = getState();
  const types = TX_FILTERS.find((f) => f.key === ui.filter)?.types;
  return withBalances(tx, balance).filter((t) => !types || types.includes(t.type));
}

/** Résumé d'un mois : dépensé, reçu, recharges, net. */
function monthPanel() {
  const { tx } = getState();
  const months = monthsOf(tx);
  if (!months.length) return '';
  if (!months.includes(ui.month)) ui.month = months.includes(monthKey()) ? monthKey() : months[0];
  const m = monthSummary(tx, ui.month);
  const label = (k) => monthYearFr(new Date(Number(k.slice(0, 4)), Number(k.slice(5)) - 1, 1).getTime());
  return `<div class="tx-month">
    <div class="tx-month__head">
      <h3>Résumé du mois</h3>
      <label class="select"><span class="sr-only">Mois</span><select class="input input--sm" data-month>${months.map((k) => `<option value="${k}" ${k === ui.month ? 'selected' : ''}>${esc(label(k))}</option>`).join('')}</select></label>
    </div>
    <div class="stats stats--4 tx-month__stats">
      ${statTile({ iconName: 'arrow-up-right', label: 'Dépensé', value: eur(m.spent), hint: 'packs et livraison' })}
      ${statTile({ iconName: 'arrow-down-left', label: 'Reçu', value: eur(m.received), hint: 'reventes et cashback' })}
      ${statTile({ iconName: 'plus', label: 'Recharges', value: eur(m.deposits), hint: 'hors bonus' })}
      ${statTile({ iconName: 'receipt', label: 'Net du mois', value: `${m.net < 0 ? '−' : '+'}${eur(Math.abs(m.net))}`, hint: 'reçu − dépensé' })}
    </div>
  </div>`;
}

/** Tableau des mouvements : filtre, pagination, solde après opération, lignes de revente cliquables. */
function txTable() {
  const rows = filteredRows();
  const { tx } = getState();
  if (!tx.length) return emptyState({ iconName: 'receipt', title: 'Aucun mouvement', text: 'Tes recharges, achats et reventes apparaîtront ici.' });
  const shown = rows.slice(0, ui.shown);
  const more = rows.length - shown.length;
  const family = TX_FILTERS.find((f) => f.key === ui.filter);
  return `
    <p class="coll-count"><span><strong>${plural(rows.length, 'mouvement', 'mouvements')}</strong>${ui.filter !== 'all' ? ` · ${esc(family.label.toLowerCase())}` : ''}</span>${tx.length >= TX_LIMIT ? `<small class="muted">Le journal garde les ${TX_LIMIT} derniers mouvements : les plus anciens ne sont plus affichés ni exportés.</small>` : ''}</p>
    ${
      shown.length
        ? `<div class="table-wrap"><table class="table table--stack table--tx">
            <thead><tr><th>Date</th><th>Opération</th><th>Détail</th><th class="num">Montant</th><th class="num">Solde après</th></tr></thead>
            <tbody>
              ${shown
                .map((t) => {
                  const type = TYPES[t.type] || { label: t.type, icon: 'receipt' };
                  return `<tr>
                    <td class="nowrap muted" data-label="Date">${dateTimeFr(t.at)}</td>
                    <td data-label="Opération"><span class="tx-type">${icon(type.icon, { size: 16 })}${esc(type.label)}</span></td>
                    <td data-label="Détail">${t.ref ? `<a href="#/collection?carte=${encodeURIComponent(t.ref)}">${esc(t.label)}</a>` : esc(t.label)}</td>
                    <td data-label="Montant" class="num ${t.amount >= 0 ? 'pos' : 'neg'}">${t.amount >= 0 ? '+' : '−'}${eur(Math.abs(t.amount))}</td>
                    <td data-label="Solde après" class="num">${eur(t.after)}</td>
                  </tr>`;
                })
                .join('')}
            </tbody>
          </table></div>`
        : emptyState({ iconName: 'search', title: 'Aucun mouvement de ce type', text: 'Change de filtre pour voir les autres opérations.' })
    }
    ${more > 0 ? `<p class="center"><button class="btn btn--secondary" type="button" data-more-tx>${icon('chevron-down', { size: 16 })}Afficher ${Math.min(PAGE, more)} de plus <span class="muted">(${more} restants)</span></button></p>` : ''}`;
}

function openWithdraw() {
  const bonus = bonusStatus();
  openModal({
    title: 'Retirer mon solde',
    size: 'sm',
    body: `
      <p>Montant retirable aujourd'hui : <strong>${eur(withdrawable())}</strong>.</p>
      ${bonus.active ? `<p class="muted">${eur(bonus.balance)} de fonds de bonus restent en jeu : encore ${eur(bonus.wagerLeft)} de mises avant qu'ils rejoignent le reste de ton solde.</p>` : ''}
      ${note('Aucun retrait : le solde est fait de crédits fictifs, il ne représente pas de l\'argent.', 'demo')}
      <p class="muted small">Un solde en euros rechargé puis retiré ne peut être tenu que par un établissement agréé : la démonstration montre le parcours, pas un service de paiement.</p>`,
    footer: `<button class="btn btn--primary" type="button" data-close>Compris</button>`,
  });
}

export default {
  nav: 'solde',
  title: 'Mon solde',
  auth: true,
  render() {
    const { balance, tx } = getState();
    const today = spentToday();
    const bonus = bonusStatus();
    // La limite de dépenses la plus serrée (jour, 7 ou 30 jours), la même que partout ailleurs : « aucune limite » seulement s'il n'y en a aucune.
    const tight = tightestLimit();
    const todayHint = !tight ? 'aucune limite fixée' : tight.kind === 'daily' ? `limite : ${eur(tight.limit)}` : `limite ${LIMIT_LABELS[tight.kind]} : il reste ${eur(tight.left)}`;
    return `
    ${pageHead({ icon: 'wallet', title: 'Mon solde', actions: '<a class="btn btn--secondary btn--sm" href="#/bilan">Mon bilan</a>' })}

    <section class="panel wallet">
      <div>
        <span class="muted">Solde disponible</span>
        <strong class="wallet__amount">${eur(balance)}</strong>
        <span class="simulated">${icon('info', { size: 14 })}Crédits fictifs</span>
      </div>
      <div class="wallet__actions">
        <button class="btn btn--primary btn--lg" type="button" data-action="topup">${icon('plus', { size: 18 })}Recharger</button>
        <button class="btn btn--secondary btn--lg" type="button" data-withdraw>${icon('landmark', { size: 18 })}Retirer</button>
      </div>
    </section>

    <div class="stats stats--4">
      ${statTile({ iconName: 'landmark', label: 'Retirable', value: eur(withdrawable()), hint: bonus.active ? 'tes crédits, hors bonus en jeu' : 'tout ton solde' })}
      ${statTile({ iconName: 'gift', label: 'Bonus en jeu', value: eur(bonus.balance), hint: bonus.active ? `encore ${eur(bonus.wagerLeft)} de mises (${Math.floor(bonus.progress * 100)}\u00a0% fait)` : 'aucun bonus en cours' })}
      ${statTile({ iconName: 'calendar', label: "Dépensé aujourd'hui", value: eur(today), hint: todayHint })}
      ${statTile({ iconName: 'shield', label: tight ? `Limite ${LIMIT_LABELS[tight.kind]}` : 'Limite quotidienne', value: tight ? eur(tight.limit) : '—', hint: '<a href="#/parametres">Régler ma limite</a>' })}
    </div>

    ${bonus.active ? note(`Tes achats sont payés avec ton argent d'abord, avec le bonus ensuite. Le bonus, et ce qu'il t'a rapporté, rejoignent le reste de ton solde une fois que tu as misé ${RULES.bonus.wagering} fois son montant en packs. Un bonus ne bloque jamais tes autres crédits.`, 'info') : ''}

    <section class="panel panel--pad" data-statement>
      <div class="section__head"><h2>${icon('receipt', { size: 22 })}<span>Mouvements</span></h2>
        ${tx.length ? `<button class="btn btn--secondary btn--sm" type="button" data-export-csv>${icon('download', { size: 16 })}Exporter en CSV</button>` : ''}
      </div>
      ${monthPanel()}
      ${
        tx.length
          ? `<div class="chips tx-filters" role="group" aria-label="Type de mouvement">${TX_FILTERS.map((f) => `<button class="chip ${ui.filter === f.key ? 'is-active' : ''}" type="button" data-tx-filter="${f.key}" aria-pressed="${ui.filter === f.key}">${f.label}</button>`).join('')}</div>`
          : ''
      }
      <div class="stack" data-tx>${txTable()}</div>
    </section>`;
  },
  mount(root, { rerender }) {
    const paintTx = () => {
      const el = root.querySelector('[data-tx]');
      if (el) el.innerHTML = txTable();
      root.querySelectorAll('[data-tx-filter]').forEach((b) => {
        const on = b.dataset.txFilter === ui.filter;
        b.classList.toggle('is-active', on);
        b.setAttribute('aria-pressed', String(on));
      });
    };
    /** Export du relevé affiché (famille choisie), généré dans le navigateur : rien n'est envoyé ailleurs. */
    const exportCsv = () => {
      const rows = filteredRows();
      if (!rows.length) {
        toast('Rien à exporter pour ce filtre.', 'info');
        return;
      }
      const url = URL.createObjectURL(new Blob([transactionsCsv(rows, LABELS())], { type: 'text/csv;charset=utf-8' }));
      const day = new Date().toISOString().slice(0, 10);
      const a = Object.assign(document.createElement('a'), { href: url, download: `releve-${day}.csv` });
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      toast(`${plural(rows.length, 'ligne exportée', 'lignes exportées')}.`, 'success');
    };
    const onClick = (e) => {
      if (e.target.closest('[data-withdraw]')) openWithdraw();
      const f = e.target.closest('[data-tx-filter]');
      if (f) {
        ui.filter = f.dataset.txFilter;
        ui.shown = PAGE;
        paintTx();
        return;
      }
      if (e.target.closest('[data-more-tx]')) {
        const rows = () => root.querySelectorAll('[data-tx] tbody tr');
        const before = rows().length;
        ui.shown += PAGE;
        paintTx();
        // Le tableau est redessiné : le focus passe à la première ligne ajoutée, et le nombre ajouté est annoncé.
        focusAdded(rows()[before], { fallback: root.querySelector('[data-more-tx]'), message: `${plural(rows().length - before, 'mouvement ajouté', 'mouvements ajoutés')}, ${rows().length} affichés.`, row: true });
        return;
      }
      if (e.target.closest('[data-export-csv]')) exportCsv();
    };
    const onChange = (e) => {
      if (!e.target.matches('[data-month]')) return;
      ui.month = e.target.value;
      rerender();
    };
    // La recharge passe par l'action globale « topup » : on redessine la page quand le solde change.
    let last = getState().balance;
    const unsubscribe = subscribe((state) => {
      if (state.balance === last) return;
      last = state.balance;
      rerender();
    });
    root.addEventListener('click', onClick);
    root.addEventListener('change', onChange);
    return () => {
      unsubscribe();
      root.removeEventListener('click', onClick);
      root.removeEventListener('change', onChange);
    };
  },
};
