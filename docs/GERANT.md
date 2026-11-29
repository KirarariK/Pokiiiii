# Le site vu par son gérant

> **À lire d'abord.** L'audit du 27 novembre 2026 ([`AUDIT_JURIDIQUE.md`](AUDIT_JURIDIQUE.md)) conclut que ce modèle
> (tirage payant, rachat contre un solde retirable) est un jeu d'argent interdit en France et qu'aucun agrément
> n'existe pour lui. Ce document décrit donc l'économie d'une **démonstration** : il ne vaut pas plan de lancement.

Ce document passe chaque fonctionnalité au crible d'une seule question : **où
le site gagne-t-il, où peut-il perdre, et qu'est-ce qui l'en empêche ?** Chaque
réglage cité se change dans `js/config.js` ou `js/data/packs.js`, et chaque
garantie est vérifiée par `npm run smoke`.

Les chiffres se recalculent en direct dans l'espace admin, onglet **Pilotage**
(`#/admin/pilotage`), dont les hypothèses se règlent au curseur. Ceux de ce
document sont relevés sur le stock de démonstration : ils bougent avec le coffre.

## En deux minutes

- Un joueur qui **revend** sa carte coûte au site le retour affiché sur le
  pack, ni plus ni moins. Un joueur qui la **garde** coûte le prix auquel le
  site a acheté la carte. Tant que le site achète sous 90 % de la cote, une
  carte gardée rapporte plus qu'une carte revendue.
- Le premier levier n'est pas le jeu, c'est le **volume** (10 % de packs en
  plus : +2 761 € par mois), puis **l'approvisionnement** : acheter les cartes
  5 points moins cher rapporte +1 526 €, plus que baisser d'un point le retour
  de tous les packs (+1 130 €).
- Tout ce qui est rendu au joueur (cashback, classement, giveaways, bonus) est
  **indexé sur ce que le joueur rapporte**. Aucune récompense n'est un montant
  fixe sorti de la caisse.
- Aucun détour ne rend plus que la revente directe d'une carte, et un bonus
  joué coûte au moins le double de son montant, quel que soit le pack. Les
  tests le vérifient.
- **Le site ne vend que ce qu'il possède.** Une carte qui n'est pas au coffre
  ne peut sortir d'aucun pack, et un pack que le coffre ne permet pas de
  composer n'est pas en vente.
- Rien de ce qui rapporte ici n'est caché : le retour, les probabilités, les
  conditions de bonus et les marges de l'Évolution sont affichés avant de jouer.

## Le compte de résultat d'un mois

Hypothèses par défaut : 5 000 packs vendus, 65 % des cartes revendues pendant
la garantie, 10 % plus tard, 25 % gardées ou livrées, cartes achetées à 75 % de
leur cote, 3 % de frais sur les dépôts, 4 nouveaux déposants pour 100 packs,
6 000 € de frais fixes, TVA sur la marge.

| Poste | Montant | Part des ventes |
| --- | ---: | ---: |
| Ventes de packs | 168 400 € | 100 % |
| Coût des cartes (rachats versés, cartes sorties du stock) | −124 447 € | 73,9 % |
| **Marge de jeu** | **43 953 €** | **26,1 %** |
| Cashback | −2 268 € | 1,3 % |
| Dotation du classement | −1 890 € | 1,1 % |
| Cagnotte des giveaways | −965 € | 0,6 % |
| Bonus de premier dépôt | −1 200 € | 0,7 % |
| **Marge après fidélité** | **37 631 €** | **22,3 %** |
| Frais de paiement et fraude | −2 696 € | 1,6 % |
| TVA sur la marge | −7 325 € | 4,4 % |
| **Résultat avant frais fixes** | **27 610 €** | **16,4 %** |
| Frais fixes (équipe, coffre, assurance, outils, publicité) | −6 000 € | 3,6 % |
| **Résultat du mois** (avant impôt sur les sociétés) | **21 610 €** | **12,8 %** |

