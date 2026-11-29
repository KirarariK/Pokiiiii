// Registre des règles et des retours : panneau d'historique, mention « retour modifié le … » d'un pack
// et bandeau « le registre a été mis à jour » pour un joueur qui revient.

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
const FINGERPRINT_RE = /^[0-9a-f]{64}$/;
const isRuleChange = (e) => e.kind === 'retour' || e.kind === 'regle';

/**
 * Ce que ce navigateur a déjà vu du registre : l'empreinte des règles et l'entrée la plus récente à ce moment-là
 * ({ fp, id }), ou null si rien n'a été gardé. Une ancienne version écrivait l'identifiant d'entrée seul : on le lit
 * comme « entrée vue, empreinte inconnue ». Un JSON qui n'a pas la forme attendue est ignoré.
 */
function readSeen() {
  let raw = null;
  try {
    raw = localStorage.getItem(SEEN_KEY);
  } catch {
    return null;
  }
  if (!raw) return null;
  try {
    const v = JSON.parse(raw);
    if (v && typeof v === 'object') return FINGERPRINT_RE.test(String(v.fp)) && typeof v.id === 'string' ? { fp: v.fp, id: v.id } : null;
  } catch {
    // Pas du JSON : ancien format, l'identifiant seul.
  }
  return { fp: null, id: raw };
}

const remember = () => {
  try {
    localStorage.setItem(SEEN_KEY, JSON.stringify({ fp: rulesFingerprint(), id: CHANGELOG[0].id }));
  } catch {
    // Stockage indisponible : le bandeau pourra revenir à la prochaine visite, rien de plus.
  }
};

/**
 * Changements de règle ou de retour publiés depuis ce que le navigateur a vu, du plus récent au plus ancien.
 * Même empreinte : aucun. Rien de gardé (ou entrée inconnue) : tous ceux du registre, car on ne sait pas ce qui a été lu.
 * @param {{ fp: string|null, id: string }|null} seen
 */
export function missedChanges(seen, fingerprint = rulesFingerprint()) {
  if (seen?.fp === fingerprint) return [];
  const at = seen ? CHANGELOG.findIndex((e) => e.id === seen.id) : -1;
  return (at >= 0 ? CHANGELOG.slice(0, at) : CHANGELOG).filter(isRuleChange);
}

/**
 * Bandeau « le registre des règles a été mis à jour » : une fois par changement, fermable, avec un lien vers
 * l'historique. Une toute première visite ne le voit pas (rien n'a pu changer pour elle). Le navigateur ne garde pas la
 * date de la dernière visite : le bandeau ne dit donc jamais « depuis ta dernière visite », il liste ce qui est publié.
 */
export function startChangelogNotice() {
  const main = document.getElementById('main');
  if (!main) return;
  const seen = readSeen();
  const fingerprint = rulesFingerprint();
  if (seen?.fp === fingerprint) return;
  let returning = false;
  try {
    returning = Boolean(localStorage.getItem(STORAGE_KEY));
  } catch {
    returning = false;
  }
  const missed = returning ? missedChanges(seen, fingerprint) : [];
  if (!missed.length) {
    remember();
    return;
  }
  const [last, ...earlier] = missed;
  const line = (e) => `${esc(e.title)} (${day(e.date)})`;
  const el = document.createElement('div');
  el.className = 'notice';
  el.setAttribute('role', 'status');
  el.innerHTML = `${icon('info', { size: 18 })}<p><strong>Le registre des règles a été mis à jour.</strong> Dernière modification : ${line(last)}.${
    earlier.length ? `<br>Aussi publiées :${earlier.map((e) => `<br>· ${line(e)}`).join('')}` : ''
  } <a href="#/transparence?historique=1" data-notice-seen>Voir l'historique</a></p>
    <button class="btn btn--ghost btn--sm" type="button" data-notice-seen>Fermer</button>`;
  el.addEventListener('click', (e) => {
    if (!e.target.closest('[data-notice-seen]')) return;
    remember();
    el.remove();
  });
  main.before(el);
}
