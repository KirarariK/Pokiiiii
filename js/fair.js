// Équité prouvable (« provably fair »).
//
// Chaque tirage est déterminé par trois valeurs :
//   - une graine serveur, tenue secrète mais dont l'empreinte SHA-256 est
//     publiée AVANT le tirage (le serveur ne peut donc plus la changer) ;
//   - une graine client, choisie par le joueur ;
//   - un compteur (nonce) qui augmente de 1 à chaque tirage.
// ticket = HMAC-SHA256(graine serveur, "graine client:nonce:jeu") ramené à un
// entier entre 0 et 999 999. Quand le joueur renouvelle ses graines, l'ancienne
// graine serveur est révélée : il peut recalculer tous ses tirages passés.
//
// La table de tirage de chaque pack est engagée par une RACINE : l'arbre de
// Merkle de ses cartes (voir plus bas). Chaque tirage garde la preuve que sa
// carte et sa plage de tickets figuraient dans la table de cette racine.
//
// La spécification exacte (formats, arithmétique, vecteurs de test) est dans
// docs/EQUITE_SPEC.md ; assets/verify.mjs la refait sans aucun code du site.
//
// DÉMO : la graine serveur est créée et stockée dans le navigateur, donc lisible.
// En production elle ne quitte jamais le serveur tant qu'elle est active.
//
// SHA-256 et HMAC sont écrits ici en JavaScript synchrone pour que le tirage
// reste immédiat ; scripts/smoke.mjs les compare à l'implémentation de Node.

export const TICKETS = 1_000_000;

const K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

const rotr = (x, n) => (x >>> n) | (x << (32 - n));

/** Tableau de travail du SHA-256, réutilisé d'un appel à l'autre (le calcul est synchrone, jamais réentrant). */
const W = new Uint32Array(64);

/** SHA-256 d'un tableau d'octets. @returns {Uint8Array} 32 octets */
export function sha256(bytes) {
  const bitLen = bytes.length * 8;
  const padded = new Uint8Array((((bytes.length + 8) >> 6) + 1) << 6);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(padded.length - 8, Math.floor(bitLen / 0x100000000));
  view.setUint32(padded.length - 4, bitLen >>> 0);
  // Variables locales plutôt qu'un tableau déstructuré : l'arbre de Merkle des tables fait des milliers de hachages.
  let h0 = 0x6a09e667, h1 = 0xbb67ae85, h2 = 0x3c6ef372, h3 = 0xa54ff53a, h4 = 0x510e527f, h5 = 0x9b05688c, h6 = 0x1f83d9ab, h7 = 0x5be0cd19;
  const w = W;
  for (let off = 0; off < padded.length; off += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(off + i * 4);
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, hh = h7;
    for (let i = 0; i < 64; i++) {
      const s1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const t1 = (hh + s1 + ch + K[i] + w[i]) >>> 0;
      const s0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (s0 + maj) >>> 0;
      hh = g;
      g = f;
      f = e;
      e = (d + t1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (t1 + t2) >>> 0;
    }
    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + hh) >>> 0;
  }
  const out = new Uint8Array(32);
  const outView = new DataView(out.buffer);
  [h0, h1, h2, h3, h4, h5, h6, h7].forEach((v, i) => outView.setUint32(i * 4, v));
  return out;
}

const encoder = new TextEncoder();
const utf8 = (str) => encoder.encode(str);
const HEX = Array.from({ length: 256 }, (_, i) => i.toString(16).padStart(2, '0'));
const toHex = (bytes) => {
  let out = '';
  for (let i = 0; i < bytes.length; i++) out += HEX[bytes[i]];
  return out;
};

/** Empreinte SHA-256 d'une chaîne, en hexadécimal. */
export const sha256Hex = (str) => toHex(sha256(utf8(str)));

