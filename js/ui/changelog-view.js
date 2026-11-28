// Registre des règles et des retours : panneau d'historique, mention « retour modifié le … » d'un pack
// et bandeau « les règles ont changé » pour un joueur qui revient.

import { STORAGE_KEY } from '../config.js';
import { CHANGELOG, lastReturnChange, rulesFingerprint } from '../data/changelog.js';
import { PACKS } from '../data/packs.js';
import { dateFr, esc, pct } from '../format.js';
import { icon } from '../icons.js';

const KINDS = { retour: 'Retour', regle: 'Règle', equite: 'Équité', transparence: 'Transparence' };
const day = (iso) => dateFr(new Date(`${iso}T12:00:00`).getTime());
const SHORT = Object.fromEntries(PACKS.map((p) => [p.slug, p.short]));

/** « Rosée 83 % → 76 % » : un changement de retour, avant et après. */
function returnChip(slug, [from, to]) {
  const name = esc(SHORT[slug] || slug);
  if (from == null) return `<li class="chg__chip">${name} <strong>${pct(to * 100)}</strong></li>`;
  const cls = to < from ? 'neg' : to > from ? 'pos' : 'muted';
  return `<li class="chg__chip">${name} <s class="muted">${pct(from * 100)}</s> → <strong class="${cls}">${pct(to * 100)}</strong></li>`;
}

/** Panneau « Historique des règles et des retours », du plus récent au plus ancien. */
export function changelogPanel() {
  return `<section class="panel panel--pad" id="historique" aria-labelledby="historique-title">
    <div class="section__head"><h2 id="historique-title" tabindex="-1">${icon('history', { size: 22 })}<span>Historique des règles et des retours</span></h2></div>
    <p class="muted">Chaque changement qui touche ce que tu peux gagner ou perdre est daté ici. Un contrôle automatique compare les règles en vigueur à la dernière entrée : un retour ne peut pas être modifié sans être publié. Les entrées d'avant le registre ont été reconstituées à la main depuis l'historique du projet.</p>
    <ol class="chg">
      ${CHANGELOG.map(
        (e) => `<li class="chg__item">
          <p class="chg__head"><time datetime="${esc(e.date)}">${day(e.date)}</time><span class="badge badge--info">${KINDS[e.kind] || 'Règle'}</span></p>
          <h3>${esc(e.title)}</h3>
          <ul class="chg__details">${e.details.map((d) => `<li>${esc(d)}</li>`).join('')}</ul>
          ${e.retours ? `<ul class="chg__chips" aria-label="Retour théorique par pack">${Object.entries(e.retours).map(([slug, v]) => returnChip(slug, v)).join('')}</ul>` : ''}
        </li>`,
      ).join('')}
    </ol>
    <p class="small muted">Empreinte des règles en vigueur : <code>${esc(rulesFingerprint())}</code></p>
  </section>`;
}

/** Mention affichée sur la page d'un pack : date et valeurs de son dernier changement de retour. */
export function returnChangeNote(slug) {
  const c = lastReturnChange(slug);
  if (!c) return '';
  return `<p class="small muted">${icon('history', { size: 14 })} Retour théorique modifié le ${day(c.date)} : ${pct(c.from * 100)} → <strong>${pct(c.to * 100)}</strong>. <a href="#/transparence?historique=1">Historique des règles</a></p>`;
}

/* ------------------------------------------------------------------- bandeau */

const SEEN_KEY = 'coffreo.changelog.seen.v1';

const read = () => {
  try {
    return localStorage.getItem(SEEN_KEY);
  } catch {
    return null;
  }
};
const remember = (id) => {
  try {
    localStorage.setItem(SEEN_KEY, id);
  } catch {
    // Stockage indisponible : le bandeau pourra revenir à la prochaine visite, rien de plus.
  }
};

/**
 * Bandeau « les règles ont changé » pour un joueur qui revient : il apparaît une fois par changement de retour
 * ou de règle, avec un lien vers l'historique. Une toute première visite ne le voit pas : rien n'a changé pour elle.
 */
export function startChangelogNotice() {
  const entry = CHANGELOG.find((e) => e.kind === 'retour' || e.kind === 'regle');
  const main = document.getElementById('main');
  if (!entry || !main || read() === entry.id) return;
  let returning = false;
  try {
    returning = Boolean(localStorage.getItem(STORAGE_KEY));
  } catch {
    returning = false;
  }
  if (!returning) {
    remember(entry.id);
    return;
  }
  const el = document.createElement('div');
  el.className = 'notice';
  el.setAttribute('role', 'status');
  el.innerHTML = `${icon('info', { size: 18 })}<p><strong>Les règles ont changé depuis ta dernière visite.</strong> ${esc(entry.title)} (${day(entry.date)}). <a href="#/transparence?historique=1" data-notice-seen>Voir l'historique</a></p>
    <button class="btn btn--ghost btn--sm" type="button" data-notice-seen>Fermer</button>`;
  el.addEventListener('click', (e) => {
    if (!e.target.closest('[data-notice-seen]')) return;
    remember(entry.id);
    el.remove();
  });
  main.before(el);
}
