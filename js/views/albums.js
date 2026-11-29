// Albums : avancement par extension et par type, et liste de souhaits.
//
// Un album ne compte que ce qui peut sortir : les cartes que le joueur possède et celles qui sont au coffre en
// ce moment (voir reachablePool). Prendre tout le catalogue rendrait chaque album inachevable, donc trompeur.
// Une carte à révéler reste dans le total de son extension (elle existait avant l'achat) sans compter comme possédée :
// rien de cette page ne change avant la révélation.
// Aucun bonus n'est attaché à un album complet : c'est un objectif de collectionneur, pas un appât de mise.

import { cardById, stockCard } from '../catalog.js';
import { loadCatalogue } from '../catalogue.js';
import { albumProgress, wishPlan } from '../collection-lib.js';
import { ALBUM_MIN } from '../collection-stats.js';
import { esc, eur, num, pctFine, plural } from '../format.js';
import { icon } from '../icons.js';
import { drawableQty } from '../stock.js';
import { WISH_MAX, getState, wishlist } from '../store.js';
import { currentTheme } from '../theme.js';
import { emptyState, note, pageHead } from '../ui/blocks.js';
import { cardTile } from '../ui/card.js';
import { costSentence, openCardInfo, wishButton, wireWish } from '../ui/card-objective.js';
import { announceWishes } from '../ui/wish-alert.js';

/** Réglages d'affichage, gardés tant qu'on reste sur le site. */
const ui = { q: '', show: 'all', cat: null };

/** Fiche d'une carte souhaitée : le fonds, le coffre, ou le catalogue complet une fois chargé. */
const findCard = (id) => stockCard(id) || cardById(id) || ui.cat?.cards.find((c) => c.id === id) || null;

/** Barre d'avancement accessible : « 4 cartes sur 12 ». */
const meter = (owned, total, extra = '') => `<span class="meter ${total && owned === total ? 'meter--done' : ''} ${extra}" role="img" aria-label="${owned} ${owned > 1 ? 'cartes' : 'carte'} sur ${total}"><i style="width:${total ? Math.round((owned / total) * 100) : 0}%"></i></span>`;

/* ------------------------------------------------------------ liste de souhaits */

function wishRow(w) {
  const card = findCard(w.id);
  if (!card) return `<li class="wish-row wish-row--loading"><span class="muted">Chargement de la fiche…</span></li>`;
  const live = stockCard(card.id) || card;
  const here = drawableQty(w.id);
  const [best] = wishPlan(live);
  return `<li class="wish-row ${here ? 'is-here' : ''}">
    <button class="wish-row__card" type="button" data-info="${esc(card.id)}" aria-label="Voir la fiche : ${esc(card.name)}">${cardTile(live, { tag: 'span', showValue: false })}</button>
    <div class="wish-row__body">
      <h3>${esc(card.name)} <small class="muted">${esc(card.set)}</small></h3>
      <p>${here ? `<span class="badge badge--stock">${icon('archive', { size: 13 })}Au coffre${here > 1 ? ` ×${num(here)}` : ''}</span>` : `<span class="badge badge--out">Pas au coffre</span>`} <strong>${live.value ? eur(live.value) : 'Cote inconnue'}</strong></p>
      <p class="small muted">${best ? `Sort du ${esc(best.pack.name)} à ${pctFine(best.p)} par pack.` : here ? 'Aucun pack ne la propose en ce moment (Évolution ou lot de giveaway).' : "Elle ne peut sortir que si elle est au coffre : on te le dira dès qu'elle y entre."}</p>
      ${best ? `<p class="small muted">${costSentence(live)}</p>` : ''}
    </div>
    <div class="wish-row__actions">${wishButton(card.id)}</div>
  </li>`;
}

function wishSection() {
  const list = wishlist();
  const head = `<div class="section__head"><h2>${icon('star', { size: 22 })}<span>Ma liste de souhaits</span></h2><span class="simulated" title="Au plus ${WISH_MAX} cartes">${list.length} / ${WISH_MAX}</span></div>`;
  if (!list.length) {
    return `<section class="panel panel--pad">${head}<p class="muted">Ta liste est vide. Ouvre la fiche d'une carte (page Cartes, album ou collection) et touche « Je la veux » : on te dit où elle sort, à quelle chance, et quand elle entre au coffre.</p><a class="btn btn--secondary" href="#/cartes">${icon('library', { size: 16 })}Chercher une carte</a></section>`;
  }
  const here = list.filter((w) => drawableQty(w.id) > 0).length;
  return `<section class="panel panel--pad">${head}
    ${here ? `<p class="note note--info">${icon('info', { size: 16 })}<span><strong>${plural(here, 'carte', 'cartes')}</strong> de ta liste ${here > 1 ? 'sont' : 'est'} au coffre en ce moment.</span></p>` : ''}
    <ul class="wish-list">${list.map(wishRow).join('')}</ul>
    <p class="small muted">Les chances et les coûts sont des moyennes calculées sur les tables de tirage du moment. Viser une carte précise coûte presque toujours plus que sa cote : fixe-toi une limite dans les <a href="#/parametres">paramètres</a>.</p>
  </section>`;
}

