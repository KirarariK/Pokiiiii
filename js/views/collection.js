// Collection : cartes au coffre, en livraison, historique et bilan.
//
// La page se parcourt : recherche, tris, filtres (extension, type, pack d'origine, rareté), doublons regroupés,
// sélection en lot (tout sélectionner, doublons, plage avec Maj) et « Afficher plus » pour tenir la charge.
// Les réglages sont repris dans l'adresse (#/collection?q=pika&serie=base1) : un filtre se partage.
// Les cartes achetées mais pas encore révélées sont montrées de dos et ne comptent nulle part.

import { RULES } from '../config.js';
import { cardById } from '../catalog.js';
import { SORTS, albumProgress, bilan, duplicatesToSelect, facets, filterRows, groupCopies, originLabel, rarityOf, rowValue, rowsOf, shipmentState, sortRows, typeLabel } from '../collection-lib.js';
import { RARITIES } from '../data/packs.js';
import { dateFr, dayMonthFr, esc, eur, num, plural } from '../format.js';
import { icon } from '../icons.js';
import { drawableQty } from '../stock.js';
import { getState, shippingFee, stats, wishlist } from '../store.js';
import { announce, focusAdded } from '../ui/announce.js';
import { emptyState, pageHead, statTile } from '../ui/blocks.js';
import { cardBack, cardTile } from '../ui/card.js';
import { bilanPanel, signed } from '../ui/collection-bilan.js';
import { dropBadge, hourFr, ratePct } from '../ui/collection-bits.js';
import { openCardDetail } from '../ui/collection-detail.js';
import { openShipping, pickable, ratesSentence, sellFlow } from '../ui/collection-flows.js';
import { openModal } from '../ui/modal.js';
import { announceWishes } from '../ui/wish-alert.js';

/** Cartes affichées d'un coup : moins sur mobile, pour que la page reste légère. */
const PAGE = typeof matchMedia === 'function' && matchMedia('(max-width: 720px)').matches ? 24 : 48;

const TABS = [
  { key: 'coffre', label: 'Au coffre', icon: 'vault' },
  { key: 'livraison', label: 'Livraisons', icon: 'truck' },
  { key: 'historique', label: 'Historique', icon: 'history' },
  { key: 'bilan', label: 'Bilan', icon: 'receipt' },
];

const PAST = ['vendue', 'evoluee', 'perdue', 'livree'];

/** Une carte appartient-elle à l'onglet ? Les cartes pas encore révélées n'apparaissent dans aucun : elles ont leur bloc. */
const inTab = (owned, tab, hidden) => {
  if (hidden.has(owned.uid)) return false;
  if (tab === 'historique') return PAST.includes(owned.status);
  return owned.status === tab;
};

/** Valeurs par défaut des réglages d'affichage. */
const DEFAULTS = { tab: 'coffre', q: '', set: '', type: '', origin: '', rarity: '', sort: 'recent', group: false };

/** Réglages d'affichage : gardés tant qu'on reste sur le site, et repris dans l'adresse. */
const ui = { ...DEFAULTS, shown: PAGE, ordersShown: 8, selected: new Set(), anchor: null, filtersOpen: false, urlKey: null, openedCard: null };

/** Nom de chaque réglage dans l'adresse. */
const QUERY_KEYS = { tab: 'onglet', q: 'q', set: 'serie', type: 'type', origin: 'pack', rarity: 'rarete', sort: 'tri', group: 'doublons' };
const SAFE = /^[\w.\- ]{1,40}$/;

/** Reprend les réglages d'une adresse (une seule fois par adresse : ensuite, c'est la page qui l'écrit). */
function readQuery(query) {
  if (!Object.values(QUERY_KEYS).some((name) => name in query)) return;
  const key = JSON.stringify(Object.fromEntries(Object.entries(query).filter(([k]) => k !== 'carte')));
  if (key === ui.urlKey) return;
  Object.assign(ui, DEFAULTS, { shown: PAGE });
  ui.selected.clear();
  const get = (k) => (typeof query[QUERY_KEYS[k]] === 'string' ? query[QUERY_KEYS[k]] : '');
  if (TABS.some((t) => t.key === get('tab'))) ui.tab = get('tab');
  ui.q = get('q').slice(0, 60);
  for (const k of ['set', 'type', 'origin']) if (SAFE.test(get(k))) ui[k] = get(k);
  if (Object.hasOwn(RARITIES, get('rarity'))) ui.rarity = get('rarity');
  if (Object.hasOwn(SORTS, get('sort'))) ui.sort = get('sort');
  ui.group = get('group') === '1';
  ui.urlKey = key;
}

