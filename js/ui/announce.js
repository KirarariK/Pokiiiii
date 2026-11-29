// Annonces vocales : deux zones « live » globales, toujours présentes dans le DOM.
//
// Elles sont posées dans <body>, en dehors de #app : quand une fenêtre rend l'application
// inerte, les lecteurs d'écran continuent d'y lire les messages (résultats, erreurs, toasts).
// Usage : announce('Carte révélée : Pikachu'), announce('Achat impossible', { urgent: true }).

let polite = null;
let assertive = null;
const timers = new WeakMap();

function region(id, role, live) {
  let el = document.getElementById(id);
  if (!el) {
    el = document.createElement('div');
    el.id = id;
    el.className = 'sr-only';
    el.setAttribute('role', role);
    el.setAttribute('aria-live', live);
    el.setAttribute('aria-atomic', 'true');
    document.body.appendChild(el);
  }
  return el;
}

/** Crée les deux zones. À appeler au démarrage : une zone créée en même temps que son premier message est lue de façon peu fiable. */
export function initAnnouncer() {
  polite = region('live-status', 'status', 'polite');
  assertive = region('live-alert', 'alert', 'assertive');
}

/**
 * Fait lire un message par les lecteurs d'écran, sans rien afficher.
 * @param {string} message
 * @param {{ urgent?: boolean }} [opts]  urgent : interrompt la lecture en cours (erreurs, garde-fous)
 */
export function announce(message, { urgent = false } = {}) {
  const text = String(message ?? '').trim();
  if (!text) return;
  if (!polite || !document.contains(polite)) initAnnouncer();
  const el = urgent ? assertive : polite;
  clearTimeout(timers.get(el));
  // On vide d'abord, puis on réécrit : un même message répété est lu de nouveau.
  el.textContent = '';
  timers.set(
    el,
    setTimeout(() => {
      el.textContent = text;
      timers.set(el, setTimeout(() => (el.textContent = ''), 8000));
    }, 60),
  );
}

/** Ce qui reçoit le focus au clavier (le premier élément de ce genre dans une ligne ajoutée). */
const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * « Afficher plus » redessine la liste : le bouton est détruit (ou recréé) et le focus tomberait sur <body>, le clavier et le lecteur
 * d'écran repartiraient du haut de la page. Le focus passe donc à la première ligne ajoutée, sans défiler (elle apparaît là où se
 * trouvait le bouton), et le nombre de lignes ajoutées est annoncé poliment.
 * @param {Element|null|undefined} first  première tuile ou ligne ajoutée
 * @param {{ fallback?: Element|null, message?: string, row?: boolean }} [opts]
 *   fallback : élément à focaliser à défaut (le bouton, s'il reste) ; message : annonce ; row : la ligne n'a rien de focalisable
 *   (ligne de tableau) : elle reçoit elle-même le focus (tabindex -1)
 */
export function focusAdded(first, { fallback = null, message = '', row = false } = {}) {
  let target = null;
  if (first) {
    if (row) {
      first.tabIndex = -1;
      target = first;
    } else target = first.matches(FOCUSABLE) ? first : first.querySelector(FOCUSABLE);
  }
  try {
    (target || fallback)?.focus({ preventScroll: true });
  } catch {
    // Élément retiré entre-temps : rien à faire.
  }
  announce(message);
}