/* ----------------------------------------------------------------- liste */

function typeCard(t, featured) {
  return `<div class="album-type ${featured ? 'is-featured' : ''}">
    <span class="album-type__name">${esc(t.name)}${featured ? ' <small class="muted">ton thème</small>' : ''}</span>
    ${meter(t.owned, t.total)}
    <small class="muted">${t.owned} / ${t.total}</small>
  </div>`;
}

/** Une extension de moins de ALBUM_MIN cartes possibles s'affiche, mais ne compte ni pour les défis ni pour le classement. */
const countsForChallenges = (a) => a.total >= ALBUM_MIN;

function albumCard(a) {
  const counts = countsForChallenges(a);
  return `<a class="album ${a.started ? 'is-started' : ''}" href="#/albums/${encodeURIComponent(a.key)}">
    <span class="album__name">${esc(a.name)}</span>
    <small class="muted">${esc(a.code)} · ${plural(a.total, 'carte possible', 'cartes possibles')}${counts ? '' : ' · trop petite pour les défis'}</small>
    ${meter(a.owned, a.total)}
    <span class="album__count"><strong>${a.owned}</strong> / ${a.total}${a.owned === a.total && counts ? ` ${icon('circle-check', { size: 15 })}` : ''}</span>
  </a>`;
}

