# Spécification de l'équité de tirage (version 1)

Ce document décrit **exactement** comment Coffreo désigne la carte d'un tirage, et comment le refaire sans le code
du site. Tout y est vérifiable avec `openssl`, Python, ou le script `assets/verify.mjs` (Node, aucune dépendance).

Ce qui est prouvé, et ce qui ne l'est pas, est dit en dernière section : lis-la avant de conclure quoi que ce soit.

## 1. Les quatre objets

| Objet | Forme | Rôle |
| --- | --- | --- |
| Graine serveur | 64 caractères hexadécimaux (32 octets aléatoires), écrits en minuscules | La clé du calcul. Secrète tant qu'elle est en cours, révélée au renouvellement. |
| Empreinte | `SHA-256` de ces 64 caractères **lus comme du texte**, en hexadécimal | Publiée **avant** le premier tirage : la graine ne peut plus changer. |
| Graine client | 4 à 64 caractères ASCII imprimables, sans espace ni `:` | Choisie par le joueur (ou tirée au hasard). |
| Numéro (nonce) | Entier ≥ 0, qui monte de 1 à chaque tirage de la même graine serveur, tous jeux confondus | Rend chaque tirage différent. |

La graine serveur **suivante** est elle aussi engagée d'avance : son empreinte est affichée avant que le joueur choisisse
sa graine client. Au renouvellement, c'est elle qui prend le relais ; l'ancienne est révélée.

## 2. Du tirage au ticket

```
message   = graineClient + ":" + numéro + ":" + jeu
condensat = HMAC-SHA256( clé = graineServeur, message )        // hexadécimal, 64 caractères
n         = entier des 13 premiers caractères hexadécimaux du condensat   // 52 bits
ticket    = ⌊ n × 1 000 000 / 2^52 ⌋                                      // entier de 0 à 999 999
```

Trois précisions qui évitent les erreurs de reproduction :

1. **La clé est la graine lue comme texte** : ses 64 caractères, en ASCII. Elle n'est **pas** décodée en 32 octets. Avec
   `openssl`, c'est `-hmac '<graine>'` (et non `-macopt hexkey:<graine>`, qui donne un autre ticket).
2. Le jeu vaut `pack:<identifiant du pack>` (par exemple `pack:rosee`), `evolution` ou `cashback`.
3. Le calcul du ticket se fait en **entiers exacts** (`n × 1 000 000 >> 52`). Un calcul en virgule flottante donne le
   même résultat sauf dans des cas d'une rareté extrême : prends des entiers (BigInt en JavaScript, entiers natifs en Python).

### Vecteur de test

```
graine serveur  5607a5489a70a04b4e7b36e6bbced2c045774baaf53de4fc6e9c007dfa9142ac
                (= SHA-256 de « coffreo-vecteur-de-test »)
empreinte       3fbfe9c36868c7ccc3eeae0d2b1b214c35f3b3b211b01800ba847cc619514f85
graine client   vecteur-1
numéro          7
jeu             pack:rosee
message         vecteur-1:7:pack:rosee
condensat       26e2a9f1ce2694c028e46c22c6cd9c61e7b375187286a3996ed40d71b566635a
n               684079290573417        (0x26e2a9f1ce269)
ticket          151896
```

Avec `openssl` :

```bash
printf '%s' 'vecteur-1:7:pack:rosee' | openssl dgst -sha256 -hmac '5607a5489a70a04b4e7b36e6bbced2c045774baaf53de4fc6e9c007dfa9142ac'
# 26e2a9f1ce2694c028e46c22c6cd9c61e7b375187286a3996ed40d71b566635a
```

Avec Python :

```python
import hashlib, hmac
seed = '5607a5489a70a04b4e7b36e6bbced2c045774baaf53de4fc6e9c007dfa9142ac'
digest = hmac.new(seed.encode(), b'vecteur-1:7:pack:rosee', hashlib.sha256).hexdigest()
print((int(digest[:13], 16) * 1_000_000) >> 52)   # 151896
```

Piège classique : avec la clé décodée en octets (`bytes.fromhex(seed)`), le même message donne le ticket **212696**.
Si tu obtiens ce nombre, c'est la lecture de la clé qui diffère, pas le site.

Le script `node assets/verify.mjs --exemple` rejoue ce vecteur, et `npm run smoke` le contrôle à chaque modification.

## 3. Du ticket à la carte : la table de tirage

Chaque pack publie une **table** : la liste de ses cartes, de la plus rare à la plus commune, chacune avec une plage de
tickets `[de, à[`. Les plages se suivent sans trou ni recouvrement et couvrent exactement `[0, 1 000 000[`. Le ticket
désigne la carte dont la plage le contient.

