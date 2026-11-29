// Contrôles du lot « achat et garde-fous » : un achat que le compte ne peut pas faire est refusé AVANT toute confirmation,
// avec les mots du store ; une même limite est annoncée partout (la plus serrée, et la plus longue à égalité) ; des cartes
// à révéler ne sont jamais écrasées par un second achat ; Entrée maintenue ne confirme rien ; un choix de limite ne
// s'enregistre pas en traversant les options avec les flèches.
// Appelé par scripts/smoke.mjs : le défaut est une fonction `(check) => Promise`. À brancher AVANT scripts/smoke-confiance.mjs,
// qui laisse une exclusion en place.

import './shim-storage.mjs';
import { packAvailable } from '../js/catalog.js';
import { RULES } from '../js/config.js';
import { PACKS } from '../js/data/packs.js';
import { eur } from '../js/format.js';
import * as store from '../js/store.js';
import { ignoreHeldEnter } from '../js/ui/confirm-tap.js';

/** Les vues importent des modules qui s'abonnent à `window` : un faux `window` le temps de l'import, retiré aussitôt. */
async function importViews() {
  const had = 'window' in globalThis;
  if (!had) globalThis.window = { addEventListener() {}, removeEventListener() {} };
  try {
    return {
      pack: (await import('../js/views/pack.js')).default,
      packs: (await import('../js/views/packs.js')).default,
      wallet: (await import('../js/views/wallet.js')).default,
      settings: await import('../js/views/settings.js'),
      leaderboard: await import('../js/views/leaderboard.js'),
    };
  } finally {
    if (!had) delete globalThis.window;
  }
}

/** Texte brut d'un fragment HTML, espaces insécables ramenés à de simples espaces. */
const text = (html) => html.replace(/<[^>]*>/g, ' ').replace(/[  ]/g, ' ').replace(/\s+/g, ' ').trim();
const plain = (s) => String(s).replace(/[  ]/g, ' ');

