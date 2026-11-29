// Pages légales PROVISOIRES.
// Ce sont des projets de texte : ils listent ce que chaque document définitif devra contenir, sans engager personne.
// Les textes définitifs sont à rédiger par un juriste une fois la société immatriculée et le modèle validé. Ce qui
// manque (société, hébergeur, médiateur…) est marqué « À compléter » : rien n'est inventé. Les réserves juridiques
// de fond sont dans docs/AUDIT_JURIDIQUE.md, pas dans ces pages publiques.

import { BRAND, RULES } from '../config.js';
import { esc } from '../format.js';
import { icon } from '../icons.js';
import { emptyState, note, pageHead } from '../ui/blocks.js';

const rate = Math.round(RULES.buybackRate * 100);
const laterRate = Math.round(RULES.buybackLaterRate * 100);

/** Section : [titre, texte, éléments à compléter (facultatif)]. */
const DOCS = {
  cgv: {
    title: 'Conditions générales de vente',
    sections: [
      ['Objet', "Vente en ligne de packs mystère contenant chacun une carte à collectionner physique, conservée par le vendeur jusqu'à sa livraison ou son rachat. Dans cette démonstration, rien n'est vendu : les crédits sont fictifs."],
      ['Produits et répartitions', 'Description des packs, paliers de cote et probabilités associées, publiées sur la page de chaque pack. Pour chaque carte : langue, version, état de l’exemplaire, authenticité ; le visuel est une image de référence, pas la photo de l’exemplaire.'],
      ['Prix', 'Prix en euros, toutes taxes comprises. Frais de livraison indiqués avant chaque achat.'],
      ['Commande et paiement', 'Création de compte, majorité vérifiée, récapitulatif avant validation, bouton indiquant l’obligation de payer, confirmation par e-mail avec les présentes conditions.', ['prestataire de paiement', 'moyens de paiement acceptés']],
      ['Conservation au coffre', "Conditions de garde, assurance, durée, propriété de la carte.", ['assureur et conditions de la garantie']],
      ['Livraison', `Zones desservies, délais annoncés (${RULES.shipping.fr.delay} en France), frais affichés avant validation. La perte et la casse sont à la charge du vendeur jusqu'à la remise du colis.`, ['transporteur']],
      ['Rachat', `Rachat à ${rate} % de la cote de référence pendant ${RULES.buybackLockMinutes} minutes après l'achat, ${laterRate} % ensuite. La cote de référence est le prix de vente moyen sur 30 jours relevé sur Cardmarket, abaissé par prudence (voir la FAQ). Le montant racheté est crédité sur le solde du joueur.`],
      ['Droit de rétractation', "Quatorze jours à compter de la réception de la carte ; tant qu'elle est au coffre, le délai n'a pas commencé. Aucune exception légale ne vise un bien tiré au sort : on ne peut pas y faire renoncer. Bouton de rétractation en ligne, formulaire type, remboursement sous quatorze jours."],
      ['Garanties légales', 'Garantie légale de conformité (deux ans) et garantie des vices cachés, avec l’encadré légal reproduit tel quel. Carte unique : remplacement si un exemplaire identique existe, remboursement sinon.'],
      ['Réclamations et médiation', 'Service client, puis médiateur de la consommation désigné (nom, adresse, site), gratuit pour le client.', ['médiateur de la consommation', 'adresse du service client']],
      ['Clôture du compte', 'Le solde déposé est reversé et les cartes sont livrées : une clôture ne confisque rien.'],
      ['Territoire', `Dans cette démonstration, la livraison (fictive) est proposée en ${RULES.shipping.fr.label} et en ${RULES.shipping.eu.label} ; aucune carte n'est expédiée. Le territoire de l'offre définitive (inscription, livraison, paiement) reste à fixer.`, ['territoire de l’offre']],
    ],
  },
  cgu: {
    title: "Conditions d'utilisation",
    sections: [
      ['Accès au service', `Service réservé aux personnes de ${RULES.minAge} ans ou plus ; un seul compte par personne.`],
      ['Compte', "Exactitude des informations, sécurité des identifiants, suspension et clôture."],
      ['Comportements interdits', 'Fraude, multi-comptes, automatisation, détournement des giveaways et du classement.'],
      ['Bonus et cashback', `Conditions de mise d'un bonus (${RULES.bonus.wagering} fois son montant), ordre de dépense (l'argent du joueur d'abord), cas de clôture d'un bonus, calcul et versement du cashback.`],
      ['Giveaways et classement', 'Règlement des tirages au sort, financement et déblocage des lots, conditions de participation, calcul de la dotation.'],
      ['Jeu responsable', `Limites de dépenses (par jour, sur 7 jours, sur 30 jours) et de recharge (sur 30 jours) : une baisse s'applique tout de suite, un relèvement ou un retrait attend ${RULES.limitRaiseDelayHours} heures. Rappel de session et bilan d'activité sur 7 et 30 jours. Pause (24 heures, 7 jours) et exclusion volontaire (30 jours à 12 mois) : elles suspendent achats, recharges, Évolution, roue et participations, ne se lèvent pas avant leur terme, et la reprise après une exclusion est une décision du joueur, effective ${RULES.limitRaiseDelayHours} heures plus tard. Ressources d'aide : Joueurs Info Service, 09 74 75 13 13 (appel non surtaxé). Dans cette démonstration, ces garde-fous sont gardés dans le navigateur ; sur un vrai service, ils seraient appliqués par le serveur.`],
      ['Propriété intellectuelle', "Marques et visuels des cartes appartenant à leurs titulaires ; absence d'affiliation."],
      ['Responsabilité', 'Disponibilité du service, évolution des cotes, limites de responsabilité.'],
    ],
  },
  confidentialite: {
    title: 'Politique de confidentialité',
    sections: [
      ['Responsable du traitement', 'Identité et coordonnées de la société, contact du délégué à la protection des données le cas échéant.', ['identité et coordonnées du responsable du traitement']],
      ['Données collectées', 'Compte, commandes, adresse de livraison, pièces justificatives (KYC), données de navigation.'],
      ['Finalités et bases légales', 'Exécution du contrat, obligations légales, intérêt légitime (lutte contre la fraude), consentement.'],
      ['Destinataires et transferts', 'Prestataires de paiement, de vérification d’identité, de transport et d’hébergement ; hébergeur des images de cartes. Pays de destination et garanties pour tout transfert hors de l’Union européenne.', ['liste des prestataires']],
      ['Durées de conservation', 'Par catégorie de données.', ['durées par catégorie']],
      ['Tes droits', 'Accès, rectification, effacement, limitation, opposition, portabilité, retrait du consentement, directives après décès ; comment les exercer ; réclamation auprès de la CNIL.'],
      ['Décisions automatisées', 'Aucun blocage de compte ni refus de paiement sans intervention humaine.'],
      ['Stockage local et traceurs', 'Clés enregistrées dans le navigateur, strictement nécessaires au fonctionnement ; consentement recueilli avant toute mesure d’audience non exemptée.'],
    ],
    extra: "Cette démonstration n'a pas de serveur : ton compte, ton solde fictif et les adresses que tu saisis restent dans le stockage local de ton navigateur, en clair. Aucun cookie, aucune mesure d'audience, aucune publicité. Seules les images des cartes viennent d'un service tiers (images.pokemontcg.io), qui reçoit donc ton adresse IP.",
  },
  mentions: {
    title: 'Mentions légales',
    sections: [
      ['Éditeur', `Aucune société n'édite ce site : c'est un projet de démonstration (« ${BRAND.company} »). Aucun siège, aucun numéro d'immatriculation.`, ['raison sociale', 'forme sociale et capital', 'RCS (ville et numéro)', 'numéro de TVA', 'adresse du siège']],
      ['Directeur de la publication', 'Aucun en démonstration.', ['nom du directeur de la publication']],
      ['Hébergeur', 'Aucun hébergeur n’est désigné pour une version publique.', ['nom, adresse et téléphone de l’hébergeur']],
      ['Contact', `Pas de contact en démonstration : le formulaire du site n'envoie rien, et l'adresse ${BRAND.email} est un exemple, sans boîte derrière.`, ['adresse e-mail et téléphone de contact']],
      ['Médiateur de la consommation', 'Aucun en démonstration, puisque rien n’est vendu.', ['nom, adresse et site du médiateur, avant toute vente']],
      ['Indépendance', `${BRAND.name} est un site indépendant. Il n'est ni édité, ni approuvé, ni parrainé par The Pokémon Company, Nintendo, Creatures Inc. ou GAME FREAK inc. Pokémon, les noms des Pokémon et des extensions sont des marques de leurs titulaires ; les illustrations des cartes leur appartiennent. Ils ne sont cités que pour désigner les cartes. Les packs sont composés par le site : ce ne sont ni des produits officiels ni des boosters scellés.`],
      ['Crédits', "Visuels et données de cartes : API Pokémon TCG (pokemontcg.io). Cotes : Cardmarket, via la même API. Icônes : Lucide (licence ISC). Polices : Unbounded et Manrope (licence OFL). Illustrations des packs : images générées par IA représentant des Pokémon, personnages appartenant à leurs titulaires. Logo : propre au site."],
    ],
  },
};

