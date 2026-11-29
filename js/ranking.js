// Classements : lignes affichées, avec le joueur seulement s'il l'a choisi.
//
// Deux classements, qui ne mesurent pas la même chose :
//   - « Collection » (par défaut) : espèces différentes possédées, ou cartes rares. Chaque carte compte pour une, quelle
//     que soit sa cote : ça ne suit pas l'argent dépensé. Seule la rareté se lit sur la cote (une carte est « rare » ou
//     mieux à partir de RARE_FROM, comme dans la collection), et non sur le palier du pack d'où elle sort ;
//   - « Dépense » : points = euros dépensés en packs. Il n'est montré qu'aux joueurs qui ont choisi
//     d'apparaître dans les classements.
// Tous les autres joueurs sont simulés. Le joueur n'apparaît dans aucun classement tant qu'il n'a
// pas activé « Apparaître dans les classements » (faux par défaut) ; un joueur sans score n'est pas classé.

import { RARE_FROM, collectionStats } from './collection-stats.js';
import { communityCollectors, communityRanking } from './data/community.js';
import { eurShort } from './format.js';
import { getState, isLoggedIn, monthlyPoints, retention } from './store.js';

/** Le joueur a-t-il choisi d'apparaître dans les classements ? */
export const isRankPublic = () => isLoggedIn() && retention().rankPublic;

/** Mesures du classement « Collection ». */
export const METRICS = {
  species: { label: 'Espèces différentes', unit: 'espèces', note: "Nombre d'espèces de Pokémon différentes que tu possèdes. Une carte à 5 € et une carte à 1 000 € comptent pareil." },
  rares: { label: 'Cartes rares', unit: 'cartes rares', note: `Cartes de rareté « rare » ou mieux que tu possèdes encore. La rareté se lit sur la cote (à partir de ${eurShort(RARE_FROM)}), comme dans ta collection ; au-dessus de ce seuil, une carte compte pour une, quelle que soit sa cote.` },
};

const byScore = (metric) => (a, b) => {
  const other = metric === 'rares' ? 'species' : 'rares';
  return b[metric] - a[metric] || b[other] - a[other] || (a.pseudo < b.pseudo ? -1 : 1);
};

/**
 * Lignes du classement « Collection », triées, avec leur rang.
 * @param {'species'|'rares'} metric
 */
export function collectionRows(metric = 'species') {
  const rows = communityCollectors().map((r) => ({ ...r, me: false }));
  if (isRankPublic()) {
    const s = collectionStats(getState().cards, getState().pending);
    if (s[metric] > 0) rows.push({ pseudo: getState().user.pseudo, species: s.species, albums: s.completed, rares: s.rares, me: true });
  }
  return rows.sort(byScore(metric)).map((r, i) => ({ ...r, rank: i + 1 }));
}

/** Lignes du classement de dépense (points = euros dépensés en packs), 'monthly' ou 'total'. */
export function spendRows(period) {
  const rows = communityRanking(period).map((r) => ({ ...r, me: false }));
  if (isRankPublic()) {
    const { user, points } = getState();
    rows.push({ pseudo: user.pseudo, points: period === 'monthly' ? monthlyPoints() : points.total, me: true });
  }
  return rows.sort((a, b) => b.points - a.points || (a.pseudo < b.pseudo ? -1 : 1)).map((r, i) => ({ ...r, rank: i + 1 }));
}

/** Rang du joueur dans le classement Collection, ou null s'il n'y apparaît pas (non public, ou aucun score). */
export const myCollectionRank = (metric = 'species') => collectionRows(metric).find((r) => r.me)?.rank ?? null;
