// Contrôles du lot « fidélité » : giveaways vérifiables, carnet de défis, bilan, état du carnet.
// Appelé par scripts/smoke.mjs (même processus, mêmes modules) ; peut aussi se lancer seul :
//   node scripts/smoke-retention.mjs

import './shim-storage.mjs';
import { ACHIEVEMENTS, KINDS, isoWeek, titlesOf, weeklyIdeas } from '../js/data/achievements.js';
import { communityCollectors, communityRanking, simulatedEntries } from '../js/data/community.js';
import { HISTORY_MONTHS, drawnLots, giveawayById, giveawayPhase, giveawayPool, listGiveaways, parseGiveawayId } from '../js/data/giveaways.js';
import { BADGES, cashbackPerEuro, spendForXp, xpPerEuro } from '../js/data/badges.js';
import { PACKS } from '../js/data/packs.js';
import { buildProof, chances, compareCodes, inclusionPath, merkleRoot, pickWinners, seedCommitment, drawSeed, ticketRanges, verifyInclusion, verifyProof } from '../js/giveaway-draw.js';
import { cleanGiveaways, cleanRetention, freshRetention } from '../js/retention.js';
import { bilan, drawsCsv, movementsCsv, twoSidedTail } from '../js/bilan-calc.js';
import { CARDS, cardById, packAvailable, packEdge } from '../js/catalog.js';
import { RULES } from '../js/config.js';
import { sha256Hex } from '../js/fair.js';
import { resetStock } from '../js/stock.js';
import { collectionRows, spendRows } from '../js/ranking.js';
import { collectionStats, speciesOf } from '../js/collection-stats.js';
import * as store from '../js/store.js';

