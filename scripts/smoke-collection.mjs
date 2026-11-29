// Contrôles du lot « collection » : cote du jour et rachat, cartes non révélées, doublons, albums,
// bilan, suivi de livraison, liste de souhaits, relevé de compte, état altéré.
// Appelé par scripts/smoke.mjs : run(check) reçoit sa fonction de contrôle.

import { RULES } from '../js/config.js';
import { CARDS, stockCards } from '../js/catalog.js';
import {
  albumProgress, bilan, businessDaysAfter, duplicatesToSelect, filterRows, groupCopies, monthSummary, packsForChance, rowsOf, shipmentTimeline, shipmentWindow, sortRows, transactionsCsv, withBalances,
} from '../js/collection-lib.js';
import { PACKS, rarityByValue } from '../js/data/packs.js';
import { drawableQty, resetStock, setPrice } from '../js/stock.js';
import * as store from '../js/store.js';

export async function run(check) {
  console.log('\nCollection : cote du jour, bilan, livraison, souhaits, relevé');
  resetStock();
  store.resetDemo();
  store.signup('Collec');
  store.deposit(900_00);
  const address = { name: 'A B', line1: '1 rue X', zip: '75001', city: 'Paris' };

  // Rareté : une seule échelle, croissante avec la cote.
  {
    const values = [...new Set(CARDS.map((c) => c.value))].sort((a, b) => a - b);
    const ranks = values.map((v) => ['commune', 'peu_commune', 'rare', 'ultra_rare', 'legendaire', 'mythique'].indexOf(rarityByValue(v)));
    check(ranks.every((r, i) => i === 0 || r >= ranks[i - 1]) && new Set(ranks).size > 3, 'rareté : une seule échelle, croissante avec la cote');
  }

  // Achats : chaque carte porte son identifiant de commande, et les cartes non révélées restent masquées des totaux.
  const first = store.buyPacks('rosee', 4);
  const hiddenCards = store.getState().cards.slice();
  check(first.ok && store.getState().pending.length === 4, 'achat : quatre cartes à révéler');
  check(store.stats().vaultCount === 0 && store.stats().best === null && store.revealedVault().length === 0, 'cartes non révélées : exclues des totaux et de la meilleure carte');
  check(bilan().count === 0 && bilan().spent === 0 && bilan().hidden === 4 && albumProgress().total >= 786, 'bilan : les cartes non révélées ne comptent ni en dépense ni en valeur');
  store.markRevealed(hiddenCards.map((c) => c.uid));
  const second = store.buyPacks('orage', 2);
  store.markRevealed(store.getState().pending.slice());
  const st = store.getState();
  check(second.ok && st.cards.every((c) => /^o/.test(c.order)) && new Set(st.cards.map((c) => c.order)).size === 2, 'commandes : un identifiant par achat, repris par chaque carte');
  check(store.stats().vaultCount === 6 && store.revealedVault().length === 6, 'après révélation, les cartes apparaissent dans les totaux');

  // Cote du jour : la base du rachat est celle de heldValue, et le montant affiché est celui qui est crédité.
  {
    const c = st.cards[0];
    const later = Date.now() + (RULES.buybackLockMinutes + 1) * 60_000;
    const now = store.valueInfo(c);
    check(now.locked && now.buyback === store.buybackOf(c) && now.held === c.value && now.base === 'tirage', 'cote du jour : pendant la garantie, rachat = taux plein × cote du tirage');
    setPrice(c.cardId, Math.round(c.value * 0.5));
    const down = store.valueInfo(c, later);
    check(!down.locked && down.current === Math.round(c.value * 0.5) && down.held === down.current && down.base === 'jour' && down.buyback === store.buybackOf(c, later) && down.buyback === Math.round(down.held * RULES.buybackLaterRate), 'cote du jour : après la garantie, le rachat se calcule sur la plus basse des deux cotes (même montant que la revente)');
    check(Math.abs(down.change + 0.5) < 0.01, `cote du jour : écart depuis le tirage ${Math.round(down.change * 100)} %`);
    setPrice(c.cardId, c.value * 2);
    const up = store.valueInfo(c, later);
    check(up.held === c.value && up.base === 'tirage' && up.change > 0.9, 'cote du jour : une hausse ne relève jamais le rachat');
    setPrice(c.cardId, null);
  }

  // Filtres, tris, doublons.
  {
    const rows = rowsOf(store.revealedVault());
    check(rows.length === 6, 'collection : une ligne par carte révélée');
    const first = rows[0].card;
    const word = first.name.slice(0, 4).toLowerCase();
    check(filterRows(rows, { q: word }).every((r) => `${r.card.name} ${r.card.nameEn} ${r.card.set}`.toLowerCase().includes(word)) && filterRows(rows, { q: 'zzzzqq' }).length === 0, 'recherche : sur le nom et l’extension, sans résultat pour un mot absent');
    check(filterRows(rows, { set: first.setId }).every((r) => r.card.setId === first.setId) && filterRows(rows, { origin: 'rosee' }).length === 4 && filterRows(rows, { origin: 'evolution' }).length === 0, 'filtres : extension et pack d’origine');
    const sorted = sortRows(rows, 'high').map((r) => r.info.held);
    check(sorted.every((v, i) => i === 0 || v <= sorted[i - 1]), 'tri : cote décroissante');
    const copy = { ...store.getState().cards[0], uid: 'dup1' };
    const withDup = rowsOf([...store.revealedVault(), copy]);
    const groups = groupCopies(withDup);
    // Les tirages sont aléatoires : deux des cinq cartes peuvent être identiques, on compte donc les cartes distinctes.
    const distinct = new Set(withDup.map((r) => r.card.id)).size;
    check(groups.length === distinct && groups.some((g) => g.rows.length >= 2), 'doublons : regroupés par carte');
    const extra = duplicatesToSelect(withDup);
    check(extra.length === withDup.length - distinct && withDup.filter((r) => !extra.includes(r.owned.uid)).length === distinct, 'doublons : on en garde un par carte');
  }

  // Albums : le dénominateur est ce qui peut sortir (possédé + au coffre), pas le catalogue entier.
  {
    const albums = albumProgress();
    const independent = new Set(stockCards().filter((c) => drawableQty(c.id) > 0).map((c) => c.id));
    store.getState().cards.filter((c) => store.OWNED.includes(c.status)).forEach((c) => independent.add(c.cardId));
    check(albums.total === independent.size && albums.sets.reduce((s, a) => s + a.total, 0) === independent.size, `albums : ${independent.size} cartes possibles, répartition cohérente par extension et par type`);
    check(albums.types.reduce((s, a) => s + a.total, 0) === independent.size && albums.owned === new Set(store.getState().cards.filter((c) => store.OWNED.includes(c.status)).map((c) => c.cardId)).size, 'albums : cartes possédées comptées une fois (doublons exclus)');
    check(albums.sets.every((a) => a.owned <= a.total && a.entries.length === a.total), 'albums : jamais plus de cartes possédées que de cartes possibles');
    const p = 0.000945;
    const n = packsForChance(p);
    check((1 - p) ** n <= 0.5 && (1 - p) ** (n - 1) > 0.5 && packsForChance(1) === 1, `souhaits : ${n} packs pour 50 % de chances avec 0,0945 % par pack`);
  }

  // Liste de souhaits : bornée et validée.
  {
    check(store.toggleWish('base1-4').wished === true && store.isWished('base1-4') && store.toggleWish('base1-4').wished === false, 'souhaits : ajout et retrait');
    check(store.toggleWish('x"><img onerror=1>').ok === false && store.toggleWish('').ok === false, 'souhaits : identifiant invalide refusé');
    let last = { ok: true };
    for (let i = 0; i < store.WISH_MAX + 5; i++) last = store.toggleWish(`zz-${i}`);
    check(store.wishlist().length === store.WISH_MAX && last.ok === false, `souhaits : plafonnés à ${store.WISH_MAX}`);
    store.wishlist().forEach((w) => store.toggleWish(w.id));
    store.toggleWish('base1-4');
    check(store.wishAlerts().length === 0, 'souhaits : une carte déjà au coffre à l’ajout n’est pas annoncée');
  }

  // Livraison : événements datés, fenêtre estimée en jours ouvrés, état livré propagé aux cartes.
  {
    const mine = store.revealedVault().slice(0, 2);
    const fee = store.shippingFee('fr', 2, mine.reduce((s, c) => s + c.value, 0));
    const res = store.requestShipment({ uids: mine.map((c) => c.uid), zone: 'fr', address });
    const sh = store.getState().shipments[0];
    check(res.ok && res.fee === fee && /^L-\d{4}-\d{4}$/.test(sh.number) && sh.events.length === 2 && sh.events[0].status === 'demande', 'livraison : numéro de demande et événements datés dès la création');
    const win = shipmentWindow(sh);
    const d = (ts) => new Date(ts).getDay();
    check(win && win.from < win.to && d(win.from) !== 0 && d(win.from) !== 6 && d(win.to) !== 0 && d(win.to) !== 6, 'livraison : fenêtre estimée calculée en jours ouvrés');
    const friday = new Date(2026, 11, 4, 10).getTime();
    check(d(businessDaysAfter(friday, 1)) === 1 && new Date(businessDaysAfter(friday, 5)).getDate() === 11, 'jours ouvrés : un vendredi + 1 jour = lundi, + 5 = vendredi suivant');
    store.updateShipment(sh.id, { status: 'expediee', tracking: 'AB123' });
    check(shipmentTimeline(store.getState().shipments[0]).filter((s) => s.done).length === 3 && store.getState().shipments[0].events.at(-1).status === 'expediee', 'livraison : expédiée datée dans la frise');
    store.updateShipment(sh.id, { status: 'livree', tracking: 'AB123' });
    const after = store.getState();
    check(after.cards.filter((c) => c.shipmentId === sh.id).every((c) => c.status === 'livree' && c.deliveredAt > 0) && !after.cards.some((c) => c.status === 'livraison'), 'livraison : « livrée » propagée aux cartes, plus aucune en « En livraison »');
    store.updateShipment(sh.id, { status: 'expediee', tracking: 'AB123' });
    check(store.getState().cards.filter((c) => c.shipmentId === sh.id).every((c) => c.status === 'livraison'), 'livraison : une correction de l’admin ramène les cartes en livraison');
    store.updateShipment(sh.id, { status: 'livree', tracking: 'AB123' });
    check(store.houseLedger().shipped === 0, 'livraison : une carte livrée n’est plus « due » au joueur');
  }

  // Bilan : mêmes totaux que les compteurs durables, et l'issue de chaque carte suivie.
  {
    const vault = store.revealedVault();
    const sold = vault.slice(0, 2);
    const total = store.sellCards(sold.map((c) => c.uid)).total;
    const b = bilan();
    const live = store.revealedVault().reduce((s, c) => s + store.buybackOf(c), 0);
    check(b.spent === store.getState().totals.bought && b.sold === total && b.sold === store.getState().totals.sold && Math.abs(b.vault - live) <= 1 && b.gap === b.sold + b.vault - b.spent, 'bilan : dépensé, reçu et rachat retombent sur les compteurs durables');
    check(b.packs.reduce((s, x) => s + x.spent, 0) === b.spent && b.orders.reduce((s, x) => s + x.spent, 0) === b.spent && b.orders.length === 2 && b.shipped > 0, 'bilan : les détails par pack et par commande retombent sur le total');
    check(b.packs.every((x) => PACKS.some((p) => p.slug === x.pack.slug)), 'bilan : chaque ligne par pack correspond à un pack');
  }

  // Évolution : chaîne suivie dans le bilan, bilan durable des tentatives.
  {
    const c = store.revealedVault()[0];
    const target = stockCards().find((x) => x.value >= c.value * 2 && x.value <= c.value * 6 && drawableQty(x.id) > 0);
    const evo = store.evolve(c.uid, target.id);
    const totals = store.evolutionTotals();
    check(evo.ok && totals.n === 1 && totals.valued === 1 && totals.staked === store.heldValue(c), 'évolution : tentative chiffrée dans le bilan durable');
    check(Math.abs(totals.theo - evo.chance * target.value) < 1e-6 && totals.wins === (evo.win ? 1 : 0) && totals.gained === (evo.win ? target.value : 0), 'évolution : retour théorique = chance × cote visée');
    const b = bilan();
    check(b.spent === store.getState().totals.bought && b.gap === b.sold + b.vault - b.spent, 'bilan : une carte évoluée ou perdue ne casse pas la somme');
    const owned = store.ownedByUid(c.uid);
    check(owned.toId === target.id && (!evo.win || store.getState().cards.some((x) => x.from === c.uid)), 'évolution : la carte misée garde la carte visée, la carte obtenue sa filiation');
  }

  // Relevé : solde après opération, résumé du mois, CSV.
  {
    const s = store.getState();
    const rows = withBalances(s.tx, s.balance);
    check(rows[0].after === s.balance && rows.at(-1).after - rows.at(-1).amount === 0 && s.tx.length < store.TX_LIMIT, 'relevé : le solde après la ligne la plus récente est le solde actuel, et le journal part de zéro');
    const m = monthSummary(s.tx, store.monthKey());
    check(m.spent === s.tx.filter((t) => t.type === 'achat' || t.type === 'livraison').reduce((a, t) => a - t.amount, 0) && m.net === m.received - m.spent, 'relevé : résumé du mois (dépensé, reçu, net)');
    const tricky = [{ at: Date.now(), type: 'achat', amount: -800, label: '=SOMME(A1)"; test', after: 100 }];
    const csv = transactionsCsv(tricky, { achat: 'Achat de packs' });
    check(csv.startsWith('﻿Date;Heure;Opération') && csv.includes("\"'=SOMME(A1)\"\"; test\"") && csv.includes('-8,00;1,00'), 'CSV : séparateur « ; », virgule décimale, cellules neutralisées contre les formules');
  }

  // État altéré : un ancien état ou un état corrompu se relit sans erreur, et les champs additifs sont nettoyés.
  {
    const raw = JSON.parse(localStorage.getItem('coffreo.demo.v1'));
    raw.wishlist = [{ id: 'base1-4', at: 5, notified: 'oui' }, { id: 'base1-4' }, { id: '"><x' }, null, 'x'];
    raw.evo = { n: -4, wins: 'a', staked: NaN, gained: 5, theo: 1, valued: 2 };
    raw.shipments.forEach((sh) => {
      sh.number = 'pas-un-numero';
      sh.events = [{ status: 'inconnu', at: 1 }, { status: 'livree', at: 'x' }, { status: 'expediee', at: 7 }, 3];
    });
    raw.cards.forEach((c) => {
      c.order = '"><img>';
      c.toId = '<script>';
    });
    raw.tx.forEach((t) => {
      t.ref = '"><b>';
    });
    localStorage.setItem('coffreo.demo.v1', JSON.stringify(raw));
    const copy = await import('../js/store.js?altere');
    const fixed = copy.getState();
    check(fixed.wishlist.length === 1 && fixed.wishlist[0].notified === false && fixed.evo.n === 0 && fixed.evo.wins === 0 && fixed.evo.staked === 0 && fixed.evo.gained === 5, 'état altéré : souhaits et bilan des Évolutions nettoyés');
    check(fixed.shipments.every((sh) => sh.number === undefined && sh.events.length === 1 && sh.events[0].status === 'expediee') && fixed.cards.every((c) => c.order === undefined && c.toId === undefined) && fixed.tx.every((t) => t.ref === undefined), 'état altéré : numéros, événements, commandes et références invalides retirés');
    delete raw.wishlist;
    delete raw.evo;
    raw.shipments.forEach((sh) => delete sh.events);
    localStorage.setItem('coffreo.demo.v1', JSON.stringify(raw));
    const old = (await import('../js/store.js?ancien')).getState();
    check(Array.isArray(old.wishlist) && old.wishlist.length === 0 && old.evo.n >= 0 && old.shipments.every((sh) => Array.isArray(sh.events)), 'ancien état (sans souhaits ni suivi) : valeurs par défaut');
    check(old.rolls.filter((r) => r.game === 'evolution').length === old.evo.n, 'ancien état : le bilan des Évolutions est reconstruit depuis le journal des tirages');
  }

  store.resetDemo();
  resetStock();
}
