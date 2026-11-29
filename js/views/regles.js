// Règles du jeu : tout ce qui compte pour jouer, en français simple. Chaque chiffre est lu dans js/config.js ou
// calculé sur les packs : si une règle change, cette page change avec elle (et le registre des règles le date).

import { RULES } from '../config.js';
import { latestChange } from '../data/changelog.js';
import { BADGES } from '../data/badges.js';
import { rangeText, returnRange } from '../data/faq.js';
import { PACKS } from '../data/packs.js';
import { dateFr, eur, eurShort, num, pct } from '../format.js';
import { icon } from '../icons.js';
import { evolutionChance, evolutionEdge } from '../store.js';
import { note, pageHead } from '../ui/blocks.js';

const percent = (x) => `${Math.round(x * 100)} %`;
const TICKETS = 1_000_000;

/** Moyenne de la roue du cashback : Σ multiplicateur × tickets / total. */
const wheelMean = () => RULES.cashback.wheel.reduce((sum, [mult, tickets]) => sum + mult * tickets, 0) / RULES.cashback.wheel.reduce((sum, [, tickets]) => sum + tickets, 0);

export default {
  nav: 'regles',
  title: 'Règles du jeu',
  render() {
    const prices = PACKS.map((p) => p.price);
    const lowPrice = Math.min(...prices);
    const highPrice = Math.max(...prices);
    const returns = returnRange();
    const laterReturns = returnRange(RULES.buybackLaterRate);
    const minutes = RULES.buybackLockMinutes;
    // Exemples chiffrés : une carte cotée 20 €, une Évolution de 20 € vers 50 €.
    const exampleValue = 20_00;
    const quick = Math.round(exampleValue * RULES.buybackRate);
    const late = Math.round(exampleValue * RULES.buybackLaterRate);
    const stake = 20_00;
    const target = 50_00;
    const multiplier = target / stake;
    const edge = evolutionEdge(multiplier);
    const chance = evolutionChance(stake, target);
    const updated = latestChange().date;
    const fr = RULES.shipping.fr;
    return `
    ${pageHead({ icon: 'scale', title: 'Règles du jeu', lead: `Mises à jour le ${dateFr(new Date(`${updated}T12:00:00`).getTime())}. Chaque chiffre vient de la configuration du site : <a href="#/transparence?historique=1">l'historique des règles</a> dit quand il a changé.` })}

    <section class="panel panel--pad prose">
      <h2>${icon('list-checks', { size: 22 })}En bref</h2>
      <ul>
        <li>Tu achètes un pack (de ${eurShort(lowPrice)} à ${eurShort(highPrice)}) : il te donne <strong>une carte</strong>, tirée parmi celles du coffre.</li>
        <li>Chaque carte du pack affiche sa <strong>probabilité exacte</strong>. Le tirage est vérifiable : <a href="#/equite">Équité prouvable</a>.</li>
        <li>Tu peux <strong>garder</strong> la carte, la faire <strong>livrer</strong> ou la <strong>revendre</strong> au site : ${percent(RULES.buybackRate)} de sa cote pendant ${minutes} minutes, ${percent(RULES.buybackLaterRate)} ensuite.</li>
        <li><strong>Tu perds de l'argent en moyenne</strong> : ${returns ? `un pack te rend ${rangeText(returns)} de son prix en moyenne` : 'un pack te rend moins que son prix en moyenne'}, et le plus souvent la carte vaut moins que ce que tu as payé.</li>
        <li>Les limites, la pause et l'exclusion sont dans les <a href="#/parametres">paramètres</a>. Le site est réservé aux ${RULES.minAge} ans et plus.</li>
      </ul>
      ${note("Démonstration : les crédits sont fictifs, aucun paiement n'est effectué et aucune carte n'est expédiée. Les règles ci-dessous sont celles d'un vrai produit ; rien n'est promis pour une version en argent réel.", 'demo')}
    </section>

    <section class="panel panel--pad prose">
      <h2>${icon('package', { size: 22 })}1. Acheter et ouvrir un pack</h2>
      <ul>
        <li>${PACKS.length} packs, de ${eurShort(lowPrice)} à ${eurShort(highPrice)}. Tu peux en ouvrir jusqu'à <strong>${RULES.maxPacksPerOrder}</strong> à la fois.</li>
        <li>Un pack ne peut donner que des cartes <strong>réellement au coffre</strong>. Sa page publie la table complète : chaque carte, sa cote, le nombre d'exemplaires tirables et sa probabilité exacte.</li>
        <li>Le tirage désigne <strong>un ticket parmi ${num(TICKETS)}</strong> ; la table dit à quelle carte il correspond. Le ticket est calculé à partir d'une graine fixée avant ton achat, de la tienne et d'un compteur : tu peux le recalculer, et chaque tirage a son <a href="#/equite">reçu</a>.</li>
        <li>La carte est tirée <strong>au moment de l'achat</strong>. La roulette qui défile ensuite ne décide de rien : quitter la page ne fait rien perdre.</li>
        <li>Chaque carte gagnée sort du coffre : la table du tirage suivant est recalculée. Si la table de la page a changé avant ton clic, l'achat est refusé et la nouvelle table t'est montrée.</li>
      </ul>
    </section>

    <section class="panel panel--pad prose">
      <h2>${icon('percent', { size: 22 })}2. Ce que rend un pack</h2>
      <p>Le <strong>retour théorique</strong> est la part du prix que tu récupères <em>en moyenne</em> en revendant la carte dans les ${minutes} minutes : ${returns ? `<strong>${rangeText(returns)}</strong> selon le pack` : 'moins de 100 %'}. Le reste est la marge du site. Au tarif d'après (${percent(RULES.buybackLaterRate)}), le retour tombe à ${laterReturns ? `<strong>${rangeText(laterReturns)}</strong>` : 'moins encore'}.</p>
      <p>C'est une moyenne, tirée vers le haut par de rares gros lots : le plus souvent, la carte vaut moins que le pack. Chaque page de pack donne ses chiffres exacts, et la page <a href="#/transparence">Transparence</a> les réunit.</p>
    </section>

    <section class="panel panel--pad prose">
      <h2>${icon('hand-coins', { size: 22 })}3. Revendre une carte</h2>
      <ul>
        <li>Pendant les <strong>${minutes} minutes</strong> qui suivent l'achat, le site rachète la carte à <strong>${percent(RULES.buybackRate)}</strong> de sa cote ; ensuite, à <strong>${percent(RULES.buybackLaterRate)}</strong>. Le délai court depuis l'achat, pas depuis la révélation de la carte.</li>
        <li>Exemple : une carte cotée ${eur(exampleValue)} est rachetée ${eur(quick)} pendant les ${minutes} minutes, puis ${eur(late)}.</li>
        <li>La cote retenue est celle du tirage pendant la garantie ; ensuite, la plus basse des deux, celle du tirage ou celle du jour.</li>
        <li>Rien ne t'oblige à revendre : <strong>garder la carte est toujours possible</strong>, sans frais.</li>
      </ul>
    </section>

    <section class="panel panel--pad prose">
      <h2>${icon('chevrons-up', { size: 22 })}4. Évolution</h2>
      <p>Tu mises une carte de ta collection pour tenter d'en obtenir une plus cotée. <strong>La chance de réussite = cote misée ÷ cote visée × (1 − marge)</strong>, plafonnée à ${percent(RULES.evolution.maxChance)}. La marge va de ${percent(RULES.evolution.edgeMin)} pour la plus petite marche à ${percent(RULES.evolution.edgeMax)} pour les plus grands écarts.</p>
      <p>Exemple : miser une carte à ${eur(stake)} pour viser une carte à ${eur(target)} (×${multiplier.toLocaleString('fr-FR')}) : marge de ${pct(edge * 100)}, chance de réussite de <strong>${pct(chance * 100)}</strong>.</p>
      <p><strong>En cas d'échec, la carte misée est perdue.</strong> La chance exacte est affichée avant chaque tentative.</p>
    </section>

    <section class="panel panel--pad prose">
      <h2>${icon('gift', { size: 22 })}5. Cashback, bonus et crédit de bienvenue</h2>
      <ul>
        <li><strong>Cashback</strong> : une part de la marge du site sur tes mises te revient, de ${pct(BADGES[0].cashback * 100)} à ${pct(BADGES[BADGES.length - 1].cashback * 100)} selon ton badge. Il ne porte que sur la part payée avec ton argent, jamais sur la part payée avec un bonus.</li>
        <li><strong>Roue</strong> : tu peux jouer ta cagnotte à la roue (de ×${RULES.cashback.wheel[0][0].toLocaleString('fr-FR')} à ×${RULES.cashback.wheel[RULES.cashback.wheel.length - 1][0].toLocaleString('fr-FR')}). Sa moyenne vaut exactement <strong>×${wheelMean().toLocaleString('fr-FR')}</strong> : elle ne te fait ni gagner ni perdre sur la durée.</li>
        <li><strong>Bonus de premier dépôt</strong> : ${percent(RULES.bonus.firstDepositRate)} du dépôt (jusqu'à ${eurShort(RULES.bonus.firstDepositMax)}), à jouer ${RULES.bonus.wagering} fois en packs avant de devenir retirable. <strong>Jouer un bonus coûte en moyenne plus que le bonus lui-même</strong> : il offre du temps de jeu, pas de l'argent. L'argent que tu déposes reste toujours retirable.</li>
        <li><strong>Crédit de bienvenue</strong> : ${eurShort(RULES.welcomeCredit)} de crédits fictifs à la création du compte démo, traités comme un bonus.</li>
      </ul>
    </section>

    <section class="panel panel--pad prose">
      <h2>${icon('truck', { size: 22 })}6. Livraison</h2>
      <p>Une carte du coffre peut être livrée : forfait de ${eur(fr.base)} en ${fr.label} (${fr.delay}), plus ${eur(fr.perExtraCard)} par carte en plus, et ${pct(RULES.shippingInsurance.rate * 100)} de la cote expédiée au-delà de ${eur(RULES.shippingInsurance.from)} au titre de l'envoi en valeur déclarée. Ce n'est pas une assurance vendue au joueur : dans tous les cas, la perte et la casse restent à la charge du vendeur jusqu'à la remise du colis. <strong>En démonstration, rien n'est expédié.</strong></p>
    </section>

    <section class="panel panel--pad prose">
      <h2>${icon('shield', { size: 22 })}7. Limites, pause et exclusion</h2>
      <ul>
        <li><strong>Limites</strong> : dépenses par jour, sur 7 jours et sur 30 jours, et recharges sur 30 jours. Une baisse s'applique tout de suite ; un relèvement ou un retrait n'agit qu'après <strong>${RULES.limitRaiseDelayHours} heures</strong>.</li>
        <li><strong>Pause</strong> (24 heures ou 7 jours) et <strong>exclusion volontaire</strong> (30 jours à 12 mois) : achats, recharges, Évolution, roue et participations sont suspendus. Elles ne se lèvent pas avant leur terme, même en effaçant le compte ; après une exclusion, la reprise est une décision de ta part, effective ${RULES.limitRaiseDelayHours} heures plus tard.</li>
        <li><strong>Rappel de session</strong> et bilan de ton activité sur 7 et 30 jours.</li>
        <li>Si le jeu devient un problème : <strong>Joueurs Info Service, 09 74 75 13 13</strong> (appel non surtaxé).</li>
      </ul>
    </section>

    <section class="panel panel--pad prose">
      <h2>${icon('trophy', { size: 22 })}8. Giveaways et classement</h2>
      <ul>
        <li><strong>Giveaways</strong> : financés par une part du prix des packs événement ; les lots se débloquent au fil des ventes, et seuls les lots débloqués sont tirés au sort. Dans cette démonstration, participants et gagnants sont fictifs et étiquetés comme tels.</li>
        <li><strong>Classement</strong> : 1 € dépensé en packs = ${RULES.pointsPerEuro} point ; les dix premiers se partagent ${pct(RULES.leaderboardShare * 100)} de la marge du mois, en crédits fictifs.</li>
      </ul>
    </section>

    <section class="panel panel--pad prose">
      <h2>${icon('shield-check', { size: 22 })}Ce que le site ne fait pas</h2>
      <p>Pas de « presque-victoire » fabriquée sur la roulette, pas de probabilité cachée, pas de pression à l'achat, pas de faux gagnants présentés comme réels. Chaque engagement est détaillé, avec la façon de le vérifier, sur la page <a href="#/transparence?engagements=1">Transparence</a>.</p>
    </section>`;
  },
};
