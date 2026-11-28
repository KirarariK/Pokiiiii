// Couches d'interface (fenêtres, tiroir de navigation) reliées au bouton Retour.
//
// Sur téléphone, Retour doit fermer la fiche ouverte, pas quitter la page. Chaque couche ouverte
// ajoute une entrée à l'historique (sans changer l'adresse) ; Retour la retire et ferme la couche.
// Quand la couche se ferme d'elle-même (bouton, Échap), on retire son entrée avec history.back().
//
// Piège mesuré : history.back() est asynchrone. Un « location.hash = … » lancé juste après est
// annulé par le retour en attente, et le joueur retombe sur la page qu'il quittait. Toute
// navigation programmatique passe donc par afterPops(), qui attend la fin des retours demandés.

const stack = [];
const backs = [];
const waiting = [];
let popped = false;

function settle() {
  if (backs.length) return;
  while (waiting.length) waiting.shift()();
}

/** Exécute fn une fois les retours d'historique en cours terminés (tout de suite s'il n'y en a pas). */
export function afterPops(fn) {
  if (backs.length) waiting.push(fn);
  else fn();
}

/** Vrai pendant le traitement d'un Retour/Avancer du navigateur : la page retrouve alors sa position. */
export const isHistoryTraversal = () => popped;

/**
 * Ouvre une couche : une entrée d'historique est ajoutée.
 * @param {() => void} onBack  appelée quand le joueur appuie sur Retour : elle doit fermer la couche
 */
export function openLayer(onBack) {
  const layer = { onBack, entry: false };
  try {
    history.pushState({ coffreoLayer: true }, '');
    layer.entry = true;
  } catch {
    // Historique indisponible : la couche fonctionne, sans le geste Retour.
  }
  stack.push(layer);
  return layer;
}

/** Une autre couche prend la place de celle-ci : même entrée d'historique, nouveau gestionnaire de Retour. */
export function reuseLayer(layer, onBack) {
  layer.onBack = onBack;
  return layer;
}

/**
 * La couche se ferme d'elle-même : on retire son entrée d'historique.
 * @param {object} layer
 * @param {() => void} [then]  lancée quand l'historique est de nouveau stable (navigation à enchaîner)
 */
export function closeLayer(layer, then) {
  const index = stack.indexOf(layer);
  if (index === -1) {
    // Déjà retirée (Retour du navigateur) : rien à défaire.
    if (then) afterPops(then);
    return;
  }
  stack.splice(index, 1);
  if (layer.entry && index === stack.length && history.state?.coffreoLayer) {
    const ticket = { done: false };
    backs.push(ticket);
    if (then) waiting.push(then);
    history.back();
    // Filet : si le navigateur ne confirme jamais le retour, on ne bloque pas les navigations suivantes.
    setTimeout(() => {
      if (ticket.done) return;
      ticket.done = true;
      backs.splice(backs.indexOf(ticket), 1);
      settle();
    }, 700);
  } else if (then) afterPops(then);
}

window.addEventListener('popstate', (e) => {
  const ticket = backs.find((t) => !t.done);
  if (ticket) {
    // Retour demandé par nous : la couche est déjà fermée.
    ticket.done = true;
    backs.splice(backs.indexOf(ticket), 1);
    settle();
    return;
  }
  const top = stack.pop();
  if (top) {
    top.onBack();
    return;
  }
  // Entrée de couche restée dans l'historique alors que la couche n'existe plus : on la saute.
  if (e.state?.coffreoLayer) {
    history.back();
    return;
  }
  // Retour ou Avancer de page : le hashchange suit dans la même tâche.
  popped = true;
  setTimeout(() => {
    popped = false;
  }, 0);
});

try {
  // Le routeur restaure lui-même le défilement (voir scroll-memory.js).
  history.scrollRestoration = 'manual';
} catch {
  // Navigateur sans cette propriété.
}
