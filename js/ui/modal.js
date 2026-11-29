// Fenêtres modales et notifications.

import { icon } from '../icons.js';
import { esc } from '../format.js';
import { announce } from './announce.js';
import { closeLayer, openLayer, reuseLayer } from './history-layer.js';

// Annonces vocales : réexportées pour les vues qui importent déjà ce module.
export { announce };

const host = () => document.getElementById('overlays');

/** Rend la page derrière une fenêtre inerte : ni clic ni tabulation ne l'atteignent. */
function backdrop(on) {
  const app = document.getElementById('app');
  if (app) app.inert = on;
}

let current = null;

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Ouvre une fenêtre modale.
 * @param {{ title: string, body: string, footer?: string, size?: 'sm'|'md'|'lg', onMount?: (el: HTMLElement, close: () => void) => void, onClose?: () => void }} options
 * @returns {() => void} fonction de fermeture
 */
export function openModal({ title, body, footer = '', size = 'md', onMount, onClose }) {
  // Une fenêtre qui en remplace une autre garde son entrée d'historique : Retour ne la ferme qu'une fois.
  const inherited = current ? current.close({ keepLayer: true }) : null;
  const previous = document.activeElement;
  const wrap = document.createElement('div');
  wrap.className = 'modal';
  wrap.innerHTML = `
    <div class="modal__backdrop" data-close></div>
    <div class="modal__dialog modal__dialog--${size}" role="dialog" aria-modal="true" aria-labelledby="modal-title">
      <div class="modal__head">
        <h2 id="modal-title" class="modal__title">${esc(title)}</h2>
        <button class="btn btn--icon btn--ghost" type="button" data-close aria-label="Fermer">${icon('x')}</button>
      </div>
      <div class="modal__body">${body}</div>
      ${footer ? `<div class="modal__foot">${footer}</div>` : ''}
    </div>`;

  /**
   * Ferme la fenêtre. keepLayer : une autre fenêtre prend la suite (l'entrée d'historique est transmise).
   * then : navigation à enchaîner une fois l'historique stable (voir history-layer.js).
   */
  const close = ({ keepLayer = false, then } = {}) => {
    if (current !== handle) return null;
    current = null;
    document.removeEventListener('keydown', onKey);
    wrap.classList.add('is-leaving');
    // Pendant le fondu de sortie, la fenêtre ne reçoit plus de clic (pas de double validation).
    wrap.inert = true;
    backdrop(false);
    document.documentElement.classList.remove('has-modal');
    setTimeout(() => wrap.remove(), 180);
    onClose?.();
    if (previous instanceof HTMLElement && document.contains(previous)) previous.focus({ preventScroll: true });
    const layer = handle.layer;
    handle.layer = null;
    if (keepLayer) return layer;
    if (layer) closeLayer(layer, then);
    else then?.();
    return null;
  };
  const handle = { close, layer: null };

  const onKey = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      close();
      return;
    }
    if (e.key !== 'Tab') return;
    const items = [...wrap.querySelectorAll(FOCUSABLE)].filter((el) => el.offsetParent !== null);
    if (!items.length) return;
    const first = items[0];
    const last = items[items.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  };

  wrap.addEventListener('click', (e) => {
    // Un lien interne ferme la fenêtre PUIS navigue : history.back() est asynchrone, une navigation
    // lancée dans le même temps serait annulée par le retour en attente.
    const link = e.target.closest('a[href^="#/"]');
    if (link && !e.defaultPrevented && e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey) {
      e.preventDefault();
      const href = link.getAttribute('href');
      close({
        then: () => {
          location.hash = href;
        },
      });
      return;
    }
    if (e.target.closest('[data-close]')) close();
  });
  swipeToClose(wrap, close);
  document.addEventListener('keydown', onKey);
  host().appendChild(wrap);
  backdrop(true);
  document.documentElement.classList.add('has-modal');
  current = handle;
  // Retour (bouton du téléphone, geste) ferme la fenêtre au lieu de quitter la page.
  const onBack = () => close();
  handle.layer = inherited ? reuseLayer(inherited, onBack) : openLayer(onBack);
  onMount?.(wrap.querySelector('.modal__dialog'), close);
  const target = wrap.querySelector('[autofocus]') || wrap.querySelector('.modal__body ' + FOCUSABLE.split(', ').join(', .modal__body ')) || wrap.querySelector('[data-close].btn');
  target?.focus({ preventScroll: true });
  return close;
}

export function closeModal() {
  current?.close();
}

/**
 * Sur téléphone, la fenêtre est une feuille posée en bas : un glissement vers le bas depuis son
 * en-tête la referme, la feuille suit le doigt (la poignée est dessinée par css/design.css).
 */