- **Pack** : la carte dont `de ≤ ticket < à`.
- **Évolution** : réussite si `ticket < seuil`, le seuil (`chance × 1 000 000`, arrondi) étant celui affiché avant la tentative et noté dans le journal.
- **Roue du cashback** : le barème `[[multiplicateur, tickets], …]` est cumulé dans l'ordre ; le ticket tombe dans la première tranche dont le cumul le dépasse. Le barème est dans le journal exporté.

La table change dès qu'une carte entre au coffre ou en sort, **y compris par ton propre tirage** : la carte gagnée quitte
le coffre. Dans une commande de plusieurs packs, chaque tirage se fait donc sur sa propre table.

## 4. La racine de la table (arbre de Merkle)

Pour qu'une table ne puisse pas être « arrangée » après coup, elle est engagée par une **racine** de 64 caractères
hexadécimaux (affichée en entier sur la page du pack, les douze premiers servant de numéro de version). Chaque tirage
enregistre sa racine et un **chemin de preuve** : avec lui, on recalcule la racine à partir de la seule carte gagnée.

```
feuille = SHA-256( "L|" + id + "|" + cote + "|" + de + "|" + à )                       une par carte, dans l'ordre des tickets
nœud    = SHA-256( "N|" + feuilleGauche + "|" + feuilleDroite + "|" + de + "|" + à )   de = début de la gauche, à = fin de la droite
```

- `id` est l'identifiant de la carte (par exemple `sv3pt5-199`), `cote` la cote en centimes, `de` et `à` les bornes
  de la plage, écrits en décimal sans séparateur, le tout en UTF-8.
- À chaque niveau, les nœuds sont appariés deux par deux de gauche à droite ; un dernier nœud sans voisin passe tel quel
  au niveau suivant. La racine est le nœud du sommet.
- Le **chemin de preuve** liste, de la feuille à la racine, le frère rencontré à chaque niveau : `g:<empreinte>:<borne>`
  (frère à gauche, `borne` = son début) ou `d:<empreinte>:<borne>` (frère à droite, `borne` = sa fin), séparés par des virgules.

Pour vérifier : partir de la feuille, appliquer chaque étape (en refusant une borne qui ferait chevaucher les plages), et
contrôler qu'on arrive à la plage **0 à 1 000 000** avec la racine annoncée. Le chemin prouve ainsi trois choses à la fois :
la carte et sa plage étaient dans la table de cette racine, la plage touche celles de ses voisines, et la table couvre tous
les tickets sans trou.

### Vecteur de test de table

Cinq cartes `(id, cote, de, à)` : `(sv1-1, 450, 0, 300000)`, `(sv1-2, 300, 300000, 600000)`, `(sv1-3, 250, 600000, 800000)`,
`(sv1-4, 125, 800000, 950000)`, `(sv1-5, 90, 950000, 1000000)`. Racine :

```
acf4bfa3698db62de0446350b5b27ae62a35abdf5db20ee3eefaa1afe7164d91
```

## 5. Vérifier un journal

La page `#/equite` exporte le journal des tirages (JSON : tirages, graines révélées, barème de la roue, et `withheld`, voir plus bas). Puis :

```bash
node assets/verify.mjs journal.json
```

Pour chaque tirage dont la graine a été révélée, le script contrôle : l'empreinte de la graine, le ticket (HMAC et
arithmétique entière), la plage de la carte, la preuve d'inclusion dans la table, le seuil de l'Évolution ou le barème de
la roue, et l'absence de numéro en double. Le résultat attendu dépend du **jeu** du tirage (`pack:…`, `evolution`,
`cashback`), pas de ce que le journal veut bien contenir : un résultat, une plage ou un seuil retirés sont un écart.
Il n'utilise que `node:crypto` : il ne lit aucun fichier du site.

### Les verdicts d'un tirage

| Verdict | Quand | Compté |
| --- | --- | --- |
| `conforme` | Tous les contrôles passent, preuve d'inclusion comprise (ou, pour l'Évolution et la roue, le résultat découle du ticket). | « conforme(s) » |
| `conforme, sans preuve d'inclusion` | Tirage de **pack** d'avant l'enregistrement des preuves (voir ci-dessous) : le ticket se recalcule, mais rien ne prouve que la carte figurait dans la table annoncée. Toléré. | « conforme(s) sans preuve d'inclusion », à part |
| `ÉCART` | Un calcul diffère, un résultat manque, ou un tirage au format avec preuve n'a pas sa preuve. | « écart(s) » |
| `en cours` | La graine serveur n'est pas encore révélée : rien à contrôler. | « en attente » |