/** Écrit les réglages dans l'adresse, sans recharger la page ni empiler l'historique. */
function writeQuery() {
  const p = new URLSearchParams();
  for (const [k, name] of Object.entries(QUERY_KEYS)) {
    const v = k === 'group' ? (ui.group ? '1' : '') : ui[k];
    if (v && v !== DEFAULTS[k]) p.set(name, v);
  }
  ui.urlKey = JSON.stringify(Object.fromEntries(p));
  const qs = p.toString();
  try {
    history.replaceState(null, '', `#/collection${qs ? `?${qs}` : ''}`);
  } catch {
    // Adresse non modifiable (aperçu, iframe) : les réglages restent valables dans la page.
  }
}

/* ------------------------------------------------------------------ données */

/** Lignes de l'onglet courant avant filtre. */
function tabRows() {
  const state = getState();
  const hidden = new Set(state.pending);
  return rowsOf(state.cards.filter((c) => inTab(c, ui.tab, hidden)));
}

const activeFilters = () => ['set', 'type', 'origin', 'rarity'].filter((k) => ui[k]).length + (ui.q.trim() ? 1 : 0);

/** Lignes affichées : filtrées puis triées. */
function visibleRows() {
  return sortRows(filterRows(tabRows(), ui), ui.sort);
}

/** Lignes que la sélection en lot peut atteindre : celles du filtre en cours, au coffre. */
const selectableRows = () => (ui.tab === 'coffre' ? visibleRows() : []);

/** Exemplaires sélectionnés encore vendables. */
const pickedRows = () => pickable([...ui.selected]);

/* -------------------------------------------------------------------- rendu */

function tileFor(row, children, shipments) {
  const { owned, card, info } = row;
  const selectable = ui.tab === 'coffre';
  const checked = ui.selected.has(owned.uid);
  const child = children.get(owned.uid);
  const shipment = shipments.get(owned.shipmentId);
  const extra =
    {
      coffre: dropBadge(info),
      vendue: `<span class="tile__status">${icon('check', { size: 14 })}Revendue ${eur(owned.soldFor)}</span>`,
      evoluee: `<span class="tile__status">${icon('chevrons-up', { size: 14 })}A évolué${child && cardById(child.cardId) ? ` en ${esc(cardById(child.cardId).name)}` : ''}</span>`,
      perdue: `<span class="tile__status tile__status--lost">${icon('circle-x', { size: 14 })}Perdue en évolution</span>`,
      livraison: `<span class="tile__status">${icon('truck', { size: 14 })}${esc(shipmentState(shipment, dayMonthFr))}</span>`,
      livree: `<span class="tile__status">${icon('circle-check', { size: 14 })}${owned.deliveredAt ? `Livrée le ${dayMonthFr(owned.deliveredAt)}` : 'Livrée'}</span>`,
    }[owned.status] || '';
  return `<div class="tile-wrap ${checked ? 'is-selected' : ''}">
    ${selectable ? `<label class="tile-check" title="Sélectionner"><input type="checkbox" data-select="${esc(owned.uid)}" ${checked ? 'checked' : ''}><span class="sr-only">Sélectionner ${esc(card.name)}</span></label>` : ''}
    ${cardTile(card, { rarity: rarityOf(owned), value: rowValue(row), tag: 'button', attrs: `type="button" data-detail="${esc(owned.uid)}"`, extra })}
  </div>`;
}

/** Tuile d'un groupe de doublons : une carte, « ×3 », et une case qui prend tous les exemplaires. */
function groupTile(group) {
  const [first] = group.rows;
  const ids = group.rows.map((r) => r.owned.uid);
  const picked = ids.filter((id) => ui.selected.has(id)).length;
  const all = picked === ids.length;
  const { owned, card, info } = first;
  return `<div class="tile-wrap ${picked ? 'is-selected' : ''}">
    <label class="tile-check" title="Sélectionner les ${ids.length} exemplaires"><input type="checkbox" data-select-group="${esc(card.id)}" ${all ? 'checked' : ''}><span class="sr-only">Sélectionner les ${ids.length} exemplaires de ${esc(card.name)}</span></label>
    <span class="tile-count" aria-hidden="true">×${ids.length}</span>
    ${cardTile(card, { rarity: rarityOf(owned), value: rowValue(first), tag: 'button', attrs: `type="button" data-detail-group="${esc(card.id)}"`, extra: `<span class="tile__status">${icon('boxes', { size: 14 })}${plural(ids.length, 'exemplaire', 'exemplaires')}${picked ? ` · ${picked} choisi${picked > 1 ? 's' : ''}` : ''}</span>${dropBadge(info)}` })}
  </div>`;
}

