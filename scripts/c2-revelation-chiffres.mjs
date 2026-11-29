// Contrôles du lot « révélation et chiffres » : une carte à révéler ne se montre nulle part, et un chiffre dit ce qu'il mesure.
//   - reçu d'un tirage et vérificateur de la page Équité : pas de carte, de rareté, de cote ni de plage avant la révélation ;
//   - albums : la carte à révéler n'est ni possédée ni placée (elle reste dans le possible de son extension : voir d3-albums-reveler.mjs) ;
//   - profil : « Dépensé en packs » sur la même base que le bilan, message exact quand tout est revendu ;
//   - classement « Cartes rares » : la rareté se lit sur la cote, comme dans la collection ;
//   - « Retour attendu » du bilan : le même chiffre que la page du pack.
// Appelé par scripts/smoke.mjs : le défaut est une fonction `(check) => Promise`. Seul : node scripts/c2-revelation-chiffres.mjs

import { pathToFileURL } from 'node:url';
import './shim-storage.mjs';
import { bilan } from '../js/bilan-calc.js';
import { RULES } from '../js/config.js';
import { CARDS, cardById, cardRef, packAvailable, packReturn, packTable } from '../js/catalog.js';
import { RARE_FROM, collectionStats } from '../js/collection-stats.js';
import { albumProgress, bilan as collectionBilan, rarityOf, reachablePool } from '../js/collection-lib.js';
import { PACKS, RARITIES, rarityByValue } from '../js/data/packs.js';
import { esc, eur, pctFine } from '../js/format.js';
import { METRICS } from '../js/ranking.js';
import { resetStock } from '../js/stock.js';
import * as store from '../js/store.js';
import { isRollHidden, outcomeText, receiptText } from '../js/ui/roll-view.js';

/** Espaces, insécables et fines comprises. */
const SPACES = new RegExp(`[\\s${String.fromCharCode(0xa0, 0x202f)}]+`, 'g');
/** Texte d'un fragment HTML : balises retirées, espaces (insécables compris) ramenés à une espace. */
const text = (html) => html.replace(/<[^>]*>/g, ' ').replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(SPACES, ' ').trim();
/** Rendu d'une page qui lit le thème courant dans le document : un document minimal le temps du rendu. */
const withDocument = (fn) => {
  const had = 'document' in globalThis;
  if (!had) globalThis.document = { documentElement: { dataset: {} } };
  try {
    return fn();
  } finally {
    if (!had) delete globalThis.document;
  }
};
const plain = (s) => String(s).replace(SPACES, ' ');

/**
 * Les vues importent la couche d'historique du navigateur, qui s'accroche à `window` dès son chargement : un `window`
 * minimal le temps de l'import, retiré aussitôt pour ne rien changer aux contrôles qui suivent.
 */
async function loadViews() {
  const had = 'window' in globalThis;
  if (!had) globalThis.window = { addEventListener() {}, removeEventListener() {} };
  try {
    const [albums, fairness, profile, settings, tirage] = await Promise.all(['albums', 'fairness', 'profile', 'settings', 'tirage'].map((name) => import(`../js/views/${name}.js`)));
    return { albumsView: albums.default, fairnessView: fairness.default, describeRecorded: fairness.describeRecorded, profileView: profile.default, settingsView: settings.default, tirageView: tirage.default };
  } finally {
    if (!had) delete globalThis.window;
  }
}

