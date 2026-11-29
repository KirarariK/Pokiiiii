// Transparence et jeu responsable : ce que vaut chaque jeu en moyenne, comment
// une carte est tirée, limites de la démonstration et reste à faire.

import { PRICES_DATE, PRICES_OLDEST, RULES } from '../config.js';
import { dropTable, expectedValue, packAvailable, packReturn, profitChance, refundChance, returnAt } from '../catalog.js';
import { BADGES } from '../data/badges.js';
import { belowPriceRange, bonusWeightNote, lossRange, rangeText, refundRange, returnRange } from '../data/faq.js';
import { listGiveaways } from '../data/giveaways.js';
import { PACKS } from '../data/packs.js';
import { dateFr, esc, eur, num, pct, pctFine } from '../format.js';
import { icon } from '../icons.js';
import { note, pageHead } from '../ui/blocks.js';
import { changelogPanel } from '../ui/changelog-view.js';

const percent = (x) => `${Math.round(x * 100)} %`;

function packRows() {
  return PACKS.map((pack) => {
    if (!packAvailable(pack)) return `<tr><th scope="row"><a href="#/packs/${pack.slug}">${esc(pack.name)}</a></th><td class="num" data-label="Prix">${eur(pack.price)}</td><td class="muted" colspan="6">En rupture</td></tr>`;
    const ev = expectedValue(pack);
    return `<tr>
      <th scope="row"><a href="#/packs/${pack.slug}">${esc(pack.name)}</a></th>
      <td class="num" data-label="Prix">${eur(pack.price)}</td>
      <td class="num" data-label="Cote moyenne">${eur(ev)}</td>
      <td class="num" data-label="Retour sous ${RULES.buybackLockMinutes} min"><strong>${pctFine(packReturn(pack))}</strong></td>
      <td class="num" data-label="Retour après ${RULES.buybackLockMinutes} min">${pctFine(returnAt(pack, RULES.buybackLaterRate))}</td>
      <td class="num" data-label="Cote ≥ prix">${pctFine(profitChance(pack))}</td>
      <td class="num" data-label="Rachat ≥ prix"><strong>${pctFine(refundChance(pack))}</strong></td>
      <td class="num" data-label="Cartes différentes">${num(dropTable(pack).length)}</td>
    </tr>`;
  }).join('');
}

/**
 * Engagements du site, chacun avec la façon de le vérifier. Ce sont des choix de conception de cette démonstration :
 * ils ne remplacent ni un agrément ni un audit (voir « Avant l'ouverture au public »).
 */
const PLEDGES = [
  ['eye', 'Aucune probabilité cachée', "La page de chaque pack publie sa table complète : chaque carte, sa cote, ses exemplaires et sa probabilité exacte. Aucune carte ne peut sortir sans y figurer.", [['Une table de pack', '#/packs/rosee'], ['Les racines des tables', '#/equite']]],
  ['dices', 'Aucune « presque-victoire » fabriquée', "La roulette ne décide de rien : le ticket est tiré à l'achat et la bande de cartes qui défile est tirée avec les probabilités du pack, sans gros lot glissé près du repère.", [['Le reçu d\'un tirage', '#/equite'], ['Comment une carte est tirée', '#/transparence']]],
  ['hourglass', 'Aucune pression à l\'achat', `Pas de compte à rebours d'offre, pas de stock « presque épuisé » fabriqué, pas de série à ne pas casser. Les délais du site sont des règles affichées, les mêmes pour tous : le rachat (${RULES.buybackLockMinutes} minutes après l'achat), le relèvement d'une limite ou la reprise après une exclusion (${RULES.limitRaiseDelayHours} heures), la durée de pause ou d'exclusion que tu choisis, et la clôture mensuelle des giveaways, une date fixe de fin de mois, annoncée en mots et sans décompte à la seconde. Aucun ne varie selon ton comportement, et aucun n'est une offre qui change.`, [['Règle de rachat', '#/regles'], ['Limites, pause et exclusion', '#/parametres'], ['Giveaways', '#/giveaways']]],
  ['users', 'Aucun faux gagnant présenté comme réel', "Classement, dernières ouvertures, participants et gagnants des giveaways sont générés pour la démonstration, et toujours étiquetés comme tels (« Simulé », « Joueurs fictifs », « Gagnants fictifs »).", [['Giveaways', '#/giveaways'], ['Classement', '#/classement']]],
  ['percent', 'Tout chiffre affiché est calculé', "Retours, probabilités et pourcentages se recalculent sur le coffre à chaque changement : aucun n'est écrit à la main. Modifie le stock dans l'espace admin, ils bougent.", [['Ce que vaut un pack', '#/transparence']]],
  ['history', 'Aucun retour modifié en silence', "Chaque changement de retour, de rachat, de marge ou de barème est daté dans un registre public, et un contrôle automatique empêche d'en modifier un sans l'y inscrire.", [['Historique des règles', '#/transparence?historique=1']]],
  ['shield', 'Une limite ne se desserre pas sur un coup de tête', "Une limite se resserre tout de suite et ne se relève qu'après 48 heures. Pause et exclusion ne se lèvent pas avant leur terme, même en effaçant le compte.", [['Limites, pause et exclusion', '#/parametres']]],
  ['scan-face', 'Un tirage se vérifie sans nous croire', "Chaque tirage a son reçu et se recalcule avec n'importe quel outil HMAC-SHA256 ; un script Node indépendant du site refait tous les contrôles.", [['Spécification et exemple', '#/equite?spec=1']]],
];

