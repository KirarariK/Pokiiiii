// Petits utilitaires d'affichage du lot « fidélité » : échéances en mots, chances lisibles,
// copie dans le presse-papiers. Aucun compte à rebours à la seconde : une échéance se lit, elle ne presse pas.

import { formatDate, num, pctFine } from '../format.js';

const DAY = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short' });
const TIME = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit' });

/** « 4 déc. à 18 h 30 » (« 1er déc. » le premier du mois) */
export const dayTime = (ts) => `${formatDate(DAY, ts)} à ${TIME.format(ts).replace(':', ' h ')}`;

/**
 * Une échéance en mots, sans secondes ni minutes : « dans 5 jours », « dans 7 heures », « dans moins d'une heure ».
 * La page n'est pas redessinée à chaque seconde : l'information reste exacte à l'heure près.
 */
export function inWords(until, now = Date.now()) {
  const hours = (until - now) / 3_600_000;
  if (hours <= 0) return 'maintenant';
  if (hours < 1) return "dans moins d'une heure";
  if (hours < 48) {
    const n = Math.round(hours);
    return `dans ${n} heure${n > 1 ? 's' : ''}`;
  }
  return `dans ${Math.floor(hours / 24)} jours`;
}

/** « 1 sur 487 (0,205 %) » : la chance d'un événement de probabilité p (0 à 1). */
export const oneIn = (p) => (p > 0 ? `1 sur ${num(Math.max(1, Math.round(1 / p)))} (${pctFine(p)})` : 'aucune');

/** Copie dans le presse-papiers (une seule implémentation, avec son repli : ui/clipboard.js). */
export { copyText } from './clipboard.js';
