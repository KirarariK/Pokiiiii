// Gamme de packs.
//
// Chaque pack a une cible de retour théorique (target) : la part du prix que le
// joueur récupère, en moyenne, en revendant aussitôt sa carte. La marge du site
// sur ce parcours vaut donc 1 − target. Les cibles ne sont pas uniformes :
//   - les petits packs portent plus de marge (retours de 76 % et 77 %) ;
//   - les gros packs sont un peu plus serrés (78 % à 80 %), pour retenir les gros joueurs ; leur
//     marge reste d'au moins 20 % parce qu'un seul tirage y pèse beaucoup (cartes jusqu'à 927 €
//     dans le coffre d'exemple, 1 000 € au plus : plafond du dernier palier de Joyau) ;
//   - le pack événement est à 75 % : ses points de marge en plus financent en partie le
//     giveaway qui lui est attaché (voir js/data/giveaways.js).
//
// Un palier : cote minimale et maximale de la carte (euros, bornes incluses) et
// rareté affichée. Les probabilités ne sont pas écrites ici : elles sont
// calculées sur les cartes réellement au coffre (packTable() dans
// js/catalog.js), en progression géométrique d'un palier au suivant, pour que
// le retour tombe sur la cible. Un pack que le coffre ne permet pas de
// composer n'est pas en vente.

/** @typedef {'commune'|'peu_commune'|'rare'|'ultra_rare'|'legendaire'|'mythique'} Rarity */

export const RARITIES = {
  commune: { label: 'Commune', rank: 0 },
  peu_commune: { label: 'Peu commune', rank: 1 },
  rare: { label: 'Rare', rank: 2 },
  ultra_rare: { label: 'Ultra rare', rank: 3 },
  legendaire: { label: 'Légendaire', rank: 4 },
  mythique: { label: 'Mythique', rank: 5 },
};

const LADDER = ['commune', 'peu_commune', 'rare', 'ultra_rare', 'legendaire', 'mythique'];

/** Rareté d'une carte obtenue hors pack (Évolution), d'après sa seule cote en centimes. */
export function rarityByValue(cents) {
  const steps = [10_00, 25_00, 60_00, 150_00, 400_00];
  return LADDER[steps.filter((s) => cents >= s).length];
}

/** Construit les paliers à partir de couples [cote minimale, cote maximale]. */
const tiers = (...rows) => rows.map(([min, max], i) => ({ min, max, rarity: LADDER[i] }));

export const PACKS = [
  {
    slug: 'rosee',
    name: 'Pack Rosée',
    short: 'Rosée',
    price: 8_00,
    theme: 'glacier',
    tagline: 'Le premier pas',
    target: 0.76,
    tiers: tiers([3, 5], [6, 9], [10, 15], [16, 25], [26, 45], [46, 100]),
  },
  {
    slug: 'prisme',
    name: 'Pack Prisme',
    short: 'Prisme',
    price: 18_00,
    theme: 'prisme',
    tagline: 'Évoli et ses huit évolutions',
    filter: { names: /(Eevee|Vaporeon|Jolteon|Flareon|Espeon|Umbreon|Leafeon|Glaceon|Sylveon)/ },
    target: 0.77,
    tiers: tiers([5, 8], [9, 15], [16, 28], [29, 50], [51, 90], [91, 200]),
  },
  {
    slug: 'orage',
    name: 'Pack Orage',
    short: 'Orage',
    price: 28_00,
    theme: 'orage',
    tagline: 'Le juste milieu',
    target: 0.78,
    tiers: tiers([11, 17], [18, 28], [29, 45], [46, 75], [76, 130], [131, 260]),
  },
  {
    slug: 'millesime',
    name: 'Pack Millésime',
    short: 'Millésime',
    price: 35_00,
    theme: 'millesime',
    tagline: 'Les séries de 1999 à 2002',
    filter: { sets: ['base1', 'base2', 'base3', 'base5', 'gym1', 'gym2', 'neo1', 'neo2', 'neo3', 'neo4'] },
    target: 0.77,
    tiers: tiers([12, 19], [20, 33], [34, 55], [56, 90], [91, 160], [161, 320]),
  },
  {
    slug: 'brasier',
    name: 'Pack Brasier',
    short: 'Brasier',
    price: 45_00,
    theme: 'brasier',
    tagline: 'Événement · cartes de type Feu',
    event: true,
    /** Chaque pack ouvert donne un ticket pour ce giveaway. */
    giveaway: 'brasier',
    filter: { types: ['Fire'] },
    target: 0.75,
    tiers: tiers([18, 27], [28, 45], [46, 75], [76, 120], [121, 200], [201, 380]),
  },
  {
    slug: 'canopee',
    name: 'Pack Canopée',
    short: 'Canopée',
    price: 60_00,
    theme: 'jungle',
    tagline: 'Sélection resserrée',
    target: 0.78,
    tiers: tiers([24, 35], [36, 55], [56, 85], [86, 130], [131, 210], [211, 400]),
  },
  {
    slug: 'zenith',
    name: 'Pack Zénith',
    short: 'Zénith',
    price: 120_00,
    theme: 'zenith',
    tagline: 'Pour viser haut',
    target: 0.78,
    tiers: tiers([48, 71], [72, 105], [106, 160], [161, 250], [251, 400], [401, 700]),
  },
  {
    slug: 'joyau',
    name: 'Pack Joyau',
    short: 'Joyau',
    price: 300_00,
    theme: 'joyau',
    tagline: 'Les plus grosses cartes des packs',
    target: 0.8,
    tiers: tiers([120, 179], [180, 250], [251, 340], [341, 480], [481, 700], [701, 1000]),
  },
];

export const packBySlug = (slug) => PACKS.find((p) => p.slug === slug) || null;
