// Tirage au sort vérifiable des giveaways.
//
// Procédure (identique pour tous les giveaways, décrite aussi sur la page de chacun) :
//   1. Chaque participant a des tickets : un ticket gratuit, plus un par pack événement ouvert.
//      Le ticket gratuit pèse autant qu'un ticket de pack.
//   2. À la clôture, la liste est figée : participants triés par pseudo (ordre des codes), tickets
//      numérotés à la suite. Chaque participant reçoit une plage [de, à[. La RACINE est la racine
//      d'un arbre de hachage (SHA-256) de ces plages : changer un seul ticket change la racine.
//   3. Une graine, dont l'empreinte SHA-256 est publiée dès l'ouverture du giveaway, est révélée
//      au tirage. Le lot de rang r (le plus coté d'abord) va au ticket numéro
//      « HMAC-SHA256(graine, "giveaway:identifiant:racine:r") modulo le nombre de tickets restants »,
//      les tickets restants étant renumérotés. Un participant ne gagne qu'un lot : tous ses
//      tickets sortent de la liste dès qu'il a gagné.
//   4. Seuls les lots débloqués par la cagnotte à la clôture sont tirés.
//
// Tout se recalcule dans le navigateur avec SHA-256 et HMAC-SHA256 (js/fair.js) : voir verifyProof.
//
// DÉMO : sans serveur, la graine est dérivée de l'identifiant du giveaway (elle est donc lisible, et
// l'empreinte « publiée à l'avance » ne l'est que dans le texte) ; les participants sont simulés.
// En production, la graine est tirée côté serveur, son empreinte publiée avant l'ouverture, la
// liste de tickets archivée et la graine révélée après le tirage.

import { hmacHex, sha256Hex } from './fair.js';

/** Version de la procédure : elle change si la façon de tirer change. */
export const PROCEDURE_VERSION = 1;

/** Graine d'un tirage (DÉMO : dérivée de l'identifiant, voir plus haut). */
export const drawSeed = (id) => sha256Hex(`coffreo-demo:giveaway-seed:${id}`);

/** Empreinte de la graine : publiée à l'ouverture du giveaway. */
export const seedCommitment = (seed) => sha256Hex(seed);