export default async function achatGardeFous(check) {
  console.log('\nAchat et garde-fous : refus avant confirmation, limite la plus serrée, cartes à révéler, Entrée maintenue, limites au clavier');
  const st = () => store.getState();
  const open = PACKS.filter(packAvailable).sort((a, b) => a.price - b.price);
  const cheap = open[0];
  const views = await importViews();

  /** Les garde-fous survivent à resetDemo : on les remet à zéro directement dans l'état. */
  const clearGuards = () => Object.assign(st().limits, { daily: null, weekly: null, monthly: null, deposit: null, pauseUntil: 0, pending: null, pend: {}, exclusion: null });

  store.resetDemo();
  clearGuards();
  store.signup('Garde');
  store.deposit(900_00);
  st().settings.instant = true;

  // Aucun obstacle : rien à refuser.
  check(store.purchaseBlock(cheap.price) === null, 'achat possible : purchaseBlock ne refuse rien');

  // Pause : le même refus, avec les mêmes mots, qu'on le demande avant (page pack) ou à l'achat (store).
  store.setPause(24);
  const pause = store.purchaseBlock(cheap.price);
  const pauseBuy = store.buyPacks(cheap.slug, 1);
  check(pause?.code === 'pause' && /en pause/.test(pause.message) && pause.message === pauseBuy.message && pauseBuy.code === 'pause' && st().pending.length === 0, `pause : refus avant l'achat avec les mots du store (« ${pause?.message} »)`);
  clearGuards();
  st().limits.exclusion = { until: Date.now() + 30 * 86_400_000, resume: 0 };
  const excl = store.purchaseBlock(cheap.price);
  check(excl?.code === 'pause' && /exclusion/.test(excl.message) && excl.message === store.buyPacks(cheap.slug, 1).message, 'exclusion : le refus dit « exclusion », pas « pause », avant comme à l\'achat');
  clearGuards();

  // Limite dépassée : le refus cite la limite la plus serrée, avec le montant qu'il reste, comme la barre d'état.
  const mid = open.find((p) => p.price > 50_00 && p.price <= 100_00);
  st().limits.daily = store.spentToday() + 100_00;
  st().limits.weekly = store.activityOver(7).spent + 50_00;
  const tight = store.tightestLimit();
  const limit = store.purchaseBlock(mid.price);
  const limitBuy = store.buyPacks(mid.slug, 1);
  check(tight?.kind === 'weekly' && tight.left === 50_00, 'limites jour 100 € et 7 jours 50 € : la plus serrée est celle de 7 jours');
  check(limit?.code === 'limit' && plain(limit.message).includes('sur 7 jours') && plain(limit.message).includes(plain(eur(50_00))) && limit.message === limitBuy.message && limitBuy.code === 'limit', `limite dépassée : le refus cite la limite la plus serrée (« ${plain(limit?.message)} »), avant et à l'achat`);
  check(store.purchaseBlock(cheap.price) === null, 'limite non dépassée par un pack à petit prix : aucun refus');

  // Égalité : la fenêtre la plus longue l'emporte (une limite du jour à zéro qui coïncide avec celle de 7 jours ne rouvre pas demain).
  st().limits.daily = store.spentToday() + 40_00;
  st().limits.weekly = store.activityOver(7).spent + 40_00;
  st().limits.monthly = null;
  check(store.tightestLimit()?.kind === 'weekly', 'égalité jour / 7 jours : la limite de 7 jours est annoncée');
  st().limits.monthly = store.activityOver(30).spent + 40_00;
  check(store.tightestLimit()?.kind === 'monthly', 'égalité jour / 7 jours / 30 jours : la limite de 30 jours est annoncée');
  const tie = store.purchaseBlock(50_00);
  check(tie?.code === 'limit' && plain(tie.message).includes('sur 30 jours') && !plain(tie.message).includes('quotidienne'), 'égalité : le refus cite la même limite que le bandeau (la plus longue)');
  clearGuards();

  // Cartes à révéler : un achat qui les écraserait est refusé quand la page le demande (deux onglets).
  check(store.buyPacks(cheap.slug, 1).ok && st().pending.length === 1, 'achat : une carte à révéler');
  const before = st().balance;
  const strict = store.buyPacks(cheap.slug, 1, null, { strictPending: true });
  check(strict.code === 'pending' && strict.message === store.pendingMessage(1) && st().balance === before && st().pending.length === 1 && st().lastOrder.qty === 1, 'strictPending : l\'achat est refusé tant qu\'une carte attend sa révélation, rien n\'est débité ni écrasé');
  store.markRevealed(st().pending.slice());
  check(store.buyPacks(cheap.slug, 1, null, { strictPending: true }).ok, 'strictPending : une fois les cartes révélées, l\'achat passe');
  store.markRevealed(st().pending.slice());

  // Vues : mêmes limites partout, libellés exacts, bouton d'achat désactivé quand le compte est suspendu.
  clearGuards();
  const walletNone = text(views.wallet.render());
  check(walletNone.includes('aucune limite fixée'), 'Solde sans aucune limite : « aucune limite fixée »');
  const weekly = store.activityOver(7).spent + 50_00;
  st().limits.weekly = weekly;
  const walletWeekly = text(views.wallet.render());
  check(!walletWeekly.includes('aucune limite') && walletWeekly.includes('limite sur 7 jours : il reste 50,00') && walletWeekly.includes(`Limite sur 7 jours ${plain(eur(weekly))}`), 'Solde avec une limite sur 7 jours seule : elle est annoncée, jamais « aucune limite »');
  const boardWeekly = text(views.leaderboard.spendBoard('monthly'));
  check(!boardWeekly.includes('aucune limite') && boardWeekly.includes('sur 7 jours') && boardWeekly.includes(`sur ta limite de ${plain(eur(weekly))}`), 'Classement de dépense avec une limite sur 7 jours seule : elle est annoncée, jamais « aucune limite »');
  clearGuards();
  check(text(views.leaderboard.spendBoard('monthly')).includes("n'as fixé aucune limite"), 'Classement de dépense sans limite : « aucune limite »');
  st().limits.monthly = store.activityOver(30).spent + 200_00;
  check(!text(views.wallet.render()).includes('aucune limite') && text(views.wallet.render()).includes('limite sur 30 jours'), 'Solde avec une limite sur 30 jours seule : elle est annoncée');
  clearGuards();

  // Phrase de budget de la page Packs : le nombre du pack le plus cher est calculé, jamais « un seul » quand le solde en permet deux.
  const budget = (cents) => {
    st().balance = cents;
    return text(/<p class="note note--info"[\s\S]*?<\/p>/.exec(views.packs.render())?.[0] || '');
  };
  const dear = open.filter((p) => p.price <= 243_00).at(-1);
  const nDear = Math.min(RULES.maxPacksPerOrder, Math.floor(243_00 / dear.price));
  const rich = budget(243_00);
  check(nDear > 1 && rich.includes(`jusqu'à ${nDear} packs ${dear.short}`) && !rich.includes(`${nDear} ${dear.name}`) && !rich.includes('un seul'), `phrase de budget à 243 € : « jusqu'à ${nDear} packs ${dear.short} » (accord au pluriel), pas « un seul »`);
  const between = open.length > 1 ? budget(cheap.price * 2) : '';
  check(!between.includes('un seul') && !between.includes(', ou '), 'phrase de budget quand seul le pack le moins cher est abordable : pas de seconde proposition (« 2 packs Rosée, ou un seul Pack Rosée »)');
  const exact = budget(open[1].price + 1);
  check(exact.includes('un seul'), 'phrase de budget : « un seul » reste dit quand le solde ne permet bien qu\'un exemplaire du pack le plus cher');

  // Page pack : la table dit ce qu'elle compte, et le bouton d'achat suit la suspension.
  const slug = cheap.slug;
  const render = () => views.pack.render({ params: { slug }, query: {} });
  const free = render();
  check(free.includes('>Tirables<') && !free.includes('Au coffre') && /exemplaires tirables/.test(text(free)) && !free.includes('tag--last'), 'page pack : la colonne et le décompte disent « tirables » (pas « Au coffre »), sans étiquette « dernier »');
  check(!free.includes('pack-hold') && !/data-buy[^>]*disabled/.test(free.replace(/data-buy-bar/g, 'data-buy')), 'page pack : bouton d\'achat actif quand rien ne s\'y oppose');
  store.setPause(24);
  const held = render();
  const heldBar = /<div class="buybar"[\s\S]*?<\/div>\s*<\/div>/.exec(held)?.[0] || '';
  check(held.includes('id="pack-hold"') && /type="button" disabled aria-describedby="pack-hold" data-buy>/.test(held) && /type="button" disabled aria-describedby="buybar-hold" data-buy-bar>/.test(held), 'page pack en pause : le bouton d\'achat est décrit par la note de suspension, celui de la barre collante par la raison écrite dans la barre');
  check(/id="buybar-hold"/.test(heldBar) && /en pause/.test(text(heldBar)) && /achats suspendus/.test(text(heldBar)) && heldBar.includes('href="#/parametres"'), 'page pack en pause : la barre collante dit elle-même pourquoi « Ouvrir » est désactivé, avec le lien vers les réglages');
  clearGuards();

  // Entrée maintenue : la répétition d'Entrée sur un bouton est neutralisée, un appui isolé ne l'est jamais.
  const press = (key, repeat, onButton = true) => {
    const e = { key, repeat, target: { closest: (sel) => (onButton && /button/.test(sel) ? {} : null) }, prevented: false, preventDefault() { this.prevented = true; } };
    return { handled: ignoreHeldEnter(e), prevented: e.prevented };
  };
  check(press('Enter', true).prevented && press('Enter', true).handled, 'Entrée maintenue sur un bouton : la répétition est neutralisée');
  check(!press('Enter', false).prevented && !press('Enter', false).handled, 'Entrée : un appui isolé clique normalement');
  check(!press('Enter', true, false).prevented && !press(' ', true).prevented && !press('a', true).prevented, 'Entrée maintenue hors d\'un bouton, ou une autre touche : rien n\'est bloqué');

  // Limites au clavier : choisir ne suffit pas, « Enregistrer » décide, et il dit ce qu'il fera (baisse immédiate, relèvement différé).
  // La page Réglages lit le thème sur <html> : un faux `document` le temps du rendu.
  const hadDocument = 'document' in globalThis;
  if (!hadDocument) globalThis.document = { documentElement: { dataset: {} } };
  let raw = '';
  try {
    raw = views.settings.default.render();
  } finally {
    if (!hadDocument) delete globalThis.document;
  }
  const settings = text(raw);
  check(['daily', 'weekly', 'monthly', 'deposit'].every((k) => new RegExp(`data-apply-limit="${k}"[^>]*disabled`).test(raw)) && settings.includes('Enregistrer'), 'réglages : un bouton « Enregistrer » par limite, inactif tant que le choix ne change rien');
  const draft = views.settings.limitDraftText;
  check(draft(null, null, 20_00).includes('tout de suite') && draft(100_00, null, 20_00).includes('tout de suite') && draft(20_00, null, 100_00).includes(`${RULES.limitRaiseDelayHours} heures`) && draft(20_00, null, null).includes(`${RULES.limitRaiseDelayHours} heures`) && draft(20_00, null, 20_00) === '' && /annule/.test(draft(20_00, { value: 100_00, from: 1 }, 20_00)), 'limite choisie, pas encore enregistrée : baisse immédiate, relèvement ou retrait différé, rien si le choix ne change rien');
  check(store.isLooserLimit(null, 20_00) === false && store.isLooserLimit(20_00, 50_00) === true && store.isLooserLimit(20_00, null) === true && store.isLooserLimit(50_00, 20_00) === false, 'règle de relèvement : poser ou baisser est immédiat, relever ou retirer attend');

  store.resetDemo();
  clearGuards();
}