function swipeToClose(wrap, close) {
  const head = wrap.querySelector('.modal__head');
  const dialog = wrap.querySelector('.modal__dialog');
  let startY = null;
  const reset = () => {
    startY = null;
    dialog.style.transition = '';
    dialog.style.transform = '';
  };
  head.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' || e.target.closest('button')) return;
    startY = e.clientY;
    dialog.style.transition = 'none';
    try {
      head.setPointerCapture(e.pointerId);
    } catch {
      // Pointeur déjà relâché : le glissement continue sans capture.
    }
  });
  head.addEventListener('pointermove', (e) => {
    if (startY == null) return;
    dialog.style.transform = `translateY(${Math.max(0, e.clientY - startY)}px)`;
  });
  head.addEventListener('pointerup', (e) => {
    if (startY == null) return;
    const far = e.clientY - startY > 90;
    reset();
    if (far) close();
  });
  head.addEventListener('pointercancel', reset);
}

/**
 * Boîte de confirmation. La promesse rend true si l'action est confirmée.
 * @param {{ title: string, body: string, confirm?: string, cancel?: string, danger?: boolean }} options
 */
export function confirmDialog({ title, body, confirm = 'Confirmer', cancel = 'Annuler', danger = false }) {
  return new Promise((resolve) => {
    let answered = false;
    openModal({
      title,
      size: 'sm',
      body,
      // Une action destructive ne reçoit pas le focus d'office : Entrée ne doit pas la valider par mégarde.
      footer: `<button class="btn btn--secondary" type="button" data-close ${danger ? 'autofocus' : ''}>${esc(cancel)}</button>
               <button class="btn ${danger ? 'btn--danger' : 'btn--primary'}" type="button" data-confirm ${danger ? '' : 'autofocus'}>${esc(confirm)}</button>`,
      onMount(el, close) {
        el.querySelector('[data-confirm]').addEventListener('click', () => {
          answered = true;
          resolve(true);
          close();
        });
      },
      onClose() {
        if (!answered) resolve(false);
      },
    });
  });
}

const TOAST_ICONS = { success: 'circle-check', error: 'circle-alert', info: 'info' };
const MAX_TOASTS = 3;

/** Message de garde-fou (limite de dépenses, pause) : on y joint un lien vers les réglages. */
const GUARDRAIL = /limite de dépenses|en pause|exclusion/i;

/**
 * Notification en bas d'écran. Lue par les lecteurs d'écran (zone live globale, erreurs en urgent).
 * Elle reste assez longtemps pour être lue (4 s au moins, 60 ms par caractère, 7 s pour une erreur),
 * se met en pause au survol et au focus, et se ferme au bouton.
 */
export function toast(message, type = 'info', ms = 3600) {
  const text = String(message ?? '');
  announce(text, { urgent: type === 'error' });
  let stack = host().querySelector('.toasts');
  if (!stack) {
    stack = document.createElement('div');
    stack.className = 'toasts';
    // Repère nommé (le texte est déjà lu par les zones live globales) : le contenu n'est jamais hors de tout repère.
    stack.setAttribute('role', 'region');
    stack.setAttribute('aria-label', 'Notifications');
    host().appendChild(stack);
  }
  while (stack.children.length >= MAX_TOASTS) stack.firstElementChild.remove();

  const el = document.createElement('div');
  el.className = `toast toast--${type}`;
  const link = type === 'error' && GUARDRAIL.test(text) ? ' <a class="toast__link" href="#/parametres">Voir mes réglages</a>' : '';
  el.innerHTML = `${icon(TOAST_ICONS[type] || 'info', { size: 18 })}<span class="toast__text">${esc(text)}${link}</span><button class="toast__close" type="button" aria-label="Fermer la notification">${icon('x', { size: 16 })}</button>`;
  stack.appendChild(el);

  let remaining = Math.max(ms, 4000, text.length * 60, type === 'error' ? 7000 : 0);
  let startedAt = Date.now();
  let timer = null;
  const dismiss = () => {
    clearTimeout(timer);
    el.classList.add('is-leaving');
    setTimeout(() => el.remove(), 250);
  };
  const run = () => {
    startedAt = Date.now();
    timer = setTimeout(dismiss, remaining);
  };
  let held = false;
  const hold = () => {
    if (held) return;
    held = true;
    clearTimeout(timer);
    remaining -= Date.now() - startedAt;
  };
  const release = () => {
    if (!held) return;
    held = false;
    remaining = Math.max(remaining, 1800);
    run();
  };
  el.addEventListener('pointerenter', hold);
  el.addEventListener('pointerleave', () => {
    if (!el.matches(':focus-within')) release();
  });
  el.addEventListener('focusin', hold);
  el.addEventListener('focusout', () => {
    if (!el.matches(':hover')) release();
  });
  el.querySelector('.toast__close').addEventListener('click', dismiss);
  run();
}
