// Bandeaux d'état sous la barre du haut : ce que le joueur doit voir sans le chercher.
//
//  - pause du compte en cours (jeu responsable : jamais masquée) ;
//  - limite de dépenses du jour et budget restant, sur les pages où l'on joue ;
//  - connexion perdue (le catalogue complet et les visuels peuvent manquer) ;
//  - enregistrement impossible (les actions seraient perdues au rechargement), jusqu'à fermeture.

import { dateTimeFr, esc, eur } from '../format.js';
import { icon } from '../icons.js';
import { dailyLimit, getState, isLoggedIn, spentToday, subscribe } from '../store.js';
import { announce } from './announce.js';

/** Pages où l'on dépense : le budget du jour y est rappelé. */
const SPENDING = /^\/(packs|ouverture|evolution)(\/|$)/;

let path = '/';
let offline = !navigator.onLine;
let storageFailed = false;
let lastKey = '';

const host = () => document.getElementById('statusbar');

/** Situation du joueur face à ses garde-fous (null s'il n'est pas connecté). */
export function guardrails(now = Date.now()) {
  if (!isLoggedIn()) return null;
  const { limits } = getState();
  const { daily, pending } = dailyLimit(now);
  const spent = spentToday(now);
  return {
    paused: limits.pauseUntil > now,
    pauseUntil: limits.pauseUntil,
    limit: daily,
    spent,
    remaining: daily == null ? null : Math.max(0, daily - spent),
    pending,
  };
}

const line = (cls, iconName, html, { role = '', action = '' } = {}) =>
  `<div class="statusbar__item ${cls}"${role ? ` role="${role}"` : ''}>${icon(iconName, { size: 17 })}<p>${html}</p>${action}</div>`;

function render() {
  const el = host();
  if (!el) return;
  const items = [];
  const g = guardrails();
  if (g?.paused) {
    items.push(
      line('statusbar__item--pause', 'shield', `<strong>Ton compte est en pause</strong> jusqu'au ${esc(dateTimeFr(g.pauseUntil))} : achats, recharges, évolutions et participations sont suspendus. <a href="#/parametres">Voir mes réglages</a>`, { role: 'status' }),
    );
  } else if (g && g.limit != null && SPENDING.test(path)) {
    const out = g.remaining <= 0;
    items.push(
      line(
        out ? 'statusbar__item--limit is-out' : 'statusbar__item--limit',
        'shield',
        out
          ? `<strong>Limite du jour atteinte</strong> (${eur(g.limit)}) : les achats reprennent demain. <a href="#/parametres">Régler ma limite</a>`
          : `<strong>Budget du jour : ${eur(g.remaining)} restants</strong> sur ${eur(g.limit)}. <a href="#/parametres">Régler ma limite</a>`,
      ),
    );
  }
  if (offline) {
    items.push(line('statusbar__item--offline', 'globe', `<strong>Tu es hors connexion.</strong> Tu peux continuer à naviguer, mais le catalogue complet et certains visuels peuvent ne pas se charger.`, { role: 'status' }));
  }
  if (storageFailed) {
    items.push(
      line(
        'statusbar__item--error',
        'circle-alert',
        `<strong>Impossible d'enregistrer.</strong> Tes dernières actions seront perdues au rechargement : libère de la place dans le navigateur ou quitte la navigation privée.`,
        { role: 'alert', action: `<button class="btn btn--ghost btn--sm" type="button" data-action="status-dismiss">Fermer</button>` },
      ),
    );
  }
  // On ne réécrit pas le DOM si rien n'a changé : les liens gardent leur focus, les lecteurs d'écran ne relisent rien.
  const html = items.join('');
  if (html === lastKey) return;
  lastKey = html;
  el.innerHTML = html;
}

/** Page courante : le budget du jour n'est rappelé que là où l'on dépense. */
export function paintStatusBar(currentPath) {
  path = currentPath;
  safeRender();
}

/** L'enregistrement a échoué : bandeau persistant jusqu'à ce que le joueur le ferme. */
export function showStorageError() {
  if (storageFailed) return;
  storageFailed = true;
  announce("Impossible d'enregistrer : tes dernières actions seront perdues au rechargement.", { urgent: true });
  safeRender();
}

export function dismissStorageError() {
  storageFailed = false;
  safeRender();
}

/** Un bandeau défaillant (état enregistré illisible) ne doit jamais interrompre l'action du joueur : on journalise et on continue. */
function safeRender() {
  try {
    render();
  } catch (err) {
    console.error(err);
  }
}

export function initStatusBar() {
  safeRender();
  // Abonné au store : une exception ici ferait échouer l'achat ou la recharge qui a déclenché la notification.
  subscribe(safeRender);
  // La pause expire d'elle-même : on relit l'horloge chaque minute.
  setInterval(safeRender, 60_000);
  const set = (value) => {
    offline = value;
    if (value) announce('Connexion perdue : la navigation continue, mais certaines données peuvent manquer.');
    else announce('Connexion rétablie.');
    safeRender();
  };
  window.addEventListener('offline', () => set(true));
  window.addEventListener('online', () => set(false));
}
