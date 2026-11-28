// Ce que les pages de giveaway affichent, calculé en un seul endroit : participants (simulés + le joueur),
// tickets, lots tirés, chance du joueur, et, une fois la clôture passée, la liste figée et le tirage.
// Rien n'est écrit en dur : tout se déduit de la liste de tickets (voir js/giveaway-draw.js).

import { giveawayTickets, simulatedEntries } from './data/community.js';
import { drawnLots, giveawayPhase, giveawayPool } from './data/giveaways.js';
import { buildProof, chances, compareCodes, seedCommitment, drawSeed } from './giveaway-draw.js';
import { getState, giveawayEntry, isLoggedIn } from './store.js';

/** Preuves déjà calculées (une par giveaway clos et par état de participation) : la liste en affiche plusieurs. */
const proofCache = new Map();

/**
 * @param {import('./data/giveaways.js').Giveaway} g
 * @param {number} [now]
 * @param {{ proof?: boolean }} [opts]  `proof: false` : la liste n'a pas besoin du tirage entier (sauf pour dire ce que le joueur a gagné)
 */
export function giveawayContext(g, now = Date.now(), { proof: wantProof = true } = {}) {
  const phase = giveawayPhase(g, now);
  const at = Math.min(now, g.end);
  const sim = simulatedEntries(g, at);
  const logged = isLoggedIn();
  const user = logged ? getState().user : null;
  const entry = logged ? giveawayEntry(g.id) : { joined: false, free: 0, packs: 0, tickets: 0 };
  const packsSold = giveawayTickets(g, at) + entry.packs;
  const pool = giveawayPool(g, packsSold);
  const lots = drawnLots(g, packsSold);

  /** [pseudo, tickets] triés par pseudo : la liste que le tirage figera à la clôture. */
  const entries = sim.entries.map((e) => [e.pseudo, e.tickets]);
  if (user && entry.tickets > 0) entries.push([user.pseudo, entry.tickets]);
  entries.sort((a, b) => compareCodes(a[0], b[0]));
  const totalTickets = sim.participants + sim.packs + entry.tickets;
  const participants = sim.participants + (user && entry.tickets > 0 ? 1 : 0);

  // Valeur moyenne d'un ticket : les lots tirés répartis sur tous les tickets.
  const lotsValue = lots.reduce((s, c) => s + c.value, 0);
  const odds = user && entry.tickets > 0 ? chances(entries, user.pseudo, Math.max(1, lots.length)) : null;

  let proof = null;
  if (phase !== 'active' && (wantProof || entry.tickets > 0)) {
    const key = `${g.id}|${user?.pseudo}|${entry.tickets}|${lots.length}`;
    if (!proofCache.has(key)) {
      if (proofCache.size >= 12) proofCache.delete(proofCache.keys().next().value);
      proofCache.set(key, buildProof({ id: g.id, entries, lots: lots.map((c) => ({ id: c.id, value: c.value })) }));
    }
    proof = proofCache.get(key);
  }

  return {
    phase,
    sim,
    entry,
    user,
    pool,
    lots,
    lotsValue,
    entries,
    totalTickets,
    participants,
    packsSold,
    valuePerTicket: totalTickets ? lotsValue / totalTickets : 0,
    odds,
    proof,
    commit: seedCommitment(drawSeed(g.id)),
    /** Le compte du joueur est postérieur à la clôture : il n'a pas pu participer. */
    tooLate: Boolean(user && user.since > g.end),
    /** Rang gagné par le joueur (1 = premier lot), ou 0. */
    myRank: proof && user ? proof.winners.find((w) => w.pseudo === user.pseudo)?.rank ?? 0 : 0,
  };
}
