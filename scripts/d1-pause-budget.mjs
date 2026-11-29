// Contrôles du lot « pause, budget et boutons désactivés » : un compte en pause ou exclu ne voit jamais un bouton actif qui
// promet une action refusée au clic. Le refus connu d'avance (pause, exclusion) désactive le bouton et écrit sa raison à
// côté, avec les mots du store ; le contrôle au clic reste comme filet.
//   - barre d'achat collante : la raison est dans la barre elle-même, le bouton la désigne (aria-describedby) ;
//   - Évolution, roue du cashback, ticket gratuit d'un giveaway : evolveBlock / wheelBlock / giveawayBlock, bouton désactivé
//     et note de raison, liste des giveaways qui ne propose pas un ticket refusé ;
//   - page Packs : la phrase de budget suit la pause, les cartes à révéler et la limite de dépenses la plus serrée, accorde
//     « 2 packs Joyau », mène à la connexion (et non à l'inscription) quand un compte existe, et suit le solde sans recharger ;
//   - page d'un giveaway à un seul lot : « 1 lot » ; essai gratuit : « 1 sur 1 rend » ; « Afficher les N cartes différentes » :
//     le focus ne tombe pas sur <body>, l'ajout est annoncé (vérifié sur la source : le comportement se voit dans le navigateur).
// Appelé par scripts/smoke.mjs : le défaut est une fonction `(check) => Promise`. À brancher APRÈS scripts/c1-achat-garde-fous.mjs
// et AVANT scripts/smoke-confiance.mjs, qui laisse une exclusion en place : celui-ci remet les garde-fous à zéro en partant et en finissant.

import './shim-storage.mjs';
import fs from 'node:fs';
import { CARDS, packAvailable, stockCards } from '../js/catalog.js';
import { RULES } from '../js/config.js';
import { PACKS } from '../js/data/packs.js';
import { drawableQty, clearStock, resetStock, setStock } from '../js/stock.js';
import * as store from '../js/store.js';

const ROOT = new URL('../', import.meta.url);
const source = (rel) => fs.readFileSync(new URL(rel, ROOT), 'utf8');

/** Texte brut d'un fragment HTML, espaces insécables ramenés à de simples espaces. */
const text = (html) => html.replace(/<[^>]*>/g, ' ').replace(/[\s  ]+/g, ' ').trim();

/** Les vues importent des modules qui s'abonnent à `window` : un faux `window` le temps de l'import, retiré aussitôt. */
async function importViews() {
  const had = 'window' in globalThis;
  if (!had) globalThis.window = { addEventListener() {}, removeEventListener() {}, matchMedia: () => ({ matches: false }) };
  try {
    return {
      pack: (await import('../js/views/pack.js')).default,
      packs: (await import('../js/views/packs.js')).default,
      giveaway: (await import('../js/views/giveaway.js')).default,
      giveaways: (await import('../js/views/giveaways.js')).default,
      evolution: (await import('../js/views/evolution.js')).default,
      rewards: (await import('../js/views/rewards.js')).default,
    };
  } finally {
    if (!had) delete globalThis.window;
  }
}

/** Le bouton désigné par un attribut (data-…), tel que le HTML le rend : { disabled, describedby } ou null s'il est absent. */
function button(html, attr) {
  const tag = new RegExp(`<button[^>]*\\s${attr}(?:[\\s=>][^>]*)?>`).exec(html)?.[0];
  if (!tag) return null;
  return { disabled: /\sdisabled(\s|>)/.test(tag), describedby: /aria-describedby="([^"]+)"/.exec(tag)?.[1] ?? null };
}

/** Texte de l'élément qui porte cet identifiant (la raison que lit un bouton désactivé), ou ''. */
function textOfId(html, id) {
  const start = html.indexOf(`id="${id}"`);
  if (start < 0) return '';
  const open = html.lastIndexOf('<', start);
  const tagName = /^<(\w+)/.exec(html.slice(open))?.[1] || 'p';
  const close = html.indexOf(`</${tagName}>`, start);
  return text(html.slice(open, close < 0 ? undefined : close));
}

