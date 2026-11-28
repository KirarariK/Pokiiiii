// Petits utilitaires d'affichage du lot « fidélité » : échéances en mots, chances lisibles,
// copie dans le presse-papiers. Aucun compte à rebours à la seconde : une échéance se lit, elle ne presse pas.

import { num, pctFine } from '../format.js';

const DAY = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short' });
const TIME = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit' });

/** « 4 déc. à 18 h 30 » */
export const dayTime = (ts) => `${DAY.format(ts)} à ${TIME.format(ts).replace(':', ' h ')}`;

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

/**
 * Copie un texte dans le presse-papiers. Renvoie vrai si c'est fait ; sinon (autorisation refusée,
 * navigateur ancien) l'appelant doit proposer le texte à sélectionner à la main.
 */
export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
