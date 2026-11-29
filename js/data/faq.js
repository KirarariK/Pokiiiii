// Foire aux questions. Les réponses décrivent ce que fait la démonstration ;
// rien n'y est promis pour une version en argent réel (voir docs/AUDIT_JURIDIQUE.md).

import { BRAND, PRICES_DATE, PRICES_OLDEST, RULES } from '../config.js';
import { packAvailable, packEdge, packReturn, profitChance, refundChance, returnAt } from '../catalog.js';
import { dateFr, pct } from '../format.js';
import { CHANGELOG } from './changelog.js';
import { PACKS } from './packs.js';

const monthFr = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' });
const rate = Math.round(RULES.buybackRate * 100);
const later = Math.round(RULES.buybackLaterRate * 100);

/** Plus petite et plus grande valeur d'une liste, ou null si elle est vide. */
const span = (values) => (values.length ? { low: Math.min(...values), high: Math.max(...values) } : null);

/** Packs en vente en ce moment : les chiffres affichés ne portent que sur eux. */
const onSale = () => PACKS.filter(packAvailable);

/**
 * Retour théorique des packs en vente, de la plus basse à la plus haute valeur.
 * Sans taux : le retour affiché (revente dans les 10 minutes qui suivent l'achat).
 * Avec un taux de rachat : le même calcul à ce taux (ex. celui d'après la garantie).
 */
export function returnRange(rate) {
  return span(onSale().map((p) => (rate == null ? packReturn(p) : returnAt(p, rate))));
}

/** Part des tirages où la cote de la carte est inférieure au prix du pack, du pack le plus généreux au moins généreux. */
export function belowPriceRange() {
  return span(onSale().map((p) => 1 - profitChance(p)));
}

/**
 * Part des tirages où le rachat ne rend PAS le prix payé (cote × taux < prix) :
 * la perte réelle de celui qui revend aussitôt. Sans taux : celui de la garantie.
 */
export function lossRange(rate) {
  return span(onSale().map((p) => 1 - refundChance(p, rate)));
}

/** Part des tirages où le rachat rend au moins le prix payé (le contraire de lossRange). */
export function refundRange(rate) {
  return span(onSale().map((p) => refundChance(p, rate)));
}

/**
 * Phrase sur la pondération des mises d'un bonus. Elle est calculée sur les packs
 * en vente : elle dit lesquels comptent en entier, sans rien supposer.
 */
export function bonusWeightNote() {
  const edge = RULES.bonus?.fullWeightEdge;
  if (!(edge > 0)) return '';
  const open = onSale();
  const partial = open.filter((p) => packEdge(p) < edge);
  const rule = `Un pack compte en entier si sa marge atteint ${Math.round(edge * 100)} %, au prorata en dessous.`;
  if (!open.length) return rule;
  if (!partial.length) return `${rule} Aujourd'hui, tous les packs en vente ont une marge supérieure : ils comptent tous en entier.`;
  return `${rule} Aujourd'hui, ${partial.map((p) => p.short).join(', ')} ${partial.length > 1 ? 'comptent' : 'compte'} au prorata.`;
}

/** « X % à Y % » (ou « X % » si les deux bornes s'affichent pareil), pour une plage de proportions entre 0 et 1. */
export function rangeText(range) {
  if (!range) return '';
  const low = pct(range.low * 100);
  const high = pct(range.high * 100);
  return low === high ? low : `${low} à ${high}`;
}

/** Début de la réponse sur les changements de retour : date et titre du dernier, lus dans le registre des règles. */
function changeSentence() {
  const last = CHANGELOG.find((e) => e.kind === 'retour');
  return last ? `Oui, plusieurs fois : le dernier changement de retour date du ${dateFr(new Date(`${last.date}T12:00:00`).getTime())} (« ${last.title} »). ` : '';
}

