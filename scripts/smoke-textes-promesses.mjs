// Contrôles du lot « textes et promesses » : ce que le site écrit est vrai là où il l'écrit.
//   - rareté : une seule règle (la cote), la même sur Transparence, sur la page d'un pack et en collection ;
//   - engagement « aucune pression » : il cite tous les délais réels (rachat, relèvement de limite, giveaways) ;
//   - pondération dans un palier : exemplaires tirables (colonne « Tirables » de la page d'un pack) et cote, avec la pente du moment (y compris sans pente) ;
//   - cagnotte d'un giveaway : plafonnée à la valeur des lots, aucun report promis ;
//   - « assurance » : le frais de 1 % s'appelle partout envoi en valeur déclarée ;
//   - FAQ : la formule de l'Évolution se lit comme sur la page Règles, les libellés cités existent à l'endroit indiqué ;
//   - français : « cette carte », « ton tirage », « 1er juillet » (jamais « ces 1 carte » ni « le 1 juillet »), et les accords au singulier
//     du Bilan, de l'export du journal, de « Vérifier maintenant » et du résumé de l'Équité (« 1 tirage devient vérifiable », « sa cote ») ;
//   - Bilan : le panneau « Tes limites » dit qu'une limite compte un pack dès son achat quand une carte est à révéler ;
//   - Bilan : le nombre de cartes sous « Mes données » est celui du fichier exporté ;
//   - giveaway sans lot au coffre : la liste et la page le disent, aucune page d'erreur ;
//   - onglet du bas : un libellé qui n'est pas « Bonus » et qui tient dans l'onglet.
// Appelé par scripts/smoke.mjs : le défaut est une fonction `(check) => Promise`.

import fs from 'node:fs';
import { RULES } from '../js/config.js';
import { CARDS, packAvailable, packTable } from '../js/catalog.js';
import { bilan, drawsCsv } from '../js/bilan-calc.js';
import { cardById } from '../js/catalog.js';
import { faq } from '../js/data/faq.js';
import { giveawayPool, listGiveaways } from '../js/data/giveaways.js';
import { PACKS } from '../js/data/packs.js';
import * as format from '../js/format.js';
import { resetStock, setStock, clearStock } from '../js/stock.js';
import * as store from '../js/store.js';
import { oddsBar } from '../js/ui/blocks.js';
import { clockTime } from '../js/ui/countdown.js';
import { dayTime } from '../js/ui/retention.js';
import bilanView from '../js/views/bilan.js';
import giveawaysView from '../js/views/giveaways.js';
import reglesView from '../js/views/regles.js';
import transparencyView from '../js/views/transparency.js';

const { dateFr, dayMonthFr } = format;
const ROOT = new URL('../', import.meta.url);

/** Texte d'un fragment HTML : balises retirées, espaces (insécables compris) ramenés à un seul. */
const text = (html) => html.replace(/<[^>]*>/g, ' ').replace(/[\s  ]+/g, ' ').trim();

/** Tous les fichiers .js d'un dossier du dépôt, sources seulement. */
function sources(dir) {
  const out = [];
  for (const entry of fs.readdirSync(new URL(`${dir}/`, ROOT), { withFileTypes: true })) {
    const rel = `${dir}/${entry.name}`;
    if (entry.isDirectory()) out.push(...sources(rel));
    else if (entry.name.endsWith('.js') && !entry.name.startsWith('cards') && !entry.name.includes('catalogue')) out.push(rel);
  }
  return out;
}

/** La vue d'un giveaway importe des modules qui s'accrochent à `window` : on lui en prête un le temps de l'import. */
async function loadGiveawayView() {
  const had = 'window' in globalThis;
  if (!had) globalThis.window = { addEventListener() {}, removeEventListener() {} };
  try {
    return (await import('../js/views/giveaway.js')).default;
  } finally {
    if (!had) delete globalThis.window;
  }
}

