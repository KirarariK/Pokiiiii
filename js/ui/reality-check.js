// Rappel de session : à intervalle régulier, un point sur le temps passé et sur l'activité. C'est un garde-fou
// classique des jeux d'argent régulés. Il reste sobre : des faits, pas de couleur d'alerte ni de pression, et
// « Continuer » n'est pas plus mis en avant que « Arrêter là » ou « Limites et pause ».

import { eur } from '../format.js';
import { icon } from '../icons.js';
import { activityOver, activitySince, getState, isLoggedIn, limitsStatus } from '../store.js';
import { openModal } from './modal.js';

const sessionStart = Date.now();
let lastCheck = sessionStart;

/** « −12,00 € » ou « +4,00 € » : le bilan sans couleur, le signe suffit. */
const signed = (cents) => `${cents >= 0 ? '+' : '−'}${eur(Math.abs(cents))}`;

/** Durée passée, en clair : « 45 min », « 1 h 20 ». */
function duration(minutes) {
  if (minutes < 60) return `${minutes} min`;
  const rest = minutes % 60;
  return `${Math.floor(minutes / 60)} h${rest ? ` ${String(rest).padStart(2, '0')}` : ''}`;
}

/** Contenu du rappel : calculé à l'ouverture, exporté pour les contrôles. */
export function realityCheckBody(now = Date.now()) {
  const minutes = Math.max(1, Math.round((now - sessionStart) / 60_000));
  const session = activitySince(sessionStart);
  const week = activityOver(7, now);
  const limits = limitsStatus(now);
  const reste = ['daily', 'weekly', 'monthly']
    .filter((k) => limits[k].limit != null)
    .map((k) => `${{ daily: "aujourd'hui", weekly: 'sur 7 jours', monthly: 'sur 30 jours' }[k]} : ${eur(limits[k].left)}`);
  return `
      <p>Tu es là depuis <strong>${duration(minutes)}</strong>.</p>
      <dl class="kv">
        <div><dt>Dépensé en packs (session)</dt><dd>${eur(session.spent)}</dd></div>
        <div><dt>Reçu en reventes (session)</dt><dd>${eur(session.received)}</dd></div>
        <div><dt>Bilan de la session</dt><dd><strong>${signed(session.net)}</strong></dd></div>
        <div><dt>Bilan sur 7 jours</dt><dd><strong>${signed(week.net)}</strong> <span class="muted">(${eur(week.spent)} dépensés)</span></dd></div>
      </dl>
      ${reste.length ? `<p class="small muted">Il te reste, avant tes limites : ${reste.join(' · ')}.</p>` : ''}
      <p class="muted small">Le bilan est ce que tu as reçu en reventes moins ce que tu as dépensé en packs ; il ne compte pas les cartes que tu gardes. Tu peux régler la fréquence de ce rappel, fixer des limites, faire une pause ou t'exclure dans les paramètres.</p>`;
}

export function showRealityCheck() {
  openModal({
    title: 'Petit point sur ta session',
    size: 'sm',
    body: realityCheckBody(),
    footer: `<a class="btn btn--secondary" href="#/parametres" data-close>${icon('shield', { size: 16 })}Limites et pause</a>
             <button class="btn btn--secondary" type="button" data-close data-action="logout">${icon('log-out', { size: 16 })}Arrêter là</button>
             <button class="btn btn--secondary" type="button" data-close>Continuer</button>`,
  });
}

/** Lance la surveillance : le rappel s'affiche quand rien d'autre n'est en cours à l'écran. */
export function startRealityCheck() {
  setInterval(() => {
    const every = getState().settings.realityCheck || 60;
    if (!isLoggedIn()) return;
    if (Date.now() - lastCheck < every * 60_000) return;
    const busy = document.documentElement.classList.contains('has-modal') || document.getElementById('shell')?.classList.contains('is-immersive');
    if (busy) return; // on réessaie au prochain passage, sans interrompre une ouverture
    lastCheck = Date.now();
    showRealityCheck();
  }, 20_000);
}
