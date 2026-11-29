// Cohérence entre les pages (corrections de la vérification adverse du site fusionné) :
//  - une carte à révéler ne se compte ni ne se montre nulle part (classement, défis, bilans, vitrine, export) ;
//  - « possédée » a une seule définition (au coffre, en livraison, livrée) ;
//  - les deux bilans (période et collection) disent la même chose ;
//  - la limite la plus serrée (jour, 7 jours, 30 jours) est celle qui est annoncée ;
//  - les albums des défis sont ceux de la page Albums (au-delà de la taille minimale).
// Appelé par scripts/smoke.mjs.

import './shim-storage.mjs';
import { bilan, drawsCsv } from '../js/bilan-calc.js';
import { cardById, packAvailable } from '../js/catalog.js';
import { ALBUM_MIN, collectionStats, heldCards } from '../js/collection-stats.js';
import { albumProgress, bilan as collectionBilan } from '../js/collection-lib.js';
import { PACKS } from '../js/data/packs.js';
import { collectionRows } from '../js/ranking.js';
import * as store from '../js/store.js';

export default function coherenceChecks(check) {
  console.log('\nCohérence entre les pages');
  const st = () => store.getState();
  const cheap = PACKS.filter(packAvailable).sort((a, b) => a.price - b.price)[0];

  store.resetDemo();
  store.signup('Coherent');
  store.deposit(500_00);
  check(store.buyPacks(cheap.slug, 3).ok && st().pending.length === 3, 'achat de 3 packs : 3 cartes à révéler');
  const hiddenUids = [...st().pending];

  // Cartes à révéler : nulle part.
  check(collectionStats(st().cards, st().pending).cards === 0 && heldCards(st().cards).length === 3, 'défis et classement : une carte à révéler ne compte pas (mais elle est bien possédée)');
  const b0 = bilan(st(), { buyback: (c) => store.buybackOf(c) });
  check(b0.draws === 0 && b0.spent === 0 && b0.value === 0 && b0.heldCount === 0 && b0.hidden === 3, 'bilan de période : ni prix ni cote des cartes à révéler, mais leur nombre');
  const c0 = collectionBilan();
  check(c0.hidden === 3 && c0.spent === 0 && c0.count === 0, 'bilan de la collection : même exclusion');
  check(store.stats().packsOpened === 0 && store.stats().vaultCount === 0 && store.stats().best === null, 'profil : pas de pack « ouvert », pas de meilleure carte tant que rien n’est révélé');
  check(drawsCsv(st().cards, cardById, st().pending).trim().split('\r\n').length === 1, 'export CSV des tirages : les cartes à révéler n’y sont pas');
  check(store.setShowcase(hiddenUids).ok && store.retention().showcase.length === 0, 'vitrine : une carte à révéler ne s’épingle pas');
  check(!collectionRows('species').some((r) => r.me), 'classement : le joueur n’apparaît pas avec des cartes encore à révéler');

  // Révélées : tout apparaît, et les deux bilans s'accordent.
  store.markRevealed(hiddenUids);
  const now = Date.now();
  const b1 = bilan(st(), { buyback: (c) => store.buybackOf(c, now) });
  const c1 = collectionBilan(now);
  check(b1.draws === 3 && b1.hidden === 0 && b1.heldCount === 3 && b1.sellableCount === 3 && collectionStats(st().cards, st().pending).cards === 3, 'après révélation : tout est compté');
  check(b1.spent === c1.spent && b1.spent === 3 * cheap.price, 'les deux bilans s’accordent sur la dépense');
  check(b1.net + b1.heldBuyback === c1.gap, `les deux bilans s’accordent sur l’écart (${b1.net + b1.heldBuyback} / ${c1.gap})`);
  check(drawsCsv(st().cards, cardById, st().pending).trim().split('\r\n').length === 4, 'export CSV : les trois cartes révélées y sont');

  // « Possédée » : une carte livrée l'est toujours.
  const [a, b, c] = st().cards.filter((x) => hiddenUids.includes(x.uid));
  a.status = 'livree';
  check(heldCards(st().cards).length === 3 && collectionStats(st().cards, st().pending).cards === 3, 'une carte livrée reste possédée (défis, classement)');
  check(store.setShowcase([a.uid, b.uid]).ok && store.retention().showcase.length === 2, 'une carte livrée peut être épinglée à la vitrine');
  const b2 = bilan(st(), { buyback: (x) => store.buybackOf(x) });
  check(b2.heldCount === 3 && b2.sellableCount === 2 && b2.heldValue === a.value + b.value + c.value, 'bilan : la carte livrée garde sa cote mais n’est plus revendable');
  a.status = 'coffre';

  // Évolution : la carte gagnée prend la place de la carte misée.
  b.status = 'evoluee';
  const won = { uid: 'c-evo-won', cardId: b.cardId, pack: 'evolution', rarity: b.rarity, value: b.value + 1234, at: b.at + 5, status: 'coffre', from: b.uid };
  st().cards.push(won);
  const b3 = bilan(st(), { buyback: (x) => store.buybackOf(x) });
  check(b3.heldCount === 3 && b3.heldValue === a.value + won.value + c.value, 'bilan : une carte misée en Évolution compte pour la carte obtenue à sa place');
  st().cards.pop();
  b.status = 'coffre';

  // Limites : la plus serrée est annoncée. (Les limites survivent à la réinitialisation et un retrait est différé de 48 h :
  // on les pose directement dans l'état, puis on les remet à zéro, pour ne rien laisser aux contrôles suivants.)
  const limits = st().limits;
  const base7 = store.activityOver(7).spent;
  check(store.tightestLimit() === null, 'aucune limite : rien à annoncer');
  limits.weekly = base7 + 100_00;
  check(store.tightestLimit()?.kind === 'weekly' && store.tightestLimit().left === 100_00, 'une limite sur 7 jours seule est annoncée');
  limits.daily = store.spentToday() + 40_00;
  check(store.tightestLimit()?.kind === 'daily' && store.tightestLimit().left === 40_00, 'la limite la plus serrée est celle qui est annoncée');
  limits.daily = null;
  limits.weekly = null;

  // Albums : mêmes extensions, mêmes totaux, au-delà de la taille minimale.
  const sets = albumProgress().sets.filter((s) => s.started && s.total >= ALBUM_MIN);
  const stats = collectionStats(st().cards, st().pending);
  check(sets.length > 0 && sets.every((s) => stats.albums.some((x) => x.setId === s.key && x.total === s.total && x.owned === s.owned)), 'albums : les défis comptent les mêmes extensions que la page Albums (taille minimale mise à part)');
}
