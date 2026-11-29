// Registre daté des règles et des retours.
//
// Tout changement d'une règle qui touche ce que le joueur peut gagner ou perdre (retour théorique d'un pack, taux de
// rachat, marge de l'Évolution, barème de la roue, cashback, bonus, limites) doit figurer ici, avec sa date et ce
// qui change. Ce n'est pas une obligation de bonne volonté : scripts/smoke.mjs calcule l'empreinte des règles
// en vigueur (rulesFingerprint) et échoue si elle ne correspond pas à celle de la DERNIÈRE entrée du registre.
// Durcir un retour sans le publier est donc impossible sans casser le contrôle.
//
// Pour ajouter une entrée : mettre l'entrée en tête de CHANGELOG, puis recopier l'empreinte donnée par
//   node scripts/rules-fingerprint.mjs
// Les entrées antérieures au registre ont été reconstruites à la main depuis l'historique du dépôt (git) : elles
// portent les retours d'avant et d'après mais pas d'empreinte, qu'on ne peut pas recalculer pour une ancienne configuration.

import { RULES } from '../config.js';
import { sha256Hex } from '../fair.js';
import { BADGES } from './badges.js';
import { PACKS } from './packs.js';

/**
 * @typedef {Object} ChangeEntry
 * @property {string} id
 * @property {string} date                 AAAA-MM-JJ
 * @property {'retour'|'regle'|'equite'|'transparence'} kind
 * @property {string} title
 * @property {string[]} details            ce qui change, en clair
 * @property {Record<string, [number|null, number]>} [retours]  retour théorique par pack : [avant, après] (null : inconnu)
 * @property {string} [fingerprint]        empreinte des règles en vigueur après cette entrée (la plus récente seulement)
 */

/** Du plus récent au plus ancien. @type {ChangeEntry[]} */
export const CHANGELOG = [
  {
    id: '2026-11-28-registre',
    date: '2026-11-28',
    kind: 'transparence',
    title: 'Ouverture du registre des règles et des retours',
    details: [
      'Chaque changement de retour, de taux de rachat, de marge d’Évolution, de barème de roue, de cashback ou de bonus est désormais daté et publié ici.',
      'Un contrôle automatique compare les règles en vigueur à la dernière entrée du registre : un retour ne peut plus être modifié sans être publié.',
      'Chaque pack affiche la date de son dernier changement de retour.',
    ],
    fingerprint: 'd660a481138a2982d3b112b743198056e429df8746ca21e907de8af7a0c9350c',
  },
  {
    id: '2026-11-28-bonus-cashback',
    date: '2026-11-28',
    kind: 'regle',
    title: 'Le cashback ne porte plus sur la part payée avec un bonus',
    details: [
      'Le cashback est de l’argent retirable : il ne se calcule plus que sur la part d’une mise payée avec l’argent du joueur, jamais sur la part payée avec des fonds de bonus.',
      'Les mises payées avec un bonus continuent de faire avancer l’XP et le classement.',
    ],
  },
  {
    id: '2026-11-28-retours-durcis',
    date: '2026-11-28',
    kind: 'retour',
    title: 'Retours durcis à 75-80 %, marge d’Évolution relevée',
    details: [
      'Le retour théorique des huit packs passe de 82-86 % à 75-80 % (revente dans les 10 minutes à 90 % de la cote).',
      'La marge du site sur l’Évolution passe de 6-12 % à 10-18 % selon l’écart visé.',
      'Les plus gros lots sont resserrés.',
    ],
    retours: { rosee: [0.83, 0.76], prisme: [0.84, 0.77], orage: [0.85, 0.78], millesime: [0.84, 0.77], brasier: [0.82, 0.75], canopee: [0.85, 0.78], zenith: [0.85, 0.78], joyau: [0.86, 0.8] },
  },
  {
    id: '2026-11-28-retours-baisses',
    date: '2026-11-28',
    kind: 'retour',
    title: 'Retours baissés de 4 points',
    details: ['Le retour théorique des packs passe de 86-90 % à 82-86 % : moins de joueurs gagnants à court terme.'],
    retours: { rosee: [0.87, 0.83], prisme: [0.88, 0.84], orage: [0.89, 0.85], millesime: [0.88, 0.84], brasier: [0.86, 0.82], canopee: [0.89, 0.85], zenith: [0.89, 0.85], joyau: [0.9, 0.86] },
  },
  {
    id: '2026-11-28-cote-prudente',
    date: '2026-11-28',
    kind: 'retour',
    title: 'Cote prudente et relecture des cotes',
    details: [
      'Les cotes de 798 cartes ont été relues : la cote retenue est le deuxième plus bas de plusieurs indicateurs de prix, jamais au-dessus de la moyenne 30 jours, et un prix de plus de six mois est abaissé de 10 %.',
      'Les retours théoriques des packs sont ajustés de 0 à 2 points à la baisse.',
    ],
    retours: { rosee: [0.88, 0.87], prisme: [0.89, 0.88], orage: [0.9, 0.89], millesime: [0.89, 0.88], brasier: [0.86, 0.86], canopee: [0.9, 0.89], zenith: [0.91, 0.89], joyau: [0.92, 0.9] },
  },
  {
    id: '2026-11-27-gamme',
    date: '2026-11-27',
    kind: 'retour',
    title: 'Gamme refaite : huit packs, rachat à deux taux',
    details: [
      'Huit packs à prix ronds avec leur retour théorique affiché (de 86 % à 92 %).',
      'Rachat à 90 % de la cote pendant 10 minutes après l’achat, 85 % ensuite ; marge d’Évolution de 6 % à 12 %.',
    ],
    retours: { rosee: [null, 0.88], prisme: [null, 0.89], orage: [null, 0.9], millesime: [null, 0.89], brasier: [null, 0.86], canopee: [null, 0.9], zenith: [null, 0.91], joyau: [null, 0.92] },
  },
];