`Tout est conforme.` n'est écrit que s'il y a **au moins un tirage contrôlé**, et **ni écart, ni tirage en attente, ni tirage
sans preuve d'inclusion, ni tirage écarté de l'export** (`withheld`, ci-dessous). S'il en reste, le script le dit
(« Réserve : … ») au lieu de conclure. Un journal sans aucun tirage n'est jamais « conforme » : le script écrit « Aucun tirage
à contrôler dans ce fichier : rien n'a été vérifié. ». Code de sortie : `0` si aucun écart, `1` au moindre écart, `2` si le
fichier est illisible ou étranger ; lis le message final pour savoir si des tirages restent à part, ou si rien n'a été vérifié.

### Tirages écartés de l'export : le champ `withheld`

Un tirage dont la carte n'est pas encore retournée n'est pas exporté : le fichier citerait sa carte et sa plage, ce qui la
dévoilerait avant que le joueur l'ait vue. Pour que cette omission ne passe pas inaperçue, le journal porte un champ
**additif** `withheld` (entier, `0` s'il ne manque rien) : le nombre de tirages laissés de côté pour cette raison. Il ne dit ni
lesquels ni quelles cartes, et la `version` du format ne change pas : un lecteur qui l'ignore reste correct. Le script l'affiche
comme une réserve (« Réserve : N tirage(s) dont la carte est à révéler … ») et n'écrit pas « Tout est conforme. » tant qu'il est
positif. Le champ est déclaratif : sans serveur, rien n'empêche de le retirer du fichier. Il évite l'oubli involontaire, il ne
prouve pas l'exhaustivité. Une fois les cartes retournées, un nouvel export contient ces tirages et `withheld` retombe à `0`.

### Format du résultat d'un tirage de pack, et marque `pv`

Le résultat enregistré (`outcome`) d'un tirage de pack contient : `cardId`, `table` (les 12 premiers caractères de la racine),
`digest` (la racine, 64 caractères), `from` et `to` (plage de la carte), `value` (sa cote en centimes) et `proof` (le chemin de
preuve, § 4). Depuis que la preuve d'inclusion est obligatoire, il contient aussi **`pv`** : un entier, `1` pour ce format
(champ additif : un lecteur qui l'ignore reste correct).

- **`pv` présent** : la preuve est **obligatoire**. Si `proof`, `value` ou `digest` manquent (ou ont été retirés du journal),
  le tirage est un **écart**, jamais une tolérance.
- **`pv` absent** : tirage d'**avant** les preuves (ancien format). Il n'a ni `proof` ni `value`, et son `digest` est une
  empreinte à plat de la table, pas une racine d'arbre : elle ne se compare pas à la racine actuelle, et rien n'en prouve
  l'appartenance. Il est toléré (le ticket reste vérifiable) mais classé « conforme, sans preuve d'inclusion », et le site
  l'étiquette « Empreinte de la table (ancien format) » en disant « comparaison impossible » plutôt que « la table a changé ».

Limite assumée : sans serveur, rien n'empêche de supprimer `pv` en même temps que la preuve pour faire passer un tirage récent
pour un ancien. Ce tirage n'est alors **pas** déclaré « conforme » : il tombe dans la catégorie « sans preuve d'inclusion », que
le script compte à part et qui interdit « Tout est conforme. ».

## 6. Ce qui est prouvé, et ce qui ne l'est pas

**Prouvé, et vérifiable par n'importe qui :**

- le ticket d'un tirage découle de la graine serveur, de ta graine client et du numéro, et d'eux seuls ;
- la graine serveur n'a pas été changée après coup : son empreinte était affichée avant le tirage ;
- la carte reçue correspond à ce ticket dans la table de la racine enregistrée, et cette table couvre tous les tickets
  sans trou ni recouvrement : **pour les tirages au format avec preuve (`pv`)**. Les tirages d'avant (sans `pv`) ne
  bénéficient que des deux premiers points : ils sont dits « conformes, sans preuve d'inclusion » (§ 5).

**Non prouvé dans cette démonstration :**

- **Il n'y a pas de serveur.** La graine « serveur » est créée et gardée dans ton navigateur : elle est lisible avant sa
  révélation, par toi comme par n'importe quel script de la page. Rien n'empêche donc, ici, de fabriquer un journal qui
  passe tous les contrôles. La spécification et le vérificateur sont ceux d'un vrai service ; l'engagement, lui, n'est
  opposable que s'il est tenu par un serveur.
- **Aucune publication préalable horodatée.** Sur un vrai service, la racine de chaque table serait publiée et datée
  *avant* le tirage, puis archivée. Ici, la racine est affichée avant l'achat et refusée si elle change (verrou de table
  de la page du pack), mais la liste des racines n'est tenue nulle part ailleurs que sur ton appareil.
- **Les anciennes tables ne sont pas conservées**, seulement leur racine et le chemin de preuve de la carte tirée : on
  prouve que ta carte était dans la table de cette racine, pas ce que contenait le reste de la table.
- **Qualité du générateur** : HMAC-SHA256 est un choix courant et réputé, mais cette démonstration n'a fait l'objet
  d'aucun audit.