/**
 * Pondération des cartes à l'intérieur d'un palier, telle que catalog.js la calcule : poids = exemplaires tirables
 * (colonne « Tirables » de la table du pack : le coffre moins ce qui est mis de côté pour un giveaway en cours)
 * × (cote plancher / cote)^pente. Sans pente, seuls les exemplaires comptent ; avec la pente par défaut (1), la
 * probabilité est aussi inversement proportionnelle à la cote, à exemplaires égaux.
 */
function withinTier() {
  const copies = 'proportionnelle au nombre d’exemplaires tirables (colonne « Tirables » de la table du pack ; les exemplaires mis de côté pour un giveaway en cours n’y comptent pas)';
  if (!RULES.tierSkew) return `la probabilité d’une carte est ${copies} : à exemplaires égaux, deux cartes ont la même probabilité, quelle que soit leur cote.`;
  const byValue = RULES.tierSkew === 1 ? 'inversement proportionnelle à sa cote' : 'd’autant plus faible que sa cote est élevée';
  return `la probabilité d’une carte est ${copies} et ${byValue} : à exemplaires égaux, les moins chères sortent plus souvent, comme dans un stock réel.`;
}

function pledgesPanel() {
  return `<section class="panel panel--pad" id="engagements" aria-labelledby="engagements-title">
    <div class="section__head"><h2 id="engagements-title" tabindex="-1">${icon('badge-check', { size: 22 })}<span>Nos engagements, et comment les vérifier</span></h2></div>
    <p class="muted">Ce ne sont pas des promesses de marque : chacun est un choix de conception de cette démonstration, avec l'endroit où le contrôler.</p>
    <div class="pledges">
      ${PLEDGES.map(
        ([name, title, text, links]) => `<article class="pledge">
          <h3>${icon(name, { size: 18 })}<span>${title}</span></h3>
          <p>${text}</p>
          <p class="small muted">Pour vérifier : ${links.map(([label, href]) => `<a href="${href}">${label}</a>`).join(' · ')}</p>
        </article>`,
      ).join('')}
    </div>
    ${note("Ce que la démonstration ne garantit pas : il n'y a pas de serveur, donc aucune garantie n'est opposable. La supériorité visée est celle de la conception ; la page Équité prouvable dit précisément ce qui est prouvé et ce qui ne l'est pas.", 'warn')}
  </section>`;
}