/** HMAC-SHA256(clé, message), en hexadécimal. */
export function hmacHex(key, message) {
  let k = utf8(key);
  if (k.length > 64) k = sha256(k);
  const ipad = new Uint8Array(64).fill(0x36);
  const opad = new Uint8Array(64).fill(0x5c);
  k.forEach((b, i) => {
    ipad[i] ^= b;
    opad[i] ^= b;
  });
  const msg = utf8(message);
  const inner = new Uint8Array(64 + msg.length);
  inner.set(ipad);
  inner.set(msg, 64);
  const innerHash = sha256(inner);
  const outer = new Uint8Array(96);
  outer.set(opad);
  outer.set(innerHash, 64);
  return toHex(sha256(outer));
}

/** 2^26 : on coupe les 52 bits du condensat en deux moitiés pour que tout le calcul reste exact en virgule flottante. */
const HALF = 67_108_864;

/**
 * Condensat HMAC (hexadécimal) -> ticket, en arithmétique entière exacte :
 * ticket = ⌊ n × 1 000 000 / 2^52 ⌋ où n est l'entier des 13 premiers chiffres hexadécimaux.
 * (Équivalent à `(BigInt('0x' + digest.slice(0, 13)) * 1000000n) >> 52n`, que scripts/smoke.mjs compare.)
 */
export function digestToTicket(digest) {
  const n = Number.parseInt(digest.slice(0, 13), 16); // < 2^52 : exact
  const hi = Math.floor(n / HALF);
  const lo = n - hi * HALF;
  return Math.floor((hi * TICKETS + Math.floor((lo * TICKETS) / HALF)) / HALF);
}

/** Message signé pour un tirage : « graine client:numéro:jeu ». */
export const rollMessage = (clientSeed, nonce, game) => `${clientSeed}:${nonce}:${game}`;

/** Ticket d'un tirage : entier dans [0, TICKETS). La clé du HMAC est la graine serveur lue comme TEXTE (ses 64 caractères), non décodée. */
export function ticketFor(serverSeed, clientSeed, nonce, game) {
  return digestToTicket(hmacHex(serverSeed, rollMessage(clientSeed, nonce, game)));
}

/**
 * Vecteur de test public (docs/EQUITE_SPEC.md) : n'importe quel outil HMAC-SHA256 doit retrouver ces valeurs.
 * La graine est le SHA-256 de « coffreo-vecteur-de-test » ; `wrongTicket` est ce que donne l'erreur la plus
 * courante (clé décodée en octets au lieu d'être lue comme texte).
 */
export const TEST_VECTOR = {
  serverSeed: '5607a5489a70a04b4e7b36e6bbced2c045774baaf53de4fc6e9c007dfa9142ac',
  serverHash: '3fbfe9c36868c7ccc3eeae0d2b1b214c35f3b3b211b01800ba847cc619514f85',
  clientSeed: 'vecteur-1',
  nonce: 7,
  game: 'pack:rosee',
  message: 'vecteur-1:7:pack:rosee',
  digest: '26e2a9f1ce2694c028e46c22c6cd9c61e7b375187286a3996ed40d71b566635a',
  ticket: 151_896,
  wrongTicket: 212_696,
};

function randomHex(bytes) {
  const buf = new Uint8Array(bytes);
  crypto.getRandomValues(buf);
  return toHex(buf);
}

export const newServerSeed = () => randomHex(32);
export const newClientSeed = () => randomHex(8);

/** Une graine client acceptable : 4 à 64 caractères imprimables sans deux-points. */
export const isValidClientSeed = (seed) => typeof seed === 'string' && /^[\x21-\x39\x3b-\x7e]{4,64}$/.test(seed);