export default async function smokeTextesPromesses(check) {
  console.log('\nTextes et promesses : rareté, délais, pondération, cagnotte, libellés, accords, giveaway sans lot');
  resetStock();
  store.resetDemo();
  const giveawayView = await loadGiveawayView();

  const transparency = text(transparencyView.render());
  /** Texte d'un engagement de la page Transparence, retrouvé par son titre. */
  const pledge = (title) => text(transparencyView.render().split('<article class="pledge">').find((part) => part.includes(title)) || '');

  // Rareté (défauts 4 et 25) : Transparence dit comme la page d'un pack et la collection.
  {
    check(!/est celle du palier|elle dépend du pack, pas de la rareté imprimée/.test(transparency), 'Transparence : plus de « la rareté affichée est celle du palier » (règle supprimée)');
    check(/se lit sur sa seule cote, avec la même échelle pour tous les packs/.test(transparency) && /paliers d'un pack, eux, sont propres à ce pack/.test(transparency), 'Transparence : la rareté se lit sur la seule cote, les six paliers sont propres au pack');
    const packPage = fs.readFileSync(new URL('js/views/pack.js', ROOT), 'utf8');
    check(/la rareté d'une carte se lit sur sa seule cote, la même pour tous les packs/.test(packPage), 'page d’un pack : même règle de rareté que Transparence');
  }

  // Engagement « aucune pression à l'achat » (défaut 33) : tous les délais réels y sont, sans compte à rebours d'offre.
  {
    const text33 = text(pledge('Aucune pression'));
    check(text33.length > 0 && !/Le seul délai/.test(transparency), 'engagement « aucune pression » : plus de « le seul délai du site est celui du rachat »');
    check(text33.includes(`${RULES.buybackLockMinutes} minutes`) && text33.includes('rachat'), `engagement « aucune pression » : cite le rachat (${RULES.buybackLockMinutes} minutes)`);
    check(text33.includes(`${RULES.limitRaiseDelayHours} heures`) && /relèvement d'une limite/.test(text33), `engagement « aucune pression » : cite le relèvement d'une limite (${RULES.limitRaiseDelayHours} heures)`);
    check(/clôture mensuelle des giveaways/.test(text33) && /date fixe/.test(text33), 'engagement « aucune pression » : cite la clôture mensuelle des giveaways, une date fixe');
    check(/aucun n'est une offre qui change/.test(text33) && /Pas de compte à rebours d'offre/.test(text33), 'engagement « aucune pression » : la clôture n’est pas présentée comme une offre à saisir');
  }

  // Pondération dans un palier (défaut 40) : exemplaires et cote, y compris sans pente.
  {
    check(/proportionnelle au nombre d’exemplaires tirables \(colonne « Tirables » de la table du pack/.test(transparency) && /inversement proportionnelle à sa cote/.test(transparency) && /à exemplaires égaux/.test(transparency), 'Transparence : la probabilité est proportionnelle aux exemplaires tirables (colonne « Tirables ») et inversement proportionnelle à la cote, à exemplaires égaux');
    // Le renvoi pointe une colonne qui existe : la table d'un pack s'appelle « Tirables » (pas « Au coffre »), sur ordinateur comme sur téléphone.
    const packPage = fs.readFileSync(new URL('js/views/pack.js', ROOT), 'utf8');
    const phoneCss = fs.readFileSync(new URL('css/accueil.css', ROOT), 'utf8');
    check(/>Tirables<\/th>/.test(packPage) && !/colonne « Au coffre »/.test(transparency) && !/<th[^>]*>Au coffre<\/th>/.test(packPage), 'Transparence : la colonne citée existe sur la page d’un pack (« Tirables »), plus de renvoi à « Au coffre »');
    check(/exemplaires mis de côté pour un giveaway en cours n’y comptent pas/.test(transparency), 'Transparence : les exemplaires mis de côté pour un giveaway ne comptent pas dans la pondération');
    check(/td:nth-child\(4\)::before \{[^}]*content: 'Tirables'/.test(phoneCss) && !/content: 'Au coffre'/.test(phoneCss), 'vue téléphone de la table d’un pack : la 4e cellule s’appelle « Tirables » comme l’en-tête de bureau');
    const slope = RULES.tierSkew;
    try {
      RULES.tierSkew = 0;
      const flat = text(transparencyView.render());
      check(/proportionnelle au nombre d’exemplaires tirables \(colonne « Tirables »/.test(flat) && !/inversement proportionnelle/.test(flat) && !/toutes les cartes ont la même probabilité/.test(flat), 'Transparence : sans pente, seuls les exemplaires comptent (plus de « toutes les cartes ont la même probabilité »)');
    } finally {
      RULES.tierSkew = slope;
    }
    // La règle écrite est celle du code : à exemplaires égaux, la moins chère sort au moins aussi souvent ; à cotes
    // égales, la probabilité suit les exemplaires ; et, à exemplaires inégaux, la plus chère peut sortir plus (d'où le texte).
    let equalOk = true;
    let inversion = 0;
    for (const pack of PACKS.filter(packAvailable)) {
      const byTier = new Map();
      for (const d of packTable(pack).drops) byTier.set(d.tierIndex, [...(byTier.get(d.tierIndex) || []), d]);
      for (const drops of byTier.values()) {
        for (const a of drops) {
          for (const b of drops) {
            if (a.card.value < b.card.value && a.copies === b.copies && a.p + 1e-9 < b.p) equalOk = false;
            if (a.card.value < b.card.value && a.copies < b.copies && a.p < b.p) inversion++;
          }
        }
      }
    }
    check(equalOk, 'tables : à exemplaires égaux, la carte la moins chère n’est jamais moins probable (la phrase de Transparence est exacte)');
    check(inversion > 0, `tables : à exemplaires inégaux, la carte la plus chère peut être plus probable (${inversion} couples) : la phrase ne peut pas se passer des exemplaires`);
  }

  // Cagnotte d'un giveaway (défaut 35) : plafonnée à la valeur des lots, aucun report.
  {
    const g = listGiveaways().find((x) => !x.past && x.lots.length);
    const huge = giveawayPool(g, 10_000_000);
    check(huge.pool === g.total && huge.unlocked === g.lots.length, 'cagnotte : plafonnée à la valeur des lots, tous débloqués au-delà (le surplus ne va nulle part)');
    const view = fs.readFileSync(new URL('js/views/giveaway.js', ROOT), 'utf8');
    check(!/est reporté sur le giveaway suivant/.test(view) && /n'est pas reporté sur le giveaway suivant/.test(view), 'page d’un giveaway : plus de report promis, le surplus n’est pas reporté');
    const docs = fs.readFileSync(new URL('docs/GERANT.md', ROOT), 'utf8');
    check(!/est reporté sur le giveaway suivant|bien reversés/.test(docs), 'docs/GERANT.md : plus de report ni de « 5 % bien reversés »');
    const promising = [...sources('js'), 'README.md', 'docs/CONCEPTION.md', 'docs/GERANT.md'].filter((rel) => /report(?:é|ée|és|er)(?!\p{L})[^.\n]{0,60}(?:giveaway|mois) suivant/iu.test(fs.readFileSync(new URL(rel, ROOT), 'utf8').replace(/n'est pas reporté sur le giveaway suivant|n'est pas reporté/g, '')));
    check(promising.length === 0, `aucune page ni doc ne promet un report de cagnotte (${promising.join(', ') || 'rien trouvé'})`);
  }

  // « Assurance » (défaut 38) : un seul libellé, avec la phrase sur la perte et la casse.
  {
    const regles = text(reglesView.render());
    const livraison = regles.slice(regles.indexOf('6. Livraison'), regles.indexOf('7. Limites'));
    check(livraison.length > 40 && !/assurance de/.test(livraison), 'Règles : le frais de 1 % n’est plus une « assurance »');
    check(/au titre de l'envoi en valeur déclarée/.test(livraison) && /la perte et la casse restent à la charge du vendeur/.test(livraison) && /pas une assurance vendue au joueur/.test(livraison), 'Règles : envoi en valeur déclarée, perte et casse à la charge du vendeur');
    // Le même frais ne s'appelle « assurance » nulle part (l'assurance d'une carte qui dort au coffre, coût du vendeur, est un autre sujet).
    const offenders = ['js/views', 'js/ui'].flatMap(sources).filter((rel) => /assurance de \$\{|d'assurance sur la cote expédiée/.test(fs.readFileSync(new URL(rel, ROOT), 'utf8')));
    check(offenders.length === 0, `aucun écran n'appelle « assurance » le frais de 1 % de la livraison (${offenders.join(', ') || 'rien trouvé'})`);
  }

  // FAQ (défauts 39, 27 et 36) : formule lisible, renvois exacts.
  {
    const answers = Object.fromEntries(faq().map((item) => [item.q, item.a]));
    const evolution = text(answers["Qu'est-ce que l'Évolution ?"]);
    check(/cote misée ÷ cote visée × \(1 − marge du site\)/.test(evolution) && !/moins la marge du site/.test(evolution), 'FAQ Évolution : « cote misée ÷ cote visée × (1 − marge du site) », comme sur la page Règles');
    check(/cote misée ÷ cote visée × \(1 − marge\)/.test(text(reglesView.render())), 'page Règles : même formule que la FAQ');
    const average = answers['Que vaut un pack en moyenne ?'];
    const avg = text(average);
    check(!/« Cote ≥ prix » sur la page du pack/.test(avg) && !/\(« Rachat ≥ prix »\)\. La page de chaque pack/.test(avg), 'FAQ « Que vaut un pack » : plus de renvoi à des libellés absents de la page du pack');
    // Les libellés cités existent là où la FAQ les situe : Transparence pour « Cote/Rachat ≥ prix », la page d'un pack pour le reste.
    check(['Cote ≥ prix', 'Rachat ≥ prix'].every((label) => transparency.includes(`« ${label} »`) && transparencyView.render().includes(`data-label="${label}"`) && avg.includes(`« ${label} »`)), 'FAQ : « Cote ≥ prix » et « Rachat ≥ prix » sont cités, et existent sur la page Transparence');
    const open = PACKS.find(packAvailable);
    const packBlock = text(oddsBar(open));
    check(['Rend moins que le prix payé', 'Au moins le prix payé'].every((label) => packBlock.includes(label) && avg.includes(`« ${label} »`)), 'FAQ : « Rend moins que le prix payé » et « Au moins le prix payé » existent sur la page d’un pack, sous la barre de répartition');
    check(/href="#\/transparence"/.test(average), 'FAQ « Que vaut un pack » : lien vers la page Transparence');
  }

  // Accords et dates (défaut 30).
  {
    const first = new Date(2026, 6, 1, 12).getTime();
    const second = new Date(2026, 6, 2, 12).getTime();
    check(dateFr(first) === '1er juillet 2026' && dateFr(second) === '2 juillet 2026', `dates : « ${dateFr(first)} » et « ${dateFr(second)} »`);
    check(dayMonthFr(first) === '1er juillet' && dayMonthFr(second) === '2 juillet' && format.dayNumber?.(1) === '1er' && format.dayNumber?.(12) === '12', 'dates sans année : « 1er juillet », « 2 juillet »');
    check(/^1er (déc|janv|févr|mars|avr|mai|juin|juil|août|sept|oct|nov)\.? à \d/.test(dayTime(new Date(2026, 11, 1, 18, 30).getTime())) && dayTime(new Date(2026, 11, 4, 18, 30).getTime()).startsWith('4 déc'), `heure d’échéance : « ${dayTime(new Date(2026, 11, 1, 18, 30).getTime())} »`);
    const limit = clockTime(new Date(2026, 11, 1, 14, 32).getTime(), new Date(2026, 10, 25, 9, 0).getTime());
    check(/^1er /.test(limit), `heure limite au premier du mois : « ${limit} »`);
    const glued = [...sources('js'), 'scripts/smoke.mjs'].flatMap((rel) =>
      fs
        .readFileSync(new URL(rel, ROOT), 'utf8')
        .split('\n')
        .map((line, i) => ({ rel, line: i + 1, src: line }))
        .filter(({ src }) => /\b(ces|tes|mes|ses|nos|leurs|les|des|aux) \$\{plural\(/.test(src) && !/\/\/.*(ces|tes|mes|ses|nos|leurs|les|des|aux) \$\{plural\(/.test(src)),
    );
    check(glued.length === 0, `aucun « ces/tes/mes/les » collé à plural() (« ces 1 carte ») (${glued.map((g) => `${g.rel}:${g.line}`).join(', ') || 'rien trouvé'})`);

    // Bilan : un tirage, puis plusieurs.
    store.signup('Textes');
    store.deposit(500_00);
    const pack = PACKS.filter(packAvailable).sort((a, b) => a.price - b.price)[0];
    const one = store.buyPacks(pack.slug, 1);
    check(one.ok && store.getState().pending.length === 1, 'bilan : un pack acheté, sa carte reste à révéler');

    // Défaut 22 : le nombre de cartes sous « Mes données » est celui du fichier des tirages (les cartes à révéler en sont absentes).
    const note = (html) => text(/data-export-note>([\s\S]*?)<\/p>/.exec(html)?.[1] || '');
    const rows = () => drawsCsv(store.getState().cards, cardById, store.getState().pending).split('\r\n').length - 1;
    let n = note(bilanView.render());
    const claimed = (s) => Number(/ et (\d+) cartes?/.exec(s)?.[1]);
    check(rows() === 0 && claimed(n) === rows(), `bilan « Mes données » : une carte à révéler, ${claimed(n)} carte annoncée pour ${rows()} ligne exportée`);
    check(/1 carte à révéler est absente du fichier des tirages tant qu'elle n'est pas retournée/.test(n), 'bilan « Mes données » : la carte à révéler est dite absente du fichier');
    check(/ni son prix ni sa cote/.test(text(bilanView.render())), 'bilan : « 1 carte à révéler n’est pas comptée : ni son prix ni sa cote »');
    // « Tes limites » compte un pack dès son achat : avec une carte à révéler, le panneau le dit (sinon 24 € « aujourd'hui » contre 16 € « dépensés en packs » sans explication).
    const limitsPanel = (html) => text(/data-bilan="limit">([\s\S]*?)<\/section>/.exec(html)?.[1] || '');
    check(/1 carte est à révéler : son pack compte déjà dans les chiffres de « Tes limites », car une limite compte un pack dès son achat/.test(limitsPanel(bilanView.render())), 'bilan « Tes limites » : une carte à révéler, le panneau dit qu’une limite compte un pack dès son achat');
    store.markRevealed(store.getState().pending.slice());
    check(!/à révéler/.test(limitsPanel(bilanView.render())) && /dépensés aujourd'hui/.test(limitsPanel(bilanView.render())), 'bilan « Tes limites » : plus de carte à révéler, plus de mention');
    n = note(bilanView.render());
    check(rows() === 1 && claimed(n) === 1 && !/à révéler/.test(n), 'bilan « Mes données » : une fois révélée, 1 carte annoncée, 1 ligne exportée');

    let page = text(bilanView.render());
    const b1 = bilan(store.getState(), { since: 0, until: Date.now(), buyback: (c) => store.buybackOf(c) });
    check(b1.draws === 1 && b1.sellableCount === 1, 'bilan : un seul tirage, une seule carte revendable');
    check(/revendais aujourd'hui cette carte au tarif/.test(page) && /elle rendrait/.test(page) && !/ces 1 carte/.test(page), 'bilan : « cette carte … elle rendrait » (pas « ces 1 carte »)');
    check(/attendait de ton tirage /.test(page) && !/tes 1 tirage/.test(page), 'bilan : « ton tirage » (pas « tes 1 tirage »)');
    check(/de ton tirage des 7 derniers jours, et ce qu'il a donné\./.test(page) && !/ce qu'ils ont donné/.test(page), 'bilan, un tirage : « ton tirage … et ce qu’il a donné » (le pronom suit le nom)');
    store.buyPacks(pack.slug, 2);
    store.markRevealed(store.getState().pending.slice());
    page = text(bilanView.render());
    check(/revendais aujourd'hui ces 3 cartes au tarif/.test(page) && /elles rendraient/.test(page) && /attendait de tes 3 tirages/.test(page), 'bilan : au pluriel, « ces 3 cartes » et « tes 3 tirages »');
    check(/de tes 3 tirages des 7 derniers jours, et ce qu'ils ont donné\./.test(page), 'bilan, trois tirages : « ce qu’ils ont donné »');

    // Cartes expédiées : « elle compte pour sa cote » au singulier, « elles comptent pour leur cote » au pluriel.
    const zone = Object.keys(RULES.shipping)[0];
    const ship = (n) => store.requestShipment({ uids: store.getState().cards.filter((c) => c.status === 'coffre').slice(0, n).map((c) => c.uid), zone, address: { name: 'Test', line1: '1 rue du Test', zip: '75001', city: 'Paris' } });
    const sent = ship(1);
    page = text(bilanView.render());
    check(sent.ok && /1 carte est en livraison ou livrée : elle n'est plus revendable, elle compte pour sa cote dans « Cartes gardées »/.test(page), `bilan, une carte expédiée : « elle compte pour sa cote » (${sent.ok ? 'ok' : sent.message})`);
    const sent2 = ship(2);
    page = text(bilanView.render());
    check(sent2.ok && /3 cartes sont en livraison ou livrées : elles ne sont plus revendables, elles comptent pour leur cote/.test(page), `bilan, trois cartes expédiées : « elles comptent pour leur cote » (${sent2.ok ? 'ok' : sent2.message})`);
    store.resetDemo();
  }

  // Giveaway sans lot au coffre (défaut 14) : la liste et la page le disent, aucune page d'erreur.
  {
    clearStock();
    const list = text(giveawaysView.render());
    check(/Aucun lot au coffre pour le moment/.test(list) && /Participation suspendue/.test(list), 'liste des giveaways, coffre vide : « Aucun lot au coffre », participation suspendue');
    check(!/0 € de lots|0 lot débloqué|Tu peux prendre ton ticket gratuit|Participation gratuite/.test(list), 'liste des giveaways, coffre vide : plus de « 0 € de lots » ni de ticket gratuit proposé');
    let page = '';
    let failure = '';
    try {
      page = text(giveawayView.render({ params: { id: 'brasier' } }));
    } catch (e) {
      failure = e.message;
    }
    check(!failure && /Aucun lot au coffre pour ce giveaway/.test(page) && /Tous les giveaways/.test(page), `page d’un giveaway, coffre vide : page lisible, sans exception${failure ? ` (${failure})` : ''}`);
    check(!/1er lot/.test(page), 'page d’un giveaway, coffre vide : aucun « 1er lot » inventé');
    // Un seul lot éligible : la page s'affiche, avec son 1er lot.
    const fire = CARDS.find((c) => c.type === 'Fire' && c.value >= 40_00 && c.value <= 220_00);
    setStock(fire.id, 1);
    try {
      page = text(giveawayView.render({ params: { id: 'brasier' } }));
      failure = '';
    } catch (e) {
      failure = e.message;
    }
    check(!failure && /1er lot/.test(page) && !/Aucun lot au coffre pour ce giveaway/.test(page), `page d’un giveaway, un seul lot au coffre : page complète${failure ? ` (${failure})` : ''}`);
    resetStock();
    check(/lots? débloqués? sur \d/.test(text(giveawaysView.render())) && !/Participation suspendue/.test(text(giveawaysView.render())), 'liste des giveaways, coffre de démonstration : comme avant');
  }

  // Onglet du bas (défaut 32) : « Bonus » désigne le crédit à jouer ; l'onglet qui mène aux Récompenses dit autre chose et tient.
  {
    const shell = fs.readFileSync(new URL('js/ui/shell.js', ROOT), 'utf8');
    const label = /const SHORT = \{[^}]*recompenses: '([^']+)'/.exec(shell)?.[1];
    check(Boolean(label) && label !== 'Bonus', `onglet du bas : « ${label} », plus « Bonus » (réservé au crédit à jouer, page Solde)`);
    check(Boolean(label) && label.length <= 9, `onglet du bas : « ${label} » tient dans un onglet de téléphone (9 caractères au plus ; « Récompenses » est tronqué à 390 px)`);
  }

  resetStock();
  store.resetDemo();
}