/** Résumé du filtre : nombre de cartes et cote cumulée. */
function summary(rows, total) {
  const sum = rows.reduce((s, r) => s + rowValue(r), 0);
  const filtered = rows.length !== total;
  return `<p class="coll-count"><span><strong>${num(rows.length)}</strong> ${rows.length > 1 ? 'cartes' : 'carte'}${filtered ? ` sur ${num(total)}` : ''} · cote ${eur(sum)}</span><small class="muted">Rareté selon la cote, la même pour toutes les cartes.</small></p>`;
}

/** Zone des résultats : résumé, aides de sélection, grille, « Afficher plus ». */
function results() {
  const state = getState();
  const rows = visibleRows();
  const total = tabRows().length;
  if (!rows.length) {
    return emptyState({
      iconName: 'search',
      title: 'Aucune carte ici',
      text: activeFilters() ? 'Aucune carte ne correspond à ces filtres.' : ui.tab === 'coffre' ? "Rien au coffre pour l'instant." : "Rien dans cet onglet pour l'instant.",
      action: activeFilters() ? '<button class="btn btn--secondary" type="button" data-reset>Effacer les filtres</button>' : '',
    });
  }
  const grouped = ui.tab === 'coffre' && ui.group;
  const units = grouped ? groupCopies(rows) : rows;
  const shown = units.slice(0, ui.shown);
  const more = units.length - shown.length;
  const children = new Map(state.cards.filter((c) => c.from).map((c) => [c.from, c]));
  const shipments = new Map(state.shipments.map((s) => [s.id, s]));
  const dups = ui.tab === 'coffre' ? duplicatesToSelect(rows).length : 0;
  return `
    ${summary(rows, total)}
    ${
      ui.tab === 'coffre'
        ? `<div class="coll-select" role="group" aria-label="Sélection en lot">
            <button class="btn btn--secondary btn--sm" type="button" data-select-all>${icon('list-checks', { size: 16 })}Tout sélectionner (${num(rows.length)})</button>
            ${dups ? `<button class="btn btn--secondary btn--sm" type="button" data-select-dups title="Garde un exemplaire de chaque carte : celui dont la cote retenue est la plus haute">${icon('boxes', { size: 16 })}Sélectionner les doublons (${num(dups)})</button>` : ''}
            <span class="small muted">Maj + clic sur une case : sélectionner une plage.</span>
            ${pickedRows().length ? selectionSkip() : ''}
          </div>`
        : ''
    }
    <div class="tile-grid tile-grid--5 coll-grid">${shown.map((u) => (grouped ? (u.rows.length > 1 ? groupTile(u) : tileFor(u.rows[0], children, shipments)) : tileFor(u, children, shipments))).join('')}</div>
    ${more > 0 ? `<p class="center"><button class="btn btn--secondary" type="button" data-more>${icon('chevron-down', { size: 16 })}Afficher ${num(Math.min(PAGE, more))} de plus <span class="muted">(${num(more)} restantes)</span></button></p>` : ''}
    ${ui.tab === 'livraison' ? `<p class="center"><a class="btn btn--secondary" href="#/livraisons">${icon('truck', { size: 16 })}Suivre mes livraisons</a></p>` : ''}`;
}

/** Rachat cumulé des exemplaires choisis. */
const buybackTotal = (picked) => picked.reduce((s, r) => s + r.info.buyback, 0);

/** Phrase lue par les lecteurs d'écran quand la sélection change : le nombre de cartes et le rachat, comme la barre. */
export function selectionSpeech(picked) {
  if (!picked.length) return 'Sélection vide';
  return `${plural(picked.length, 'carte sélectionnée', 'cartes sélectionnées')}, rachat ${eur(buybackTotal(picked))}`;
}

/**
 * Lien d'évitement vers la barre d'actions. La barre suit la grille dans le DOM (position: sticky la colle en bas
 * de l'écran), le clavier n'a donc pas à traverser toutes les cartes pour l'atteindre. Visible au focus seulement
 * (style « skip-link » du site) et présent tant qu'une sélection existe.
 */