Seuil de rentabilité : **1 087 packs par mois**. Chaque pack vendu laisse
5,52 € en moyenne avant frais fixes.

Ce que ce compte ne dit pas : les frais fixes sont une hypothèse à remplacer
par les tiens, et **la TVA est comptée dans sa lecture la plus favorable**.

### La TVA décide du résultat

Le compte ci-dessus suppose le régime de la marge, calculée globalement sur le
mois : les ventes à perte (carte qui a coûté plus que le prix du pack)
compensent les autres. Ce n'est pas la méthode par défaut.

| Régime de TVA | TVA du mois | Résultat du mois |
| --- | ---: | ---: |
| Marge, calcul global du mois (hypothèse du modèle) | 7 325 € | 21 610 € |
| Marge, vente par vente (méthode par défaut) | 11 141 € | 17 794 € |
| TVA sur tout le prix | 28 067 € | 868 € |

Sous la méthode par défaut, le résultat perd un peu plus d'un sixième (−17,7 %) ;
sur le prix entier, il ne reste presque rien. Le régime applicable dépend de la
façon dont le rachat est qualifié (achat d'occasion à un particulier, annulation
de vente, ou jeu) : c'est la première question à poser à l'expert-comptable.
Le pilotage affiche les trois lectures côte à côte.

### Ce que change chaque hypothèse

| Scénario | Résultat avant frais fixes | Résultat du mois | Seuil |
| --- | ---: | ---: | ---: |
| Hypothèses par défaut | 27 610 € (16,4 %) | 21 610 € | 1 087 packs |
| Cartes achetées à 60 % de la cote | 32 187 € (19,1 %) | 26 187 € | 933 packs |
| Cartes achetées à 90 % de la cote | 23 032 € (13,7 %) | 17 032 € | 1 303 packs |
| Cartes achetées à la cote | 19 980 € (11,9 %) | 13 980 € | 1 502 packs |
| Toutes les cartes revendues aussitôt | 23 224 € (13,8 %) | 17 224 € | 1 292 packs |
| Toutes les cartes gardées | 38 375 € (22,8 %) | 32 375 € | 782 packs |
| Sans TVA sur la marge | 34 935 € (20,7 %) | 28 935 € | 859 packs |

### Les leviers, du plus rentable au moins rentable

| Mouvement | Effet sur le résultat du mois |
| --- | ---: |
| Vendre 10 % de packs en plus | +2 761 € |
| Acheter les cartes 5 points moins cher | +1 526 € |
| Baisser d'un point le retour de tous les packs | +1 130 € |
| Un point de frais de paiement en moins | +899 € |
| 5 points de cartes gardées en plus, plutôt que revendues aussitôt | +758 € |
| Un point de cashback moyen en moins | +378 € |

À lire ainsi : le retour a déjà été baissé nettement (de 86-90 % à 75-80 %) et les très gros
lots resserrés, pour que presque aucun joueur ne finisse gagnant au-delà de
quelques dizaines de packs ; en descendre encore rapporte, mais le joueur le voit
puisque le retour est affiché, et un retour trop bas fait fuir. Le cashback ne
pèse presque rien : inutile de le rogner.

### Le volume protège de la malchance

Le site paie des gros lots au hasard : à faible volume, un mois peut finir dans
le rouge même si le modèle est sain.

| Packs par mois | Résultat moyen | Mauvais mois (1 sur 20) | Mois déficitaires |
| ---: | ---: | ---: | ---: |
| 1 000 | −459 € | −1 913 € | 71,7 % |
| 2 000 | 5 050 € | 3 195 € | 0,0 % |
| 3 000 | 10 524 € | 8 115 € | 0,0 % |
| 5 000 | 21 542 € | 18 358 € | 0,0 % |
| 10 000 | 49 103 € | 44 962 € | 0,0 % |

