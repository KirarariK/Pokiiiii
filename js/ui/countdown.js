// Comptes à rebours et heures limites. Un seul minuteur met à jour tous les
// éléments [data-countdown="<horodatage ms>"] présents dans la page.
//
// Deux manières de montrer une échéance :
//   - un décompte qui défile (« 09:58 », « 5 j 15 h 49 min ») : utile quand le temps restant
//     renseigne (clôture d'un giveaway, remise à zéro d'un classement) ;
//   - une HEURE FIXE (« 14:32 »), qui ne bouge pas : pour une garantie ou un tarif, où un
//     chronomètre à la seconde ne ferait que presser le joueur. Le même minuteur la surveille :
//     à l'échéance, l'élément envoie « countdown:end » comme un décompte.

import { formatDate } from '../format.js';

const pad = (n) => String(n).padStart(2, '0');

function parts(ms) {
  const total = Math.max(0, Math.floor(ms / 1000));
  return { d: Math.floor(total / 86400), h: Math.floor((total % 86400) / 3600), m: Math.floor((total % 3600) / 60), s: total % 60, total };
}

/**
 * Blocs « 5 jours : 15 heures : 49 min : 01 sec ».
 * @param {number} until  horodatage cible (ms)
 * @param {{ seconds?: boolean, cls?: string }} [opts]
 */
export function countdownBlocks(until, opts = {}) {
  const { seconds = true, cls = '' } = opts;
  const unit = (key, label) => `<span class="cd__unit"><b data-unit="${key}">--</b><small>${label}</small></span>`;
  const units = [unit('d', 'jours'), unit('h', 'heures'), unit('m', 'min')];
  if (seconds) units.push(unit('s', 'sec'));
  return `<span class="cd ${cls}" data-countdown="${until}" data-format="blocks" role="timer">${units.join('<i class="cd__sep" aria-hidden="true">:</i>')}</span>`;
}

const CLOCK = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit' });
const CLOCK_DAY = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

/** Début du jour (heure locale) d'un horodatage : sert à dire « demain » plutôt qu'une date. */
const dayStart = (ts) => {
  const d = new Date(ts);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};

/**
 * Heure limite en toutes lettres : « 14:32 », « demain 00:04 » ou « 3 déc., 14:32 » (« 1er déc., 14:32 » le premier du mois).
 * La minute est arrondie vers le BAS : l'heure affichée n'est jamais plus tardive que la règle
 * (une garantie qui court jusqu'à 14:32:40 s'annonce « jusqu'à 14:32 », jamais « 14:33 »).
 * @param {number} until  horodatage cible (ms)
 * @param {number} [now]
 */
export function clockTime(until, now = Date.now()) {
  if (!Number.isFinite(until)) return '--:--';
  const floored = Math.floor(until / 60_000) * 60_000;
  const days = Math.round((dayStart(floored) - dayStart(now)) / 86_400_000);
  if (days === 0) return CLOCK.format(floored);
  if (days === 1) return `demain ${CLOCK.format(floored)}`;
  return formatDate(CLOCK_DAY, floored);
}

/**
 * Heure limite fixe, en ligne : le texte est écrit une fois pour toutes (rien ne défile, rien
 * n'est annoncé à chaque seconde). L'élément reste surveillé : « countdown:end » part à l'échéance.
 */
export function deadlineInline(until, cls = '') {
  const iso = Number.isFinite(until) ? new Date(until).toISOString() : '';
  return `<time class="${cls}" ${iso ? `datetime="${iso}"` : ''} data-countdown="${until}" data-format="clock">${clockTime(until)}</time>`;
}

/**
 * Compte à rebours en ligne, format « 09:58 » ou « 5 j 15 h 49 min ».
 * Le format « clock » donne l'heure fixe (voir deadlineInline) : c'est celui à préférer
 * pour une garantie ou un tarif, qu'un décompte à la seconde ne ferait que presser.
 */
export function countdownInline(until, format = 'mmss', cls = '') {
  if (format === 'clock') return deadlineInline(until, cls);
  return `<span class="${cls}" data-countdown="${until}" data-format="${format}" role="timer">--</span>`;
}

function paint(el, now) {
  const until = Number(el.dataset.countdown);
  const p = parts(until - now);
  switch (el.dataset.format) {
    case 'blocks':
      el.querySelectorAll('[data-unit]').forEach((b) => {
        const key = b.dataset.unit;
        b.textContent = key === 'd' ? String(p.d) : pad(p[key]);
      });
      break;
    case 'clock':
      // Heure fixe : le texte ne change jamais, seule l'échéance est surveillée (plus bas).
      break;
    case 'long':
      el.textContent = p.d > 0 ? `${p.d} j ${pad(p.h)} h ${pad(p.m)} min` : `${pad(p.h)} h ${pad(p.m)} min ${pad(p.s)} s`;
      break;
    default:
      el.textContent = `${pad(Math.floor(p.total / 60))}:${pad(p.s)}`;
  }
  // Un décompte tombe à zéro dans la dernière seconde ; une heure fixe n'est échue qu'une fois passée pour de bon
  // (sinon le montant de revente serait relu une seconde trop tôt, encore au tarif de la garantie).
  const over = el.dataset.format === 'clock' ? until <= now : p.total === 0;
  if (over && !el.dataset.done) {
    el.dataset.done = '1';
    el.dispatchEvent(new CustomEvent('countdown:end', { bubbles: true }));
  }
}

/** Met à jour immédiatement les comptes à rebours d'un conteneur. */
export function refreshCountdowns(root = document) {
  const now = Date.now();
  root.querySelectorAll('[data-countdown]').forEach((el) => paint(el, now));
}

let timer = null;

export function startCountdowns() {
  if (timer) return;
  timer = setInterval(() => refreshCountdowns(), 1000);
}
