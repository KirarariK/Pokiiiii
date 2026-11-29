// Améliorations transverses du DOM, valables pour toutes les vues sans qu'elles aient à s'en occuper.
//
//  - visuels de carte : un squelette brillant pendant le chargement, puis un fondu (classe .is-loaded) ;
//  - zones « live » qui apparaissent d'un coup (hidden retiré et texte rempli dans le même instant) :
//    les lecteurs d'écran les lisent de façon peu fiable, on relaie donc leur texte par la zone globale ;
//  - onglets et groupes de choix (role=tablist / radiogroup) : un seul arrêt de tabulation par groupe (tabindex
//    itinérant), tenu à jour même quand la sélection change sans redessiner la page.

import { announce } from './announce.js';

/* ------------------------------------------------------------ visuels de carte */

const SELECTOR = '.tcg > img';

const settled = (img) => img.complete && img.naturalWidth > 0;

function markLoaded(root) {
  if (root.matches?.(SELECTOR) && settled(root)) root.classList.add('is-loaded');
  root.querySelectorAll?.(SELECTOR).forEach((img) => {
    if (settled(img)) img.classList.add('is-loaded');
  });
}

function watchImages() {
  // Chargement terminé : l'événement ne remonte pas, on l'écoute en phase de capture.
  document.addEventListener(
    'load',
    (e) => {
      if (e.target instanceof HTMLImageElement && e.target.matches(SELECTOR)) e.target.classList.add('is-loaded');
    },
    true,
  );
  // Visuel déjà en cache au moment de l'insertion : il est prêt avant le premier affichage.
  new MutationObserver((records) => {
    for (const record of records) record.addedNodes.forEach((node) => node.nodeType === 1 && markLoaded(node));
  }).observe(document.body, { childList: true, subtree: true });
  markLoaded(document.body);
}

/* ------------------------------------------------------------ zones live relayées */

/** Zones live qui servent à annoncer un résultat : relayées quand elles deviennent visibles avec du texte. */
const RELAYED = '[aria-live="polite"], [aria-live="assertive"], [data-verdict]';

const readText = (el) => el.textContent.replace(/\s+/g, ' ').trim();

/**
 * Annonce le texte d'une zone une fois qu'il ne bouge plus : un montant qui s'incrémente à l'écran
 * (« 0,00 € » puis « 4,28 € ») ne doit pas être lu à moitié.
 */
function announceWhenStable(el) {
  let last = readText(el);
  let attempts = 0;
  const check = () => {
    if (el.hidden || !document.contains(el)) return;
    const now = readText(el);
    if (now === last || ++attempts > 8) {
      if (now) announce(now, { urgent: el.getAttribute('aria-live') === 'assertive' });
      return;
    }
    last = now;
    setTimeout(check, 350);
  };
  setTimeout(check, 350);
}

function relayLiveRegions() {
  new MutationObserver((records) => {
    for (const record of records) {
      const el = record.target;
      if (!(el instanceof HTMLElement) || el.hidden || !el.matches(RELAYED) || !readText(el)) continue;
      // Au pire une lecture double sur les lecteurs qui annoncent aussi la zone d'origine : mieux que le silence.
      announceWhenStable(el);
    }
  }).observe(document.body, { attributes: true, attributeFilter: ['hidden'], subtree: true });
}

/* ------------------------------------------------------------ onglets et choix : un seul arrêt de tabulation */

const GROUP = '[role="tablist"], [role="radiogroup"]';
const ITEM = 'button[role="tab"], button[role="radio"]';

const isOn = (el) => el.getAttribute('aria-selected') === 'true' || el.getAttribute('aria-checked') === 'true';

/**
 * Tabindex itinérant d'un groupe d'onglets ou de choix : seul l'élément actif (à défaut le premier utilisable)
 * est dans l'ordre de tabulation, Tab sort donc du groupe ; les flèches, Début et Fin passent d'un élément
 * à l'autre (voir onArrowKeys dans main.js, qui sait déjà le faire avec des éléments à -1).
 */
export function syncRoving(group) {
  const items = [...group.querySelectorAll(ITEM)].filter((el) => el.closest(GROUP) === group);
  const current = items.find((el) => !el.disabled && !el.hidden && isOn(el)) || items.find((el) => !el.disabled && !el.hidden);
  items.forEach((el) => {
    el.tabIndex = el === current ? 0 : -1;
  });
}

/**
 * Garde le tabindex itinérant à jour partout : groupes dessinés par une vue, par une fenêtre, ou dont la sélection
 * change sur place (aria-checked / aria-selected réécrits sans redessiner, comme les « ×N » d'une page pack).
 */
function watchRovingGroups() {
  const sync = (nodes) => nodes.forEach((group) => document.contains(group) && syncRoving(group));
  new MutationObserver((records) => {
    const groups = new Set();
    for (const record of records) {
      if (record.type === 'attributes') {
        const group = record.target.closest?.(GROUP);
        if (group) groups.add(group);
        continue;
      }
      record.addedNodes.forEach((node) => {
        if (node.nodeType !== 1) return;
        if (node.matches(GROUP)) groups.add(node);
        node.querySelectorAll(GROUP).forEach((group) => groups.add(group));
        const parent = node.closest(GROUP);
        if (parent) groups.add(parent);
      });
    }
    sync(groups);
  }).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['aria-selected', 'aria-checked', 'disabled', 'hidden'] });
  sync(document.body.querySelectorAll(GROUP));
}

/* ------------------------------------------------------------ onglets défilants */

/**
 * Onglets plus larges que l'écran : l'onglet actif est ramené au centre et un fondu sur le bord
 * qui déborde montre qu'il y a une suite (« Historique » n'est plus coupé sans prévenir).
 * Les groupes d'onglets et de choix de la page n'ont qu'un arrêt de tabulation (voir syncRoving).
 */
export function enhanceTabs(root) {
  root.querySelectorAll(GROUP).forEach(syncRoving);
  root.querySelectorAll('.tabs').forEach((tabs) => {
    const paint = () => {
      const scrollable = tabs.scrollWidth > tabs.clientWidth + 2;
      tabs.classList.toggle('is-scrollable', scrollable);
      tabs.classList.toggle('is-at-start', tabs.scrollLeft < 4);
      tabs.classList.toggle('is-at-end', tabs.scrollLeft + tabs.clientWidth >= tabs.scrollWidth - 4);
    };
    paint();
    if (!tabs.classList.contains('is-scrollable')) return;
    const active = tabs.querySelector('.is-active, [aria-selected="true"]');
    if (active) tabs.scrollLeft = active.offsetLeft - (tabs.clientWidth - active.offsetWidth) / 2;
    paint();
    tabs.addEventListener('scroll', paint, { passive: true });
  });
}

export function initEnhancements() {
  watchImages();
  relayLiveRegions();
  watchRovingGroups();
}