const TODO = [
  ['landmark', 'Société', 'Immatriculation, mentions légales, CGV et CGU rédigées par un juriste.'],
  ['scale', 'Modèle à refondre', "En France, payer pour un tirage dont le lot se revend contre de l'argent est un jeu d'argent, interdit hors des opérateurs autorisés, et aucun agrément n'existe pour ce type de jeu. Le modèle montré ici ne peut donc pas ouvrir tel quel : il doit être refondu, puis validé par un avocat."],
  ['dices', 'Tirage tenu côté serveur', "Graine serveur gardée côté serveur, chaque version de table archivée et datée, journal infalsifiable. Un audit du générateur d'aléa est une garantie technique : il ne vaut pas autorisation."],
  ['credit-card', 'Paiement', "Aucun solde retirable tenu par le site : cela relève d'un établissement agréé. Prestataire de paiement informé du modèle réel, lutte contre la fraude et les impayés."],
  ['scan-face', 'Identité et majorité', "Vérification de l'âge et de l'identité avant le premier paiement, pas au moment d'un retrait."],
  ['vault', 'Stock et logistique', "Inventaire tenu côté serveur et partagé par tous les joueurs, coffre assuré, expédition suivie, gestion des retours."],
  ['shield', 'Protection des joueurs', "Limites de dépenses et de recharge, rappels de session, pauses et exclusion volontaire existent dans cette démonstration, mais dans ton navigateur : il faudra les appliquer côté serveur."],
  ['lock', 'Données personnelles', 'Registre des traitements, politique de confidentialité, bandeau cookies conforme.'],
];