/* ------------------------------------------------------- table de tirage prouvée */
//
// La table d'un pack (cartes, cotes, plages de tickets) est engagée par une racine : l'empreinte de tête
// d'un arbre de Merkle « à plages ». Chaque tirage garde la preuve que sa carte et sa plage en font partie,
// et n'importe qui peut refaire le calcul avec assets/verify.mjs.
//
//   feuille  = SHA-256( "L|" id "|" cote "|" de "|" à )                       une par carte, dans l'ordre des tickets
//   nœud     = SHA-256( "N|" feuille_gauche "|" feuille_droite "|" de "|" à )   « de » = début de la gauche, « à » = fin de la droite
//
// À chaque niveau, les nœuds sont appariés deux par deux, de gauche à droite ; un dernier nœud sans voisin
// passe tel quel au niveau suivant. Comme les plages sont dans les nœuds, la preuve d'une carte montre aussi que
// sa plage touche celle de ses voisines et que l'ensemble couvre exactement [0, 1 000 000[ sans trou.

/** Une carte de la table, telle qu'elle entre dans l'arbre. @typedef {{ id: string, value: number, from: number, to: number }} TableEntry */

const leafHash = (e) => sha256Hex(`L|${e.id}|${e.value}|${e.from}|${e.to}`);
const nodeHash = (left, right, from, to) => sha256Hex(`N|${left}|${right}|${from}|${to}`);

/** Plage [de, à[ du nœud d'indice `i` au niveau `k` : les feuilles i·2^k à (i+1)·2^k − 1. */
const nodeSpan = (entries, k, i) => [entries[i * 2 ** k].from, entries[Math.min((i + 1) * 2 ** k, entries.length) - 1].to];

/**
 * Arbre de Merkle d'une table.
 * @param {TableEntry[]} entries  cartes dans l'ordre des tickets
 * @returns {{ root: string, levels: string[][], entries: TableEntry[] }}  racine vide si la table est vide
 */
export function merkleTree(entries) {
  const levels = [entries.map(leafHash)];
  for (let k = 0; levels[k].length > 1; k++) {
    const prev = levels[k];
    const next = [];
    for (let i = 0; i < prev.length; i += 2) {
      if (i + 1 >= prev.length) next.push(prev[i]);
      else next.push(nodeHash(prev[i], prev[i + 1], nodeSpan(entries, k, i)[0], nodeSpan(entries, k, i + 1)[1]));
    }
    levels.push(next);
  }
  return { root: levels[levels.length - 1][0] || '', levels, entries };
}

/** Chemin de preuve d'une carte : les frères rencontrés de la feuille à la racine. */
export function merkleProof(tree, index) {
  const steps = [];
  for (let k = 0; k < tree.levels.length - 1; k++) {
    const i = Math.floor(index / 2 ** k);
    const j = i ^ 1;
    if (j >= tree.levels[k].length) continue; // nœud sans voisin : il remonte tel quel
    const [from, to] = nodeSpan(tree.entries, k, j);
    steps.push(j < i ? { side: 'g', hash: tree.levels[k][j], bound: from } : { side: 'd', hash: tree.levels[k][j], bound: to });
  }
  return steps;
}

/** Forme enregistrée d'un chemin : « g:empreinte:borne,d:empreinte:borne » (g = frère à gauche, d = à droite). */
export const formatProof = (steps) => steps.map((s) => `${s.side}:${s.hash}:${s.bound}`).join(',');

/** Chemin enregistré -> liste d'étapes, ou null s'il est mal formé. Le chemin vide (table d'une seule carte) est valable. */
export function parseProof(text) {
  if (text === '') return [];
  if (typeof text !== 'string' || !/^[gd]:[0-9a-f]{64}:\d{1,7}(,[gd]:[0-9a-f]{64}:\d{1,7})*$/.test(text)) return null;
  return text.split(',').map((part) => {
    const [side, hash, bound] = part.split(':');
    return { side, hash, bound: Number(bound) };
  });
}

/**
 * Recalcule la racine à partir d'une carte et de son chemin, et contrôle que la plage obtenue est toute la table.
 * @param {TableEntry} leaf
 * @param {string} proof  chemin enregistré
 * @param {string} root   racine annoncée
 * @returns {{ ok: boolean, reason: string, root: string }}
 */