export default async function d1PauseBudget(check) {
  console.log('\nPause et budget : boutons désactivés avec leur raison, phrase de budget fidèle, accords, focus');
  const st = () => store.getState();
  const open = PACKS.filter(packAvailable).sort((a, b) => a.price - b.price);
  const cheap = open[0];
  const views = await importViews();
  const clearGuards = () => Object.assign(st().limits, { daily: null, weekly: null, monthly: null, deposit: null, pauseUntil: 0, pending: null, pend: {}, exclusion: null });

  resetStock();
  store.resetDemo();
  clearGuards();

  // ------------------------------------------------------------------ store : blocages lus avant le clic
  check(store.evolveBlock() === null && store.wheelBlock() === null && store.giveawayBlock() === null, 'compte libre : evolveBlock, wheelBlock et giveawayBlock ne refusent rien');
  store.signup('Pauline');
  st().settings.instant = true;
  store.deposit(900_00);
  store.setPause(24);
  const blocks = { evolve: store.evolveBlock(), wheel: store.wheelBlock(), join: store.giveawayBlock() };
  check(blocks.evolve?.code === 'pause' && blocks.wheel?.code === 'pause' && blocks.join?.code === 'pause', 'pause : l\'Évolution, la roue et les participations sont refusées d\'avance');
  st().cashback.pot = RULES.cashback.minimum * 2;
  check(blocks.evolve.message === store.evolve('x', 'y').message && blocks.wheel.message === store.claimCashback('wheel').message && blocks.join.message === store.updateGiveaway('brasier', { joined: true }).message, 'pause : le refus lu avant le clic est mot pour mot celui du store à l\'action (évolution, roue, ticket)');
  check(/en pause/.test(blocks.evolve.message) && /évolutions sont suspendues/.test(blocks.evolve.message) && /roue est suspendue/.test(blocks.wheel.message) && /Tu peux encaisser ta cagnotte telle quelle/.test(blocks.wheel.message) && /participations sont suspendues/.test(blocks.join.message), 'pause : chaque message nomme l\'action suspendue (la roue rappelle que l\'encaissement reste possible)');
  const cashOk = store.claimCashback('cash');
  check(cashOk.ok, 'pause : l\'encaissement de la cagnotte tel quel reste possible (seule la roue est suspendue)');
  clearGuards();
  st().limits.exclusion = { until: Date.now() + 30 * 86_400_000, resume: 0 };
  check(/exclusion/.test(store.evolveBlock()?.message) && /exclusion/.test(store.giveawayBlock()?.message) && !/en pause/.test(store.wheelBlock()?.message), 'exclusion : les mêmes refus d\'avance disent « exclusion », pas « pause »');
  clearGuards();
  check(store.evolveBlock() === null && store.wheelBlock() === null && store.giveawayBlock() === null, 'garde-fous levés : plus aucun refus d\'avance');

  // ------------------------------------------------------------------ barre d'achat collante
  const render = () => views.pack.render({ params: { slug: cheap.slug }, query: {} });
  const free = render();
  const freeBar = /<div class="buybar"[\s\S]*?<\/div>\s*<\/div>/.exec(free)?.[0] || '';
  check(button(free, 'data-buy-bar')?.disabled === false && !/buybar-hold/.test(free) && /Retour moyen/.test(text(freeBar)), 'barre collante, compte libre : bouton actif, ligne « Retour moyen » inchangée');
  store.setPause(24);
  const held = render();
  const heldBar = /<div class="buybar"[\s\S]*?<\/div>\s*<\/div>/.exec(held)?.[0] || '';
  const bar = button(held, 'data-buy-bar');
  check(bar?.disabled === true && bar.describedby === 'buybar-hold' && heldBar.includes('id="buybar-hold"'), 'barre collante, compte en pause : bouton désactivé, désigné par une raison qui est DANS la barre');
  check(/en pause/.test(textOfId(heldBar, 'buybar-hold')) && /achats suspendus/.test(textOfId(heldBar, 'buybar-hold')) && heldBar.includes('href="#/parametres"') && /Probabilités/.test(text(heldBar)), 'barre collante, compte en pause : la raison dit « en pause » et « achats suspendus », renvoie aux réglages, et garde le lien « Probabilités »');
  clearGuards();
  st().limits.exclusion = { until: Date.now() + 30 * 86_400_000, resume: 0 };
  check(/exclusion/.test(textOfId(/<div class="buybar"[\s\S]*?<\/div>\s*<\/div>/.exec(render())?.[0] || '', 'buybar-hold')), 'barre collante, compte exclu : la raison dit « exclusion »');
  clearGuards();

  // ------------------------------------------------------------------ giveaway : ticket gratuit
  const gw = () => views.giveaway.render({ params: { id: 'brasier' } });
  const gwFree = gw();
  check(button(gwFree, 'data-join')?.disabled === false && !/join-hold/.test(gwFree), 'giveaway, compte libre : « Prendre mon ticket » actif, sans note de pause');
  store.setPause(24);
  const gwHeld = gw();
  const join = button(gwHeld, 'data-join');
  check(join?.disabled === true && join.describedby === 'join-hold' && /en pause/.test(textOfId(gwHeld, 'join-hold')) && /participations sont suspendues/.test(textOfId(gwHeld, 'join-hold')), 'giveaway, compte en pause : « Prendre mon ticket » désactivé et désigné par la raison (mots du store)');
  check(/participations sont suspendues/.test(text(views.giveaways.render())) && !/Tu peux prendre ton ticket gratuit/.test(text(views.giveaways.render())), 'liste des giveaways, compte en pause : elle ne propose pas un ticket gratuit refusé, elle dit pourquoi');
  clearGuards();
  check(/Tu peux prendre ton ticket gratuit/.test(text(views.giveaways.render())), 'liste des giveaways, compte libre : « Tu peux prendre ton ticket gratuit »');

  // ------------------------------------------------------------------ Évolution et roue
  store.resetDemo();
  clearGuards();
  store.signup('Evoluteur');
  store.deposit(900_00);
  st().settings.instant = true;
  store.buyPacks(cheap.slug, 3);
  store.markRevealed(st().pending.slice());
  const stake = store.revealedVault()[0];
  const staked = store.heldValue(stake);
  const target = stockCards().find((c) => c.id !== stake.cardId && c.value >= staked * 2 && drawableQty(c.id) > 0);
  check(Boolean(stake) && Boolean(target), 'mise en place de l\'Évolution : une carte révélée au coffre et une cible possible');
  const evo = () => views.evolution.render({ query: { carte: stake.uid, cible: target.id } });
  const evoFree = evo();
  check(button(evoFree, 'data-evolve')?.disabled === false && !/evo-hold/.test(evoFree) && /la carte misée est perdue/.test(text(evoFree)), 'Évolution, compte libre : « Tenter l\'évolution » actif');
  store.setPause(24);
  const evoHeld = evo();
  const evolve = button(evoHeld, 'data-evolve');
  check(evolve?.disabled === true && evolve.describedby === 'evo-hold' && /en pause/.test(textOfId(evoHeld, 'evo-hold')) && /évolutions sont suspendues/.test(textOfId(evoHeld, 'evo-hold')), 'Évolution, compte en pause : bouton désactivé AVANT toute confirmation, désigné par la raison (mots du store)');
  clearGuards();

  st().cashback.pot = RULES.cashback.minimum * 2;
  const rewardsFree = views.rewards.render();
  check(button(rewardsFree, 'data-claim="wheel"')?.disabled === false && button(rewardsFree, 'data-claim="cash"')?.disabled === false && !/wheel-hold/.test(rewardsFree), 'Récompenses, compte libre : « Encaisser » et « Tenter la roue » actifs');
  store.setPause(24);
  const rewardsHeld = views.rewards.render();
  const wheel = button(rewardsHeld, 'data-claim="wheel"');
  check(wheel?.disabled === true && wheel.describedby === 'wheel-hold' && /roue est suspendue/.test(textOfId(rewardsHeld, 'wheel-hold')) && button(rewardsHeld, 'data-claim="cash"')?.disabled === false, 'Récompenses, compte en pause : la roue est désactivée avec sa raison, l\'encaissement tel quel reste actif');
  clearGuards();

  // ------------------------------------------------------------------ page Packs : phrase de budget
  store.resetDemo();
  clearGuards();
  store.signup('Budget');
  st().settings.instant = true;
  const budget = (cents) => {
    st().balance = cents;
    return text(/<div data-budget>([\s\S]*?)<\/div>/.exec(views.packs.render())?.[1] || '');
  };
  const dear = open.filter((p) => p.price <= 1000_00).at(-1);
  const nDear = Math.min(10, Math.floor(1000_00 / dear.price));
  const rich = budget(1000_00);
  check(nDear > 1 && rich.includes(`jusqu'à ${nDear} packs ${dear.short}`) && !new RegExp(`${nDear} Pack ${dear.short}`).test(rich), `phrase de budget : « jusqu'à ${nDear} packs ${dear.short} », jamais « ${nDear} Pack ${dear.short} »`);
  const limitLeft = 20_00;
  st().limits.daily = store.spentToday() + limitLeft;
  const limited = budget(1000_00);
  const fits = (p) => Math.floor(limitLeft / p.price);
  const dearLimited = open.filter((p) => p.price <= limitLeft).at(-1);
  check(limited.includes('limite de dépenses quotidienne') && limited.includes(`jusqu'à ${fits(cheap)} packs ${cheap.short}`) && !limited.includes(`jusqu'à ${Math.min(10, Math.floor(1000_00 / cheap.price))} packs`), `phrase de budget, limite du jour à 20 € : elle tient compte de ce qu'il reste (« ${limited} »)`);
  check(dearLimited && (dearLimited.slug === cheap.slug || limited.includes(dearLimited.short) || limited.includes('un seul')), 'phrase de budget, limite du jour : le pack le plus cher proposé tient dans la limite');
  st().limits.daily = store.spentToday() + cheap.price - 1;
  const tooTight = budget(1000_00);
  check(/ne laisse que/.test(tooTight) && !/tu peux ouvrir jusqu'à/.test(tooTight) && /essai gratuit/i.test(tooTight), `phrase de budget, limite plus basse que le pack le moins cher : « ne laisse que… », pas d'invitation à ouvrir (« ${tooTight} »)`);
  clearGuards();
  store.setPause(24);
  const paused = budget(1000_00);
  check(/en pause/.test(paused) && /achats sont suspendus/.test(paused) && !/tu peux ouvrir jusqu'à/.test(paused), `phrase de budget, compte en pause : achats suspendus, aucun nombre de packs (« ${paused} »)`);
  clearGuards();
  st().limits.exclusion = { until: Date.now() + 30 * 86_400_000, resume: 0 };
  check(/exclusion/.test(budget(1000_00)) && !/tu peux ouvrir jusqu'à/.test(budget(1000_00)), 'phrase de budget, compte exclu : « exclusion », aucun nombre de packs');
  clearGuards();
  st().balance = 1000_00;
  store.buyPacks(cheap.slug, 1);
  const waiting = budget(1000_00);
  check(/1 carte à révéler/.test(waiting) && waiting.includes('reprendre l\'ouverture') && !/tu peux ouvrir jusqu'à/.test(waiting), 'phrase de budget, carte à révéler : on renvoie à l\'ouverture, aucun nombre de packs');
  store.markRevealed(st().pending.slice());
  check(/ne permet pas encore/.test(budget(cheap.price - 1)) && /tu peux ouvrir jusqu'à 1 pack /.test(budget(cheap.price)), 'phrase de budget : solde trop bas, puis juste assez pour un pack (« 1 pack »)');

  // La note suit le solde sans recharger la page : l'abonnement redessine la note seule, et le nettoyage le retire.
  {
    st().balance = cheap.price - 1;
    const box = { innerHTML: '' };
    const root = {
      querySelectorAll: () => [],
      querySelector: (sel) => (sel === '[data-budget]' ? box : sel === '[data-compare]' ? { innerHTML: '' } : null),
      addEventListener() {},
      removeEventListener() {},
    };
    box.innerHTML = text(/<div data-budget>([\s\S]*?)<\/div>/.exec(views.packs.render())?.[1] || '');
    const cleanup = views.packs.mount(root);
    const before = box.innerHTML;
    st().balance = cheap.price * 3;
    store.setSetting('instant', true); // une écriture du store notifie les abonnés
    check(/jusqu'à 3 packs/.test(text(box.innerHTML)) && box.innerHTML !== before, `page Packs ouverte : la note passe de « ne permet pas encore » à « jusqu'à 3 packs » sans recharger (« ${text(box.innerHTML)} »)`);
    cleanup();
    const after = box.innerHTML;
    st().balance = cheap.price * 5;
    store.setSetting('instant', false);
    check(box.innerHTML === after, 'page Packs quittée : la note n\'est plus redessinée (désabonnement dans le nettoyage)');
  }

  // Compte existant, joueur déconnecté : on mène à la connexion, jamais à l'inscription qui échouerait.
  store.logout();
  const loggedOut = /<div data-budget>([\s\S]*?)<\/div>/.exec(views.packs.render())?.[1] || '';
  check(loggedOut.includes('href="#/connexion?mode=connexion"') && !loggedOut.includes('mode=inscription') && /Connecte-toi/.test(text(loggedOut)), 'page Packs, déconnecté avec un compte sur l\'appareil : « Connecte-toi », lien en mode connexion (pas d\'inscription)');
  store.resetDemo();
  clearGuards();
  const visitor = /<div data-budget>([\s\S]*?)<\/div>/.exec(views.packs.render())?.[1] || '';
  check(visitor.includes('href="#/connexion?mode=inscription"') && /Compte démo/.test(text(visitor)), 'page Packs, visiteur sans compte : l\'inscription et les conditions du bonus, comme avant');

  // ------------------------------------------------------------------ accords et focus (vérifiés sur la source)
  {
    const gwSource = source('js/views/giveaway.js');
    check(!/\$\{g\.lots\.length\} lots/.test(gwSource) && (gwSource.match(/plural\(g\.lots\.length, 'lot', 'lots'\)/g) || []).length >= 3, 'giveaway : « lot » s\'accorde (titre, titre sans financement, pied de page) : jamais « 1 lots »');
    clearStock();
    const one = CARDS.find((c) => c.type === 'Fire' && c.value >= 40_00 && c.value <= 220_00);
    setStock(one.id, 1);
    store.signup('Unique');
    const page = text(views.giveaway.render({ params: { id: 'brasier' } }));
    check(/Jusqu(?:'|&#39;)à 1 lot à gagner/.test(page) && !/1 lots/.test(page), 'page d\'un giveaway à un seul lot : « Jusqu\'à 1 lot à gagner »');
    resetStock();
    store.resetDemo();

    const packSource = source('js/views/pack.js');
    check(/stats\.below > 1 \? 'rendent' : 'rend'/.test(packSource), 'essai gratuit : « 1 sur 1 rend moins que le prix du pack », « 2 sur 3 rendent » (accord sur le numérateur)');
    check(/\[data-drops-more\]/.test(packSource) && /first\?\.focus\(\{ preventScroll: true \}\)/.test(packSource) && /announce\(`\$\{plural\(added, 'ligne ajoutée', 'lignes ajoutées'\)\}/.test(packSource), 'page pack, « Afficher les N cartes différentes » : le focus passe à la première ligne ajoutée (sans défiler) et le nombre de lignes est annoncé');
    check(/hasAccount\(\) \? 'connexion' : 'inscription'/.test(packSource) && /mode=connexion&redirect=\$\{back\}/.test(packSource), 'page pack : « Ouvrir » et « Me connecter » de l\'essai mènent à la connexion quand un compte existe sur l\'appareil');
    check(/data-trial-buy\$\{isHeld\(\) \? ' disabled aria-describedby="trial-next"' : ''\}/.test(packSource) && /const blocked = purchaseBlock\(pack\.price\);/.test(packSource), 'essai gratuit : « Ouvrir ce pack » désactivé pour un compte suspendu (raison dans la phrase dessous) ; refus au clic comme filet, sans fermer la fenêtre');
  }

  store.resetDemo();
  clearGuards();
}