export default {
  title: (ctx) => (Object.hasOwn(DOCS, ctx.params.doc) ? DOCS[ctx.params.doc].title : 'Document introuvable'),
  render({ params }) {
    const doc = Object.hasOwn(DOCS, params.doc) ? DOCS[params.doc] : null;
    if (!doc) return emptyState({ iconName: 'file-text', title: 'Document introuvable', action: '<a class="btn btn--primary" href="#/">Accueil</a>' });
    return `
    ${pageHead({ icon: 'file-text', title: doc.title })}
    <div class="narrow">
      ${note('<strong>Projet de texte.</strong> Ce document indique ce que la version définitive devra couvrir. Il n’a aucune valeur contractuelle : ce site est une démonstration, sans société, sans paiement et sans vente. Ce qui manque est marqué « À compléter », rien n’est inventé.', 'warn')}
      ${doc.extra ? note(esc(doc.extra), 'demo') : ''}
      <section class="panel panel--pad prose">
        <ol class="legal">
          ${doc.sections
            .map(
              ([title, text, todo]) => `<li><h2>${esc(title)}</h2><p>${esc(text)}</p>${todo?.length ? `<p class="legal__todo"><span class="tag-todo">À compléter</span><span>${todo.map(esc).join(' · ')}</span></p>` : ''}</li>`,
            )
            .join('')}
        </ol>
      </section>
      <nav class="legal-nav" aria-label="Autres documents">
        <a class="btn btn--secondary btn--sm" href="#/regles">${icon('scale', { size: 15 })}Règles du jeu</a>
        ${Object.entries(DOCS)
          .filter(([key]) => key !== params.doc)
          .map(([key, d]) => `<a class="btn btn--secondary btn--sm" href="#/legal/${key}">${icon('file-text', { size: 15 })}${esc(d.title)}</a>`)
          .join('')}
      </nav>
    </div>`;
  },
};
