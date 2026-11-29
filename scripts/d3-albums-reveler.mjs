// Contrôles du défaut « une carte à révéler qui était le dernier exemplaire du coffre fait varier les albums » :
// tant qu'une carte n'est pas retournée, RIEN de ce que le site affiche ne bouge à cause d'elle (total des cartes
// possibles d'une extension, progression d'un album, albums complétés, succès, bande « albums en cours » de la collection,
// défis, classement). Elle reste comptée comme « existante » (dans le possible de son extension) mais pas comme « possédée »,
// et ne ressort pas comme tuile « Pas au coffre » dans le détail d'un album. Tout change, et seulement, à la révélation.
//   - tous les tirages possibles du stock par défaut dont la carte est le dernier exemplaire : instantané des albums,
//     des défis, des succès, du classement et des pages AVANT l'achat = PENDANT que la carte est à révéler ≠ APRÈS révélation ;
//   - même chose quand la carte achevait un album (les 41 autres cartes de l'extension déjà possédées) : « Un album complet »
//     ne se débloque qu'à la révélation ;
//   - cartes en plusieurs exemplaires, carte déjà possédée en double, plusieurs cartes à révéler à la fois ;
//   - parcours réel (vrais achats, révélations, reventes) sur un coffre à un exemplaire par carte : le total ne bouge jamais ;
//   - états forgés (à révéler fantôme, carte inconnue, carte revendue) : pas d'erreur, pas de dérive.
// Appelé par scripts/smoke.mjs : le défaut est une fonction `(check) => Promise`. Seul : node scripts/d3-albums-reveler.mjs

import { pathToFileURL } from 'node:url';
import './shim-storage.mjs';
import { CARDS, cardById, dropTable, packAvailable } from '../js/catalog.js';
import { albumProgress, reachablePool } from '../js/collection-lib.js';
import { ALBUM_MIN, collectionStats } from '../js/collection-stats.js';
import { ACHIEVEMENTS } from '../js/data/achievements.js';
import { RULES } from '../js/config.js';
import { PACKS } from '../js/data/packs.js';
import { collectionRows } from '../js/ranking.js';
import { adjustStock, drawableQty, qtyOf, resetStock, setStockMany } from '../js/stock.js';
import * as store from '../js/store.js';