function listPage() {
  const featuredType = currentTheme().match?.types?.[0];
  const progress = albumProgress({ featuredType });
  const q = ui.q.trim().toLowerCase();
  const sets = progress.sets.filter((a) => !q || a.name.toLowerCase().includes(q) || a.code.toLowerCase().includes(q));
  const started = sets.filter((a) => a.started).length;
  const waiting = getState().pending.length;
  return `
    ${pageHead({ icon: 'list-checks', title: 'Albums', lead: `Complète les extensions et les types. Un album ne compte que ce qui peut sortir : les cartes que tu possèdes et celles qui sont au coffre en ce moment (${num(progress.total)} aujourd'hui). Les extensions de moins de ${ALBUM_MIN} cartes possibles s'affichent aussi, mais ne comptent pas dans les défis. Aucun bonus n'est attaché à un album complet.` })}
    ${waiting ? note(`${plural(waiting, 'carte à révéler ne change', 'cartes à révéler ne changent')} rien aux albums avant la révélation. <a href="#/ouverture">Reprendre l'ouverture</a>`, 'info') : ''}
    ${wishSection()}
    <section class="panel panel--pad">
      <div class="section__head"><h2>${icon('gem', { size: 22 })}<span>Par type</span></h2><span class="simulated">${progress.owned} / ${progress.total} cartes différentes</span></div>
      <div class="album-types">${progress.types.map((t) => typeCard(t, t.key === featuredType)).join('')}</div>
    </section>
    <section class="panel panel--pad">
      <div class="section__head"><h2>${icon('library', { size: 22 })}<span>Par extension</span></h2><span class="simulated">${started} commencée${started > 1 ? 's' : ''} sur ${sets.length}</span></div>
      <label class="coll-search album-search">${icon('search', { size: 17 })}<span class="sr-only">Chercher une extension</span><input class="input" type="search" data-q placeholder="Chercher une extension" value="${esc(ui.q)}" autocomplete="off" maxlength="40"></label>
      <div class="album-grid" data-albums>${sets.length ? sets.map(albumCard).join('') : '<p class="muted">Aucune extension ne porte ce nom.</p>'}</div>
    </section>`;
}

/* ---------------------------------------------------------------- détail */

function detailPage(setId) {
  const album = albumProgress().sets.find((a) => a.key === setId);
  if (!album) {
    return `${pageHead({ icon: 'list-checks', title: 'Album introuvable' })}${emptyState({ iconName: 'search', title: "Cette extension n'a aucune carte possible pour l'instant", text: "Le coffre n'en contient plus et tu n'en possèdes pas.", action: '<a class="btn btn--primary" href="#/albums">Tous les albums</a>' })}`;
  }
  // Une carte à révéler que le coffre n'a plus compte dans le total mais n'a pas de tuile : « Pas au coffre » la désignerait.
  const shown = album.entries.filter((e) => !e.hidden && (ui.show === 'missing' ? e.copies === 0 : ui.show === 'owned' ? e.copies > 0 : true));
  const missing = album.total - album.owned;
  const tile = (e) => {
    const left = drawableQty(e.card.id);
    const status = e.copies
      ? `<span class="tile__status">${icon('check', { size: 14 })}${e.copies > 1 ? `×${e.copies} possédées` : 'Possédée'}</span>`
      : `<span class="tile__status tile__status--off">${left ? `Au coffre${left > 1 ? ` ×${num(left)}` : ''}` : 'Pas au coffre'}</span>`;
    return `<div class="album-tile ${e.copies ? 'is-owned' : 'is-missing'}">${cardTile(stockCard(e.card.id) || e.card, { tag: 'button', attrs: `type="button" data-info="${esc(e.card.id)}"`, extra: status, cls: e.copies ? '' : 'is-missing' })}</div>`;
  };
  return `
    <a class="back-link" href="#/albums">${icon('arrow-left', { size: 16 })}Tous les albums</a>
    ${pageHead({ icon: 'list-checks', title: album.name, lead: `${esc(album.code)} · ${plural(album.total, 'carte possible', 'cartes possibles')} : celles que tu possèdes et celles qui sont au coffre en ce moment.` })}
    <section class="panel panel--pad">
      <div class="album-progress"><strong>${album.owned} / ${album.total}</strong>${meter(album.owned, album.total)}<span class="muted small">${missing ? `${plural(missing, 'carte à trouver', 'cartes à trouver')}, ${missing > 1 ? 'toutes' : 'elle est'} au coffre` : countsForChallenges(album) ? 'Album complet' : 'Extension complète (trop petite pour compter dans les défis)'}</span></div>
      <div class="tabs" role="tablist" aria-label="Cartes de l'album">
        ${[['all', 'Toutes'], ['missing', 'À trouver'], ['owned', 'Possédées']].map(([key, label]) => `<button class="tab ${ui.show === key ? 'is-active' : ''}" type="button" role="tab" aria-selected="${ui.show === key}" data-show="${key}">${label}</button>`).join('')}
      </div>
      ${shown.length ? `<div class="tile-grid">${shown.map(tile).join('')}</div>` : '<p class="muted">Rien à afficher pour ce filtre.</p>'}
    </section>`;
}

export default {
  nav: 'albums',
  title: 'Albums',
  auth: true,

  render({ params }) {
    return params.set ? detailPage(params.set) : listPage();
  },

  mount(root, { rerender, params }) {
    announceWishes();
    // Les cartes de la liste de souhaits qui ne sont pas dans le fonds viennent du catalogue complet.
    if (!params.set && !ui.cat && wishlist().some((w) => !findCard(w.id))) {
      loadCatalogue()
        .then((cat) => {
          ui.cat = cat;
          rerender();
        })
        .catch(() => {});
    }
    let timer = 0;
    const onClick = (e) => {
      const info = e.target.closest('[data-info]');
      if (info) {
        const card = findCard(info.dataset.info);
        if (card) openCardInfo(card, { onWish: rerender });
        return;
      }
      const show = e.target.closest('[data-show]');
      if (show) {
        ui.show = show.dataset.show;
        rerender();
      }
    };
    const onInput = (e) => {
      if (!e.target.matches('[data-q]')) return;
      ui.q = e.target.value;
      clearTimeout(timer);
      timer = setTimeout(() => {
        const grid = root.querySelector('[data-albums]');
        if (!grid) return;
        const q = ui.q.trim().toLowerCase();
        const sets = albumProgress().sets.filter((a) => !q || a.name.toLowerCase().includes(q) || a.code.toLowerCase().includes(q));
        grid.innerHTML = sets.length ? sets.map(albumCard).join('') : '<p class="muted">Aucune extension ne porte ce nom.</p>';
      }, 160);
    };
    root.addEventListener('click', onClick);
    root.addEventListener('input', onInput);
    // Retirer une carte de la liste redessine la page (la ligne disparaît).
    const unwire = wireWish(root, () => rerender());
    return () => {
      unwire();
      clearTimeout(timer);
      root.removeEventListener('click', onClick);
      root.removeEventListener('input', onInput);
    };
  },
};