Conséquence pratique : prévoir une réserve qui couvre plusieurs mauvais mois,
et ne pas lancer le Pack Joyau (lot de 927 €) avant d'avoir le volume
qui l'absorbe. Ces simulations supposent des tables fixes et des cotes
immobiles ; le stock (environ 73 000 € immobilisés pour le coffre d'exemple,
acheté à 75 % de la cote ; 97 000 € à la cote) et son réassort n'apparaissent
pas dans le compte : il faut les financer à part.

## Fonctionnalité par fonctionnalité

### Stock

- **Fuite fermée : promettre une carte qu'on n'a pas.** Chaque carte du
  catalogue (plus de 20 000) porte un état « au coffre ou non » et un nombre
  d'exemplaires, tenus dans l'espace admin. Seules les cartes au coffre entrent
  dans les tables de tirage, peuvent être visées en Évolution ou servir de lot.
- Une carte gagnée retire un exemplaire ; une carte rachetée, ou misée en
  Évolution, le remet. Les lots d'un giveaway en cours sont mis de côté : ils
  ne peuvent plus sortir d'un pack.
- Les probabilités sont recalculées à chaque mouvement pour que le retour reste
  sur la cible du pack. Si le coffre ne garnit pas au moins trois paliers, ou
  ne permet pas d'atteindre le retour annoncé, le pack passe en rupture : le
  site préfère ne pas vendre plutôt que vendre à un autre retour que celui affiché.
- L'admin peut retenir sa propre cote pour une carte (prix d'achat récent, état
  particulier) : c'est elle qui sert au calcul.
- **Au-delà de 1 000 € de cote, une carte n'entre dans aucun pack** : le dernier
  palier du Pack Joyau s'arrête à 1 000 € (sa carte la plus chère vaut 927 €).
  Dans le coffre d'exemple, c'est le cas d'une carte, Noctali VMAX (1 384,52 €) :
  elle ne peut sortir d'aucun pack, seule l'Évolution peut la donner. Pour la
  mettre en jeu, il faut relever le palier haut de Joyau dans `js/data/packs.js`,
  et accepter le gros lot qui va avec.

### Packs

Chaque pack a sa propre cible de retour (`target` dans `js/data/packs.js`). Les
petits packs margent plus : les coûts par opération y pèsent plus lourd, et
leurs acheteurs comparent moins les retours. Les gros packs margent moins :
c'est là que le joueur regarde le retour.

| Pack | Prix | Retour affiché | Marge de jeu | Résultat par pack | Si tout est revendu aussitôt |
| --- | ---: | ---: | ---: | ---: | ---: |
| Pack Rosée | 8,00 € | 76,0 % | 27,5 % | 1,50 € (18,8 %) | 1,31 € (16,3 %) |
| Pack Prisme | 18,00 € | 77,0 % | 26,6 % | 3,22 € (17,9 %) | 2,75 € (15,3 %) |
| Pack Orage | 28,00 € | 78,0 % | 25,7 % | 4,86 € (17,4 %) | 4,14 € (14,8 %) |
| Pack Millésime | 35,00 € | 77,0 % | 26,6 % | 6,30 € (18,0 %) | 5,40 € (15,4 %) |
| Pack Brasier | 45,00 € | 75,0 % | 28,5 % | 6,80 € (15,1 %) | 5,58 € (12,4 %) |
| Pack Canopée | 60,00 € | 78,0 % | 25,7 % | 10,43 € (17,4 %) | 8,88 € (14,8 %) |
| Pack Zénith | 120,00 € | 78,0 % | 25,7 % | 20,87 € (17,4 %) | 17,76 € (14,8 %) |
| Pack Joyau | 300,00 € | 80,0 % | 23,8 % | 48,35 € (16,1 %) | 40,44 € (13,5 %) |

Le Pack Brasier affiche le retour le plus bas parce que 5 % de son prix
financent son giveaway : lots compris, il rend 80 % (75 % + 5 %), autant que le
Pack Joyau et plus que les autres.