/** Espaces, insécables et fines comprises. */
const SPACES = new RegExp(`[\\s${String.fromCharCode(0xa0, 0x202f)}]+`, 'g');
const text = (html) => html.replace(/<[^>]*>/g, ' ').replace(/&#39;/g, "'").replace(/&amp;/g, '&').replace(SPACES, ' ').trim();

/** Les vues et le suivi des succès importent des modules qui s'accrochent à `window` : un faux `window` le temps de l'import. */
async function loadModules() {
  const had = 'window' in globalThis;
  if (!had) globalThis.window = { addEventListener() {}, removeEventListener() {} };
  const hadDoc = 'document' in globalThis;
  if (!hadDoc) globalThis.document = { documentElement: { dataset: {} } };
  try {
    const [albums, collection, achievements] = await Promise.all([import('../js/views/albums.js'), import('../js/views/collection.js'), import('../js/achievements.js')]);
    return { albumsView: albums.default, collectionView: collection.default, achievementContext: achievements.achievementContext, progressOf: achievements.progressOf };
  } finally {
    if (!had) delete globalThis.window;
    if (!hadDoc) delete globalThis.document;
  }
}

/** Rend une page qui lit le thème courant dans le document : un document minimal le temps du rendu. */
const withDocument = (fn) => {
  const had = 'document' in globalThis;
  if (!had) globalThis.document = { documentElement: { dataset: {} } };
  try {
    return fn();
  } finally {
    if (!had) delete globalThis.document;
  }
};

export default async function d3AlbumsReveler(check) {
  console.log('\nAlbums et cartes à révéler : rien ne bouge avant la révélation, même pour le dernier exemplaire du coffre');
  const { albumsView, collectionView, achievementContext, progressOf } = await loadModules();
  const st = () => store.getState();
  const fund = (cents) => {
    for (let left = cents; left > 0; left -= RULES.topupMax) if (!store.deposit(Math.min(left, RULES.topupMax)).ok) break;
  };

  /* ------------------------------------------------------------ instantanés */

  /** Tout ce que le site affiche des albums, des défis, des succès et du classement, sous forme comparable. */
  const snapshot = () => {
    const p = albumProgress();
    const s = collectionStats(st().cards, st().pending);
    const ctx = achievementContext();
    const me = (metric) => collectionRows(metric).find((r) => r.me) ?? null;
    return JSON.stringify({
      total: p.total,
      owned: p.owned,
      sets: p.sets.map((x) => [x.key, x.total, x.owned, x.entries.length, x.started]),
      types: p.types.map((x) => [x.key, x.total, x.owned]),
      stats: { albums: s.albums, completed: s.completed, bestAlbum: s.bestAlbum, species: s.species, types: s.types, cards: s.cards, rares: s.rares },
      defis: ACHIEVEMENTS.map((a) => {
        const r = progressOf(a, ctx);
        return [a.id, r.done, r.have, r.goal];
      }),
      classement: [me('species'), me('rares')],
    });
  };
  const defi = (id) => progressOf(ACHIEVEMENTS.find((a) => a.id === id), achievementContext()).done;

  /** Ce que montrent les pages Albums (liste, détail d'une extension) et la bande « albums en cours » de la collection. */
  const pages = (setId) => {
    const list = withDocument(() => albumsView.render({ params: {} }));
    const detail = withDocument(() => albumsView.render({ params: { set: setId } }));
    const coll = withDocument(() => collectionView.render({ query: {} }));
    const grab = (html, re) => (html.match(re) ?? []).map(text);
    return {
      list: JSON.stringify({
        lead: /\(([^)]*aujourd'hui)\)/.exec(text(list))?.[1] ?? null,
        albums: grab(list, /<a class="album[ "][\s\S]*?<\/a>/g),
        types: grab(list, /<div class="album-type[ "][\s\S]*?<\/div>/g),
        head: grab(list, /<span class="simulated">[^<]*<\/span>/g),
      }),
      progress: JSON.stringify(grab(detail, /<div class="album-progress">[\s\S]*?<\/div>/g)),
      detail,
      strip: JSON.stringify(grab(coll, /<a class="coll-albums__item"[\s\S]*?<\/a>/g)),
    };
  };

  /* ------------------------------------------------------- achat et révélation */

  let n = 0;
  /**
   * Effet d'un achat sur l'état, exemplaire par exemplaire comme dans store.buyPacks : un exemplaire quitte le coffre,
   * la carte rejoint le joueur, elle attend sa révélation. (Le tirage lui-même est aléatoire ; le sort d'un exemplaire précis
   * ne se rejoue pas à volonté : le parcours réel plus bas passe, lui, par store.buyPacks.)
   */
  const forgeBuy = (cardId, pack) => {
    const card = cardById(cardId);
    adjustStock(cardId, -1);
    const owned = { uid: `c_d3_${n++}`, cardId, pack: pack.slug, rarity: 'commune', value: card.value, at: Date.now() + n, status: 'coffre' };
    st().cards.push(owned);
    st().pending = [...st().pending, owned.uid];
    return owned;
  };
  const undo = (owned) => {
    st().cards.splice(st().cards.indexOf(owned), 1);
    st().pending = st().pending.filter((u) => u !== owned.uid);
    adjustStock(owned.cardId, 1);
  };
  /** Cartes déjà possédées (révélées), injectées sans toucher au coffre. */
  const inject = (cards, pack) =>
    cards.map((c, i) => {
      const owned = { uid: `c_d3m_${n++}_${i}`, cardId: c.id, pack: pack.slug, rarity: 'commune', value: c.value, at: Date.now() - 1e6 - i, status: 'coffre' };
      st().cards.push(owned);
      return owned;
    });
  const drop = (rows) => rows.forEach((o) => st().cards.splice(st().cards.indexOf(o), 1));

  resetStock();
  store.resetDemo();
  store.signup('Albums');
  store.setRankPublic(true);
  fund(3_000_00);

  // Tirages possibles du stock par défaut dont la carte est le dernier exemplaire (un seul exemplaire disponible).
  const open = PACKS.filter(packAvailable);
  const last = new Map();
  for (const pack of open) for (const d of dropTable(pack)) if (drawableQty(d.card.id) === 1 && !last.has(d.card.id)) last.set(d.card.id, { card: d.card, pack });
  check(last.size >= 30, `tirages dont la carte est le dernier exemplaire du coffre : ${last.size} cartes à vérifier`);
  const sameSet = (card) => CARDS.filter((c) => c.setId === card.setId && c.id !== card.id && qtyOf(c.id) > 0);

  /* ---- 1. collection vide, puis 2. extension à un exemplaire près */
  for (const [label, withMates] of [['collection vide', false], ['les autres cartes de l’extension déjà possédées', true]]) {
    let drift = 0;
    let moved = 0;
    let unchangedAtReveal = 0;
    let tileShown = 0;
    let tileMissing = 0;
    let hiddenOk = 0;
    let completedAtReveal = 0;
    let completeEarly = 0;
    let withMate = 0;
    let stripBefore = 0;
    let stripWaiting = 0;
    let stripAfter = 0;
    let firstDrift = '';
    for (const { card, pack } of last.values()) {
      const mates = withMates ? inject(sameSet(card), pack) : [];
      const s0 = snapshot();
      const p0 = pages(card.setId);
      const before = defi('album-complet');
      const owned = forgeBuy(card.id, pack);
      const entry = reachablePool().get(card.id);
      const s1 = snapshot();
      const p1 = pages(card.setId);
      if (s1 !== s0 || p1.list !== p0.list || p1.progress !== p0.progress || p1.strip !== p0.strip) {
        drift += 1;
        firstDrift ||= card.id;
      }
      if (entry && entry.copies === 0 && entry.hidden === true) hiddenOk += 1;
      if (p1.detail.includes(`data-info="${card.id}"`)) tileShown += 1;
      if (!p0.detail.includes(`data-info="${card.id}"`)) tileMissing += 1;
      if (defi('album-complet') !== before) completeEarly += 1;
      const total = JSON.parse(s0).sets.find((x) => x[0] === card.setId)?.[1] ?? 0;
      store.markRevealed([owned.uid]);
      const s2 = snapshot();
      if (s2 === s1) unchangedAtReveal += 1;
      if (mates.length) {
        withMate += 1;
        if (p0.strip.includes(`"${card.set} `) || p0.strip.includes(card.set)) stripBefore += 1;
        if (p1.strip.includes(card.set)) stripWaiting += 1;
        if (pages(card.setId).strip.includes(card.set)) stripAfter += 1;
      }
      const album = albumProgress().sets.find((x) => x.key === card.setId);
      if (album?.entries.find((e) => e.card.id === card.id)?.copies === 1) moved += 1;
      if (withMates && total >= ALBUM_MIN && album && album.owned === album.total && defi('album-complet')) completedAtReveal += 1;
      undo(owned);
      drop(mates);
    }
    check(drift === 0, `${label} : albums, défis, succès, classement et pages identiques avant l'achat et pendant que la carte est à révéler (${last.size} tirages${drift ? `, dérive dès ${firstDrift}` : ''})`);
    check(hiddenOk === last.size, `${label} : la carte à révéler reste dans le possible de son extension sans être possédée (drapeau « hidden »)`);
    check(tileShown === 0 && tileMissing === 0, `${label} : pendant l'attente, le détail de l'album n'a pas de tuile « Pas au coffre » pour la carte (elle avait une tuile avant l'achat)`);
    check(moved === last.size && unchangedAtReveal === 0, `${label} : à la révélation la carte est possédée dans son album et les chiffres changent (${moved}/${last.size})`);
    check(completeEarly === 0, `${label} : le succès « Un album complet » ne se débloque jamais avant la révélation`);
    if (withMates) {
      check(withMate >= 50 && stripBefore === withMate && stripWaiting === withMate && stripAfter === 0, `${label} : la bande « albums en cours » de la collection garde l'album jusqu'à la révélation (${stripWaiting}/${withMate}), puis il en sort (complet)`);
      check(completedAtReveal >= 20, `${label} : l'album se complète bien à la révélation (${completedAtReveal} extensions de ${ALBUM_MIN} cartes ou plus)`);
    }
  }

  /* ---- 3. cas voisins : carte en plusieurs exemplaires, déjà possédée, plusieurs cartes à la fois */
  {
    const open0 = open[0];
    const multi = [...CARDS].filter((c) => drawableQty(c.id) >= 2).filter((_, i) => i % 9 === 0);
    let bad = 0;
    let wrongFlag = 0;
    for (const card of multi) {
      const s0 = snapshot();
      const owned = forgeBuy(card.id, open0);
      const e = reachablePool().get(card.id);
      if (snapshot() !== s0) bad += 1;
      if (!e || e.hidden || e.inVault < 1 || e.copies !== 0) wrongFlag += 1;
      undo(owned);
    }
    check(multi.length >= 40 && bad === 0 && wrongFlag === 0, `carte encore en plusieurs exemplaires au coffre : rien ne bouge, l'entrée n'est pas « hidden » (${multi.length} cartes)`);

    const dup = [...last.values()].filter((_, i) => i % 5 === 0);
    let dupBad = 0;
    let dupOwned = 0;
    let dupCards = 0;
    for (const { card, pack } of dup) {
      const mine = inject([card], pack);
      const s0 = snapshot();
      const owned = forgeBuy(card.id, pack);
      const e = reachablePool().get(card.id);
      if (snapshot() !== s0 || e.hidden || e.copies !== 1) dupBad += 1;
      const before = JSON.parse(s0);
      store.markRevealed([owned.uid]);
      const after = JSON.parse(snapshot());
      if (after.owned === before.owned) dupOwned += 1;
      if (after.stats.cards === before.stats.cards + 1) dupCards += 1;
      undo(owned);
      drop(mine);
    }
    check(dupBad === 0 && dupOwned === dup.length && dupCards === dup.length, `deuxième exemplaire d'une carte déjà possédée : rien ne bouge avant la révélation, puis une carte de plus mais pas un album de plus (${dup.length} cas)`);

    // Plusieurs cartes à révéler à la fois : chaque révélation ajoute une carte possédée, aucune n'agit avant.
    const sets = new Set();
    const three = [...last.values()].filter((x) => !sets.has(x.card.setId) && sets.add(x.card.setId)).slice(0, 3);
    const s0 = snapshot();
    const bought = three.map(({ card, pack }) => forgeBuy(card.id, pack));
    const sAll = snapshot();
    check(sAll === s0 && st().pending.length === 3, 'trois cartes à révéler, dont des derniers exemplaires : rien ne bouge');
    const base = JSON.parse(s0).owned;
    const steps = [];
    for (const o of bought) {
      store.markRevealed([o.uid]);
      steps.push(JSON.parse(snapshot()).owned);
    }
    check(steps.join() === `${base + 1},${base + 2},${base + 3}`, `révélées une à une : ${steps.join(', ')} cartes possédées (départ ${base})`);
    bought.forEach(undo);
  }

  /* ---- 4. note de la page Albums */
  {
    const [{ card, pack }] = [...last.values()];
    const o1 = forgeBuy(card.id, pack);
    const one = text(withDocument(() => albumsView.render({ params: {} })));
    check(/1 carte à révéler ne change rien aux albums avant la révélation/.test(one) && !/n'est pas comptée/.test(one), 'liste des albums : la note dit que la carte à révéler ne change rien aux albums');
    const [, second] = [...last.values()];
    const o2 = forgeBuy(second.card.id, second.pack);
    check(/2 cartes à révéler ne changent rien aux albums avant la révélation/.test(text(withDocument(() => albumsView.render({ params: {} })))), 'liste des albums : la note s’accorde au pluriel');
    undo(o2);
    undo(o1);
  }

  /* ---- 5. parcours réel : vrais achats, révélations, reventes, sur un coffre à un exemplaire par carte */
  {
    store.resetDemo();
    resetStock();
    store.signup('Parcours');
    store.setRankPublic(true);
    fund(3_000_00);
    setStockMany(CARDS.map((c) => ({ id: c.id, qty: 1 })));
    const packs = PACKS.filter(packAvailable).sort((a, b) => a.price - b.price);
    check(packs.length >= 3, `coffre à un exemplaire par carte : ${packs.length} packs encore ouverts`);
    const total0 = albumProgress().total;
    let driftBuy = 0;
    let driftTotal = 0;
    let lastCopies = 0;
    let bought = 0;
    let achievedEarly = 0;
    for (let i = 0; i < 40; i += 1) {
      const pack = packs[i % Math.min(3, packs.length)];
      if (st().balance < pack.price * 2) fund(1_000_00);
      const s0 = snapshot();
      const before = defi('album-complet') || defi('album-quart');
      const r = store.buyPacks(pack.slug, 1 + (i % 2));
      if (!r.ok) continue;
      bought += r.pulls.length;
      for (const pull of r.pulls) if (drawableQty(pull.cardId) === 0) lastCopies += 1;
      if (snapshot() !== s0) driftBuy += 1;
      if ((defi('album-complet') || defi('album-quart')) !== before) achievedEarly += 1;
      if (albumProgress().total !== total0) driftTotal += 1;
      // révélation (une carte sur deux d'abord, puis le reste) ; revente d'une carte révélée de temps en temps
      const half = st().pending.slice(0, 1);
      store.markRevealed(half);
      if (albumProgress().total !== total0) driftTotal += 1;
      store.markRevealed([...st().pending]);
      if (albumProgress().total !== total0) driftTotal += 1;
      if (i % 4 === 3) {
        const sell = st().cards.find((c) => c.status === 'coffre' && !st().pending.includes(c.uid));
        if (sell) store.sellCards([sell.uid]);
        if (albumProgress().total !== total0) driftTotal += 1;
      }
    }
    check(bought >= 40 && lastCopies === bought, `parcours réel : ${bought} cartes tirées, toutes dernier exemplaire du coffre`);
    check(driftBuy === 0, 'parcours réel : à chaque achat, albums, défis, succès et classement restent exactement ceux d’avant');
    check(driftTotal === 0 && achievedEarly === 0, 'parcours réel : le total des cartes possibles ne bouge jamais (achat, révélation, revente) et aucun succès d’album n’arrive avant la révélation');
    const final = JSON.parse(snapshot());
    const distinct = new Set(st().cards.filter((c) => store.OWNED.includes(c.status) && !st().pending.includes(c.uid)).map((c) => c.cardId)).size;
    check(final.owned === distinct && final.total === total0, `parcours réel : « possédées » = cartes différentes réellement possédées (${distinct})`);
  }

  /* ---- 6. états forgés : à révéler fantôme, carte inconnue, carte revendue */
  {
    store.resetDemo();
    resetStock();
    store.signup('Forge');
    store.setRankPublic(true);
    fund(500_00);
    const pack = open[0];
    const [{ card }] = [...last.values()];
    const mine = inject([card, CARDS[10]], pack);
    const clean = snapshot();
    st().cards.push({ uid: 'c_d3_inconnue', cardId: 'zz-inconnue-1', pack: pack.slug, rarity: 'commune', value: 100, at: Date.now(), status: 'coffre' });
    st().cards.push({ uid: 'c_d3_vendue', cardId: CARDS[20].id, pack: pack.slug, rarity: 'commune', value: 100, at: Date.now(), status: 'vendue', soldFor: 50 });
    st().pending = ['c_d3_fantome', 'c_d3_inconnue', 'c_d3_vendue', 'c_d3_fantome'];
    let threw = null;
    let forged = '';
    try {
      forged = snapshot();
      pages(card.setId);
      reachablePool();
    } catch (e) {
      threw = e;
    }
    check(!threw, `états forgés (identifiants fantômes, carte inconnue, carte revendue à révéler) : aucune erreur${threw ? ` (${threw.message})` : ''}`);
    check(forged === clean, 'états forgés : les albums, défis et classement ne changent pas');
    st().cards.splice(st().cards.findIndex((c) => c.uid === 'c_d3_inconnue'), 1);
    st().cards.splice(st().cards.findIndex((c) => c.uid === 'c_d3_vendue'), 1);
    st().pending = [];
    drop(mine);
  }

  // Remise à l'état de départ : aucun reste pour les contrôles qui suivent.
  store.resetDemo();
  resetStock();
}

// Lancé seul : node scripts/d3-albums-reveler.mjs
if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  let failures = 0;
  await d3AlbumsReveler((ok, message) => {
    if (!ok) failures += 1;
    console.log(`${ok ? '  ok ' : 'ÉCHEC'}  ${message}`);
  });
  console.log(failures ? `\n${failures} contrôle(s) en échec` : '\nTout est bon.');
  process.exit(failures ? 1 : 0);
}
