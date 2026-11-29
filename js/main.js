// Point d'entrée : habillage, routeur par ancre (#/chemin) et actions globales.

import { BRAND } from './config.js';
import { startAchievements } from './achievements.js';
import { icon } from './icons.js';
import { getState, isLoggedIn, logout, resetDemo, subscribe } from './store.js';
import { applyTheme, currentTheme, openThemeChooser, savedTheme } from './theme.js';
import { initAnnouncer } from './ui/announce.js';
import { refreshCountdowns, startCountdowns } from './ui/countdown.js';
import { startChangelogNotice } from './ui/changelog-view.js';
import { enhanceTabs, initEnhancements } from './ui/enhance.js';
import { afterPops, isHistoryTraversal } from './ui/history-layer.js';
import { ignoreHeldEnter } from './ui/confirm-tap.js';
import { closeModal, confirmDialog, toast } from './ui/modal.js';
import { closeNav, initNavDrawer, openNav } from './ui/nav-drawer.js';
import { startRealityCheck } from './ui/reality-check.js';
import { rememberScroll, savedScroll, scrollTo } from './ui/scroll-memory.js';
import { paintDailyDot, renderAccount, renderShell, setActiveNav } from './ui/shell.js';
import { dismissStorageError, initStatusBar, paintStatusBar, showStorageError } from './ui/statusbar.js';
import { openTopup } from './ui/topup.js';

import home from './views/home.js';
import packs from './views/packs.js';
import pack from './views/pack.js';
import opening from './views/opening.js';
import evolution from './views/evolution.js';
import collection from './views/collection.js';
import shipments from './views/shipments.js';
import albums from './views/albums.js';
import giveaways from './views/giveaways.js';
import giveaway from './views/giveaway.js';
import rewards from './views/rewards.js';
import leaderboard from './views/leaderboard.js';
import wallet from './views/wallet.js';
import profile from './views/profile.js';
import bilan from './views/bilan.js';
import settings from './views/settings.js';
import auth from './views/auth.js';
import cards from './views/cards.js';
import fairness from './views/fairness.js';
import tirage from './views/tirage.js';
import regles from './views/regles.js';
import admin from './views/admin.js';
import faq from './views/faq.js';
import transparency from './views/transparency.js';
import contact from './views/contact.js';
import legal from './views/legal.js';
import notFound from './views/not-found.js';

/**
 * Une vue : { title, nav?, auth?, immersive?, render(ctx) -> html, mount?(root, ctx) -> nettoyage }.
 * ctx : { path, params, query, navigate, rerender }.
 */
const ROUTES = [
  ['/', home],
  ['/packs', packs],
  ['/packs/:slug', pack],
  ['/ouverture', opening],
  ['/evolution', evolution],
  ['/cartes', cards],
  ['/collection', collection],
  ['/livraisons', shipments],
  ['/albums', albums],
  ['/albums/:set', albums],
  ['/giveaways', giveaways],
  ['/giveaways/:id', giveaway],
  ['/recompenses', rewards],
  ['/classement', leaderboard],
  ['/solde', wallet],
  ['/profil', profile],
  ['/bilan', bilan],
  ['/parametres', settings],
  ['/connexion', auth],
  ['/equite', fairness],
  ['/equite/tirage/:nonce', tirage],
  ['/regles', regles],
  ['/admin', admin],
  ['/admin/:tab', admin],
  ['/faq', faq],
  ['/transparence', transparency],
  ['/contact', contact],
  ['/legal/:doc', legal],
].map(([pattern, view]) => ({ parts: pattern.split('/').filter(Boolean), view }));

/** Anciennes adresses -> nouvelles. */
const MOVED = { '/pilotage': '/admin/pilotage' };

