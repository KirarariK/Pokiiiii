// Mémoire du défilement : Retour ramène le joueur là où il en était.
//
// Une page neuve s'ouvre en haut ; une page retrouvée par Retour ou Avancer reprend sa position.

const MAX = 40;
const positions = new Map();

/** Garde la position de défilement de la page qu'on quitte. */
export function rememberScroll(key) {
  if (key == null) return;
  positions.delete(key);
  positions.set(key, Math.round(window.scrollY));
  if (positions.size > MAX) positions.delete(positions.keys().next().value);
}

export const savedScroll = (key) => positions.get(key);

let cancel = null;

/**
 * Défile à la position voulue. La page peut ne pas être encore assez haute (contenu chargé
 * à la demande) : on réessaie pendant un court instant, sauf si le joueur reprend la main.
 */
export function scrollTo(top) {
  cancel?.();
  cancel = null;
  const go = () => window.scrollTo({ top, left: 0, behavior: 'instant' });
  go();
  if (top <= 0) return;
  const tall = () => document.documentElement.scrollHeight - window.innerHeight >= top - 1;
  if (tall()) return;
  const until = performance.now() + 1500;
  let frame = 0;
  const stop = () => {
    cancelAnimationFrame(frame);
    for (const type of ['wheel', 'touchstart', 'keydown']) window.removeEventListener(type, stop);
    cancel = null;
  };
  const tick = () => {
    go();
    if (tall() || performance.now() > until) stop();
    else frame = requestAnimationFrame(tick);
  };
  for (const type of ['wheel', 'touchstart', 'keydown']) window.addEventListener(type, stop, { passive: true, once: true });
  cancel = stop;
  frame = requestAnimationFrame(tick);
}