**Garde-fou.** Même dans le pire cas testé (tout revendu aussitôt, cashback au
plus haut, cartes achetées à la cote, 6 % de frais), chaque pack reste
bénéficiaire : 9,7 % au plus bas (TVA comptée dans sa lecture la plus favorable).

**À surveiller en production.** Les tables se recalculent seules quand le
stock bouge, mais sur les cotes enregistrées. Si le marché monte et que les
cotes ne sont pas mises à jour, le site donne plus que ce qu'il affiche. Il
faut rafraîchir les cotes chaque jour et archiver le contenu de chaque version
de table : la version et l'empreinte sont déjà notées avec chaque tirage, mais
la démonstration ne garde pas les anciennes tables, donc ne peut pas les rejouer.

### Rachat

- 90 % de la cote pendant 10 minutes après l'achat, 85 % ensuite. Le délai
  court depuis le tirage, pas depuis la révélation de la carte : une carte qui
  attend plus de dix minutes avant d'être ouverte a déjà perdu le tarif de 90 %.
- **Fuite fermée.** Avec un taux unique et sans limite de temps, le joueur
  détenait une option gratuite : garder la carte, attendre, et ne la revendre
  au site que si sa cote baissait. L'écart de 5 points paie ce risque, ainsi
  que la garde et l'assurance d'une carte qui dort au coffre.
- **Ce que le taux de rachat ne fait pas.** Le baisser n'augmente pas la marge
  sur les joueurs qui revendent : c'est le retour affiché qui la fixe. À retour
  égal, un taux de rachat plus bas oblige même à mettre plus de cote dans le
  pack, donc renchérit les cartes gardées.
- **Fuite fermée : la cote figée.** Une carte gardée restait rachetable à sa
  cote du jour du tirage, sans limite de durée : une option de vente gratuite
  dès que le marché baisse. Passé la garantie, rachat et mise en Évolution se
  comptent sur la plus basse des deux cotes, celle du tirage ou celle du jour.
- **En production.** Flux de cotes quotidien, rachats plafonnés par carte et
  par jour, validation à la main au-delà d'un seuil, durée de garde limitée.

### Évolution

- Chance = cote misée ÷ cote visée × (1 − marge). La marge va de 10 % pour la
  plus petite marche à 18 % pour les plus grands écarts : plus le joueur vise
  haut, plus le site est exposé à un gros lot, plus il se rémunère.
- Aucun mouvement d'argent : en moyenne, le site doit moins de cartes après
  qu'avant. C'est le seul jeu qui réduit ce que le site doit sans sortie de caisse.
- **Fuite fermée : le détour par l'Évolution.** Une carte gagnée ouvrait une
  garantie neuve à 90 % : hors garantie, miser puis revendre rendait 85,07 % de
  la cote, contre 85 % en revente directe. La carte gagnée hérite désormais de
  la garantie de la carte misée : le détour rend au mieux 76,5 % (85 % × (1 − 10 %),
  cashback non compris).
- L'Évolution ne fait pas avancer le déblocage d'un bonus : elle coûte trop peu
  pour cela.

### Cashback et badges

- **Fuite fermée.** La récompense quotidienne gratuite distribuait de l'argent
  à des comptes qui ne jouaient pas. Elle est remplacée par un cashback : 4 % à
  12 % de la **marge théorique** du site sur les mises du joueur, selon son badge.
- Il est plafonné par construction : le site ne peut pas rendre plus qu'il n'a
  gagné en moyenne sur ce joueur. Coût : 1,3 % des ventes (il suit la marge du
  site, nettement plus haute depuis que les retours sont à 75-80 %).
- **Fuite fermée : le cashback d'un bonus.** Le cashback est de l'argent
  retirable. Calculé aussi sur la part d'une mise payée avec un bonus, il
  transformait un bonus perdu en argent propre. Il ne porte plus que sur la part
  payée avec l'argent du joueur (achat mixte et mise d'Évolution compris) ; la
  part de bonus fait quand même avancer l'XP et le classement.