export default async function c2Revelation(check) {
  console.log('\nRévélation et chiffres : reçu, albums, profil, classement, retour attendu');
  const { albumsView, fairnessView, describeRecorded, profileView, settingsView, tirageView } = await loadViews();
  const st = () => store.getState();
  /** Recharge par tranches : une recharge est plafonnée (RULES.topupMax). */
  const fund = (cents) => {
    for (let left = cents; left > 0; left -= RULES.topupMax) if (!store.deposit(Math.min(left, RULES.topupMax)).ok) break;
  };
  const open =PACKS.filter(packAvailable).sort((a, b) => a.price - b.price);
  const cheap = open[0];
  // Un pack dont la carte tirée change : on teste sur le reçu de la carte réellement tirée.
  const receipt = (roll) => tirageView.render({ params: { nonce: String(roll.nonce) }, query: { h: roll.hash.slice(0, 12) } });
  const pendingCard = () => {
    const owned = st().cards.find((c) => st().pending.includes(c.uid));
    return { owned, card: cardById(owned.cardId) };
  };

  resetStock();
  store.resetDemo();
  store.signup('Revelation');
  fund(2_000_00);

  // ---- défauts 0 et 13 : le reçu et le vérificateur ne montrent pas la carte d'un tirage non révélé
  {
    check(store.buyPacks(cheap.slug, 1).ok && st().pending.length === 1, 'achat : une carte à révéler');
    const { owned, card } = pendingCard();
    const roll = st().rolls[0];
    const o = roll.outcome;
    check(isRollHidden(roll), 'le tirage est reconnu comme non révélé');
    const html = receipt(roll);
    const t = plain(text(html));
    const range = `${o.from.toLocaleString('fr-FR')} à ${(o.to - 1).toLocaleString('fr-FR')}`;
    check(!t.includes(card.name) && !t.includes(card.set) && !t.includes(cardRef(card)), 'reçu non révélé : ni nom, ni extension, ni référence de la carte');
    check(!/cote au tirage/.test(t) && !html.includes('data-rarity') && !/badge--rarity|rarity-badge/.test(html), 'reçu non révélé : ni cote ni rareté');
    check(!t.includes(plain(range)) && !/Plage de la carte \d/.test(t) && !/% des tickets/.test(t), 'reçu non révélé : ni plage de tickets ni pourcentage');
    check(!html.includes(o.proof.split(',')[0]), 'reçu non révélé : pas de chemin de preuve (ses bornes citent la plage)');
    check(html.includes('receipt__card--hidden') && html.includes('tcg--back') && /À révéler/.test(t), 'reçu non révélé : un dos de carte « À révéler »');
    check(!html.includes(card.img) && !html.includes(card.id), 'reçu non révélé : aucune adresse d’image ni identifiant de la carte');
    check(/data-receipt-json disabled/.test(html), 'reçu non révélé : le téléchargement JSON (qui contient la carte) est inactif');
    check(!receiptText(roll, null).includes(card.name) && outcomeText(roll).includes('Visible à la révélation'), 'texte du reçu et colonne du journal : toujours masqués');

    // Le vérificateur de la page Équité : seule la graine révélée permet de retrouver le tirage.
    const seedHash = roll.hash;
    store.rotateSeeds('');
    const a = st().fair.archive.find((x) => x.serverHash === seedHash);
    check(Boolean(a) && st().pending.length === 1, 'graine révélée, carte toujours à révéler');
    const ticket = roll.ticket;
    const recorded = plain(text(describeRecorded(roll, ticket)));
    check(!recorded.includes(card.name) && !/plage \d/.test(recorded) && /Visible à la révélation/.test(recorded), 'vérificateur : la carte et sa plage ne sont pas nommées avant la révélation');
    check(/Voir le reçu/.test(recorded) && !/hors de cette plage/.test(recorded), 'vérificateur : le lien vers le reçu et l’absence d’écart restent affichés');
    const withSeed = receipt(roll);
    const t2 = plain(text(withSeed));
    check(!/plage enregistrée \d/.test(t2) && /plage s'affichera à la révélation/.test(t2) && !t2.includes(card.name), 'reçu avec graine révélée : le contrôle de la plage ne cite pas la plage');
    check(/Le ticket tombe dans la plage de la carte reçue/.test(t2) && !/Écart constaté/.test(t2), 'reçu avec graine révélée : le contrôle a bien lieu, sans écart');
    // Page Équité : le journal ne nomme toujours pas la carte.
    check(!plain(text(fairnessView.render())).includes(card.name), 'page Équité : aucune carte nommée tant qu’elle est à révéler');

    // Albums (19) : ni possédée ni placée ; elle reste « existante » (comptée dans le possible de son extension, voir d3-albums-reveler).
    const pool = reachablePool();
    const entry = pool.get(card.id);
    check(Boolean(entry) && entry.copies === 0, 'albums : la carte à révéler existe dans le pool (possible de son extension) sans être possédée');
    const albumHtml = albumsView.render({ params: { set: card.setId } });
    check(!albumHtml.includes('is-hidden') && !/À révéler/.test(albumHtml), 'album de l’extension : aucune tuile « À révéler »');
    const placed = albumProgress().sets.some((s) => s.entries.some((e) => e.copies > 0 && e.card.id === card.id));
    check(!placed, 'albums : la carte à révéler n’est possédée dans aucune extension ni aucun type');
    const list = plain(text(withDocument(() => albumsView.render({ params: {} }))));
    check(/1 carte à révéler ne change rien aux albums avant la révélation/.test(list), 'liste des albums : le nombre de cartes à révéler est dit, sans extension');

    // Après la révélation : tout apparaît, au bon endroit.
    store.markRevealed([owned.uid]);
    check(!isRollHidden(roll), 'carte révélée : le tirage n’est plus masqué');
    const after = receipt(roll);
    const t3 = plain(text(after));
    check(t3.includes(card.name) && t3.includes(card.set) && /cote au tirage/.test(t3) && /Plage de la carte \d/.test(t3) && after.includes('data-rarity') && !/data-receipt-json disabled/.test(after), 'après la révélation, le reçu montre la carte, sa cote, sa rareté et sa plage');
    check(plain(text(describeRecorded(roll, ticket))).includes(card.name) && /plage \d/.test(plain(text(describeRecorded(roll, ticket)))), 'après la révélation, le vérificateur nomme la carte et sa plage');
    check(/plage enregistrée \d/.test(plain(text(receipt(roll)))), 'après la révélation, le contrôle cite la plage enregistrée');
    const albumAfter = albumProgress().sets.find((s) => s.key === card.setId);
    check(Boolean(albumAfter?.entries.some((e) => e.card.id === card.id && e.copies > 0)) && albumsView.render({ params: { set: card.setId } }).includes(esc(card.name)), 'après la révélation, la carte est dans son album');
  }

  // ---- défaut 20 : « Dépensé en packs » du profil sur la base du bilan
  {
    store.resetDemo();
    store.signup('Chiffres');
    fund(2_000_00);
    // Le registre de caisse survit à la remise à zéro de la démo : on compte ce qu'il gagne.
    const spentBefore = store.activityOver(7).spent;
    check(store.buyPacks(cheap.slug, 2).ok && st().pending.length === 2, 'achat de 2 packs : 2 cartes à révéler');
    const tile = (html) => plain(text(/Dépensé en packs<\/span>\s*<strong class="stat__value">([^<]*)</.exec(html)?.[1] ?? 'absent'));
    const p1 = profileView.render();
    check(tile(p1) === plain(eur(0)) && collectionBilan().spent === 0, 'profil : tant que rien n’est révélé, la tuile « Dépensé en packs » vaut le bilan (0 €), pas la caisse');
    check(/sans 2 cartes à révéler/.test(plain(text(p1))), 'profil : la tuile dit ce qui n’est pas compté');
    const settings = plain(text(withDocument(() => settingsView.render({ params: {}, query: {} }))));
    check(/un pack compte dès son achat/.test(settings) && /2 cartes sont à révéler : leurs packs sont déjà dans ces chiffres/.test(settings), 'paramètres « Mon activité » : dit que le registre compte le pack dès l’achat et ce qui est à révéler');
    check(store.activityOver(7).spent - spentBefore === 2 * cheap.price, 'paramètres : le registre de caisse reste aligné sur le solde (2 packs dépensés)');
    store.markRevealed([...st().pending]);
    const p2 = profileView.render();
    check(tile(p2) === plain(eur(2 * cheap.price)) && collectionBilan().spent === 2 * cheap.price && !/sans \d+ carte/.test(plain(text(p2))), 'profil révélé : la tuile vaut le bilan de la collection, sans mention');
    // L'écart annoncé se déduit des chiffres de la page.
    const book = collectionBilan();
    check(plain(text(p2)).includes(`${book.gap >= 0 ? '+' : '−'}${plain(eur(Math.abs(book.gap)))}`) && plain(text(p2)).includes(`${plain(eur(book.vault))} au rachat`), 'profil : l’écart s’affiche avec le rachat du coffre qui permet de le recalculer');
  }

  // ---- défaut 23 : « pas encore ouvert de pack » alors que des packs ont été ouverts puis revendus
  {
    store.resetDemo();
    store.signup('Revendeur');
    fund(2_000_00);
    const empty = plain(text(profileView.render()));
    check(/Tu n'as pas encore ouvert de pack/.test(empty), 'profil sans aucun pack : « pas encore ouvert de pack »');
    store.buyPacks(cheap.slug, 1);
    const waiting = plain(text(profileView.render()));
    check(!/pas encore ouvert de pack/.test(waiting) && /Ta meilleure carte s'affichera après la révélation/.test(waiting), 'profil avec une carte à révéler : on attend la révélation, on ne dit pas « pas encore ouvert »');
    const uids = [...st().pending];
    store.markRevealed(uids);
    store.sellCards(uids);
    const sold = plain(text(profileView.render()));
    check(/Packs ouverts 1/.test(sold) && !/pas encore ouvert de pack/.test(sold) && /plus de carte au coffre/.test(sold), 'profil : un pack ouvert puis revendu ne se dit pas « pas encore ouvert »');
    check(store.stats().packsOpened === 1 && store.stats().best === null, 'profil : packsOpened compte la carte revendue, best reste une carte encore possédée');
  }

  // ---- défaut 3 : « Cartes rares » se lit sur la cote
  {
    const id = CARDS[0].id;
    const make = (value, rarity) => ({ uid: `c-${value}-${rarity}`, cardId: id, status: 'coffre', value, rarity });
    const sample = [make(RARE_FROM - 1, 'mythique'), make(RARE_FROM, 'commune'), make(RARE_FROM * 3, 'commune'), make(1149, 'rare')];
    const s = collectionStats(sample, []);
    check(s.rares === 2, `classement : « rare » se lit sur la cote (${s.rares} carte(s) sur 2 attendues), pas sur le palier du pack`);
    check(RARITIES[rarityByValue(RARE_FROM)].rank >= RARITIES.rare.rank && RARITIES[rarityByValue(RARE_FROM - 1)].rank < RARITIES.rare.rank, 'seuil des cartes rares : lu sur rarityByValue');
    check(METRICS.rares.note.includes(plain(eur(RARE_FROM)).replace(/,00/, '')) || METRICS.rares.note.includes('se lit sur la cote'), 'classement : le libellé dit que la rareté se lit sur la cote');
    check(!/pas par cote/.test(METRICS.rares.note), 'classement : plus de « pas par cote »');

    // Sur de vraies cartes tirées dans plusieurs packs : même nombre que dans la collection.
    store.resetDemo();
    store.signup('Rares');
    fund(3_000_00);
    // Des petits et des gros packs : le palier d'où sort une carte et sa cote ne coïncident pas toujours.
    for (const pack of [open[0], open[1], open[2], open[4], open[5]].filter(Boolean)) {
      for (let i = 0; i < 3 && st().balance >= pack.price * 5; i += 1) {
        if (!store.buyPacks(pack.slug, 5).ok) break;
        store.markRevealed([...st().pending]);
      }
    }
    const held = st().cards.filter((c) => store.OWNED.includes(c.status));
    const wanted = held.filter((c) => RARITIES[rarityOf(c)].rank >= RARITIES.rare.rank).length;
    check(held.length >= 15 && collectionStats(st().cards, st().pending).rares === wanted, `classement : ${wanted} carte(s) rare(s) selon la cote parmi ${held.length}, comme le filtre de la collection`);
  }

  // ---- défaut 31 : « Retour attendu » = retour théorique de la page du pack
  {
    store.resetDemo();
    store.signup('Retour');
    fund(10_000_00);
    let compared = 0;
    let same = true;
    let exact = true;
    for (const pack of open) {
      const evBefore = packTable(pack).ev;
      if (!store.buyPacks(pack.slug, 1).ok) continue;
      store.markRevealed([...st().pending]);
      const bought = st().cards.find((c) => c.pack === pack.slug);
      exact &&= Math.abs(bought.ev - evBefore) < 0.001;
      const b = bilan({ ...st(), cards: st().cards.filter((c) => c.pack === pack.slug) }, { buyback: () => 0 });
      compared += 1;
      if (pctFine(b.expectedReturn) !== pctFine(packReturn(pack))) {
        same = false;
        console.log(`  ${pack.slug} : bilan ${pctFine(b.expectedReturn)}, pack ${pctFine(packReturn(pack))}`);
      }
    }
    check(compared >= 4 && exact, `espérance enregistrée avec le tirage : non arrondie au centime (${compared} packs)`);
    check(same, '« Retour attendu » du bilan = « Retour moyen » de la page du pack, pour chaque pack');
    const rosee = PACKS.find((p) => p.slug === 'rosee');
    if (rosee && packAvailable(rosee)) {
      store.buyPacks('rosee', 1);
      store.markRevealed([...st().pending]);
      const onlyRosee = bilan({ ...st(), cards: st().cards.filter((c) => c.pack === 'rosee') }, { buyback: () => 0 });
      check(pctFine(onlyRosee.expectedReturn) === pctFine(packReturn(rosee)), `Rosée : retour attendu ${pctFine(onlyRosee.expectedReturn)}, page du pack ${pctFine(packReturn(rosee))}`);
    }
  }
}

// Lancé seul : node scripts/c2-revelation-chiffres.mjs
if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  let failures = 0;
  await c2Revelation((ok, message) => {
    if (!ok) failures += 1;
    console.log(`${ok ? '  ok ' : 'ÉCHEC'}  ${message}`);
  });
  console.log(failures ? `\n${failures} contrôle(s) en échec` : '\nTout est bon.');
  process.exit(failures ? 1 : 0);
}