export default {
  title: 'Transparence et jeu responsable',
  render() {
    const { edgeMin, edgeMax } = RULES.evolution;
    const minutes = RULES.buybackLockMinutes;
    // Tous les chiffres des packs sont calculés sur les packs en vente, pas sur leurs cibles.
    const returns = returnRange();
    const laterReturns = returnRange(RULES.buybackLaterRate);
    const fund = listGiveaways().find((g) => g.fundRate)?.fundRate ?? 0;
    const below = belowPriceRange();
    const loss = lossRange();
    const refund = refundRange();
    const refundLater = refundRange(RULES.buybackLaterRate);
    return `
    ${pageHead({ icon: 'scale', title: 'Transparence et jeu responsable', lead: 'Ce que vaut un pack, ce que le site s\'engage à ne pas faire, et comment le vérifier. Les <a href="#/regles">règles du jeu</a> tiennent en une page.' })}

    <section class="panel panel--pad">
      <div class="section__head"><h2>${icon('percent', { size: 22 })}<span>Ce que vaut un pack en moyenne</span></h2></div>
      <p class="muted">Le retour théorique est ce que tu récupères en moyenne en revendant la carte dans les ${minutes} minutes qui suivent l'achat, à ${percent(RULES.buybackRate)} de sa cote.${returns ? ` Il est de <strong>${rangeText(returns)}</strong> du prix selon le pack : le reste est la marge du site.` : ''} Passé ce délai, le rachat tombe à ${percent(RULES.buybackLaterRate)} de la cote${laterReturns ? ` et le retour à <strong>${rangeText(laterReturns)}</strong>` : ''}.</p>
      <div class="table-wrap"><table class="table table--stack table--odds">
        <thead><tr><th>Pack</th><th class="num">Prix</th><th class="num">Cote moyenne</th><th class="num">Retour sous ${minutes} min</th><th class="num">Retour après ${minutes} min</th><th class="num">Cote ≥ prix</th><th class="num">Rachat ≥ prix</th><th class="num">Cartes différentes</th></tr></thead>
        <tbody>${packRows()}</tbody>
      </table></div>
      ${below && loss ? `<p><strong>La moyenne cache l'essentiel :</strong> dans ${rangeText(below)} des tirages selon le pack, la carte est cotée moins que le prix payé. Et comme le rachat se fait sous la cote, en revendant aussitôt, ${rangeText(loss)} des tirages rendent moins que le prix payé.</p>` : ''}
      <p class="small muted">« Cote ≥ prix » : part des tirages où la cote de la carte atteint le prix du pack. « Rachat ≥ prix » : part des tirages où le rachat immédiat (cote × ${percent(RULES.buybackRate)}, arrondi au centime) rend au moins le prix du pack${refund ? `, soit ${rangeText(refund)} selon le pack` : ''} : c'est la vraie chance de récupérer sa mise en revendant${refundLater ? `. Après ${minutes} minutes, au tarif de ${percent(RULES.buybackLaterRate)}, elle tombe à ${rangeText(refundLater)}` : ''}. Le délai court depuis l'achat, pas depuis la révélation de la carte. Cotes indicatives relevées entre le ${dateFr(new Date(`${PRICES_OLDEST}T12:00:00`).getTime())} et le ${dateFr(new Date(`${PRICES_DATE}T12:00:00`).getTime())} (Cardmarket, via pokemontcg.io) et abaissées par prudence (voir la FAQ) : un prix observé entre vendeurs tiers, qui ne distingue ni l'état ni la langue de l'exemplaire.</p>
      ${note("Une moyenne ne dit rien d'un tirage isolé : la plupart des cartes sortent dans les premiers paliers, et les gros lots sont rares. Ne compte jamais sur un pack pour te refaire.", 'warn')}
    </section>

    ${pledgesPanel()}

    ${changelogPanel()}

    <section class="panel panel--pad prose">
      <h2>${icon('chevrons-up', { size: 22 })}Les autres jeux et avantages</h2>
      <ul>
        <li><strong>Évolution</strong> : chance de réussite = cote misée ÷ cote visée × (1 − marge). La marge va de ${percent(edgeMin)} à ${percent(edgeMax)} selon l'écart visé ; le retour théorique de chaque cible est affiché avant de jouer.</li>
        <li><strong>Cashback</strong> : de ${pct(BADGES[0].cashback * 100)} à ${pct(BADGES[BADGES.length - 1].cashback * 100)} de la marge du site sur tes mises, selon ton badge. La roue qui permet de le multiplier a une moyenne de ×1 : elle ne te fait ni gagner ni perdre sur la durée.</li>
        <li><strong>Bonus</strong> : crédités tout de suite, tenus à part tant que tu n'as pas misé ${RULES.bonus.wagering} fois leur montant en packs. ${bonusWeightNote()} Un bonus ne bloque jamais le reste de ton solde.</li>
        <li><strong>Giveaways</strong> : financés par ${pct(fund * 100)} du prix de chaque pack événement vendu ; les lots se débloquent au fil des ventes et seuls les lots débloqués sont tirés au sort. Un ticket gratuit par compte, sans achat, pèse autant qu'un ticket de pack. Le tirage est vérifiable : empreinte de la graine publiée à l'ouverture, liste des tickets figée à la clôture avec sa racine, gagnants désignés par HMAC-SHA256, un seul lot par joueur, recalcul dans le navigateur sur la page de chaque giveaway.</li>
        <li><strong>Classement</strong> : par défaut sur la collection (espèces différentes, cartes rares : une carte compte une fois, sa rareté se lit sur sa cote) ; tu n'y apparais que si tu le choisis. Le classement de dépense (1 € de packs = 1 point) et sa dotation (${pct(RULES.leaderboardShare * 100)} de la marge du mois, aux dix premiers) ne sont montrés qu'aux joueurs qui ont choisi d'apparaître.</li>
        <li><strong>Livraison</strong> : forfait par envoi, plus ${pct(RULES.shippingInsurance.rate * 100)} d'envoi en valeur déclarée sur la cote expédiée au-delà de ${eur(RULES.shippingInsurance.from)}. La perte et la casse restent à la charge du vendeur jusqu'à la remise.</li>
      </ul>
    </section>

    <section class="panel panel--pad prose">
      <h2>${icon('dices', { size: 22 })}Comment une carte est tirée</h2>
      <ol>
        <li><strong>Seules les cartes au coffre peuvent sortir.</strong> La table d'un pack répartit ${num(1_000_000)} tickets entre les cartes que le site possède à cet instant : la probabilité d'une carte, c'est la taille de sa plage. Une carte gagnée quitte le coffre, une carte rachetée y revient, et la table est recalculée pour que le retour reste celui affiché.</li>
        <li><strong>Les paliers fixent les grandes masses</strong> (les « répartitions »). À l'intérieur d'un palier, ${withinTier()}</li>
        <li><strong>Un ticket est tiré de façon vérifiable</strong> à partir de ta graine, de la nôtre et d'un compteur. Tu peux le recalculer après coup : voir <a href="#/equite">Équité prouvable</a>.</li>
      </ol>
      <p>La rareté d'une carte (« Commune », « Rare », « Mythique »…) se lit sur sa seule cote, avec la même échelle pour tous les packs. Les six paliers d'un pack, eux, sont propres à ce pack : ils découpent ses cartes par cote et fixent leurs probabilités, donc un palier élevé dans un pack peut porter un autre nom dans ta collection.</p>
      <p>La roulette qui défile à l'ouverture ne décide de rien : le ticket est tiré à l'achat. Les cartes qui passent autour de la tienne sont tirées avec les mêmes probabilités que le pack ; aucune « presque-victoire » n'est fabriquée.</p>
    </section>

    <section class="panel panel--pad prose">
      <h2>${icon('info', { size: 22 })}Ce que la démonstration ne fait pas</h2>
      <p><strong>Ce site est une maquette sans argent.</strong> Aucune autorité ne l'a autorisé, agréé ni certifié, et il ne sera pas ouvert en argent réel sous cette forme.</p>
      <ul>
        <li><strong>Aucun paiement</strong> : le solde est fait de crédits fictifs, et aucun retrait n'est possible.</li>
        <li><strong>Un coffre d'exemple</strong> : l'inventaire est un stock de démonstration, tenu dans ton navigateur. Il n'est pas partagé entre appareils.</li>
        <li><strong>Aucune expédition</strong> : les demandes de livraison restent locales.</li>
        <li><strong>Aucune communauté réelle</strong> : classements et dotation du mois, dernières ouvertures, ventes et participants aux giveaways (donc les lots débloqués et les gagnants) sont générés. Seule la procédure de tirage des giveaways est réelle et se recalcule.</li>
        <li><strong>Aucun serveur</strong> : compte, tirages et graines vivent dans ton navigateur. La graine « serveur » y est donc lisible.</li>
      </ul>
    </section>

    <section class="panel panel--pad">
      <div class="section__head"><h2>${icon('list-checks', { size: 22 })}<span>Avant l'ouverture au public</span></h2></div>
      <div class="todo">
        ${TODO.map(([name, title, text]) => `<article class="todo__item"><span class="todo__ico">${icon(name, { size: 20 })}</span><div><h3>${title}</h3><p class="muted">${text}</p></div></article>`).join('')}
      </div>
    </section>

    <section class="panel panel--pad prose">
      <h2>${icon('shield', { size: 22 })}Jeu responsable</h2>
      <ul>
        <li>Le site est <strong>réservé aux personnes de ${RULES.minAge} ans ou plus</strong>.</li>
        <li>Ouvrir un pack n'est pas un placement : sur la durée, tous les jeux du site rendent moins que ce qu'on y met.</li>
        <li>Dans les <a href="#/parametres">paramètres</a> : limites de dépenses (par jour, sur 7 et sur 30 jours), limite de recharge, bilan de ton activité, rappel de session, pause et exclusion volontaire (de 30 jours à 12 mois).</li>
        <li>Les <a href="#/regles">règles du jeu</a> sont détaillées en une page.</li>
        <li>Si le jeu devient un problème pour toi ou un proche : <strong>Joueurs Info Service, 09 74 75 13 13</strong> (appel non surtaxé).</li>
      </ul>
    </section>`;
  },
  mount(root, { query }) {
    // Arrivée depuis un lien « Historique des règles » : la page s'ouvre sur le registre.
    if (query.historique) requestAnimationFrame(() => document.getElementById('historique-title')?.scrollIntoView({ block: 'start' }));
    if (query.engagements) requestAnimationFrame(() => document.getElementById('engagements-title')?.scrollIntoView({ block: 'start' }));
    return null;
  },
};