/** Les questions, recalculées à l'affichage : les chiffres suivent le coffre. */
export function faq() {
  const below = belowPriceRange();
  const belowText = below ? `c'est le cas de ${rangeText(below)} des tirages selon le pack` : "c'est le cas de la plupart des tirages";
  const loss = lossRange();
  const refund = refundRange();
  const returns = returnRange();
  const laterReturns = returnRange(RULES.buybackLaterRate);
  const returnText = returns ? ` Il est de ${rangeText(returns)} du prix selon le pack${laterReturns ? `, et de ${rangeText(laterReturns)} si tu revends plus tard (à ${later} % de la cote)` : ''}.` : '';
  // « Rachat ≥ prix » (Transparence) = « Au moins le prix payé » (page d'un pack) : la vraie chance de récupérer sa mise en revendant aussitôt (cote × taux de rachat ≥ prix).
  const lossText = loss && refund ? `seuls ${rangeText(refund)} des tirages rendent au moins le prix payé, donc ${rangeText(loss)} rendent moins` : 'la plupart des tirages rendent moins que le prix payé';
  return [
    {
      q: `Comment fonctionne ${BRAND.name} ?`,
      a: `<p>${BRAND.name} est une <strong>démonstration</strong> de packs mystère : chaque pack donne <strong>une carte à collectionner</strong>, tirée parmi celles du coffre.</p>
          <p>Tu ouvres ton pack, tu découvres ta carte, puis tu choisis :</p>
          <ul><li>la <strong>garder</strong> dans ta collection ;</li><li>demander sa <strong>livraison</strong> ;</li><li>la <strong>revendre</strong> à ${rate} % de sa cote dans les ${RULES.buybackLockMinutes} minutes qui suivent l'achat, ${later} % ensuite.</li></ul>
          <p class="muted">Tout se joue avec des crédits fictifs : rien n'est vendu, rien n'est expédié.</p>`,
    },
    {
      q: 'Comment les cartes sont-elles tirées ?',
      a: `<p>Un pack ne peut donner que des cartes <strong>réellement au coffre</strong>. Sa table de tirage, publiée sur sa page, liste chacune d'elles avec sa probabilité exacte et le nombre d'exemplaires tirables. Le tirage désigne un ticket parmi un million ; la table dit à quelle carte il correspond.</p>
          <p>Ce ticket est <strong>vérifiable</strong> : il est calculé à partir d'une graine fixée à l'avance, d'une graine que tu choisis et d'un compteur. Le détail est sur la page <a href="#/equite">Équité prouvable</a>. Pour savoir d'où sort une carte précise, cherche-la dans <a href="#/cartes">Cartes</a>.</p>`,
    },
    {
      q: 'Comment vérifier un tirage ?',
      a: `<p>Chaque tirage a son <strong>reçu</strong> : ticket, plage de la carte, graines, racine de la table. Sur la page <a href="#/equite">Équité prouvable</a>, « Vérifier maintenant » révèle la graine serveur en cours et refait tous les calculs en un clic ; le résultat est enregistré.</p>
          <p>Tu peux aussi tout refaire <strong>sans nous croire</strong> : la <a href="#/equite?spec=1">spécification exacte</a> donne la formule et un exemple à rejouer avec <code>openssl</code>, et le script <a href="assets/verify.mjs" download>verify.mjs</a> (Node, sans dépendance, sans code du site) contrôle un journal exporté.</p>`,
    },
    {
      q: 'Le tirage peut-il être truqué ?',
      a: `<p><strong>Ici, rien ne t'en protège au sens strict</strong> : cette démonstration n'a pas de serveur. La graine « serveur » est créée et gardée dans ton navigateur ; elle y est lisible, et un journal fabriqué à la main passerait les contrôles.</p>
          <p>Ce que le dispositif prouve : le ticket découle des graines, la graine n'a pas changé après coup (son empreinte était affichée avant), et la carte reçue figurait dans une table dont la racine est enregistrée avec le tirage. Sur un vrai service, la graine resterait côté serveur et chaque racine serait publiée et datée avant le tirage. La page <a href="#/equite">Équité prouvable</a> détaille ce qui est prouvé et ce qui ne l'est pas.</p>`,
    },
    {
      q: 'Que vaut un pack en moyenne ?',
      a: `<p>Chaque pack affiche son <strong>retour moyen</strong> : ce qu'on récupère en moyenne en revendant la carte dans les ${RULES.buybackLockMinutes} minutes qui suivent l'achat, à ${rate} % de sa cote.${returnText}</p>
          <p>C'est une moyenne, tirée vers le haut par quelques cartes rares. Le plus souvent, ta carte vaut <strong>moins que le prix du pack</strong> : ${belowText} (c'est le complément de la colonne « Cote ≥ prix » du tableau de la page <a href="#/transparence">Transparence</a> ; cette part n'est pas affichée sur la page d'un pack).</p>
          <p>Et comme le rachat se fait sous la cote, une carte cotée à peine plus que le prix ne le rembourse pas. En revendant aussitôt à ${rate} %, ${lossText} (colonne « Rachat ≥ prix » du tableau de la page <a href="#/transparence">Transparence</a>). Sur la page de chaque pack, ces deux parts s'appellent « Rend moins que le prix payé » et « Au moins le prix payé », sous la barre de répartition : ce sont les chiffres exacts de ce pack.</p>
          <p>Sur la durée, on dépense plus qu'on ne récupère. Tous les chiffres sont réunis sur la page <a href="#/transparence">Transparence</a>.</p>`,
    },
    {
      q: 'Puis-je perdre ?',
      a: `<p><strong>Oui, et c'est le cas le plus fréquent.</strong> La carte tirée est le plus souvent cotée moins que le prix du pack, et le rachat se fait sous la cote${loss ? ` : en revendant aussitôt, ${rangeText(loss)} des tirages rendent moins que le prix payé selon le pack` : ''}.</p>
          <p>Ici les crédits sont fictifs. Avec de l'argent réel, la règle serait la même que pour tout jeu de hasard : ne dépense que ce que tu peux te permettre de perdre, et fixe-toi une <a href="#/parametres">limite</a>.</p>`,
    },
    {
      q: "D'où viennent les cotes ?",
      a: `<p>La cote est le prix de vente moyen sur 30 jours relevé sur Cardmarket, fourni par pokemontcg.io. Les relevés vont de ${monthFr(PRICES_OLDEST)} à ${monthFr(PRICES_DATE)} : l'API ne rafraîchit pas toutes les cartes en même temps. Un prix de plus de six mois est abaissé de 10 %, et la cote retenue est le deuxième plus bas de plusieurs indicateurs (moyenne 30 jours, tendance, moyenne 7 jours, prix de vente moyen), jamais au-dessus de la moyenne 30 jours.</p>
          <p>C'est un prix observé entre vendeurs tiers, qui ne distingue ni l'état ni la langue de l'exemplaire. Ce n'est pas un prix garanti : un exemplaire réel peut valoir plus ou moins.</p>`,
    },
    {
      q: 'À quel prix puis-je revendre ma carte ?',
      a: `<p><strong>${rate} % de sa cote</strong> pendant les ${RULES.buybackLockMinutes} minutes qui suivent l'achat (l'heure limite part de l'achat, pas de la révélation de la carte ; elle s'affiche à la minute près sur la carte révélée). Passé ce délai, le rachat se fait à <strong>${later} %</strong>. La cote retenue est celle du tirage pendant la garantie ; ensuite, c'est la plus basse des deux, celle du tirage ou celle du jour.</p>
          <p>Le montant est crédité sur ton solde fictif. Tu peux aussi garder ta carte dans ta collection.</p>`,
    },
    {
      q: "Qu'est-ce que l'Évolution ?",
      a: `<p>Tu mises une carte de ta collection pour tenter d'en obtenir une plus cotée. La chance de réussite = <strong>cote misée ÷ cote visée × (1 − marge du site)</strong>. La marge va de ${Math.round(RULES.evolution.edgeMin * 100)} % pour une petite marche à ${Math.round(RULES.evolution.edgeMax * 100)} % pour les plus grands écarts : elle se multiplie, elle ne se soustrait pas (une marge de 10 % sur une chance de 40 % laisse 36 %, pas 30 %). Chaque tentative affiche sa chance exacte avant de jouer ; la page <a href="#/regles">Règles du jeu</a> donne un exemple chiffré.</p>
          <p>En cas de réussite, la carte visée remplace la tienne. En cas d'échec, <strong>la carte misée est perdue</strong>.</p>`,
    },
    {
      q: 'Comment fonctionne le cashback ?',
      a: `<p>Une part de la marge du site sur tes mises alimente ta <a href="#/recompenses">cagnotte</a>, sauf sur la part payée avec un bonus. Tu l'encaisses telle quelle, ou tu la joues à la roue, qui la multiplie par 0,5 à 5 avec une moyenne de 1.</p>
          <p>L'XP débloque neuf badges, un par type, et chaque badge augmente ta part. Le cashback rend une partie de ce que le jeu coûte : il ne le rend pas gagnant.</p>`,
    },
    {
      q: "Qu'est-ce qu'un bonus à jouer ?",
      a: `<p>Un bonus (premier dépôt, crédit de bienvenue) s'ajoute à ton solde tout de suite. Tes achats sont payés avec tes crédits d'abord, avec le bonus ensuite.</p>
          <p>Le bonus, et ce qu'il t'a rapporté, restent à part tant que tu n'as pas misé <strong>${RULES.bonus.wagering} fois son montant</strong> en packs. ${bonusWeightNote()} Les mises payées avec des fonds de bonus font avancer l'XP et le classement, mais ne versent pas de cashback. D'ici là, une carte payée avec un bonus peut être gardée ou revendue, mais pas expédiée.</p>
          <p>Un bonus ne bloque jamais le reste de ton solde : la page <a href="#/solde">Solde</a> sépare les deux.</p>
          <p class="muted">Un bonus prend fin quand il a été joué, ou quand il n'en reste rien à jouer : moins d'un euro de bonus et plus de carte payée avec, ou un solde qui ne permet plus d'acheter un pack avec une collection vide. Le reliquat est alors repris.</p>`,
    },
    {
      q: 'Quels moyens de paiement sont acceptés ?',
      a: `<p><strong>Aucun.</strong> Le solde est fait de crédits fictifs : aucun paiement n'est possible, aucun retrait non plus.</p>`,
    },
    {
      q: 'Vais-je recevoir ma carte si je demande la livraison ?',
      a: `<p><strong>Non</strong> : en démonstration, aucune carte n'existe et rien n'est expédié. La demande de livraison montre seulement le parcours : adresse, frais, suivi.</p>`,
    },
    {
      q: 'Où sont stockées les cartes ?',
      a: `<p>Nulle part : le coffre est un inventaire d'exemple, tenu dans ton navigateur. Il sert à montrer comment un vrai stock piloterait les tirages : une carte ne peut sortir que si elle est au coffre.</p>`,
    },
    {
      q: "Qu'est-ce qui est fictif dans cette démonstration ?",
      a: `<p>Le parcours est réel, le reste est simulé :</p>
          <ul><li>le solde (crédits fictifs, aucun paiement) ;</li><li>le coffre (un inventaire d'exemple, propre à ton navigateur) ;</li><li>les livraisons (rien n'est expédié) ;</li><li>la communauté (classement et sa dotation, dernières ouvertures, participants et ventes des giveaways, donc leurs lots débloqués, sont générés).</li></ul>
          <p>Les visuels et les cotes proviennent d'une base publique et sont indicatifs.</p>`,
    },
    {
      q: 'Le site est-il autorisé ?',
      a: `<p>${BRAND.name} est une <strong>maquette</strong> : rien n'y est vendu, et aucune autorité ne l'a autorisé, agréé ni certifié.</p>
          <p>En France, payer pour un tirage au sort dont le lot se revend contre de l'argent est un jeu d'argent et de hasard, interdit en dehors des opérateurs autorisés. Aucun agrément n'existe pour ce type de jeu. Le site ne sera donc pas ouvert en argent réel sous cette forme.</p>
          <p>Le détail est sur la page <a href="#/transparence">Transparence</a>.</p>`,
    },
    {
      q: 'Puis-je fixer des limites, faire une pause ou m’exclure ?',
      a: `<p>Oui, dans les <a href="#/parametres">paramètres</a> : limites de dépenses par jour, sur 7 jours et sur 30 jours, limite de recharge sur 30 jours, bilan de ton activité, rappel de session, pause (24 heures, 7 jours) et exclusion volontaire (de 30 jours à 12 mois).</p>
          <p>Une limite se <strong>resserre tout de suite</strong> et ne se <strong>relève qu'après ${RULES.limitRaiseDelayHours} heures</strong> : on ne desserre pas un garde-fou sur un coup de tête. Pause et exclusion ne se lèvent pas avant leur terme, même en réinitialisant la démo ; après une exclusion, la reprise est une décision de ta part, effective ${RULES.limitRaiseDelayHours} heures plus tard.</p>
          <p class="muted">En démonstration, ces garde-fous sont gardés dans ton navigateur : effacer les données du site les efface aussi.</p>`,
    },
    {
      q: 'Les retours ou les règles ont-ils changé ?',
      a: `<p>${changeSentence()}Chaque changement est daté dans l'<a href="#/transparence?historique=1">historique des règles et des retours</a>, et un contrôle automatique empêche d'en modifier un sans l'y inscrire. Les règles complètes tiennent en une page : <a href="#/regles">Règles du jeu</a>.</p>`,
    },
    {
      q: "Besoin d'aide ?",
      a: `<p>Écris-nous via le <a href="#/contact">formulaire de contact</a>. Si le jeu devient un problème pour toi ou un proche : Joueurs Info Service, <strong>09 74 75 13 13</strong> (appel non surtaxé), ou <a href="https://www.joueurs-info-service.fr" target="_blank" rel="noopener noreferrer">joueurs-info-service.fr</a>.</p>`,
    },
  ];
}