/**
 * Les règles qui comptent pour le joueur, sous une forme stable : leur empreinte (SHA-256 du JSON) change dès qu'un
 * retour, un taux, une marge, un barème ou un plafond change. Les libellés, textes et illustrations n'y figurent pas.
 */
export function rulesSnapshot() {
  const filterOf = (f) => (f ? { types: f.types ?? null, sets: f.sets ?? null, names: f.names ? f.names.source : null } : null);
  return {
    rachat: { taux: RULES.buybackRate, tauxApres: RULES.buybackLaterRate, minutes: RULES.buybackLockMinutes },
    packs: {
      parCommande: RULES.maxPacksPerOrder,
      minPaliers: RULES.minTiers,
      tolerance: RULES.returnTolerance,
      pente: RULES.tierSkew,
      gamme: PACKS.map((p) => ({ slug: p.slug, prix: p.price, retour: p.target, pente: p.skew ?? null, filtre: filterOf(p.filter), paliers: p.tiers.map((t) => [t.min, t.max]) })),
    },
    evolution: RULES.evolution,
    cashback: { ...RULES.cashback, badges: BADGES.map((b) => [b.id, b.xp, b.cashback]), xpParEuroDeMarge: RULES.xpPerEuroOfMargin },
    classement: { pointsParEuro: RULES.pointsPerEuro, part: RULES.leaderboardShare, partage: RULES.leaderboardSplit },
    bonus: { ...RULES.bonus, credit: RULES.welcomeCredit },
    garde_fous: { delaiRelevementHeures: RULES.limitRaiseDelayHours, rechargeMin: RULES.topupMin, rechargeMax: RULES.topupMax, ageMin: RULES.minAge },
  };
}

/** Empreinte des règles en vigueur (64 caractères hexadécimaux). */
export const rulesFingerprint = () => sha256Hex(JSON.stringify(rulesSnapshot()));

/** Dernière entrée du registre. */
export const latestChange = () => CHANGELOG[0];

/** Changements du retour théorique d'un pack, du plus récent au plus ancien : { date, from, to } (from null : inconnu). */
export function returnChanges(slug) {
  return CHANGELOG.filter((e) => e.retours?.[slug]).map((e) => ({ id: e.id, date: e.date, title: e.title, from: e.retours[slug][0], to: e.retours[slug][1] }));
}

/** Dernier changement connu du retour d'un pack (avec un « avant » connu et différent), ou null. */
export const lastReturnChange = (slug) => returnChanges(slug).find((c) => c.from != null && c.from !== c.to) || null;
