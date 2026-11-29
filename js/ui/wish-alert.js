// Alerte de la liste de souhaits : on dit au joueur quand une carte qu'il vise vient d'entrer au coffre.
// Une annonce par arrivée, sobre : pas de rareté artificielle, pas de « dépêche-toi ».

import { cardById, stockCard } from '../catalog.js';
import { wishAlerts } from '../store.js';
import { toast } from './modal.js';

/** À appeler quand une page s'affiche. @returns {string[]} identifiants des cartes annoncées */
export function announceWishes() {
  const ids = wishAlerts();
  if (!ids.length) return [];
  const name = (id) => (cardById(id) || stockCard(id))?.name || 'Une carte';
  toast(ids.length === 1 ? `${name(ids[0])}, de ta liste de souhaits, est au coffre.` : `${ids.length} cartes de ta liste de souhaits sont au coffre.`, 'info', 5200);
  return ids;
}