export function runRetentionChecks(check) {
  console.log('\nGiveaways : voie gratuite, chance, tirage vérifiable');
  const all = listGiveaways();
  const current = all.find((g) => !g.past);
  check(all.length === 1 + HISTORY_MONTHS && all.filter((g) => g.past).length === HISTORY_MONTHS, `${all.length} giveaways : le mois et ${HISTORY_MONTHS} mois clos`);
  check(all.every((g) => parseGiveawayId(g.id)?.series === g.series), 'identifiants mensuels (série-AAAA-MM)');
  check(giveawayById(current.series)?.id === current.id && giveawayById(current.id)?.id === current.id && giveawayById('brasier-1999-01') === null, 'giveaway retrouvé par série ou par identifiant, un mois inconnu ne donne rien');
  check(all.every((g) => g.drawAt > g.end && new Date(g.drawAt).getDate() === 4 && new Date(g.drawAt).getHours() === 18 && new Date(g.drawAt).getMinutes() === 30), 'tirage le 4 du mois suivant à 18 h 30');
  const past = all.find((g) => g.past);
  check(giveawayPhase(current, current.start + 1000) === 'active' && giveawayPhase(past, past.drawAt - 1) === 'closed' && giveawayPhase(past, past.drawAt) === 'drawn', 'phases : en cours, clos (aucun résultat avant la date), tiré');
  check(new Set(all.flatMap((g) => g.lots.map((c) => c.id))).size > current.lots.length, 'chaque mois archivé a ses propres lots');

  // Participants simulés : jamais plus de participants que de tickets.
  const sim = simulatedEntries(past, past.end);
  const sumTickets = sim.entries.reduce((s, e) => s + e.tickets, 0);
  check(sim.entries.length === sim.participants && sumTickets === sim.participants + sim.packs && sim.participants <= sumTickets, `participants (${sim.participants}) ≤ tickets (${sumTickets}) : un ticket gratuit chacun, plus ${sim.packs} packs`);
  check(new Set(sim.entries.map((e) => e.pseudo)).size === sim.entries.length && sim.entries.every((e) => e.pseudo.includes('#')), 'pseudos simulés uniques, impossibles à confondre avec un vrai pseudo');
  check(JSON.stringify(simulatedEntries(past, past.end).entries) === JSON.stringify(sim.entries), 'la liste simulée est toujours la même');

  // Tirage : mêmes données, même résultat ; la moindre modification est détectée.
  const entries = sim.entries.map((e) => [e.pseudo, e.tickets]);
  entries.push(['Joueur', 2]);
  entries.sort((a, b) => compareCodes(a[0], b[0]));
  const lots = drawnLots(past, sim.packs).map((c) => ({ id: c.id, value: c.value }));
  const proof = buildProof({ id: past.id, entries, lots });
  const again = buildProof({ id: past.id, entries, lots });
  check(JSON.stringify(proof) === JSON.stringify(again), 'même graine, même liste, mêmes gagnants');
  const winners = proof.winners.map((w) => w.pseudo);
  check(new Set(winners).size === winners.length && winners.length === lots.length, `${winners.length} lots, ${winners.length} gagnants différents`);
  check(verifyProof(proof, { commit: seedCommitment(drawSeed(past.id)), unlocked: new Set(lots.map((l) => l.id)) }).ok, 'le tirage se vérifie à partir de sa seule preuve');
  const tampered = JSON.parse(JSON.stringify(proof));
  tampered.entries[3][1] += 1;
  check(!verifyProof(tampered).ok && merkleRoot(ticketRanges(tampered.entries)) !== proof.root, 'un ticket modifié change la racine et fait échouer la vérification');
  const reseed = JSON.parse(JSON.stringify(proof));
  reseed.seed = sha256Hex('autre graine');
  check(!verifyProof(reseed).ok, "une autre graine n'a pas l'empreinte publiée");
  const ranges = ticketRanges(entries);
  check(pickWinners({ id: past.id, seed: proof.seed, root: sha256Hex('autre racine'), ranges, lots: lots.length }).map((w) => w.pseudo).join() !== winners.join(), 'une autre racine désigne d\'autres gagnants');
  const mine = entries.findIndex((e) => e[0] === 'Joueur');
  check(verifyInclusion(ranges[mine], inclusionPath(ranges, mine), proof.root) && !verifyInclusion({ ...ranges[mine], to: ranges[mine].to + 1 }, inclusionPath(ranges, mine), proof.root), "preuve d'inclusion : ton ticket est dans la liste figée, pas un autre");
  check(chances([['A', 1]], 'A', 3).first === 1 && chances([['A', 1], ['B', 1], ['C', 1]], 'A', 3).atLeastOne === 1, 'chance : seul en lice, ou autant de lots que de participants, on gagne');
  // Les chances de tous les participants font 100 % pour le 1er lot.
  const total = entries.reduce((s, e) => s + e[1], 0);
  check(Math.abs(entries.reduce((s, e) => s + chances(entries, e[0], 1).first, 0) - 1) < 1e-9, 'la somme des chances de tous les participants pour le 1er lot vaut 100 %');
  {
    // Chance « au moins un lot » : calcul exact contre simulation.
    const small = [['A', 1], ['B', 1], ['C', 2], ['D', 5], ['E', 1], ['F', 3]];
    const exact = chances(small, 'A', 2).atLeastOne;
    let wins = 0;
    const n = 200_000;
    let seed = 12345;
    const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
    for (let it = 0; it < n; it++) {
      const pool = small.map((e) => [...e]);
      let sum = 13;
      for (let r = 0; r < 2; r++) {
        let x = rnd() * sum;
        let k = 0;
        while (x >= pool[k][1]) { x -= pool[k][1]; k++; }
        if (pool[k][0] === 'A') { wins++; break; }
        sum -= pool[k][1];
        pool.splice(k, 1);
      }
    }
    check(Math.abs(exact - wins / n) < 0.004, `chance d'au moins un lot : ${(exact * 100).toFixed(2)} % calculé, ${((wins / n) * 100).toFixed(2)} % simulé`);
  }
  // Un lot non débloqué n'est jamais tiré.
  const poolStart = giveawayPool(current, 0);
  const tiny = drawnLots(current, 10);
  check(tiny.every((c) => poolStart.funded && giveawayPool(current, 10).need.get(c.id) <= 10) && drawnLots(current, 100_000).length === current.lots.length, 'seuls les lots débloqués par la cagnotte sont tirés');

  console.log('\nGiveaways : participation du joueur');
  resetStock();
  store.resetDemo();
  store.signup('Joueuse');
  const gid = current.id;
  check(store.giveawayEntry(gid).tickets === 0 && store.giveawayEntry(current.series).tickets === 0, 'sans geste, aucun ticket : rien n\'est fait à la place du joueur');
  check(store.updateGiveaway(current.series, { joined: true }).ok && store.giveawayEntry(gid).free === 1 && store.giveawayEntry(gid).tickets === 1, 'ticket gratuit : un geste, aucun achat, une participation valide');
  const event = PACKS.find((p) => p.giveaway && packAvailable(p));
  if (event) {
    store.deposit(100_00);
    store.buyPacks(event.slug, 2);
    const e = store.giveawayEntry(gid);
    check(e.packs === 2 && e.free === 1 && e.tickets === 3, 'un ticket par pack, de même poids que le ticket gratuit (1 + 2 = 3)');
    // Les taux affichés sont les vrais : ce que le compte a réellement gagné en cashback et en XP.
    const paid = 2 * event.price;
    const edge = packEdge(event);
    const per = cashbackPerEuro(BADGES[0], [edge]);
    const real = store.getState();
    check(Math.abs(real.cashback.pot - paid * per.low) / (paid * per.low) < 0.03, `cashback affiché = cashback réel : ${(per.low * 100).toFixed(2)} € pour 100 € dépensés, cagnotte ${(real.cashback.pot / 100).toFixed(2)} € pour ${(paid / 100).toFixed(0)} €`);
    const xp = xpPerEuro([edge]);
    check(Math.abs(real.xp - (paid / 100) * xp.low) / real.xp < 0.03, `XP affichée = XP réelle : ${xp.low.toFixed(1)} par euro, ${real.xp.toFixed(0)} XP pour ${(paid / 100).toFixed(0)} €`);
    const edges = PACKS.filter(packAvailable).map(packEdge);
    const need = spendForXp(BADGES.at(-1).xp, edges);
    check(need.low > 0 && need.low < need.high && Math.abs(need.low * xpPerEuro(edges).high - BADGES.at(-1).xp) < 1e-6, `le dernier badge demande ${Math.round(need.low)} à ${Math.round(need.high)} € de packs : l'XP ne s'obtient qu'en dépensant`);
  }
  const ledger = JSON.parse(localStorage.getItem('coffreo.demo.v1'));
  check(Object.keys(ledger.giveaways).every((k) => parseGiveawayId(k)) && ledger.giveaways[gid].joined === true, 'participations rangées sous leur identifiant mensuel');
  // Anciens états et états abîmés.
  const legacy = cleanGiveaways({ brasier: { joined: true, followed: true, tickets: 4, period: '2026-11' }, vieux: { tickets: 9, period: 'pas-une-date' }, 'x-2026-13': { joined: true }, 'brasier-2026-10': { joined: 'oui', packs: -3 }, n: null, l: 'texte' });
  check(legacy['brasier-2026-11']?.packs === 4 && legacy['brasier-2026-11'].joined && !('vieux' in legacy) && legacy['brasier-2026-10']?.packs === 0 && legacy['brasier-2026-10'].joined === false, "ancien format converti (« brasier » + période), valeurs invalides ramenées à zéro");
  check(Object.keys(cleanGiveaways('x')).length === 0 && Object.keys(cleanGiveaways([1, 2])).length === 0, 'participations illisibles : ignorées sans erreur');

  console.log('\nCarnet de défis');
  check(ACHIEVEMENTS.length >= 15 && new Set(ACHIEVEMENTS.map((a) => a.id)).size === ACHIEVEMENTS.length, `${ACHIEVEMENTS.length} défis, identifiants uniques`);
  check(ACHIEVEMENTS.every((a) => KINDS[a.kind]) && !Object.keys(KINDS).some((k) => ['spend', 'stake', 'evolve'].includes(k)), 'aucun défi de type dépense, mise ou évolution');
  const forbidden = ['credits', 'xp', 'cashback', 'cash', 'amount', 'bonus'];
  check(ACHIEVEMENTS.every((a) => !forbidden.some((k) => k in a) && (a.title === null || /^[A-ZÉ][\p{L}' -]{2,20}$/u.test(a.title))), 'récompense : un titre ou une médaille, jamais des crédits, de l\'XP ni du cashback');
  check(ACHIEVEMENTS.filter((a) => !a.needsCards).length >= ACHIEVEMENTS.length * 0.7, 'au moins 70 % des défis se font sans posséder une seule carte');
  check(ACHIEVEMENTS.every((a) => typeof a.text === 'string' && !/\bachet|\bacheter\b|\bpayer\b|dépense[rz]\b|ouvr(?:e|ir) (?:un|une|des|\d+) packs?\b|\bmiser?\b/i.test(a.text.replace('Aucune carte n’est à miser pour ce défi.', ''))), 'aucun texte de défi ne demande d\'acheter, de dépenser ni de miser');
  check(isoWeek(new Date(2026, 0, 1).getTime()) === '2026-W01' && isoWeek(new Date(2025, 11, 29).getTime()) === '2026-W01' && isoWeek(new Date(2021, 0, 3).getTime()) === '2020-W53' && isoWeek(new Date(2026, 11, 31).getTime()) === '2026-W53', 'semaine ISO : débuts et fins d\'année');
  const mon = new Date(2026, 10, 23, 8).getTime();
  const sun = new Date(2026, 10, 29, 23).getTime();
  const next = new Date(2026, 10, 30, 8).getTime();
  const ids = (t) => weeklyIdeas(t).map((a) => a.id).join();
  check(ids(mon) === ids(sun) && ids(mon) !== ids(next) && weeklyIdeas(mon).length === 3 && weeklyIdeas(mon).every((a) => !a.needsCards), 'trois idées identiques toute la semaine, différentes la suivante, jamais de défi qui demande des cartes');
  // État du carnet : valide, additif, nettoyé.
  const f = freshRetention();
  check(f.rankPublic === false && f.title === null && f.showcase.length === 0 && Object.keys(f.achievements).length === 0, 'valeurs par défaut : classement non public, aucun titre, vitrine vide');
  const dirty = cleanRetention({ achievements: { essai: 5, inconnu: 5, verifier: 'x' }, seen: { trial: 3, 'Mauvaise Clé': 2, 'page:faq': -1, ok: 1e12 }, title: 'verifier', rankPublic: 'oui', showcase: ['a', 'b', '../x', 'a', 3, null] }, [{ uid: 'a' }, { uid: 'b' }]);
  check(Object.keys(dirty.achievements).join() === 'essai' && dirty.seen.trial === 3 && !('Mauvaise Clé' in dirty.seen) && !('page:faq' in dirty.seen) && dirty.seen.ok <= 1_000_000 && dirty.title === null && dirty.rankPublic === false && dirty.showcase.join() === 'a,b', 'état modifié ou abîmé : seules les formes valides survivent');
  check(JSON.stringify(cleanRetention('n’importe quoi')) === JSON.stringify(f) && JSON.stringify(cleanRetention(null)) === JSON.stringify(f), 'bloc absent ou illisible : valeurs par défaut');
  check(store.unlockAchievement('essai') && !store.unlockAchievement('essai') && !store.unlockAchievement('inventé') && store.setTitle('verifier').ok === false && store.setTitle('essai').ok && titlesOf(store.retention().achievements).some((t) => t.title === 'Curieux'), 'succès débloqué une fois, titre réservé aux succès obtenus');
  store.noteSeen('trial');
  check(store.seenCount('trial') === 1 && !store.noteSeen('Pas Valide') && !store.noteSeen('a'.repeat(60)), 'jalons : clé valide seulement');
  check(store.setRankPublic(true).ok && store.retention().rankPublic === true && store.setRankPublic(false).ok && store.retention().rankPublic === false, 'visibilité dans les classements : un choix, faux par défaut');
  check(store.setShowcase(['n-existe-pas']).ok && store.retention().showcase.length === 0, 'vitrine : une carte qu\'on ne possède pas est écartée');

  console.log('\nClassements');
  const spend = communityRanking('monthly');
  const collectors = communityCollectors();
  check(spend[0].points < 5000 && collectors.length === 30 && collectors.every((c) => c.species >= 3 && c.albums >= 0), `classement de dépense simulé à une échelle modeste (premier : ${spend[0].points} points)`);
  check(speciesOf('Cynthia\'s Garchomp ex') === 'Garchomp' && speciesOf('Charizard VMAX') === 'Charizard' && speciesOf('Dark Charizard') === 'Charizard' && speciesOf('Reshiram & Charizard-GX') === 'Reshiram' && speciesOf('Pikachu') === 'Pikachu', 'espèce d\'une carte : suffixes, formes et dresseurs retirés');

  {
    store.setRankPublic(false);
    check(collectionRows('species').every((r) => !r.me) && collectionRows('rares').every((r) => !r.me) && spendRows('monthly').every((r) => !r.me) && spendRows('total').every((r) => !r.me), "le joueur n'apparaît dans aucun classement tant qu'il ne l'a pas choisi");
    store.setRankPublic(true);
    // Les cartes à révéler ne comptent pas encore dans le classement : on les retourne d'abord.
    store.markRevealed([...store.getState().pending]);
    const held = store.getState().cards.filter((c) => c.status === 'coffre').length;
    const me = collectionRows('species').find((r) => r.me);
    check(!held || (me && me.species > 0 && me.rank >= 1 && collectionRows('species')[me.rank - 1].me), 'choisi, il apparaît avec son score de collection à son rang');
    check(spendRows('monthly').some((r) => r.me), 'choisi, il apparaît aussi dans le classement de dépense');
    store.setRankPublic(false);
    // La collection se mesure sans la cote : mêmes espèces, mêmes points, que les cartes valent 5 € ou 1 000 €.
    const sorted = [...CARDS].sort((a, b) => a.value - b.value);
    const cheap = sorted[0];
    const dear = sorted.at(-1);
    const own = (c) => ({ cardId: c.id, status: 'coffre', rarity: 'commune' });
    check(speciesOf(cheap.nameEn) !== speciesOf(dear.nameEn) && collectionStats([own(cheap), own(dear)]).species === 2 && collectionStats([own(cheap), own(cheap), own(cheap)]).species === 1, 'collection : une carte à 5 € et une carte à 1 000 € comptent pareil, les doubles ne comptent pas');
    check(collectionStats([{ cardId: cheap.id, status: 'vendue' }, { cardId: dear.id, status: 'perdue' }]).species === 0, 'collection : une carte revendue ou perdue ne compte plus');
  }

  console.log('\nBilan');
  const now = Date.now();
  const day = 86_400_000;
  const pack = PACKS[0];
  const cards = [
    { cardId: 'a-1', pack: pack.slug, value: 500, ev: 800, at: now - 2 * day, status: 'vendue', soldFor: 450, soldAt: now - 2 * day + 1000 },
    { cardId: 'a-2', pack: pack.slug, value: 1500, ev: 800, at: now - 1 * day, status: 'coffre' },
    { cardId: 'a-3', pack: pack.slug, value: 300, ev: 800, at: now - 40 * day, status: 'coffre' },
    { cardId: 'a-4', pack: 'evolution', value: 3000, at: now - 1 * day, status: 'coffre' },
  ];
  const b = bilan({ cards, tx: [{ type: 'depot', amount: 5000, at: now - 3 * day, label: 'Recharge' }] }, { since: now - 7 * day, until: now, buyback: () => 100 });
  check(b.draws === 2 && b.spent === 2 * pack.price && b.value === 2000 && b.expected === 1600 && b.received === 450 && b.net === 450 - 2 * pack.price, 'bilan : tirages, dépensé, cotes tirée et attendue, reçu et net comptés sur la période');
  check(Math.abs(b.expectedReturn - (1600 * RULES.buybackRate) / (2 * pack.price)) < 1e-12 && Math.abs(b.drawnReturn - (2000 * RULES.buybackRate) / (2 * pack.price)) < 1e-12, 'retour attendu et retour tiré : cote × taux de rachat ÷ dépensé');
  check(b.heldCount === 1 && b.heldValue === 1500 && b.heldBuyback === 100 && b.evolutions === 0 && b.deposits === 5000 && b.activeDays === 3, 'cartes gardées, rachat d\'aujourd\'hui, recharges et jours d\'activité distincts');
  check(b.sigma > 0 && Math.abs(b.z - (2000 - 1600) / b.sigma) < 1e-9 && b.curve.length === 3 && b.curve.at(-1).net === b.net, 'écart-type calculé sur la table du pack, courbe cumulée = net');
  check(Math.abs(twoSidedTail(1.96) - 0.05) < 0.002 && twoSidedTail(0) > 0.999 && twoSidedTail(3) < 0.0035, 'part des joueurs écartés au moins autant : 5 % à 1,96 écart-type');
  const all2 = bilan({ cards, tx: [] }, { since: 0, until: now });
  check(all2.draws === 3 && all2.estimated === 0 && bilan({ cards: [{ cardId: 'x', pack: pack.slug, value: 100, at: now }], tx: [] }, { until: now + 1 }).estimated === 1, 'cote attendue absente : estimée sur la table actuelle, et signalée');
  const csv = drawsCsv([{ cardId: 'a-1', pack: pack.slug, value: 500, ev: 800, at: now, status: 'vendue', soldFor: 450, soldAt: now, roll: { nonce: 3, ticket: 42 } }, { cardId: '=cmd', pack: 'evolution', value: 1, at: now, status: 'coffre' }], (id) => (id === 'a-1' ? { name: 'Nom; "avec" séparateur' } : null));
  const lines = csv.split('\r\n');
  check(lines.length === 3 && lines[1].includes('"Nom; ""avec"" séparateur"') && lines[1].endsWith(';3;42') && lines[2].includes("'=cmd"), 'CSV : guillemets doublés, formule neutralisée, ticket présent pour la vérification');
  check(movementsCsv([{ at: now, type: 'achat', label: '@somme', amount: -4500 }]).split('\r\n')[1].endsWith(";achat;'@somme;-45,00"), 'CSV des mouvements : montants en euros avec virgule, formule neutralisée');
  check(cardById('x') === undefined, 'carte inconnue : aucune erreur');

  store.resetDemo();
  resetStock();
}

if (import.meta.url === `file://${process.argv[1]}`) {
  let failures = 0;
  runRetentionChecks((ok, message) => {
    if (!ok) failures++;
    console.log(`${ok ? '  ok ' : 'ÉCHEC'}  ${message}`);
  });
  console.log(failures ? `\n${failures} contrôle(s) en échec` : '\nTout est bon.');
  process.exit(failures ? 1 : 0);
}