- La roue qui multiplie la cagnotte (×0,5 à ×5) a une moyenne de exactement ×1 :
  elle donne du jeu sans rien coûter, et son tirage est vérifiable.
- L'XP suit la marge, pas la mise : 1 € misé sur un pack à 20 % de marge
  rapporte 2 XP, 2,5 XP à 25 %. Un joueur ne monte pas en badge en faisant
  tourner des mises sur le jeu le moins margé.

### Bonus

- Premier dépôt : 10 % du montant, 50 € au plus, **à jouer 10 fois**.
- **Fuite fermée : le bonus gagnant sur les gros packs.** À 22,4 % de marge
  moyenne (de 20 % à 25 % selon le pack), jouer un bonus 10 fois le fait reperdre
  en moyenne 224 % de son montant, et au moins 200 % sur le pack le plus
  généreux (Joyau). Avant le resserrement des retours, ce pack (8 % de marge) ne
  faisait reperdre que 80 %, et l'audit a mesuré un gain de 9 € par compte. Les
  mises sont donc pondérées par la marge : un pack compte en entier à partir de
  12 % de marge, au prorata en dessous. Jouer un bonus coûte au moins 120 % de son
  montant sur tous les packs, et 200 % avec les retours actuels : aujourd'hui les
  huit packs dépassent 12 % de marge et comptent tous en entier, la pondération
  n'est plus qu'un garde-fou. Le compte de résultat retient le bonus quand même
  en entier, comme un coût d'acquisition.
- **Fuite fermée : le bonus qui ressort.** Les fonds de bonus sont suivis à
  part. L'argent du joueur est joué en premier ; une carte payée en partie avec
  un bonus garde cette part, sa revente retourne aux fonds de bonus dans la
  même proportion, et elle ne peut pas être expédiée avant la fin du bonus. La
  part de bonus d'une commande est portée par le moins de cartes possible : un
  reste de bonus ne retient plus toute une commande. Les frais de livraison ne
  se paient pas avec un bonus.
- **Un bonus ne bloque jamais le reste du solde.** Seul le bonus est soumis à
  condition.
- Un bonus se clôt toujours : joué, épuisé (moins d'un euro et plus de carte
  payée avec), ou bloqué (plus de quoi acheter un pack, coffre vide).
- **Le crédit de bienvenue de la démo est à couper.** Un bonus sans dépôt de
  100 € se joue comme les autres : 1 000 € de mises à faire, sans cashback sur
  la part de bonus. Mesuré avec le vrai store, sans aucun dépôt, il rapporte au
  joueur **0,07 € par compte** quand il est joué prudemment (Pack Rosée seul,
  400 comptes), mais **environ 12 €** quand il est joué sur le pack le plus cher
  que le solde permet (11,6 € ± 1,4 sur 2 400 comptes ; 8 € avec le seul Pack
  Orage et 13 € sur le pack au meilleur retour abordable, sur 1 200 comptes
  chacun). Ce gain vient de 6,5 % des comptes seulement, qui vont au bout des
  mises et repartent avec 180 € en moyenne ; les autres perdent tout le bonus.
  Quand le cashback portait aussi sur la part de bonus, le même crédit rapportait
  6,0 € par compte avec le seul Pack Rosée et 16,4 € ± 1,9 sur le pack le plus
  cher (même mesure, code d'avant). Il coûte donc encore quelque chose, il attire
  les comptes multiples, et « Réinitialiser la démo » (Paramètres) puis une
  nouvelle inscription redonnent 100 € : `welcomeCredit` doit valoir 0. Tout
  bonus devrait aussi être annulé par un retrait avant la fin des mises, et son
  gain plafonné.

### Giveaways

- **Fuite fermée.** Des lots annoncés à l'avance sont une dette, que les ventes
  suivent ou non. Désormais 5 % du prix de chaque pack événement alimentent une
  cagnotte, et les lots se débloquent du moins coté au plus coté. Le site ne
  met jamais en jeu un lot que les ventes n'ont pas payé.
- Seuls les lots débloqués à la clôture sont tirés au sort. C'est affiché, avec
  le nombre de packs qui manque pour le suivant. La cagnotte est plafonnée à la
  valeur des lots : une fois tous les lots débloqués, elle ne grossit plus, et
  **le surplus n'est pas reporté** sur le giveaway suivant (chaque mois repart
  de ses seules ventes). Les 5 % ne sont donc pas toujours entièrement reversés :
  le modèle de marge les compte en entier (hypothèse prudente), et la page du
  giveaway le dit. Reporter le surplus serait possible (reliquat du mois
  précédent ajouté à la cagnotte), mais ajouterait un mécanisme à un modèle de
  ventes simulées : le choix est de ne pas le promettre.
