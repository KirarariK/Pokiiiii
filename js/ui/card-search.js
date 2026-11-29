// Recherche d'une carte au cœur de l'accueil : « de quel pack sort-elle, et à quelle chance ? »
// Un champ, des suggestions instantanées (les cartes du coffre, avec leur meilleure chance) et un accès à la
// page Cartes. Combobox accessible : flèches, Entrée, Échap ; la liste est annoncée aux lecteurs d'écran.
// Aucune image dans les suggestions : taper ne charge rien (une carte pèse plus de 100 Ko).

import { bestDropOfCard, cardRef, packCardIds, stockCards } from '../catalog.js';
import { fold } from '../catalogue.js';
import { PACKS } from '../data/packs.js';
import { esc, eur, num, oneIn, pctFine } from '../format.js';
import { icon } from '../icons.js';
import { stockVersion } from '../stock.js';

/** Nombre de suggestions affichées. */
const MAX = 8;

let index = { v: -1, rows: [] };

/** Cartes du coffre avec leur texte de recherche, recalculé quand le stock change. */
function rows() {
  const v = stockVersion();
  if (index.v !== v) index = { v, rows: stockCards().map((card) => ({ card, text: fold(`${card.name} ${card.nameEn} ${card.set} ${card.code} ${card.number}`) })) };
  return index.rows;
}

/**
 * Cartes du coffre qui correspondent à la saisie (tous les mots doivent s'y trouver). Les cartes qu'un pack peut
 * donner passent d'abord, puis celles dont le nom commence par la saisie, puis les plus cotées.
 * @returns {{ total: number, items: Array<{ card: object, best: object|null }> }}
 */
export function suggestCards(query) {
  const words = fold(query.trim()).split(/\s+/).filter(Boolean);
  if (!words.length) return { total: 0, items: [] };
  const first = words[0];
  const found = rows()
    .filter((r) => words.every((w) => r.text.includes(w)))
    .map(({ card }) => ({ card, best: bestDropOfCard(card.id), starts: fold(card.name).startsWith(first) || fold(card.nameEn).startsWith(first) }));
  found.sort((a, b) => Number(Boolean(b.best)) - Number(Boolean(a.best)) || Number(b.starts) - Number(a.starts) || b.card.value - a.card.value || a.card.id.localeCompare(b.card.id));
  return { total: found.length, items: found.slice(0, MAX) };
}

/** Ce que la carte promet : sa meilleure chance, ou la raison pour laquelle aucun pack ne la donne. */
function chanceText(best) {
  if (best) return `<span><strong>${esc(best.pack.short)}</strong> · ${oneIn(best.p)}</span><small>${pctFine(best.p)}${best.others ? ` · +${best.others} autre${best.others > 1 ? 's' : ''} pack${best.others > 1 ? 's' : ''}` : ''}</small>`;
  return `<span class="muted">Évolution seulement</span><small>aucun pack ne la propose</small>`;
}

/**
 * Bloc de recherche de l'accueil.
 * @param {{ aside?: string }} [opts]  aside : contenu à côté du champ (la carte du jour du joueur connecté)
 */
export function cardSearch({ aside = '' } = {}) {
  const drawable = packCardIds(PACKS).size;
  return `<section class="section search-band ${aside ? 'search-band--with-aside' : ''}" aria-labelledby="search-title">
    <div class="search-band__main">
      <div class="search-band__copy">
        <h2 id="search-title">${icon('search', { size: 22 })}<span>Quelle carte veux-tu ?</span></h2>
        <p class="muted">Cherche une carte : on te dit de quels packs elle sort, et à quelle chance. ${drawable ? `${drawable > 1 ? `${num(drawable)} cartes sont tirables` : 'Une seule carte est tirable'} en ce moment.` : 'Aucune carte n\'est tirable en ce moment (le coffre est vide).'}</p>
      </div>
      <form class="combo" role="search" aria-label="Recherche d'une carte et de ses packs" data-card-search novalidate>
        <div class="combo__field">
          <span class="combo__ico" aria-hidden="true">${icon('search', { size: 18 })}</span>
          <input class="combo__input" type="search" name="q" id="home-q" role="combobox" aria-expanded="false" aria-controls="home-q-list" aria-autocomplete="list" aria-label="Nom d'une carte" placeholder="Nom d'une carte, d'une extension…" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="search">
          <button class="btn btn--primary combo__go" type="submit">Chercher</button>
        </div>
        <ul class="combo__list" id="home-q-list" role="listbox" aria-label="Suggestions" hidden></ul>
        <p class="sr-only" role="status" aria-live="polite" data-search-status></p>
      </form>
    </div>
    ${aside}
  </section>`;
}