const selectionSkip = () => '<button class="skip-link" type="button" data-sel-jump>Aller aux actions de la sélection</button>';

/** Barre de sélection : nombre, total du rachat, taux appliqués en heure fixe, frais de livraison estimés. */
function selectionBar() {
  const picked = pickedRows();
  if (!picked.length) return '';
  const total = buybackTotal(picked);
  const zone = Object.keys(RULES.shipping)[0];
  const fee = shippingFee(zone, picked.length, picked.reduce((s, r) => s + r.owned.value, 0));
  return `<div class="selbar" role="region" aria-label="Actions sur la sélection" tabindex="-1">
    <span class="selbar__count"><strong>${plural(picked.length, 'carte', 'cartes')}</strong> <span class="selbar__sub">· rachat ${eur(total)}</span></span>
    <span class="selbar__info small muted">${esc(ratesSentence(picked))} · livraison ${eur(fee)} (${esc(RULES.shipping[zone].label)})</span>
    <span class="selbar__actions">
      <button class="btn btn--ghost btn--sm" type="button" data-clear>Annuler</button>
      <button class="btn btn--secondary btn--sm" type="button" data-ship>${icon('truck', { size: 16 })}Livrer</button>
      <button class="btn btn--primary btn--sm" type="button" data-sell-selected>${icon('hand-coins', { size: 16 })}Revendre ${eur(total)}</button>
    </span>
  </div>`;
}

/** Cartes achetées et pas encore révélées : de dos, avec le chemin pour les révéler. */
function hiddenBlock() {
  const { pending } = getState();
  if (!pending.length) return '';
  const n = pending.length;
  return `<section class="coll-hidden" aria-label="Cartes à révéler">
    <span class="coll-hidden__backs" aria-hidden="true">${pending.slice(0, 5).map(() => cardBack('coll-hidden__back')).join('')}</span>
    <span class="coll-hidden__text"><strong>${plural(n, 'carte attend', 'cartes attendent')} d'être révélée${n > 1 ? 's' : ''}.</strong><small class="muted">Elle${n > 1 ? 's' : ''} n'appara${n > 1 ? 'issent' : 'ît'} pas encore dans ta collection ni dans ses totaux.</small></span>
    <a class="btn btn--primary" href="#/ouverture">${icon('sparkles', { size: 16 })}Révéler ${n > 1 ? `mes ${n} cartes` : 'ma carte'}</a>
  </section>`;
}

/** Cartes de la liste de souhaits au coffre en ce moment, et albums commencés. */
function objectivesStrip() {
  const here = wishlist().filter((w) => drawableQty(w.id) > 0).length;
  const started = albumProgress().sets.filter((s) => s.started && s.owned < s.total).slice(0, 3);
  if (!here && !started.length) return '';
  return `<section class="coll-albums" aria-label="Mes objectifs">
    ${here ? `<a class="coll-albums__wish" href="#/albums">${icon('star', { size: 16 })}<span><strong>${plural(here, 'carte', 'cartes')}</strong> de ta liste de souhaits ${here > 1 ? 'sont' : 'est'} au coffre.</span></a>` : ''}
    ${started
      .map(
        (s) => `<a class="coll-albums__item" href="#/albums/${encodeURIComponent(s.key)}" title="${esc(s.name)}">
          <span class="coll-albums__name">${esc(s.name)}</span>
          <span class="meter" role="img" aria-label="${plural(s.owned, 'carte', 'cartes')} sur ${num(s.total)}"><i style="width:${Math.round(s.ratio * 100)}%"></i></span>
          <small class="muted">${s.owned} / ${s.total}</small>
        </a>`,
      )
      .join('')}
    <a class="coll-albums__all" href="#/albums">${icon('list-checks', { size: 16 })}Mes albums</a>
  </section>`;
}