- **Corrigé.** La liste des lots est dimensionnée sur les ventes attendues
  (environ 500 packs événement par mois, soit 1 125 € de cagnotte) : sept lots
  de 135 à 203 €. Avant l'audit, le premier lot (1 509 €) demandait 2 466 packs :
  un gros lot que le volume ne peut pas atteindre est un appât, même affiché
  honnêtement.

### Classement

- **Fuite fermée.** La dotation n'est plus un montant fixe : c'est 5 % de la
  marge du mois, partagés entre les dix premiers. Un mois creux coûte peu.
- Seuls les achats de packs donnent des points. Les rachats en donnaient aussi,
  ce qui récompensait l'opération qui coûte le plus au site.
- Le premier touche 35 % de la dotation, soit moins de 2 % de la marge du mois.
  Acheter sa place coûte presque toujours plus qu'elle ne rapporte ; ce n'est
  faux que si le classement est très peu disputé, et sans coût pour le site.

### Livraison

- Forfait par envoi, supplément par carte, et **1 % d'envoi en valeur déclarée**
  sur la cote expédiée au-delà de 50 €. Sans lui, envoyer une carte à 1 000 €
  pour 4,90 € aurait coûté bien plus que le forfait. Le risque de perte ou de
  casse reste au vendeur jusqu'à la remise : ce n'est pas une assurance vendue
  au client.
- Objectif : ni gain ni perte. Le barème est à caler sur les tarifs réels du
  transporteur.

### Solde et retrait

- **À revoir entièrement.** Un solde rechargé par carte, gardé par le site et
  retirable en euros est une activité réservée aux établissements agréés. La
  démonstration ne propose donc aucun retrait.
- Schéma le plus simple pour un vrai service : pas de solde, paiement à chaque
  achat, identité vérifiée avant le premier paiement.

## Ce que dit la vérification du 28 novembre 2026

Une vérification indépendante a rejoué le vrai code (`store.js`, `catalog.js`,
tirage vérifiable) plutôt qu'un modèle : achats, reventes, Évolution, roue,
cashback, bonus. Elle n'a trouvé aucun chiffre affiché faux et aucun mécanisme
trompeur. Les mesures ci-dessous ont été refaites sur le code actuel : chaque
carte tirée est revendue aussitôt à 90 %, avec le vrai store.

**Les retours mesurés sont les cibles.** Sur 1 648 000 packs (16 000 par pack en
achats un par un, de 120 000 à 320 000 par pack en achats par dix), aucun retour
ne s'écarte de sa cible au-delà du bruit statistique : le pire écart vaut 1,7
écart-type, et la somme des carrés des écarts réduits est de 13,3 pour 16
mesures (16 attendus).

