// Confirmation « en deux temps » d'un bouton : un premier toucher l'arme (le libellé
// devient « Confirmer : +12,00 € »), le second valide. Sans second toucher, il revient
// tout seul à son état normal : rien n'est vendu, rien ne presse.
//
// Utilisé pour la revente à l'ouverture : pas de fenêtre modale qui casserait la scène,
// mais une action irréversible qui ne part jamais d'un toucher par mégarde.

/**
 * Une touche Entrée maintenue enfoncée répète son « keydown », et chaque répétition clique de nouveau le bouton qui a le
 * focus : un premier appui arme ou ouvre, la répétition confirme aussitôt, sans second geste. Ce garde-fou, branché une
 * fois en capture sur le document (voir js/main.js), neutralise la répétition d'Entrée sur un bouton : toute action à
 * double validation (revente, pause, exclusion, premier achat, Évolution) demande deux appuis distincts.
 * @param {{ key?: string, repeat?: boolean, target?: { closest?: (selector: string) => unknown }, preventDefault: () => void }} e
 * @returns {boolean} vrai si la répétition a été neutralisée
 */
export function ignoreHeldEnter(e) {
  if (e.key !== 'Enter' || !e.repeat) return false;
  if (!e.target?.closest?.('button, [role="button"]')) return false;
  e.preventDefault();
  return true;
}

/** @type {Map<HTMLElement, { restore: string, timer: number, note: HTMLElement | null, value: unknown }>} */
const armed = new Map();
let listening = false;

const onKey = (e) => {
  if (e.key === 'Escape' && armed.size) disarmAll();
};

/** Remet un bouton à son état normal. */
export function disarm(btn) {
  const a = armed.get(btn);
  if (!a) return;
  clearTimeout(a.timer);
  armed.delete(btn);
  btn.innerHTML = a.restore;
  btn.classList.remove('is-armed');
  btn.removeAttribute('data-armed');
  if (a.note) a.note.textContent = '';
  if (!armed.size && listening) {
    document.removeEventListener('keydown', onKey);
    listening = false;
  }
}

/** Désarme tous les boutons (sauf un). À appeler quand le joueur touche ailleurs. */
export function disarmAll(except = null) {
  for (const btn of [...armed.keys()]) if (btn !== except) disarm(btn);
}

/** Le bouton attend-il sa confirmation ? */
export const isArmed = (btn) => armed.has(btn);

/**
 * Premier appel : arme le bouton. Appel suivant sur le même bouton : confirme.
 * @param {HTMLElement} btn
 * @param {{
 *   armedHtml: string,                 contenu du bouton armé (« Confirmer : +12,00 € »)
 *   value?: unknown,                   ce que le premier toucher a montré (le montant) : rendu à onConfirm
 *   onConfirm: (value: unknown) => void,  action à exécuter au second toucher
 *   note?: HTMLElement | null,         zone role="status" qui explique ce qui se passe
 *   noteText?: string,
 *   ms?: number                        délai avant retour à l'état normal
 * }} opts
 * @returns {boolean} vrai si le bouton vient d'être armé, faux si l'action a été confirmée
 */
export function tapTwice(btn, { armedHtml, value, onConfirm, note = null, noteText = '', ms = 6000 }) {
  const previous = armed.get(btn);
  if (previous) {
    // Le second toucher confirme ce que le premier a montré, pas ce que la page calcule maintenant.
    disarm(btn);
    onConfirm(previous.value);
    return false;
  }
  disarmAll();
  armed.set(btn, { restore: btn.innerHTML, timer: window.setTimeout(() => disarm(btn), ms), note, value });
  btn.innerHTML = armedHtml;
  btn.classList.add('is-armed');
  btn.dataset.armed = '1';
  if (note) note.textContent = noteText;
  if (!listening) {
    document.addEventListener('keydown', onKey);
    listening = true;
  }
  return true;
}