/** Contrôles de recherche, tri et filtres. */
function filtersBar() {
  const rows = tabRows();
  const opts = (items, current, all, label = (f) => `${f.label} (${f.count})`) => {
    // Une valeur choisie qui n'existe plus (carte revendue) reste proposée : la liste ne se désynchronise pas.
    const list = items.some((f) => f.value === current) || !current ? items : [...items, { value: current, label: current, count: 0 }];
    return `<option value="">${all}</option>${list.map((f) => `<option value="${esc(f.value)}" ${f.value === current ? 'selected' : ''}>${esc(label(f))}</option>`).join('')}`;
  };
  const sets = facets(rows, ({ card }) => [card.setId, card.set]);
  const types = facets(rows, ({ card }) => [card.type, typeLabel(card.type)]);
  const origins = facets(rows, ({ owned }) => [owned.pack, originLabel(owned.pack)]);
  const rarities = Object.entries(RARITIES).map(([value, r]) => ({ value, label: r.label, count: rows.filter((x) => rarityOf(x.owned) === value).length }));
  const n = activeFilters();
  return `<div class="coll-filters ${ui.filtersOpen ? 'is-open' : ''}" data-filters>
    <div class="coll-filters__main">
      <label class="coll-search">${icon('search', { size: 17 })}<span class="sr-only">Rechercher dans ma collection</span><input class="input" type="search" data-f="q" placeholder="Nom, extension, référence" value="${esc(ui.q)}" autocomplete="off" maxlength="60"></label>
      <label class="select"><span class="sr-only">Tri</span>
        <select class="input input--sm" data-f="sort">${Object.entries(SORTS).map(([key, s]) => `<option value="${key}" ${ui.sort === key ? 'selected' : ''}>${s.label}</option>`).join('')}</select>
      </label>
      <button class="btn btn--secondary btn--sm coll-filters__toggle" type="button" data-filters-toggle aria-expanded="${ui.filtersOpen}" aria-controls="coll-filters-more">${icon('sliders-horizontal', { size: 16 })}Filtres<span class="tab__count" data-filter-count ${n ? '' : 'hidden'}>${n}</span></button>
    </div>
    <div class="coll-filters__more" id="coll-filters-more">
      <label class="select"><span class="sr-only">Extension</span><select class="input input--sm" data-f="set">${opts(sets, ui.set, 'Toutes extensions')}</select></label>
      <label class="select"><span class="sr-only">Type</span><select class="input input--sm" data-f="type">${opts(types, ui.type, 'Tous types')}</select></label>
      <label class="select"><span class="sr-only">Pack d'origine</span><select class="input input--sm" data-f="origin">${opts(origins, ui.origin, 'Tous packs')}</select></label>
      <label class="select"><span class="sr-only">Rareté</span><select class="input input--sm" data-f="rarity">${opts(rarities, ui.rarity, 'Toutes raretés')}</select></label>
      ${ui.tab === 'coffre' ? `<label class="check coll-group"><input type="checkbox" data-f="group" ${ui.group ? 'checked' : ''}><span>Regrouper les doublons</span></label>` : ''}
      <button class="btn btn--ghost btn--sm" type="button" data-reset data-reset-top ${n ? '' : 'hidden'}>Effacer les filtres</button>
    </div>
  </div>`;
}