| Pack | Cible | Mesuré, achats un par un | Mesuré, achats par dix |
| --- | ---: | ---: | ---: |
| Pack Rosée | 76,0 % | 75,38 % ± 0,41 | 75,99 % ± 0,13 |
| Pack Prisme | 77,0 % | 78,02 % ± 0,76 | 77,18 % ± 0,17 |
| Pack Orage | 78,0 % | 78,12 % ± 0,59 | 78,04 % ± 0,13 |
| Pack Millésime | 77,0 % | 77,20 % ± 0,63 | 77,03 % ± 0,20 |
| Pack Brasier | 75,0 % | 75,33 % ± 0,52 | 74,72 % ± 0,16 |
| Pack Canopée | 78,0 % | 78,63 % ± 0,52 | 78,18 % ± 0,16 |
| Pack Zénith | 78,0 % | 78,36 % ± 0,51 | 77,91 % ± 0,18 |
| Pack Joyau | 80,0 % | 79,73 % ± 0,41 | 80,10 % ± 0,15 |

**Acheter un par un ou par dix, c'est pareil.** Les deux colonnes tombent sur la
même cible. Dans une commande x10, le coffre est recalibré à chaque tirage :
l'espérance de chacun des dix tirages, stock reconstitué tirage par tirage, vaut
la cible à 0,001 % près, aux dix positions. Et la part de joueurs en gain
calculée sur de vraies commandes x10 ne diffère de celle de tirages
indépendants que de 0,3 point au plus.

**Part de joueurs qui finissent en gain**, en revendant aussitôt à 90 % (sans
cashback). La colonne « 1 pack » est le chiffre exact de « Rachat ≥ prix » ;
les autres sont simulées sur la table de chaque pack.

| Pack | Après 1 pack | Après 10 packs | Après 50 packs | Après 200 packs |
| --- | ---: | ---: | ---: | ---: |
| Pack Rosée | 14,1 % | 7,9 % | 0,7 % | 0,0 % |
| Pack Prisme | 16,0 % | 19,8 % | 5,3 % | 0,1 % |
| Pack Orage | 17,7 % | 15,1 % | 3,1 % | 0,0 % |
| Pack Millésime | 18,0 % | 16,2 % | 3,4 % | 0,0 % |
| Pack Brasier | 16,4 % | 11,9 % | 1,0 % | 0,0 % |
| Pack Canopée | 19,1 % | 14,1 % | 1,6 % | 0,0 % |
| Pack Zénith | 17,2 % | 13,9 % | 1,4 % | 0,0 % |
| Pack Joyau | 22,5 % | 11,7 % | 0,6 % | 0,0 % |

- À 10 packs, de 7,9 % à 19,8 % des joueurs sont en gain ; à 50 packs, de 0,6 %
  à 5,3 % ; à 200 packs, 0,1 % au plus. Le cashback des badges 1 à 4 ajoute de
  0,3 à 1,6 point à 10 et 50 packs, et laisse 0,2 % au plus à 200 packs.
- En revendant après dix minutes (85 %), c'est de 5,6 % à 15,9 % à 10 packs, de
  0,1 % à 2,4 % à 50 packs, 0,0 % à 200.
- À court terme, le pack où l'on finit le plus souvent en gain est Prisme, pas
  le plus généreux : Joyau (80 %) est à 11,7 % à 10 packs. Ce qui compte alors
  est la dispersion des gains, pas le retour moyen.
- **Le chiffre à lire est « Rachat ≥ prix ».** « Cote ≥ prix » (19,2 % à 25,4 %)
  compare la cote au prix ; le rachat, lui, rend 90 % de la cote. La vraie chance
  de récupérer sa mise en revendant est de 14,1 % à 22,5 %, et de 11,9 % à
  17,8 % après dix minutes ; la perte réelle touche de 77,5 % à 85,9 % des
  tirages. Le site affiche désormais les deux.

**Aucune stratégie ne gagne en moyenne**, sauf le crédit de bienvenue (voir Bonus).
Revendre aussitôt, cashback du badge maximum compris, plafonne à 82,4 % de la
mise (Pack Joyau) ; l'Évolution rend au plus 90 % de la cote misée ; la roue
vaut ×1 en moyenne ; le bonus de premier dépôt est négatif pour le joueur (mesuré
sans crédit de bienvenue, en jouant le pack au meilleur retour abordable, ou le
Pack Joyau pour 500 € : −5,9 € pour 20 € déposés, −14,8 € ± 2,2 pour 100 €,
−57 € ± 13 pour 500 €).

