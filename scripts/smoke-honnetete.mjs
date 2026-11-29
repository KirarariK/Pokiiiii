// Contrôles du lot « honnêteté » : un chiffre affiché dit ce qu'il mesure.
//   - giveaways : la somme sous « lots débloqués » est celle des lots, pas la cagnotte ; pas de « gagnants » avant le tirage ;
//   - flux de l'accueil : « gain » et « sous le prix » se mesurent au rachat immédiat, pas à la cote ;
//   - registre des règles : le bandeau ne parle que de ce qui est publié, jamais d'une « dernière visite » ;
//   - bilan des Évolutions : réussites chiffrées bornées, jamais plus que de tentatives ;
//   - livraison : une demande livrée avant le suivi daté n'a pas de date inventée.
// Appelé par scripts/smoke.mjs : le défaut est une fonction `(check) => Promise`.

import { RULES } from '../js/config.js';
import { CARDS, dropTable, refundChance, stockCards } from '../js/catalog.js';
import { CHANGELOG, rulesFingerprint } from '../js/data/changelog.js';
import { giveawayTickets } from '../js/data/community.js';
import { isActive, listGiveaways } from '../js/data/giveaways.js';
import { PACKS } from '../js/data/packs.js';
import { eurShort } from '../js/format.js';
import { giveawayContext } from '../js/giveaway-state.js';
import { drawableQty, resetStock } from '../js/stock.js';
import * as store from '../js/store.js';
import { missedChanges } from '../js/ui/changelog-view.js';
import { feedSplit, refunds } from '../js/views/home.js';
import giveawaysView from '../js/views/giveaways.js';

/** Texte d'un fragment HTML, espaces insécables compris ramenés à de simples espaces (les montants aussi, voir `euros`). */
const text = (html) => html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
const euros = (cents) => text(eurShort(cents));