function parseHash() {
  const raw = location.hash.replace(/^#/, '') || '/';
  const [pathPart, queryPart = ''] = raw.split('?');
  const path = `/${pathPart.split('/').filter(Boolean).join('/')}`;
  return { path, query: Object.fromEntries(new URLSearchParams(queryPart)) };
}

function match(path) {
  const segs = path.split('/').filter(Boolean);
  for (const { parts, view } of ROUTES) {
    if (parts.length !== segs.length) continue;
    const params = {};
    const ok = parts.every((part, i) => {
      if (part.startsWith(':')) {
        try {
          params[part.slice(1)] = decodeURIComponent(segs[i]);
        } catch {
          return false;
        }
        return true;
      }
      return part === segs[i];
    });
    if (ok) return { view, params };
  }
  return { view: notFound, params: {} };
}

export function navigate(to, { replace = false } = {}) {
  const target = `#${to}`;
  // Une fenêtre ou le tiroir vient peut-être de se fermer : on attend la fin du retour d'historique
  // qu'ils ont demandé, sinon il annulerait cette navigation (voir ui/history-layer.js).
  afterPops(() => {
    if (location.hash === target) {
      render();
      return;
    }
    if (replace) location.replace(target);
    else location.hash = target;
  });
}

let cleanup = null;
let currentPath = null;
/** Adresse complète (chemin et paramètres) de la page affichée : clé de la mémoire de défilement. */
let currentKey = null;

/**
 * Retrouve un élément après un nouveau rendu : son identifiant, ou à défaut le nom d'un champ
 * (avec sa valeur pour une case ou un bouton radio), ou son premier attribut data- (même vide).
 * L'index départage les éléments qui partagent le même sélecteur.
 */
function focusKey(el, root = document) {
  const tag = el.tagName.toLowerCase();
  let selector = null;
  if (el.id) selector = `#${CSS.escape(el.id)}`;
  else if (el.getAttribute('name') && ['input', 'select', 'textarea', 'button'].includes(tag)) {
    const byValue = el.type === 'radio' || el.type === 'checkbox' ? `[value="${CSS.escape(el.value)}"]` : '';
    selector = `${tag}[name="${CSS.escape(el.getAttribute('name'))}"]${byValue}`;
  } else {
    const attr = [...el.attributes].find((a) => a.name.startsWith('data-'));
    if (attr) selector = attr.value === '' ? `${tag}[${attr.name}]` : `${tag}[${attr.name}="${CSS.escape(attr.value)}"]`;
  }
  if (!selector) return null;
  return { selector, index: Math.max(0, [...root.querySelectorAll(selector)].indexOf(el)) };
}

/** Élément désigné par focusKey() dans la page redessinée (le premier du même sélecteur à défaut du même index). */
function resolveFocus(key, root = document) {
  if (!key) return null;
  const all = root.querySelectorAll(key.selector);
  return all[key.index] || all[0] || null;
}

/** Onglets et groupes de choix : les flèches passent d'un élément au suivant et l'activent. */
function onArrowKeys(e) {
  if (e.defaultPrevented || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(e.key)) return;
  const item = e.target.closest?.('button[role="tab"], button[role="radio"]');
  const group = item?.closest('[role="tablist"], [role="radiogroup"]');
  if (!group) return;
  const items = [...group.querySelectorAll('button[role="tab"], button[role="radio"]')].filter((el) => !el.disabled);
  const index = items.indexOf(item);
  const step = e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 1;
  const next = e.key === 'Home' ? items[0] : e.key === 'End' ? items[items.length - 1] : items[(index + step + items.length) % items.length];
  if (!next || next === item) return;
  e.preventDefault();
  const key = focusKey(next);
  next.click();
  // Le clic peut redessiner le groupe : on focalise l'élément tel qu'il existe après.
  (resolveFocus(key) || next).focus({ preventScroll: true });
}

/**
 * Rangées qui défilent à l'horizontale (plus gros hits, derniers tirages, autres boosters) : au clavier, la tuile qui reçoit le focus est
 * amenée entièrement dans le champ de sa rangée (le défilement natif du focus en laissait parfois 12 px sur 150 visibles).
 * Seulement pour un focus clavier : un clic ou un toucher ne fait pas défiler.
 */
function onRowFocus(e) {
  const el = e.target;
  if (!(el instanceof Element)) return;
  const tile = el.closest('.hits > *, .pulls > *, .others__row > *');
  if (!tile) return;
  try {
    if (!el.matches(':focus-visible')) return;
  } catch {
    // Navigateur sans :focus-visible : le défilement natif du focus reste seul.
    return;
  }
  tile.scrollIntoView({ inline: 'nearest', block: 'nearest' });
}

/** Tableaux défilants : atteignables au clavier, avec un nom pour les lecteurs d'écran. */
function labelTables() {
  document.querySelectorAll('.table-wrap:not([tabindex])').forEach((el) => {
    el.tabIndex = 0;
    el.setAttribute('role', 'region');
    el.setAttribute('aria-label', el.closest('section')?.querySelector('h1, h2')?.textContent.trim() || 'Tableau');
  });
}

/** Page d'erreur : le joueur peut recharger ou repartir de zéro, il n'est jamais bloqué. */
const OOPS = `<section class="empty empty--error">
  <span class="empty__ico">${icon('triangle-alert', { size: 30 })}</span>
  <h1>Oups</h1>
  <p>Cette page n'a pas pu s'afficher. Un état enregistré dans ce navigateur est peut-être incomplet.</p>
  <div class="empty__actions">
    <a class="btn btn--primary" href="#/">Retour à l'accueil</a>
    <button class="btn btn--secondary" type="button" data-action="reload">${icon('rotate-cw', { size: 16 })}Recharger la page</button>
    <button class="btn btn--ghost" type="button" data-action="reset-demo">${icon('trash-2', { size: 16 })}Réinitialiser la démo</button>
  </div>
</section>`;

/** Une page sans titre de niveau 1 (« Pack introuvable », « Rien à ouvrir »…) : le titre de son état vide en devient un. */
function ensureHeading(main) {
  if (main.querySelector('h1')) return;
  const h2 = main.querySelector('.empty h2');
  if (!h2) return;
  const h1 = document.createElement('h1');
  h1.className = h2.className;
  h1.innerHTML = h2.innerHTML;
  h2.replaceWith(h1);
}

/** Le focus suit le changement de page : sur le titre (lu par les lecteurs d'écran), à défaut sur le contenu. */
function focusPage(main) {
  const active = document.activeElement;
  // La vue (ou la restauration de focus) a déjà placé le focus dans la page : on n'y touche pas.
  if (active && active !== main && active !== document.body && main.contains(active)) return;
  const heading = main.querySelector('h1');
  if (heading && !heading.hasAttribute('tabindex')) heading.tabIndex = -1;
  (heading || main).focus({ preventScroll: true });
}

/** Entrée de page : un léger fondu, coupé en mouvement réduit (voir css/design.css). */
function enterPage(main) {
  main.classList.remove('is-entering');
  // Relance l'animation si on enchaîne deux pages très vite.
  void main.offsetWidth;
  main.classList.add('is-entering');
  clearTimeout(enterPage.timer);
  enterPage.timer = setTimeout(() => main.classList.remove('is-entering'), 700);
}

function render({ keepScroll = false } = {}) {
  const { path, query } = parseHash();
  if (MOVED[path]) {
    navigate(MOVED[path], { replace: true });
    return;
  }
  const { view, params } = match(path);

  if (view.auth && !isLoggedIn()) {
    navigate(`/connexion?redirect=${encodeURIComponent(path)}`, { replace: true });
    return;
  }

  const main = document.getElementById('main');
  const shell = document.getElementById('shell');
  const scrollY = window.scrollY;
  const key = location.hash || '#/';
  // Page redessinée sur place : on retrouvera l'élément qui avait le focus (onglet, filtre…).
  const focused = path === currentPath && main.contains(document.activeElement) ? focusKey(document.activeElement, main) : null;

  try {
    cleanup?.();
  } catch (err) {
    console.error(err);
  }
  cleanup = null;
  closeNav({ restoreFocus: false });
  closeSearch({ restoreFocus: false });
  if (path !== currentPath) closeModal();

  const ctx = { path, params, query, navigate, rerender: () => render({ keepScroll: true }) };
  let html;
  try {
    html = view.render(ctx);
  } catch (err) {
    console.error(err);
    html = OOPS;
  }
  main.innerHTML = html;
  ensureHeading(main);
  shell.classList.toggle('is-immersive', Boolean(view.immersive));
  const title = typeof view.title === 'function' ? view.title(ctx) : view.title;
  document.title = title ? `${title} — ${BRAND.name}` : `${BRAND.name} — Packs mystère (démo)`;
  setActiveNav(view.nav || '');
  paintStatusBar(path);
  refreshCountdowns(main);

  try {
    cleanup = view.mount?.(main, ctx) || null;
  } catch (err) {
    console.error(err);
  }

  try {
    enhanceTabs(main);
  } catch (err) {
    console.error(err);
  }
  const restored = resolveFocus(focused, main);
  if (restored) restored.focus({ preventScroll: true });
  if (keepScroll && path === currentPath) window.scrollTo({ top: scrollY, left: 0, behavior: 'instant' });
  else {
    // Retour ou Avancer : la page reprend sa position ; un lien neuf s'ouvre en haut.
    scrollTo(isHistoryTraversal() ? (savedScroll(key) ?? 0) : 0);
    if (currentPath !== null) {
      focusPage(main);
      if (!view.immersive) enterPage(main);
    }
  }
  currentPath = path;
  currentKey = key;
}

/* ------------------------------------------------------- recherche (mobile) */

const topbar = () => document.querySelector('.topbar');

/** Sous 1024 px, la recherche est une loupe qui déplie le champ sur toute la largeur de la barre. */
function openSearch() {
  const bar = topbar();
  if (!bar) return;
  bar.classList.add('is-searching');
  bar.querySelector('.topbar__search-open')?.setAttribute('aria-expanded', 'true');
  bar.querySelector('.topbar__search input')?.focus();
}

function closeSearch({ restoreFocus = true } = {}) {
  const bar = topbar();
  if (!bar?.classList.contains('is-searching')) return;
  bar.classList.remove('is-searching');
  const opener = bar.querySelector('.topbar__search-open');
  opener?.setAttribute('aria-expanded', 'false');
  if (restoreFocus) opener?.focus({ preventScroll: true });
}

/* ------------------------------------------------------- actions globales */

/** Reflète les réglages d'affichage sur <html> pour que le CSS puisse en tenir compte. */
function applySettings({ settings }) {
  document.documentElement.dataset.motion = settings.motion ? 'on' : 'off';
}

const ACTIONS = {
  theme() {
    closeNav();
    // La page est redessinée ensuite : certaines illustrations suivent le thème.
    openThemeChooser().then(() => render({ keepScroll: true }));
  },
  'nav-open': openNav,
  'nav-close': () => closeNav(),
  'search-open': openSearch,
  'search-close': () => closeSearch(),
  'status-dismiss': dismissStorageError,
  reload: () => location.reload(),
  async 'reset-demo'() {
    const ok = await confirmDialog({
      title: 'Réinitialiser la démo ?',
      confirm: 'Tout effacer',
      danger: true,
      body: '<p>Ton compte démo, ton solde fictif, ta collection, tes tirages et tes réglages seront effacés de ce navigateur.</p><p class="muted small">Ta limite de dépenses et une pause en cours sont conservées.</p>',
    });
    if (!ok) return;
    resetDemo();
    toast('La démo a été réinitialisée.', 'success');
    navigate('/');
  },
  topup: () => openTopup(),
  logout() {
    logout();
    toast('Tu es déconnecté.', 'info');
    navigate('/');
  },
};

// Le navigateur refuse d'enregistrer (stockage plein, navigation privée) : bandeau persistant, pas un toast qui s'efface.
window.addEventListener('coffreo:storage-failed', showStorageError);

function boot() {
  initAnnouncer();
  document.getElementById('app').innerHTML = renderShell();
  initNavDrawer({ navigate });
  initStatusBar();
  initEnhancements();
  // Le lien d'évitement mène au contenu : son ancre ne doit pas être lue comme une route.
  document.querySelector('.skip-link')?.addEventListener('click', (e) => {
    e.preventDefault();
    document.getElementById('main')?.focus();
  });
  document.addEventListener('keydown', onArrowKeys);
  document.addEventListener('focusin', onRowFocus);
  // Entrée maintenue : un bouton ne se clique qu'une fois par appui (les actions à double validation ne partent pas d'un geste prolongé).
  document.addEventListener('keydown', ignoreHeldEnter, true);
  new MutationObserver(labelTables).observe(document.body, { childList: true, subtree: true });
  const account = document.getElementById('topbar-account');
  let lastBalance = null;
  const paintAccount = () => {
    const { balance } = getState();
    account.innerHTML = renderAccount();
    // Le solde bouge : une brève pulsation le signale (coupée en mouvement réduit).
    if (lastBalance !== null && balance !== lastBalance) account.querySelector('.balance')?.classList.add('is-bump');
    lastBalance = balance;
    paintDailyDot();
  };
  paintAccount();
  subscribe(paintAccount);
  applySettings(getState());
  subscribe(applySettings);
  applyTheme(currentTheme().id);

  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-action]');
    if (!el) return;
    const action = ACTIONS[el.dataset.action];
    if (action) {
      e.preventDefault();
      action(el);
    }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && topbar()?.classList.contains('is-searching') && !document.documentElement.classList.contains('has-modal')) {
      e.preventDefault();
      closeSearch();
    }
  });
  // Recherche de la barre du haut : elle mène à la page Cartes.
  document.addEventListener('submit', (e) => {
    const form = e.target.closest('[data-search]');
    if (!form) return;
    e.preventDefault();
    const q = form.q.value.trim();
    form.q.blur();
    closeSearch({ restoreFocus: false });
    navigate(q ? `/cartes?q=${encodeURIComponent(q)}` : '/cartes');
  });
  // Quelques visuels manquent chez l'hébergeur d'images : on masque l'image cassée.
  document.addEventListener('error', (e) => e.target instanceof HTMLImageElement && e.target.classList.add('is-missing'), true);

  window.addEventListener('hashchange', () => {
    // La page qu'on quitte garde sa position : Retour la retrouvera.
    rememberScroll(currentKey);
    render();
  });
  startCountdowns();
  startRealityCheck();
  startChangelogNotice();
  render();
  // Carnet de défis : suit quelques gestes (essai, page lue, vérification) et annonce un succès une fois.
  startAchievements();

  // Première visite sur cet appareil : on propose le choix du thème, une seule fois.
  if (!savedTheme()) openThemeChooser({ first: true }).then(() => render({ keepScroll: true }));
}

boot();