Les écarts relevés par cette vérification ont été traités ensuite : le site
affiche « Rachat ≥ prix » à côté de « Cote ≥ prix », le vérificateur de l'Équité
restitue le résultat enregistré d'un tirage passé, et le cashback ne porte plus
sur la part de bonus.

## Ce que le site s'interdit

Chaque point ci-dessous rapporterait à court terme. Tous exposent à une
sanction ou à des impayés, et le compte de résultat montre qu'aucun n'est
nécessaire.

- Fabriquer des « presque-victoires » sur la roulette, ou présenter une perte
  comme un gain.
- Cacher une probabilité, un retour théorique ou une condition de bonus.
- Afficher de faux gagnants, de faux compteurs ou de fausses urgences.
- Bloquer l'argent déposé derrière un bonus.
- Relancer un joueur en pause, ou lui laisser lever sa pause.
- Fêter, ou compter comme un gain, une carte dont le rachat immédiat rend moins
  que le prix payé : l'ouverture ne fête une carte que si cote × 90 % atteint le
  prix du pack, et le récapitulatif ne passe en vert que si le rachat de toute
  la commande rend au moins ce qu'elle a coûté.
- Rendre un retrait plus difficile qu'un dépôt.
- Accepter un joueur sans avoir vérifié son âge.

## Contrôles à mettre en place au lancement

Ce sont eux qui évitent les pertes qu'aucune règle de jeu ne couvre.

- **Cotes** : mise à jour quotidienne, alerte sur les cartes dont la cote a
  bougé de plus de quelques points.
- **Stock** : inventaire tenu côté serveur et partagé par tous les joueurs,
  rapproché du coffre physique à intervalle fixe ; chaque version de table archivée.
- **Fraude au paiement** : authentification forte sur chaque paiement, suivi
  du taux d'impayés et de litiges.
- **Comptes multiples** : un bonus par personne et par moyen de paiement,
  identité vérifiée avant qu'un bonus devienne retirable.
- **Réserve** : de quoi couvrir plusieurs mauvais mois et le plus gros lot en jeu.
- **Tableau de bord** : ventes, marge de jeu réelle contre marge théorique
  (un écart durable signale une table mal calibrée ou une fraude), part des
  cartes revendues, coût de la fidélité rapporté à la marge, dépôt moyen,
  taux d'impayés, plus gros gagnants du mois.
- **Jeu responsable** : limites, pause et auto-exclusion appliquées côté
  serveur. Un joueur qui se met en difficulté finit en impayé ou en litige.

## Points à faire valider

Ils ont été instruits le 27 novembre 2026 : voir [`AUDIT_JURIDIQUE.md`](AUDIT_JURIDIQUE.md)
(jeux d'argent, consommation, paiements, fiscalité, données, propriété
intellectuelle, autres pays) et [`AUDIT_PROJET.md`](AUDIT_PROJET.md) (code,
sécurité, accessibilité, économie, originalité). En résumé : le modèle décrit
ici ne peut pas être exploité en argent réel en France ; la voie défendable est
une boutique à prix fixe avec tirages promotionnels.

## Pistes suivantes

1. **Boutique à prix fixe avec tirages promotionnels.** Le client choisit sa
   carte et la paie au prix du marché ; des tirages accessoires, dotés par le
   budget marketing, animent le site. C'est la seule piste qui a un ancrage
   légal en France, et elle réutilise le stock, le catalogue, l'admin et le
   tirage vérifiable.
2. **Collections à compléter.** Elles donnent une raison de garder les cartes.
3. **Vente entre joueurs.** Le site encaisserait pour le compte d'un tiers :
   c'est un service de paiement, à ne faire qu'avec un établissement agréé.

Écartés : les duels de packs (mises entre joueurs, donc jeu d'argent
caractérisé) et toute variante qui garde un rachat en argent.