export default async function smokeHonnetete(check) {
  console.log('\nHonnêteté : lots de giveaway, flux, registre, évolution, livraison');
  resetStock();
  store.resetDemo();

  // Giveaway : « lots débloqués » = somme des cotes des lots débloqués ; la cagnotte est un autre chiffre.
  {
    const now = Date.now();
    const g = listGiveaways(now).find((x) => isActive(x, now) && x.lots.length);
    check(Boolean(g), 'giveaway en cours : un giveaway actif existe');
    const guest = giveawayContext(g, now, { proof: false });
    const sum = (ctx) => g.lots.filter((c) => ctx.pool.need.get(c.id) <= ctx.packsSold).reduce((s, c) => s + c.value, 0);
    check(guest.pool.funded && guest.lotsValue === sum(guest) && guest.lotsValue <= guest.pool.pool, `giveaway : les lots débloqués (${eurShort(guest.lotsValue)}) sont la somme des lots, et la cagnotte (${eurShort(guest.pool.pool)}) les finance`);
    const line = text(/gw-card__value">([\s\S]*?)<\/p>/.exec(giveawaysView.render())?.[1] || '');
    check(line.includes(`${euros(guest.lotsValue)} de lots`) && (guest.lotsValue === guest.pool.pool || !line.includes(euros(guest.pool.pool))), 'liste des giveaways : le montant affiché est celui des lots débloqués, pas la cagnotte');
    check(new RegExp(`${guest.pool.unlocked} lots? débloqués? sur ${g.lots.length}\\b`).test(line) && !/gagnant/i.test(line), 'liste des giveaways : « N lots débloqués sur M », sans « gagnants » avant le tirage');

    // Les packs du joueur comptent comme sur la page du giveaway : tickets simulés + packs achetés.
    store.signup('Honnete');
    store.deposit(500_00);
    const bought = store.buyPacks('brasier', 3);
    const mine = giveawayContext(g, now, { proof: false });
    check(bought.ok && mine.packsSold === giveawayTickets(g, Math.min(now, g.end)) + 3 && mine.lotsValue === sum(mine), 'giveaway : les packs du joueur s’ajoutent aux ventes simulées, la somme des lots suit');
    store.markRevealed(store.getState().pending.slice());
  }

  // Flux de l'accueil : la couleur et la répartition suivent le rachat immédiat, comme refundChance.
  {
    const same = PACKS.every((pack) => Math.abs(dropTable(pack).reduce((s, d) => s + (refunds(d.card.value, pack.price) ? d.p : 0), 0) - refundChance(pack)) < 1e-12);
    check(same, 'flux : « le rachat rend le prix » est la même règle que refundChance, pour chaque pack');
    const pack = PACKS[0];
    const band = (test) => CARDS.find((c) => test(c.value));
    const under = band((v) => v < pack.price);
    const near = band((v) => v >= pack.price && !refunds(v, pack.price));
    const win = band((v) => refunds(v, pack.price) && v < pack.price * 2);
    const big = band((v) => v >= pack.price * 2);
    check(under && near && win && big, 'flux : des cartes existent dans chaque bande (sous le prix, cote au-dessus mais rachat dessous, rachat couvert, ×2)');
    check(!refunds(near.value, pack.price) && near.value >= pack.price && refunds(win.value, pack.price) && Math.round(near.value * RULES.buybackRate) < pack.price, 'flux : une cote au-dessus du prix dont le rachat est dessous n’est pas un gain');
    const html = feedSplit([under, near, win, big].map((card) => ({ pack, value: card.value })));
    check(/>2 rachat sous le prix payé</.test(html) && />1 rachat ≥ prix, cote jusqu'à ×2</.test(html) && />1 cote ×2 et plus</.test(html), 'flux : la légende compte les rachats sous le prix payé (la cote au-dessus du prix mais au rachat perdant y est)');
    check(!/ sous le prix<|sous le prix du pack/.test(html), 'flux : plus de « sous le prix » fondé sur la cote');
  }

  // Registre des règles : ce que le bandeau liste.
  {
    const rules = CHANGELOG.filter((e) => e.kind === 'retour' || e.kind === 'regle');
    const fp = rulesFingerprint();
    check(rules.length >= 2 && missedChanges(null).length === rules.length && missedChanges(null).every((e, i) => e === rules[i]), 'bandeau : sans trace de visite, toutes les entrées de retour et de règle sont listées, la plus récente d’abord');
    check(missedChanges({ fp, id: CHANGELOG[0].id }).length === 0, 'bandeau : même empreinte des règles, rien à signaler');
    check(missedChanges({ fp: null, id: rules[0].id }).length === 0, 'bandeau : ancien format, entrée de règle la plus récente déjà vue : rien à signaler');
    check(missedChanges({ fp: 'a'.repeat(64), id: rules.at(-1).id }).length === rules.length - 1, 'bandeau : une empreinte différente liste les entrées publiées depuis l’entrée vue, pas toutes');
    check(missedChanges({ fp: null, id: 'inconnue' }).length === rules.length, 'bandeau : entrée vue inconnue, on liste tout');
  }

  // États relus : bilan des Évolutions et livraison.
  {
    const addr = { name: 'A B', line1: '1 rue X', zip: '75001', city: 'Paris' };
    const shipped = store.requestShipment({ uids: store.revealedVault().slice(0, 1).map((c) => c.uid), zone: 'fr', address: addr });
    const base = JSON.parse(localStorage.getItem('coffreo.demo.v1'));
    const demanded = base.shipments[0];
    const reload = async (tag, edit) => {
      const raw = structuredClone(base);
      edit(raw);
      localStorage.setItem('coffreo.demo.v1', JSON.stringify(raw));
      return (await import(`../js/store.js?honnetete-${tag}`)).getState();
    };

    const old = await reload('evo-ancien', (raw) => {
      raw.evo = { n: 3, wins: 2, valued: 1, staked: 894, gained: 0, theo: 791.94 };
    });
    check(old.evo.n === 3 && old.evo.wins === 2 && old.evo.valued === 1 && old.evo.valuedWins === 0, 'évolution : un bilan sans compteur de réussites chiffrées le reconstruit, sans les attribuer aux anciennes tentatives');
    const all = await reload('evo-tout', (raw) => {
      raw.evo = { n: 4, wins: 2, valued: 4, staked: 4000, gained: 2000, theo: 2200 };
    });
    check(all.evo.valuedWins === 2, 'évolution : si tout est chiffré, toutes les réussites le sont');
    const kept = await reload('evo-garde', (raw) => {
      raw.evo = { n: 5, wins: 3, valued: 2, valuedWins: 1, staked: 2000, gained: 900, theo: 1500 };
    });
    check(kept.evo.valuedWins === 1 && kept.evo.valued === 2, 'évolution : le compteur enregistré est conservé');
    const bad = await reload('evo-abime', (raw) => {
      raw.evo = { n: 2, wins: 9, valued: 7, valuedWins: 'x', staked: 1, gained: 1, theo: 1 };
    });
    const worse = await reload('evo-abime2', (raw) => {
      raw.evo = { n: 5, wins: 3, valued: 2, valuedWins: 99, staked: 1, gained: 1, theo: 1 };
    });
    check(bad.evo.wins <= bad.evo.n && bad.evo.valued <= bad.evo.n && bad.evo.valuedWins <= Math.min(bad.evo.wins, bad.evo.valued) && worse.evo.valuedWins === 2, 'évolution : réussites, tentatives chiffrées et réussites chiffrées restent bornées après altération');

    // Une demande livrée sans événement (état d'avant le suivi daté) rend ses cartes sans date de livraison.
    const noEvents = await reload('livraison-ancienne', (raw) => {
      raw.shipments[0].status = 'livree';
      delete raw.shipments[0].events;
      raw.cards.forEach((c) => {
        if (c.shipmentId === demanded.id) {
          c.status = 'livraison';
          delete c.deliveredAt;
        }
      });
    });
    const rendered = noEvents.cards.filter((c) => c.shipmentId === demanded.id);
    check(shipped.ok && rendered.length === 1 && rendered.every((c) => c.status === 'livree' && c.deliveredAt === undefined), 'livraison : une demande livrée sans événement rend la carte « livrée » sans date inventée');
    const dated = await reload('livraison-datee', (raw) => {
      raw.shipments[0].status = 'livree';
      raw.shipments[0].events = [{ status: 'demande', at: demanded.at }, { status: 'livree', at: demanded.at + 5 * 86_400_000 }];
      raw.cards.forEach((c) => {
        if (c.shipmentId === demanded.id) {
          c.status = 'livraison';
          delete c.deliveredAt;
        }
      });
    });
    check(dated.cards.filter((c) => c.shipmentId === demanded.id).every((c) => c.status === 'livree' && c.deliveredAt === demanded.at + 5 * 86_400_000), 'livraison : avec un événement « livrée », la date de la carte est celle de l’événement');
  }

  // Évolution jouée pour de bon : le compteur de réussites chiffrées suit les réussites.
  {
    store.resetDemo();
    store.signup('Honnete2');
    store.deposit(300_00);
    store.buyPacks('rosee', 4);
    store.markRevealed(store.getState().pending.slice());
    const c = store.revealedVault()[0];
    const target = stockCards().find((x) => x.value >= c.value * 2 && x.value <= c.value * 6 && drawableQty(x.id) > 0);
    const evo = target ? store.evolve(c.uid, target.id) : { ok: false };
    const t = store.evolutionTotals();
    check(evo.ok && t.n === 1 && t.valued === 1 && t.valuedWins === (evo.win ? 1 : 0) && t.valuedWins === t.wins, 'évolution : une tentative chiffrée compte une réussite chiffrée si, et seulement si, elle réussit');
  }

  store.resetDemo();
  resetStock();
}
