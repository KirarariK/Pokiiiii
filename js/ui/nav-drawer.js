// Tiroir de navigation (téléphones et tablettes, moins de 1024 px).
//
// Fermé, il est invisible pour la tabulation et pour les lecteurs d'écran (inert + visibility).
// Ouvert : le fond devient inerte, le focus entre dans le tiroir et y reste, Échap ou Retour le
// ferment, et le focus revient au bouton qui l'a ouvert.

import { closeLayer, openLayer } from './history-layer.js';

const MOBILE = window.matchMedia('(max-width: 1023px)');
const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

let layer = null;
let opener = null;
let go = null;

const shell = () => document.getElementById('shell');
const sidebar = () => document.getElementById('sidebar');
const toggle = () => document.querySelector('.topbar__menu');

export const isNavOpen = () => Boolean(shell()?.classList.contains('is-nav-open'));

/** Aligne inert, aria-expanded et défilement du fond sur l'état réel (ouvert ou non, mobile ou non). */
function sync() {
  const side = sidebar();
  if (!side) return;
  const open = isNavOpen() && MOBILE.matches;
  side.inert = MOBILE.matches && !open;
  document.querySelectorAll('.app__col, .tabbar').forEach((el) => {
    el.inert = open;
  });
  toggle()?.setAttribute('aria-expanded', String(open));
  document.documentElement.classList.toggle('has-nav', open);
}

function onKey(e) {
  if (e.key === 'Escape') {
    e.preventDefault();
    closeNav();
    return;
  }
  if (e.key !== 'Tab') return;
  const items = [...sidebar().querySelectorAll(FOCUSABLE)].filter((el) => el.offsetParent !== null);
  if (!items.length) return;
  const first = items[0];
  const last = items[items.length - 1];
  if (!sidebar().contains(document.activeElement)) {
    e.preventDefault();
    first.focus();
  } else if (e.shiftKey && document.activeElement === first) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && document.activeElement === last) {
    e.preventDefault();
    first.focus();
  }
}

export function openNav() {
  if (!MOBILE.matches || isNavOpen() || !shell()) return;
  opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  shell().classList.add('is-nav-open');
  sync();
  layer = openLayer(() => closeNav({ fromHistory: true }));
  document.addEventListener('keydown', onKey);
  sidebar().querySelector('.sidebar__close')?.focus({ preventScroll: true });
}

/**
 * Ferme le tiroir.
 * @param {{ restoreFocus?: boolean, then?: () => void, fromHistory?: boolean }} [opts]
 *   restoreFocus : rend le focus au bouton d'ouverture (faux quand la page change : le focus va au titre)
 *   then : navigation à enchaîner une fois l'historique stable
 */
export function closeNav({ restoreFocus = true, then, fromHistory = false } = {}) {
  if (!isNavOpen()) {
    then?.();
    return;
  }
  shell().classList.remove('is-nav-open');
  document.removeEventListener('keydown', onKey);
  sync();
  if (restoreFocus) {
    const target = opener && document.contains(opener) ? opener : toggle();
    target?.focus({ preventScroll: true });
  }
  opener = null;
  const closing = layer;
  layer = null;
  if (closing && !fromHistory) closeLayer(closing, then);
  else if (then) then();
}

/**
 * Branche le tiroir : état initial, changement de taille d'écran, liens du menu.
 * @param {{ navigate: (to: string) => void }} deps
 */
export function initNavDrawer({ navigate }) {
  go = navigate;
  sync();
  MOBILE.addEventListener('change', () => {
    if (!MOBILE.matches) closeNav({ restoreFocus: false });
    sync();
  });
  // Glissement vers la gauche : le tiroir se referme comme il est venu.
  let from = null;
  sidebar()?.addEventListener('pointerdown', (e) => {
    from = e.pointerType === 'mouse' ? null : { x: e.clientX, y: e.clientY };
  });
  sidebar()?.addEventListener('pointerup', (e) => {
    if (from && e.clientX - from.x < -70 && Math.abs(e.clientY - from.y) < 60) closeNav();
    from = null;
  });
  sidebar()?.addEventListener('pointercancel', () => {
    from = null;
  });
  // Un lien du menu ferme le tiroir PUIS navigue : history.back() est asynchrone, une navigation
  // lancée dans le même temps serait annulée par le retour en attente.
  sidebar()?.addEventListener('click', (e) => {
    const link = e.target.closest('a[href^="#/"]');
    if (!link || !isNavOpen() || e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey) return;
    e.preventDefault();
    const to = link.getAttribute('href').slice(1);
    closeNav({ restoreFocus: false, then: () => go(to) });
  });
}