export function merkleVerify(leaf, proof, root) {
  const steps = parseProof(proof);
  if (!steps) return { ok: false, reason: 'chemin de preuve illisible', root: '' };
  let { from, to } = leaf;
  if (!(Number.isInteger(from) && Number.isInteger(to) && from >= 0 && to > from && to <= TICKETS)) return { ok: false, reason: 'plage de la carte impossible', root: '' };
  let hash = leafHash(leaf);
  for (const s of steps) {
    if (s.side === 'g') {
      if (!(s.bound < from)) return { ok: false, reason: 'la plage du voisin de gauche chevauche celle de la carte', root: '' };
      hash = nodeHash(s.hash, hash, s.bound, to);
      from = s.bound;
    } else {
      if (!(s.bound > to && s.bound <= TICKETS)) return { ok: false, reason: 'la plage du voisin de droite chevauche celle de la carte', root: '' };
      hash = nodeHash(hash, s.hash, from, s.bound);
      to = s.bound;
    }
  }
  if (from !== 0 || to !== TICKETS) return { ok: false, reason: `les plages du chemin ne couvrent pas toute la table (${from} à ${to})`, root: hash };
  if (hash !== root) return { ok: false, reason: 'la racine recalculée diffère de la racine annoncée', root: hash };
  return { ok: true, reason: '', root: hash };
}

/** Arbres déjà construits, par liste de lots : une table est recalculée à chaque mouvement du coffre, l'arbre ne se refait que si on le demande. */
const trees = new WeakMap();
const entriesOf = (drops) => drops.map((d) => ({ id: d.card.id, value: d.card.value, from: d.from, to: d.to }));
function treeOf(drops) {
  let tree = trees.get(drops);
  if (!tree) {
    tree = merkleTree(entriesOf(drops));
    trees.set(drops, tree);
  }
  return tree;
}

/**
 * Donne à une table de tirage sa racine : `digest` (64 caractères) et `version` (les 12 premiers). Calculées
 * à la demande, la première fois qu'on les lit : une table que personne n'affiche ne coûte aucun hachage.
 * @template {{ drops: any[] }} T
 * @param {T} table
 * @returns {T}
 */
export function attachTableRoot(table) {
  Object.defineProperties(table, {
    digest: { get: () => treeOf(table.drops).root, enumerable: false },
    version: { get: () => treeOf(table.drops).root.slice(0, 12), enumerable: false },
  });
  return table;
}

/** Preuve enregistrée pour un lot de la table (chemin de la feuille à la racine), ou null si le lot n'en fait pas partie. */
export function tableProof(table, drop) {
  const index = table.drops.indexOf(drop);
  return index < 0 ? null : formatProof(merkleProof(treeOf(table.drops), index));
}

/**
 * Format d'un tirage de pack : `outcome.pv` vaut 1 sur tous les tirages enregistrés depuis que la preuve d'inclusion est
 * obligatoire. Un tirage marqué qui n'a pas sa preuve est un écart ; un tirage sans marque est d'avant (ancien format),
 * toléré mais signalé « sans preuve d'inclusion » (docs/EQUITE_SPEC.md, § 5).
 */
export const PROOF_FORMAT = 1;

/**
 * Adresse du reçu d'un tirage (page « #/equite/tirage/<numéro>?h=<12 caractères> ») : la graine est désignée par le début
 * de son empreinte. Un tirage dont le numéro ou l'empreinte sont illisibles n'a pas de reçu : on renvoie alors la page du journal.
 */
export const receiptPath = (roll) =>
  Number.isInteger(roll?.nonce) && roll.nonce >= 0 && typeof roll.hash === 'string' && /^[0-9a-f]{12,}$/.test(roll.hash) ? `/equite/tirage/${roll.nonce}?h=${roll.hash.slice(0, 12)}` : '/equite';
