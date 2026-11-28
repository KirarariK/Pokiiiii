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

const TODO = [
  ['landmark', 'Société', 'Immatriculation, mentions légales, CGV et CGU rédigées par un juriste.'],
  ['scale', 'Modèle à refondre', "En France, payer pour un tirage dont le lot se revend contre de l'argent est un jeu d'argent, interdit hors des opérateurs autorisés, et aucun agrément n'existe pour ce type de jeu. Le modèle montré ici ne peut donc pas ouvrir tel quel : il doit être refondu, puis validé par un avocat."],
  ['dices', 'Tirage tenu côté serveur', "Graine serveur gardée côté serveur, chaque version de table archivée et datée, journal infalsifiable. Un audit du générateur d'aléa est une garantie technique : il ne vaut pas autorisation."],
  ['credit-card', 'Paiement', "Aucun solde retirable tenu par le site : cela relève d'un établissement agréé. Prestataire de paiement informé du modèle réel, lutte contre la fraude et les impayés."],
  ['scan-face', 'Identité et majorité', "Vérification de l'âge et de l'identité avant le premier paiement, pas au moment d'un retrait."],
  ['vault', 'Stock et logistique', "Inventaire tenu côté serveur et partagé par tous les joueurs, coffre assuré, expédition suivie, gestion des retours."],
  ['shield', 'Protection des joueurs', 'Limites de dépenses, rappels de session, pauses et auto-exclusion appliqués côté serveur.'],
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
    ${pageHead({ icon: 'scale', title: 'Transparence et jeu responsable' })}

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

    <section class="panel panel--pad prose">
      <h2>${icon('chevrons-up', { size: 22 })}Les autres jeux et avantages</h2>
      <ul>
        <li><strong>Évolution</strong> : chance de réussite = cote misée ÷ cote visée × (1 − marge). La marge va de ${percent(edgeMin)} à ${percent(edgeMax)} selon l'écart visé ; le retour théorique de chaque cible est affiché avant de jouer.</li>
        <li><strong>Cashback</strong> : de ${pct(BADGES[0].cashback * 100)} à ${pct(BADGES[BADGES.length - 1].cashback * 100)} de la marge du site sur tes mises, selon ton badge. La roue qui permet de le multiplier a une moyenne de ×1 : elle ne te fait ni gagner ni perdre sur la durée.</li>
        <li><strong>Bonus</strong> : crédités tout de suite, tenus à part tant que tu n'as pas misé ${RULES.bonus.wagering} fois leur montant en packs. ${bonusWeightNote()} Un bonus ne bloque jamais le reste de ton solde.</li>
        <li><strong>Giveaways</strong> : financés par ${pct(fund * 100)} du prix de chaque pack événement vendu ; les lots se débloquent au fil des ventes et seuls les lots débloqués sont tirés au sort. Un ticket gratuit par compte, sans achat, pèse autant qu'un ticket de pack. Le tirage est vérifiable : empreinte de la graine publiée à l'ouverture, liste des tickets figée à la clôture avec sa racine, gagnants désignés par HMAC-SHA256, un seul lot par joueur, recalcul dans le navigateur sur la page de chaque giveaway.</li>
        <li><strong>Classement</strong> : par défaut sur la collection (espèces différentes, cartes rares), sans tenir compte de la cote des cartes ; tu n'y apparais que si tu le choisis. Le classement de dépense (1 € de packs = 1 point) et sa dotation (${pct(RULES.leaderboardShare * 100)} de la marge du mois, aux dix premiers) ne sont montrés qu'aux joueurs qui ont choisi d'apparaître.</li>
        <li><strong>Livraison</strong> : forfait par envoi, plus ${pct(RULES.shippingInsurance.rate * 100)} d'envoi en valeur déclarée sur la cote expédiée au-delà de ${eur(RULES.shippingInsurance.from)}. La perte et la casse restent à la charge du vendeur jusqu'à la remise.</li>
      </ul>
    </section>

    <section class="panel panel--pad prose">
      <h2>${icon('dices', { size: 22 })}Comment une carte est tirée</h2>
      <ol>
        <li><strong>Seules les cartes au coffre peuvent sortir.</strong> La table d'un pack répartit ${num(1_000_000)} tickets entre les cartes que le site possède à cet instant : la probabilité d'une carte, c'est la taille de sa plage. Une carte gagnée quitte le coffre, une carte rachetée y revient, et la table est recalculée pour que le retour reste celui affiché.</li>
        <li><strong>Les paliers fixent les grandes masses</strong> (les « répartitions »). À l'intérieur d'un palier, ${RULES.tierSkew ? 'la probabilité d’une carte est inversement proportionnelle à sa cote : les moins chères sortent plus souvent, comme dans un stock réel.' : 'toutes les cartes ont la même probabilité.'}</li>
        <li><strong>Un ticket est tiré de façon vérifiable</strong> à partir de ta graine, de la nôtre et d'un compteur. Tu peux le recalculer après coup : voir <a href="#/equite">Équité prouvable</a>.</li>
      </ol>
      <p>La rareté affichée (« Rare », « Mythique »…) est celle du palier : elle dépend du pack, pas de la rareté imprimée sur la carte.</p>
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
        <li>Dans les <a href="#/parametres">paramètres</a> : limite de dépenses quotidienne, rappel de session, pause du compte.</li>
        <li>Si le jeu devient un problème pour toi ou un proche : <strong>Joueurs Info Service, 09 74 75 13 13</strong> (appel non surtaxé).</li>
      </ul>
    </section>`;
  },
};
