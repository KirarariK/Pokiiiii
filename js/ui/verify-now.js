// « Vérifier maintenant » : révèle la graine serveur en cours (donc rend vérifiables tous les tirages faits avec
// elle) en passant à la graine suivante, dont l'empreinte était déjà affichée. Une fenêtre explique ce qui change
// avant de le faire : c'est une décision du joueur, jamais automatique.

import { isValidClientSeed } from '../fair.js';
import { esc } from '../format.js';
import { icon } from '../icons.js';
import { getState, rotateSeeds } from '../store.js';
import { openModal, toast } from './modal.js';

const short = (hex) => `${hex.slice(0, 10)}…${hex.slice(-6)}`;

/**
 * Ouvre la fenêtre de révélation des graines. Rend true si les graines ont été renouvelées.
 * @param {{ pending?: number }} [opts]  nombre de tirages qui deviendront vérifiables (pour le dire)
 * @returns {Promise<boolean>}
 */
export function verifyNow({ pending = 0 } = {}) {
  const { fair } = getState();
  return new Promise((resolve) => {
    let done = false;
    openModal({
      title: 'Vérifier mes tirages maintenant',
      size: 'sm',
      body: `
        <p>Pour recalculer un tirage, il faut connaître la graine serveur qui l'a produit. Elle est gardée secrète tant qu'elle est en cours ; la <strong>révéler</strong> la fait passer à la suivante.</p>
        <ol class="steps">
          <li>La graine serveur en cours (empreinte <code>${esc(short(fair.serverHash))}</code>) est <strong>révélée</strong> : ${pending ? (pending > 1 ? `${pending} tirages deviennent vérifiables` : '1 tirage devient vérifiable') : 'tous les tirages faits avec elle deviennent vérifiables'}.</li>
          <li>La graine suivante, dont l'empreinte <code>${esc(short(fair.next.serverHash))}</code> était <strong>déjà affichée</strong>, prend le relais : elle n'est pas choisie après coup.</li>
          <li>Ta graine client est renouvelée. Les prochains tirages repartent du numéro 0.</li>
        </ol>
        <p class="muted small">Tes cartes, ton solde et tes limites ne changent pas. Tu peux le refaire quand tu veux.</p>
        <div class="field">
          <label for="verify-client">Nouvelle graine client <span class="muted">(facultatif)</span></label>
          <input class="input" id="verify-client" maxlength="64" autocomplete="off" spellcheck="false" placeholder="Laisse vide pour une graine aléatoire">
          <span class="hint">4 à 64 caractères, sans espace ni deux-points.</span>
        </div>`,
      footer: `<button class="btn btn--secondary" type="button" data-close>Annuler</button>
               <button class="btn btn--primary" type="button" data-reveal>${icon('scan-face', { size: 16 })}Révéler et vérifier</button>`,
      onMount(el, close) {
        el.querySelector('[data-reveal]').addEventListener('click', () => {
          const client = el.querySelector('#verify-client').value.trim();
          if (client && !isValidClientSeed(client)) {
            toast('Graine client invalide : 4 à 64 caractères, sans espace ni deux-points.', 'error');
            return;
          }
          const res = rotateSeeds(client);
          if (!res.ok) {
            toast(res.message, 'error');
            return;
          }
          done = true;
          close();
        });
      },
      onClose() {
        resolve(done);
      },
    });
  });
}
