// Bandeaux d'état sous la barre du haut : ce que le joueur doit voir sans le chercher.
//
//  - pause ou exclusion volontaire en cours (jeu responsable : jamais masquée, sur toutes les pages) ;
//  - la limite de dépenses la plus serrée (jour, 7 jours ou 30 jours) et le budget restant, sur les pages où l'on joue ;
//  - connexion perdue (le catalogue complet et les visuels peuvent manquer) ;
//  - enregistrement impossible (les actions seraient perdues au rechargement), jusqu'à fermeture.

import { dateTimeFr, esc, eur } from '../format.js';
import { icon } from '../icons.js';
import { isLoggedIn, subscribe, suspension, tightestLimit } from '../store.js';
import { announce } from './announce.js';

/** Pages où l'on dépense : le budget du jour y est rappelé. */
const SPENDING = /^\/(packs|ouverture|evolution)(\/|$)/;

let path = '/';
let offline = !navigator.onLine;
let storageFailed = false;
let lastKey = '';

const host = () => document.getElementById('statusbar');

/** Intitulés des limites de dépenses (libellé du bandeau, fin de phrase « sur … »). */
const KINDS = {
  daily: { name: 'du jour', resume: 'les achats reprennent demain' },
  weekly: { name: 'sur 7 jours', resume: 'les achats reprennent à mesure que les dépenses de plus de 7 jours sortent du compte' },
  monthly: { name: 'sur 30 jours', resume: 'les achats reprennent à mesure que les dépenses de plus de 30 jours sortent du compte' },
};

/**
 * Situation du joueur face à ses garde-fous (null s'il n'est pas connecté) : la suspension en cours (pause ou
 * exclusion) et la limite de dépenses la plus serrée parmi celles qui sont fixées (jour, 7 jours, 30 jours).
 */
export function guardrails(now = Date.now()) {
  if (!isLoggedIn()) return null;
  const b = tightestLimit(now);
  return { suspension: suspension(now), binding: b && { kind: b.kind, limit: b.limit, spent: b.used, remaining: b.left, pending: b.pending } };
}

const line = (cls, iconName, html, { role = '', action = '' } = {}) =>
  `<div class="statusbar__item ${cls}"${role ? ` role="${role}"` : ''}>${icon(iconName, { size: 17 })}<p>${html}</p>${action}</div>`;

/**
 * Texte du bandeau de suspension : pause courte, ou exclusion volontaire (en cours, terminée, reprise demandée).
 * Aussi la phrase de la fenêtre de recharge d'un compte suspendu : même motif, mêmes dates.
 */
export function suspensionLine(sus) {
  if (sus.kind === 'pause') {
    return `<strong>Ton compte est en pause</strong> jusqu'au ${esc(dateTimeFr(sus.until))} : achats, recharges, évolutions, roue et participations sont suspendus. <a href="#/parametres">Voir mes réglages</a>`;
  }
  if (sus.state === 'ended') {
    return `<strong>Ton exclusion est terminée.</strong> Ton compte reste suspendu tant que tu n'as pas demandé la reprise. <a href="#/parametres">Voir mes réglages</a>`;
  }
  if (sus.state === 'resuming') {
    return `<strong>Reprise demandée :</strong> le jeu redevient possible le ${esc(dateTimeFr(sus.resume))}. <a href="#/parametres">Voir mes réglages</a>`;
  }
  return `<strong>Exclusion volontaire</strong> jusqu'au ${esc(dateTimeFr(sus.until))} : achats, recharges, évolutions, roue et participations sont suspendus. <a href="#/parametres">Voir mes réglages</a>`;
}

/**
 * Note qui dit pourquoi un bouton est désactivé par une pause ou une exclusion : la phrase du store (mêmes mots que le
 * refus au clic, voir evolveBlock, wheelBlock, giveawayBlock) et le lien vers les réglages. `id` est la cible du
 * aria-describedby du bouton : la raison est lue avec lui.
 * @param {{ message: string }} block
 * @param {string} id
 */
export function holdNote(block, id) {
  return `<p class="note note--warn" id="${esc(id)}">${icon('triangle-alert', { size: 16 })}<span>${esc(block.message)} <a href="#/parametres">Voir mes réglages</a></span></p>`;
}

/**
 * Pour une page dont des boutons dépendent de la suspension du compte : elle se redessine (`rerender`) quand la pause ou
 * l'exclusion commence, change ou se termine pendant qu'elle est ouverte (autre onglet, fin de la pause), pour que le
 * bouton et sa raison ne restent pas périmés. `skip` suspend la vérification (une animation en cours, par exemple).
 * @returns {() => void} le nettoyage, à appeler en quittant la page
 */
export function watchSuspension(rerender, { skip = () => false } = {}) {
  const key = () => {
    const s = suspension();
    return s ? `${s.kind}:${s.state ?? ''}` : '';
  };
  const at = key();
  const sync = () => {
    if (!skip() && key() !== at) rerender();
  };
  const off = subscribe(sync);
  const timer = setInterval(sync, 15_000);
  return () => {
    off();
    clearInterval(timer);
  };
}

function render() {
  const el = host();
  if (!el) return;
  const items = [];
  const g = guardrails();
  if (g?.suspension) {
    items.push(line('statusbar__item--pause', 'shield', suspensionLine(g.suspension), { role: 'status' }));
  } else if (g?.binding && SPENDING.test(path)) {
    const b = g.binding;
    const out = b.remaining <= 0;
    items.push(
      line(
        out ? 'statusbar__item--limit is-out' : 'statusbar__item--limit',
        'shield',
        out
          ? `<strong>Limite ${KINDS[b.kind].name} atteinte</strong> (${eur(b.limit)}) : ${KINDS[b.kind].resume}. <a href="#/parametres">Régler ma limite</a>`
          : `<strong>Budget ${KINDS[b.kind].name} : ${eur(b.remaining)} restants</strong> sur ${eur(b.limit)}. <a href="#/parametres">Régler ma limite</a>`,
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
