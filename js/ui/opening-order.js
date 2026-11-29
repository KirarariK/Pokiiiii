// Commande à ouvrir : quelles cartes la page d'ouverture présente, et lesquelles restent à révéler (sans DOM).

import { cardById } from '../catalog.js';
import { packBySlug } from '../data/packs.js';
import { getState, ownedByUid } from '../store.js';

/** Carte possédée dont la fiche existe toujours au catalogue. */
const known = (owned) => Boolean(owned && cardById(owned.cardId));

/**
 * Cartes de la commande (ordre du tirage) et celles qui restent à révéler.
 * La file « à révéler » (pending) fait foi : si la dernière commande manque, est illisible ou ne couvre pas toute la file
 * (stockage abîmé, commande tronquée), la commande est reconstruite depuis les cartes à révéler, sinon elles resteraient
 * masquées pour toujours et l'achat resterait bloqué.
 */
export function orderCards() {
  const { pending, lastOrder } = getState();
  const raw = lastOrder && typeof lastOrder === 'object' ? lastOrder : null;
  let pack = raw ? packBySlug(raw.pack) : null;
  let session = raw && Array.isArray(raw.uids) ? raw.uids.map(ownedByUid).filter(known) : [];
  let queue = pending.map(ownedByUid).filter((o) => known(o) && packBySlug(o.pack));
  const covered = new Set(session.map((o) => o.uid));
  if (queue.length && (!pack || !session.length || queue.some((o) => !covered.has(o.uid)))) {
    // Une seule commande à la fois : celle de la première carte à révéler (même numéro de commande, à défaut même pack).
    // Les autres cartes restent en attente et se présentent à la suite.
    const lead = queue[0];
    const same = (o) => o.pack === lead.pack && (o.order ?? null) === (lead.order ?? null);
    const group = (lead.order ? getState().cards.filter((o) => same(o) && known(o)) : queue.filter(same)).sort((a, b) => a.at - b.at);
    const waiting = new Set(queue.map((o) => o.uid));
    pack = packBySlug(lead.pack);
    session = group;
    queue = group.filter((o) => waiting.has(o.uid));
    return {
      order: { pack: lead.pack, uids: group.map((o) => o.uid), qty: group.length, total: pack.price * group.length, at: Math.min(...group.map((o) => o.at)) },
      pack,
      session,
      queue,
    };
  }
  // Commande relue du stockage : chaque nombre est vérifié avant d'atteindre l'affichage.
  const order = raw
    ? {
        pack: raw.pack,
        uids: session.map((o) => o.uid),
        qty: Number.isInteger(raw.qty) && raw.qty > 0 ? raw.qty : session.length,
        total: Number.isFinite(raw.total) && raw.total >= 0 ? raw.total : 0,
        at: Number.isFinite(raw.at) ? raw.at : 0,
      }
    : null;
  return { order, pack, session, queue };
}