/** Branche la recherche de l'accueil. Retourne la fonction de nettoyage. */
export function mountCardSearch(root) {
  const form = root.querySelector('[data-card-search]');
  if (!form) return () => {};
  const input = form.elements.q;
  const list = form.querySelector('.combo__list');
  const status = form.querySelector('[data-search-status]');
  let active = -1;

  const go = (q) => {
    location.hash = q ? `#/cartes?q=${encodeURIComponent(q)}` : '#/cartes';
  };
  const options = () => [...list.querySelectorAll('[role="option"]')];
  const close = () => {
    list.hidden = true;
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
    active = -1;
  };
  const setActive = (i) => {
    const items = options();
    active = items.length ? (i + items.length) % items.length : -1;
    items.forEach((el, k) => el.setAttribute('aria-selected', String(k === active)));
    if (active >= 0) {
      input.setAttribute('aria-activedescendant', items[active].id);
      items[active].scrollIntoView({ block: 'nearest' });
    } else input.removeAttribute('aria-activedescendant');
  };
  const paint = () => {
    const q = input.value.trim();
    if (!q) {
      close();
      status.textContent = '';
      return;
    }
    const { total, items } = suggestCards(q);
    const all = `<li class="combo__opt combo__opt--all" id="home-q-all" role="option" aria-selected="false" data-href="#/cartes?q=${esc(encodeURIComponent(q))}">${icon('library', { size: 16 })}<span>${total ? `Voir les ${num(total)} résultat${total > 1 ? 's' : ''} dans Cartes` : `Aucune carte au coffre pour « ${esc(q)} ». Chercher dans Cartes, coffre et catalogue complet`}</span></li>`;
    list.innerHTML =
      items
        .map(
          ({ card, best }, i) => `<li class="combo__opt" id="home-q-${i}" role="option" aria-selected="false" data-href="#/cartes?q=${esc(encodeURIComponent(card.name))}">
            <span class="combo__name"><strong>${esc(card.name)}</strong><small>${esc(card.set)} · ${esc(cardRef(card))} · ${eur(card.value)}</small></span>
            <span class="combo__chance">${chanceText(best)}</span>
          </li>`,
        )
        .join('') + all;
    list.hidden = false;
    input.setAttribute('aria-expanded', 'true');
    active = -1;
    input.removeAttribute('aria-activedescendant');
    status.textContent = total ? `${total} carte${total > 1 ? 's' : ''} trouvée${total > 1 ? 's' : ''}. Flèches haut et bas pour choisir, Entrée pour ouvrir.` : 'Aucune carte au coffre ne correspond.';
  };

  const onInput = () => paint();
  const onKey = (e) => {
    if (e.key === 'Escape') {
      if (!list.hidden) {
        e.preventDefault();
        close();
      }
      return;
    }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (list.hidden) paint();
      if (list.hidden) return;
      e.preventDefault();
      setActive(active < 0 ? (e.key === 'ArrowDown' ? 0 : -1) : active + (e.key === 'ArrowDown' ? 1 : -1));
      return;
    }
    if (e.key === 'Enter' && active >= 0) {
      e.preventDefault();
      const href = options()[active]?.dataset.href;
      if (href) location.hash = href;
    }
  };
  const onSubmit = (e) => {
    e.preventDefault();
    go(input.value.trim());
  };
  const onListClick = (e) => {
    const opt = e.target.closest('[role="option"]');
    if (opt?.dataset.href) location.hash = opt.dataset.href;
  };
  // Le clic sur une suggestion ne doit pas faire perdre le focus au champ avant d'être traité.
  const onListDown = (e) => e.preventDefault();
  const onFocusOut = (e) => {
    if (!form.contains(e.relatedTarget)) close();
  };

  input.addEventListener('input', onInput);
  input.addEventListener('keydown', onKey);
  form.addEventListener('submit', onSubmit);
  form.addEventListener('focusout', onFocusOut);
  list.addEventListener('mousedown', onListDown);
  list.addEventListener('click', onListClick);
  return () => {
    input.removeEventListener('input', onInput);
    input.removeEventListener('keydown', onKey);
    form.removeEventListener('submit', onSubmit);
    form.removeEventListener('focusout', onFocusOut);
    list.removeEventListener('mousedown', onListDown);
    list.removeEventListener('click', onListClick);
  };
}