export default {
  nav: 'collection',
  title: 'Collection',
  auth: true,

  render({ query }) {
    readQuery(query);
    if (!query.carte) ui.openedCard = null;
    const state = getState();
    const head = pageHead({ icon: 'archive', title: 'Ma collection' });

    if (!state.cards.length) {
      return `${head}${emptyState({
        iconName: 'vault',
        title: 'Ton coffre est vide',
        text: 'Ouvre ton premier pack : la carte arrivera ici.',
        action: '<a class="btn btn--primary" href="#/packs">Voir les packs</a>',
      })}`;
    }

    const s = stats();
    const hidden = new Set(state.pending);
    const counts = Object.fromEntries(TABS.filter((t) => t.key !== 'bilan').map((t) => [t.key, state.cards.filter((c) => inTab(c, t.key, hidden)).length]));
    const book = bilan();
    const tiles = [
      statTile({ iconName: 'vault', label: 'Cartes au coffre', value: num(s.vaultCount) }),
      statTile({ iconName: 'gem', label: 'Cote du coffre', value: eur(s.vaultValue), hint: 'cotes retenues pour le rachat' }),
      statTile({ iconName: 'hand-coins', label: 'Valeur de rachat', value: eur(s.vaultBuyback), hint: `${Math.round(RULES.buybackRate * 100)} % pendant ${RULES.buybackLockMinutes} min, ${Math.round(RULES.buybackLaterRate * 100)} % ensuite` }),
      statTile({ iconName: 'receipt', label: 'Écart avec ta dépense', value: signed(book.gap), hint: `dépensé ${eur(book.spent)} · <a href="#/collection?onglet=bilan" data-tab-link="bilan">voir le bilan</a>` }),
    ];

    return `
    ${head}
    ${hiddenBlock()}
    <div class="stats stats--4 coll-stats">${tiles.join('')}</div>
    ${objectivesStrip()}
    <div class="toolbar">
      <div class="tabs coll-tabs" role="tablist" aria-label="État des cartes">
        ${TABS.map((t) => `<button class="tab ${ui.tab === t.key ? 'is-active' : ''}" type="button" role="tab" id="coll-tab-${t.key}" aria-selected="${ui.tab === t.key}" aria-controls="coll-panel" data-tab="${t.key}">${icon(t.icon, { size: 16 })}${t.label}${t.key === 'bilan' ? '' : `<span class="tab__count">${counts[t.key]}</span>`}</button>`).join('')}
      </div>
    </div>
    ${
      ui.tab === 'bilan'
        ? `<div class="stack" role="tabpanel" id="coll-panel" aria-labelledby="coll-tab-bilan" data-bilan>${bilanPanel({ ordersShown: ui.ordersShown })}</div>`
        : `${filtersBar()}<div class="stack" role="tabpanel" id="coll-panel" aria-labelledby="coll-tab-${ui.tab}" data-results>${results()}</div>`
    }
    <div data-selbar>${selectionBar()}</div>`;
  },

  mount(root, { rerender, query }) {
    announceWishes();
    // Arrivée avec une carte précise dans l'adresse (journal, livraisons, évolution) : on ouvre sa fiche.
    if (query.carte && ui.openedCard !== query.carte) {
      ui.openedCard = query.carte;
      openCardDetail(query.carte, afterAction);
    }
    // L'adresse reflète toujours ce qui est affiché (et ne garde pas ?carte= une fois la fiche ouverte).
    if (query.carte || ui.urlKey === null) writeQuery();
    let timer = 0;

    /**
     * Le contrôle qui avait le focus a disparu avec la barre de sélection ou la carte (annulation, revente, livraison) : le focus ne retombe pas
     * sur <body> (le clavier repartirait du haut de la page), il passe à « Tout sélectionner », à défaut au titre de la page.
     * Rien n'est fait si une fenêtre est ouverte ou si le focus est déjà quelque part.
     */
    function keepFocus() {
      const active = document.activeElement;
      if ((active && active !== document.body) || document.documentElement.classList.contains('has-modal')) return;
      const heading = root.querySelector('h1');
      if (heading && !heading.hasAttribute('tabindex')) heading.tabIndex = -1;
      (root.querySelector('[data-select-all]') || heading)?.focus();
    }

    /** Après une revente ou une demande de livraison : la sélection est vidée, la page redessinée. */
    function afterAction() {
      ui.selected.clear();
      rerender();
      keepFocus();
    }

    const resultsEl = () => root.querySelector('[data-results]');
    // Annonce polie du nombre de cartes choisies : une seule phrase même si « Tout sélectionner » change tout d'un coup.
    let announced = pickedRows().length;
    let speakTimer = 0;
    const speakSelection = () => {
      clearTimeout(speakTimer);
      speakTimer = setTimeout(() => {
        const picked = pickedRows();
        if (picked.length === announced) return;
        announced = picked.length;
        announce(selectionSpeech(picked));
      }, 350);
    };
    const paintSelection = () => {
      const bar = root.querySelector('[data-selbar]');
      // « Annuler » vide la barre qui porte le focus : sans cela, il retomberait sur <body>.
      const hadFocus = Boolean(bar?.contains(document.activeElement));
      if (bar) bar.innerHTML = selectionBar();
      if (hadFocus && !bar.firstElementChild) keepFocus();
      // Lien d'évitement vers la barre : seulement tant qu'une sélection existe.
      const group = root.querySelector('.coll-select');
      const jump = group?.querySelector('[data-sel-jump]');
      const any = pickedRows().length > 0;
      if (group && any && !jump) group.insertAdjacentHTML('beforeend', selectionSkip());
      else if (jump && !any) jump.remove();
      speakSelection();
    };
    const paintResults = () => {
      const el = resultsEl();
      if (el) el.innerHTML = results();
      syncBoxes();
      paintSelection();
      const n = activeFilters();
      const badge = root.querySelector('[data-filter-count]');
      if (badge) {
        badge.textContent = String(n);
        badge.hidden = !n;
      }
      const reset = root.querySelector('[data-reset-top]');
      if (reset) reset.hidden = !n;
    };
    /** Cases et surbrillance d'après ui.selected (sans redessiner la grille : le focus reste en place). */
    function syncBoxes() {
      root.querySelectorAll('input[data-select]').forEach((box) => {
        const on = ui.selected.has(box.dataset.select);
        box.checked = on;
        box.closest('.tile-wrap')?.classList.toggle('is-selected', on);
      });
      const groups = new Map(groupCopies(selectableRows()).map((g) => [g.cardId, g.rows.map((r) => r.owned.uid)]));
      root.querySelectorAll('input[data-select-group]').forEach((box) => {
        const ids = groups.get(box.dataset.selectGroup) || [];
        const n = ids.filter((id) => ui.selected.has(id)).length;
        box.checked = ids.length > 0 && n === ids.length;
        box.indeterminate = n > 0 && n < ids.length;
        box.closest('.tile-wrap')?.classList.toggle('is-selected', n > 0);
      });
    }
    const select = (ids, on) => {
      ids.forEach((id) => (on ? ui.selected.add(id) : ui.selected.delete(id)));
      syncBoxes();
      paintSelection();
    };
    /** La sélection ne garde que ce que le filtre laisse voir : on ne revend jamais une carte cachée par un filtre. */
    const pruneSelection = () => {
      const visible = new Set(selectableRows().map((r) => r.owned.uid));
      [...ui.selected].forEach((id) => !visible.has(id) && ui.selected.delete(id));
    };
    const filterChanged = () => {
      ui.shown = PAGE;
      pruneSelection();
      writeQuery();
      paintResults();
    };

    function openCopies(cardId) {
      const group = groupCopies(selectableRows()).find((g) => g.cardId === cardId);
      if (!group) return;
      const { card } = group.rows[0];
      const copies = [...group.rows].sort((a, b) => a.owned.at - b.owned.at);
      openModal({
        title: `${card.name} · ${plural(copies.length, 'exemplaire', 'exemplaires')}`,
        size: 'md',
        body: `<p class="muted small">Coche les exemplaires à revendre ou à expédier. Un exemplaire garde son propre taux de rachat.</p>
          <ul class="copies">
            ${copies
              .map(
                ({ owned, info }) => `<li>
                  <label class="copies__pick"><input type="checkbox" data-copy="${esc(owned.uid)}" ${ui.selected.has(owned.uid) ? 'checked' : ''}><span class="sr-only">Sélectionner l'exemplaire obtenu le ${dateFr(owned.at)}</span></label>
                  <span class="copies__txt"><strong>${dateFr(owned.at)}</strong><small class="muted">${esc(originLabel(owned.pack))} · cote ${eur(info.held)} · rachat ${eur(info.buyback)} (${ratePct(info.rate)}${info.locked ? `, jusqu'à ${hourFr(info.lockUntil)}` : ''})</small></span>
                  <button class="btn btn--ghost btn--sm" type="button" data-copy-detail="${esc(owned.uid)}">Fiche</button>
                </li>`,
              )
              .join('')}
          </ul>`,
        footer: `<button class="btn btn--primary" type="button" data-close>Terminé</button>`,
        onMount(el, close) {
          el.addEventListener('change', (e) => {
            const box = e.target.closest('[data-copy]');
            if (!box) return;
            if (box.checked) ui.selected.add(box.dataset.copy);
            else ui.selected.delete(box.dataset.copy);
            paintSelection();
          });
          el.addEventListener('click', (e) => {
            const open = e.target.closest('[data-copy-detail]');
            if (!open) return;
            close();
            openCardDetail(open.dataset.copyDetail, afterAction);
          });
        },
        onClose: () => {
          syncBoxes();
          paintSelection();
        },
      });
    }

    const onClick = (e) => {
      const tab = e.target.closest('[data-tab]');
      if (tab) {
        ui.tab = tab.dataset.tab;
        ui.shown = PAGE;
        ui.selected.clear();
        // Les filtres d'une page ne s'appliquent pas à l'autre : chaque onglet repart propre, sauf la recherche.
        ui.set = ui.type = ui.origin = ui.rarity = '';
        writeQuery();
        rerender();
        return;
      }
      const link = e.target.closest('[data-tab-link]');
      if (link) {
        e.preventDefault();
        ui.tab = link.dataset.tabLink;
        ui.selected.clear();
        writeQuery();
        rerender();
        return;
      }
      // Case à cocher : Maj + clic sélectionne toute la plage depuis la dernière case touchée.
      const box = e.target.closest('input[data-select]');
      if (box) {
        const id = box.dataset.select;
        if (e.shiftKey && ui.anchor && ui.anchor !== id && !ui.group) {
          const order = selectableRows().map((r) => r.owned.uid);
          const a = order.indexOf(ui.anchor);
          const b = order.indexOf(id);
          if (a >= 0 && b >= 0) select(order.slice(Math.min(a, b), Math.max(a, b) + 1), box.checked);
          else select([id], box.checked);
        } else select([id], box.checked);
        ui.anchor = id;
        return;
      }
      const groupBox = e.target.closest('input[data-select-group]');
      if (groupBox) {
        const g = groupCopies(selectableRows()).find((x) => x.cardId === groupBox.dataset.selectGroup);
        if (g) select(g.rows.map((r) => r.owned.uid), groupBox.checked);
        return;
      }
      const detail = e.target.closest('[data-detail]');
      if (detail) {
        openCardDetail(detail.dataset.detail, afterAction);
        return;
      }
      const group = e.target.closest('[data-detail-group]');
      if (group) {
        openCopies(group.dataset.detailGroup);
        return;
      }
      if (e.target.closest('[data-select-all]')) {
        select(selectableRows().map((r) => r.owned.uid), true);
        return;
      }
      if (e.target.closest('[data-select-dups]')) {
        select(duplicatesToSelect(selectableRows()), true);
        return;
      }
      if (e.target.closest('[data-sel-jump]')) {
        root.querySelector('.selbar')?.focus();
        return;
      }
      if (e.target.closest('[data-clear]')) {
        ui.selected.clear();
        syncBoxes();
        paintSelection();
        return;
      }
      if (e.target.closest('[data-sell-selected]')) {
        sellFlow([...ui.selected], afterAction);
        return;
      }
      if (e.target.closest('[data-ship]')) {
        openShipping([...ui.selected], afterAction);
        return;
      }
      if (e.target.closest('[data-more]')) {
        const before = root.querySelectorAll('.coll-grid > *').length;
        ui.shown += PAGE;
        paintResults();
        const tiles = root.querySelectorAll('.coll-grid > *');
        // Le bouton a été redessiné (ou retiré) : le focus passe à la première carte ajoutée, et le nombre ajouté est annoncé.
        focusAdded(tiles[before], { fallback: root.querySelector('[data-more]'), message: `${plural(tiles.length - before, 'carte ajoutée', 'cartes ajoutées')}, ${num(tiles.length)} affichées.` });
        return;
      }
      if (e.target.closest('[data-more-orders]')) {
        const orders = () => [...root.querySelectorAll('[data-bilan] table')].at(-1)?.querySelectorAll('tbody tr') || [];
        const before = orders().length;
        ui.ordersShown += 8;
        rerender();
        const rows = orders();
        focusAdded(rows[before], { fallback: root.querySelector('[data-more-orders]'), message: `${plural(rows.length - before, 'commande ajoutée', 'commandes ajoutées')}, ${num(rows.length)} affichées.`, row: true });
        return;
      }
      if (e.target.closest('[data-reset]')) {
        ui.q = ui.set = ui.type = ui.origin = ui.rarity = '';
        root.querySelectorAll('[data-f]').forEach((el) => {
          if (el.dataset.f === 'q') el.value = '';
          else if (el.tagName === 'SELECT' && el.dataset.f !== 'sort') el.value = '';
        });
        filterChanged();
        return;
      }
      const toggle = e.target.closest('[data-filters-toggle]');
      if (toggle) {
        ui.filtersOpen = !ui.filtersOpen;
        root.querySelector('[data-filters]')?.classList.toggle('is-open', ui.filtersOpen);
        toggle.setAttribute('aria-expanded', String(ui.filtersOpen));
      }
    };

    const onChange = (e) => {
      const f = e.target.closest('[data-f]');
      if (!f || f.dataset.f === 'q') return;
      const key = f.dataset.f;
      ui[key] = key === 'group' ? f.checked : f.value;
      filterChanged();
    };
    const onInput = (e) => {
      if (!e.target.matches('[data-f="q"]')) return;
      ui.q = e.target.value;
      clearTimeout(timer);
      timer = setTimeout(filterChanged, 160);
    };

    root.addEventListener('click', onClick);
    root.addEventListener('change', onChange);
    root.addEventListener('input', onInput);
    syncBoxes();
    return () => {
      clearTimeout(timer);
      clearTimeout(speakTimer);
      root.removeEventListener('click', onClick);
      root.removeEventListener('change', onChange);
      root.removeEventListener('input', onInput);
    };
  },
};