/** Ordre des codes : identique dans tous les navigateurs, contrairement à localeCompare. */
export const compareCodes = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * Numérote les tickets : chaque participant reçoit une plage [from, to[.
 * @param {Array<[string, number]>} entries  [pseudo, nombre de tickets], déjà triés par pseudo
 */
export function ticketRanges(entries) {
  let cursor = 0;
  return entries.map(([pseudo, tickets]) => {
    const from = cursor;
    cursor += tickets;
    return { pseudo, tickets, from, to: cursor };
  });
}

const leafHash = (r) => sha256Hex(`feuille:${r.pseudo}:${r.from}-${r.to}`);
const nodeHash = (left, right) => sha256Hex(`noeud:${left}${right}`);

/** Niveaux de l'arbre de hachage, des feuilles à la racine (un nœud sans voisin monte tel quel). */
function levelsOf(ranges) {
  let level = ranges.map(leafHash);
  const levels = [level];
  while (level.length > 1) {
    const up = [];
    for (let i = 0; i < level.length; i += 2) up.push(i + 1 < level.length ? nodeHash(level[i], level[i + 1]) : level[i]);
    level = up;
    levels.push(level);
  }
  return levels;
}

/** Racine des tickets : l'empreinte de toute la liste figée. */
export function merkleRoot(ranges) {
  if (!ranges.length) return sha256Hex('liste vide');
  const levels = levelsOf(ranges);
  return levels[levels.length - 1][0];
}

/**
 * Preuve d'inclusion d'un participant : les empreintes voisines qui, assemblées avec sa feuille,
 * redonnent la racine. Elle permet de vérifier qu'on figure dans la liste sans avoir la liste entière.
 * @returns {Array<{side: 'left'|'right', hash: string}>}
 */
export function inclusionPath(ranges, index) {
  const path = [];
  let i = index;
  const levels = levelsOf(ranges);
  for (let l = 0; l < levels.length - 1; l++) {
    const sibling = i ^ 1;
    if (sibling < levels[l].length) path.push({ side: i % 2 ? 'left' : 'right', hash: levels[l][sibling] });
    i >>= 1;
  }
  return path;
}

/** Vérifie une preuve d'inclusion : la feuille et son chemin redonnent-ils la racine ? */
export function verifyInclusion(range, path, root) {
  let hash = leafHash(range);
  for (const step of path) hash = step.side === 'left' ? nodeHash(step.hash, hash) : nodeHash(hash, step.hash);
  return hash === root;
}

/**
 * Désigne les gagnants. Les lots sont tirés dans l'ordre (le plus coté d'abord).
 * @param {{ id: string, seed: string, root: string, ranges: ReturnType<typeof ticketRanges>, lots: number }} input
 * @returns {Array<{ rank: number, pseudo: string, ticket: number, mac: string }>}
 */
export function pickWinners({ id, seed, root, ranges, lots }) {
  const total = ranges.length ? ranges[ranges.length - 1].to : 0;
  // Tickets encore en jeu, dans l'ordre : le résultat du HMAC désigne une position dans cette liste.
  let pool = Array.from({ length: total }, (_, t) => t);
  const ownerOf = (ticket) => {
    let lo = 0;
    let hi = ranges.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (ticket >= ranges[mid].to) lo = mid + 1;
      else hi = mid;
    }
    return ranges[lo];
  };
  const winners = [];
  for (let rank = 0; rank < lots && pool.length; rank++) {
    const mac = hmacHex(seed, `giveaway:${id}:${root}:${rank}`);
    // 13 chiffres hexadécimaux : 52 bits, un entier exact en JavaScript ; le biais du modulo est inférieur à 10^-12.
    const ticket = pool[Number.parseInt(mac.slice(0, 13), 16) % pool.length];
    const owner = ownerOf(ticket);
    winners.push({ rank: rank + 1, pseudo: owner.pseudo, ticket, mac });
    pool = pool.filter((t) => t < owner.from || t >= owner.to);
  }
  return winners;
}

/**
 * Tirage complet d'un giveaway clos : liste figée, racine, gagnants.
 * @param {{ id: string, entries: Array<[string, number]>, lots: Array<{ id: string, value: number }> }} input
 *   `entries` triées par pseudo ; `lots` du plus coté au moins coté (uniquement les lots débloqués)
 */
export function buildProof({ id, entries, lots }) {
  const seed = drawSeed(id);
  const ranges = ticketRanges(entries);
  const root = merkleRoot(ranges);
  const winners = pickWinners({ id, seed, root, ranges, lots: lots.length });
  const total = ranges.length ? ranges[ranges.length - 1].to : 0;
  return {
    v: PROCEDURE_VERSION,
    id,
    commit: seedCommitment(seed),
    seed,
    root,
    total,
    entries: entries.map(([pseudo, tickets]) => [pseudo, tickets]),
    lots: lots.map((l) => ({ id: l.id, value: l.value })),
    winners: winners.map((w) => ({ ...w, lot: lots[w.rank - 1].id })),
  };
}

/**
 * Recalcule un tirage à partir de sa seule preuve (graine, liste de tickets, lots) et la compare.
 * Rien n'est repris du résultat affiché : tout vient de `proof.entries`, `proof.seed` et `proof.lots`.
 * @param {ReturnType<typeof buildProof>} proof
 * @param {{ commit?: string, unlocked?: Set<string> }} [expected]
 *   `commit` : l'empreinte publiée à l'ouverture ; `unlocked` : identifiants des lots débloqués à la clôture
 * @returns {{ ok: boolean, steps: Array<{ ok: boolean, label: string }> }}
 */
export function verifyProof(proof, expected = {}) {
  const steps = [];
  const step = (ok, label) => steps.push({ ok: Boolean(ok), label });
  const entries = Array.isArray(proof?.entries) ? proof.entries : [];
  const wellFormed = entries.length > 0 && entries.every((e) => Array.isArray(e) && typeof e[0] === 'string' && Number.isInteger(e[1]) && e[1] >= 1);
  step(wellFormed, 'Liste des participants lisible : chacun a au moins un ticket');
  if (!wellFormed) return { ok: false, steps };
  const sorted = entries.every((e, i) => i === 0 || compareCodes(entries[i - 1][0], e[0]) < 0);
  step(sorted, 'Participants triés par pseudo, sans doublon');

  const committed = sha256Hex(String(proof.seed));
  step(committed === proof.commit && (expected.commit === undefined || committed === expected.commit), "La graine révélée a bien l'empreinte publiée à l'ouverture");

  const ranges = ticketRanges(entries);
  const root = merkleRoot(ranges);
  const total = ranges[ranges.length - 1].to;
  step(root === proof.root && total === proof.total, `La racine de la liste de ${total.toLocaleString('fr-FR')} tickets se recalcule à l'identique`);

  const lots = Array.isArray(proof.lots) ? proof.lots : [];
  const winners = pickWinners({ id: proof.id, seed: String(proof.seed), root, ranges, lots: lots.length });
  const same = winners.length === (proof.winners || []).length && winners.every((w, i) => w.pseudo === proof.winners[i].pseudo && w.ticket === proof.winners[i].ticket && w.mac === proof.winners[i].mac);
  step(same, 'Les gagnants se recalculent à l\'identique, lot par lot');
  step(new Set(winners.map((w) => w.pseudo)).size === winners.length, 'Aucun participant ne gagne deux lots');
  const unlockedOk = !expected.unlocked || lots.every((l) => expected.unlocked.has(l.id));
  step(unlockedOk, "Seuls des lots débloqués par la cagnotte ont été tirés");
  return { ok: steps.every((s) => s.ok), steps };
}

/**
 * Chances d'un participant, calculées sur la liste de tickets (jamais écrites en dur).
 *  - `first` : chance de gagner le lot n° 1, c'est-à-dire tickets du joueur ÷ tickets au total ;
 *  - `atLeastOne` : chance de gagner au moins un des `lots` lots. Elle se calcule exactement : le
 *    tirage sans remise et pondéré par les tickets est un classement de Plackett-Luce, et le joueur
 *    gagne s'il est dans les `lots` premiers. On l'intègre avec des « horloges exponentielles ».
 * @param {Array<[string, number]>} entries  [pseudo, tickets]
 * @param {string} pseudo  participant dont on veut la chance
 * @param {number} lots    nombre de lots tirés
 * @returns {{ tickets: number, total: number, first: number, atLeastOne: number, oneIn: number }|null}
 */
export function chances(entries, pseudo, lots) {
  const mine = entries.find((e) => e[0] === pseudo);
  if (!mine) return null;
  const total = entries.reduce((s, e) => s + e[1], 0);
  const weights = entries.filter((e) => e[0] !== pseudo).map((e) => e[1]);
  const first = mine[1] / total;
  let atLeastOne = 1;
  if (lots < weights.length + 1) {
    // P = ∫0..1 P(moins de `lots` autres participants sont passés avant moi) du, avec u = exp(−w t).
    const L = Math.max(1, lots);
    const f = (u) => {
      if (u <= 0) return 0;
      const t = -Math.log(u) / mine[1];
      const dp = new Float64Array(L);
      dp[0] = 1;
      for (const w of weights) {
        const q = 1 - Math.exp(-w * t);
        for (let k = L - 1; k >= 0; k--) dp[k] = dp[k] * (1 - q) + (k ? dp[k - 1] * q : 0);
      }
      return dp.reduce((a, b) => a + b, 0);
    };
    const n = 240;
    let sum = f(0) + f(1);
    for (let i = 1; i < n; i++) sum += f(i / n) * (i % 2 ? 4 : 2);
    atLeastOne = Math.min(1, (sum * (1 / n)) / 3);
  }
  return { tickets: mine[1], total, first, atLeastOne, oneIn: Math.round(1 / first) };
}
