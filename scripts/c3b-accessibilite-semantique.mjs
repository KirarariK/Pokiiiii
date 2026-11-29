// Contrôles du lot « accessibilité sémantique » : ce qu'un lecteur d'écran ou le clavier doit trouver, sans navigateur.
//   - connexion : titre de document et h1 propres à chaque mode (le nom du site n'est pas le titre de la page),
//     consignes reliées aux champs par aria-describedby, carte honnête quand aucun compte n'existe ;
//   - vignettes de thème : le nom accessible commence par le nom du thème (l'illustration est décorative) ;
//   - deux repères « search » nommés, avec deux noms différents ;
//   - onglets et choix : un seul arrêt de tabulation par groupe (tabindex itinérant, voir syncRoving) ;
//   - collection : onglets reliés à leur panneau, accord « 1 carte sur N », phrase annoncée à chaque sélection.
// Les gestes eux-mêmes (Maj+Tab, Entrée sur le lien d'évitement, annonce après 350 ms) se vérifient dans un navigateur.
// Appelé par scripts/smoke.mjs : le défaut est une fonction `(check) => Promise`.

import './shim-storage.mjs';
import fs from 'node:fs';
import { THEMES } from '../js/data/themes.js';
import { resetStock } from '../js/stock.js';
import * as store from '../js/store.js';

const read = (rel) => fs.readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');

/** Fichiers .js d'un dossier (récursif), chemins relatifs à la racine du dépôt. */
function sources(dir) {
  return fs.readdirSync(new URL(`../${dir}/`, import.meta.url), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? sources(`${dir}/${e.name}`) : e.name.endsWith('.js') ? [`${dir}/${e.name}`] : []));
}

const VOID = new Set(['img', 'input', 'br', 'hr', 'meta', 'link', 'source', 'area', 'col', 'base', 'wbr', 'embed']);

/**
 * Nom accessible approché d'un fragment HTML : le texte (et l'alt des images) hors des sous-arbres aria-hidden,
 * espaces ramenés à un seul. Suffit pour un bouton dont le nom vient de son contenu.
 */
function nameOf(html) {
  const parts = [];
  const stack = [];
  let hiddenFrom = -1;
  const re = /<(\/?)([a-z][a-z0-9-]*)([^>]*?)(\/?)>|([^<]+)/gi;
  let m;
  while ((m = re.exec(html))) {
    if (m[5] !== undefined) {
      if (hiddenFrom < 0) parts.push(m[5]);
      continue;
    }
    const [, closing, tag, attrs, selfClosing] = m;
    const name = tag.toLowerCase();
    if (closing) {
      while (stack.length && stack.pop() !== name);
      if (hiddenFrom >= 0 && stack.length <= hiddenFrom) hiddenFrom = -1;
      continue;
    }
    if (hiddenFrom < 0 && /aria-hidden="true"/.test(attrs)) hiddenFrom = stack.length;
    if (hiddenFrom < 0 && name === 'img') parts.push(/alt="([^"]*)"/.exec(attrs)?.[1] || '');
    if (!VOID.has(name) && !selfClosing) stack.push(name);
    else if (hiddenFrom >= 0 && stack.length <= hiddenFrom) hiddenFrom = -1;
  }
  return parts.join(' ').replace(/\s+/g, ' ').replace(/\s+([,.;:)])/g, '$1').trim();
}

/** Élément factice pour syncRoving : de quoi lire aria-*, tabIndex, disabled et hidden. */
function fakeGroup(specs) {
  const group = {};
  const items = specs.map((spec) => ({
    tabIndex: 0,
    disabled: Boolean(spec.disabled),
    hidden: Boolean(spec.hidden),
    getAttribute: (name) => (name === 'aria-selected' ? spec.selected : name === 'aria-checked' ? spec.checked : null) ?? null,
    closest: () => group,
  }));
  group.querySelectorAll = () => items;
  return { group, items };
}

/**
 * Les vues importent la pile des fenêtres (history-layer.js), qui s'abonne à `window` dès le chargement : hors navigateur,
 * on lui prête un `window` vide le temps des imports, puis on le retire (le reste du smoke ne s'en sert pas).
 */
async function loadUi() {
  const lent = !('window' in globalThis);
  if (lent) globalThis.window = { addEventListener() {} };
  try {
    const [theme, search, enhance, auth, collection] = await Promise.all([import('../js/theme.js'), import('../js/ui/card-search.js'), import('../js/ui/enhance.js'), import('../js/views/auth.js'), import('../js/views/collection.js')]);
    return { themeCard: theme.themeCard, cardSearch: search.cardSearch, syncRoving: enhance.syncRoving, authView: auth.default, collectionView: collection.default, selectionSpeech: collection.selectionSpeech };
  } finally {
    if (lent) delete globalThis.window;
  }
}

export default async function smokeAccessibiliteSemantique(check) {
  console.log('\nAccessibilité sémantique : connexion, thèmes, repères, onglets, collection');
  const { themeCard, cardSearch, syncRoving, authView, collectionView, selectionSpeech } = await loadUi();
  resetStock();
  store.resetDemo();

  // Connexion : sans compte, le mode « connexion » s'explique ; un titre et un h1 par mode.
  {
    const sans = authView.render({ query: { mode: 'connexion' } });
    check(/Aucun compte démo sur cet appareil/.test(sans), 'connexion sans compte : la carte dit qu\'aucun compte n\'existe sur cet appareil');
    check(/Aucun compte démo sur cet appareil/.test(authView.render({ query: {} })), 'connexion sans compte : le lien « Connexion » (sans mode) le dit aussi');
    check(!/Aucun compte démo sur cet appareil/.test(authView.render({ query: { mode: 'inscription' } })), 'inscription demandée : pas de message d\'absence de compte');
    check(authView.title({ query: { mode: 'connexion' } }) === 'Créer un compte démo', 'sans compte, le titre suit l\'écran affiché (inscription), pas seulement l\'adresse');

    const h1s = (html) => [...html.matchAll(/<h1[^>]*>([\s\S]*?)<\/h1>/g)].map((x) => x[1].trim());
    check(h1s(sans).length === 1 && h1s(sans)[0] === authView.title({ query: { mode: 'connexion' } }) && !/<h1[^>]*>\s*Coffreo/.test(sans), 'connexion : un seul h1, c\'est l\'intitulé de la tâche et non le nom du site');

    const inscription = authView.render({ query: { mode: 'inscription' } });
    check(/id="auth-pseudo-hint"/.test(inscription) && /id="auth-pseudo"[^>]*aria-describedby="auth-pseudo-hint"/.test(inscription), 'inscription : la consigne du pseudo est reliée au champ');
    check(/id="auth-birth-hint"/.test(inscription) && /id="auth-birth"[^>]*aria-describedby="auth-birth-hint"/.test(inscription), 'inscription : la consigne de la date de naissance est reliée au champ');
    check(/id="auth-error"[^>]*role="alert"|role="alert"[^>]*id="auth-error"/.test(inscription), 'inscription : le message d\'erreur a un id (relié au champ fautif au moment de l\'erreur)');

    store.signup('AccesSem');
    store.logout();
    const connexion = authView.render({ query: { mode: 'connexion' } });
    check(authView.title({ query: { mode: 'connexion' } }) === 'Se connecter' && authView.title({ query: { mode: 'inscription' } }) === 'Créer un compte démo', 'avec un compte : un titre de document distinct par mode');
    check(h1s(connexion).length === 1 && h1s(connexion)[0] === 'Se connecter' && !/Aucun compte démo sur cet appareil/.test(connexion), 'connexion avec compte : h1 « Se connecter », pas de message d\'absence de compte');
    store.resetDemo();
  }

  // Vignettes de thème : le nom commence par celui du thème, même pour le thème suggéré.
  {
    const bad = THEMES.filter((theme) => {
      const name = nameOf(themeCard(theme, { suggested: theme === THEMES[7] }));
      return !name.startsWith(theme.name);
    });
    check(bad.length === 0, `thèmes : le nom accessible de chaque vignette commence par le nom du thème${bad.length ? ` (${bad.map((t) => t.name).join(', ')})` : ''}`);
    check(/\(suggéré\)/.test(nameOf(themeCard(THEMES[0], { suggested: true }))) && !/suggéré/i.test(nameOf(themeCard(THEMES[0]))), 'thèmes : « suggéré » reste annoncé, après le nom, et seulement pour le thème suggéré');
  }

  // Deux repères « search » : nommés, et pas pareil.
  {
    const home = /<form[^>]*role="search"[^>]*aria-label="([^"]+)"/.exec(cardSearch())?.[1];
    const top = /<form[^>]*id="topbar-search"[^>]*role="search"[^>]*aria-label="([^"]+)"/.exec(read('js/ui/shell.js'))?.[1];
    check(Boolean(home) && Boolean(top) && home !== top, `repères search : « ${top} » (barre du haut) et « ${home} » (accueil) sont nommés et distincts`);
  }

  // Onglets et choix : un seul arrêt de tabulation par groupe, l'élément actif en priorité.
  {
    const tab = (i) => ({ selected: String(i === 1) });
    let { group, items } = fakeGroup([0, 1, 2].map(tab));
    syncRoving(group);
    check(items.map((el) => el.tabIndex).join() === '-1,0,-1', 'onglets : seul l\'onglet actif est dans l\'ordre de tabulation');
    ({ group, items } = fakeGroup([{ checked: 'false' }, { checked: 'false' }, { checked: 'true' }, { checked: 'false' }, { checked: 'false' }]));
    syncRoving(group);
    check(items.map((el) => el.tabIndex).join() === '-1,-1,0,-1,-1', 'choix (radios) : un seul arrêt de tabulation, sur le choix coché');
    items[2].getAttribute = (name) => (name === 'aria-checked' ? 'false' : null);
    items[4].getAttribute = (name) => (name === 'aria-checked' ? 'true' : null);
    syncRoving(group);
    check(items.map((el) => el.tabIndex).join() === '-1,-1,-1,-1,0', 'choix : l\'arrêt de tabulation suit la sélection quand elle change');
    ({ group, items } = fakeGroup([{ checked: 'false' }, { checked: 'false', disabled: true }, { checked: 'false' }]));
    syncRoving(group);
    check(items.map((el) => el.tabIndex).join() === '0,-1,-1', 'groupe sans choix actif : le premier élément utilisable reste atteignable');
  }

  // Collection : onglets reliés à leur panneau, accord des libellés, phrase de sélection.
  {
    store.resetDemo();
    store.signup('CollSem');
    store.deposit(100_00);
    const bought = store.buyPacks('rosee', 1);
    store.markRevealed(store.getState().pending.slice());
    check(bought.ok && store.getState().cards.length === 1, 'collection : un pack acheté, une carte au coffre');
    const html = collectionView.render({ query: {} });
    const tabs = [...html.matchAll(/role="tab" id="([^"]+)" aria-selected="(true|false)" aria-controls="([^"]+)"/g)];
    const panel = /role="tabpanel" id="([^"]+)" aria-labelledby="([^"]+)"/.exec(html);
    const selected = tabs.find((t) => t[2] === 'true');
    check(tabs.length === 4 && tabs.every((t) => t[3] === panel?.[1]) && Boolean(selected) && panel?.[2] === selected[1], 'collection : chaque onglet pointe le panneau (aria-controls), le panneau est nommé par l\'onglet actif');
    const meters = [...html.matchAll(/class="meter"[^>]*aria-label="([^"]+)"/g)].map((m) => m[1]);
    check(meters.length > 0 && meters.every((label) => !/^[01] cartes/.test(label)) && meters.some((label) => /^1 carte sur \d+$/.test(label)), `collection : « 1 carte sur N » au singulier dans les objectifs (${meters.slice(0, 2).join(' ; ')})`);
    check(/role="region" aria-label="Actions sur la sélection" tabindex="-1"/.test(read('js/views/collection.js')) && /data-sel-jump/.test(read('js/views/collection.js')), 'collection : la barre d\'actions est une région nommée, focalisable par le lien d\'évitement');

    const row = (buyback) => ({ info: { buyback } });
    check(selectionSpeech([row(598)]).startsWith('1 carte sélectionnée, rachat ') && selectionSpeech([row(598), row(100)]).startsWith('2 cartes sélectionnées, rachat '), 'collection : la sélection est annoncée au singulier et au pluriel, avec le rachat');
    check(selectionSpeech([]) === 'Sélection vide', 'collection : une sélection vidée est annoncée');
    store.resetDemo();
  }

  // Libellés ARIA qui commencent par un compteur suivi de « cartes » en dur : le singulier serait faux.
  {
    const hits = [];
    for (const file of [...sources('js/views'), ...sources('js/ui')]) {
      const text = read(file);
      for (const m of text.matchAll(/aria-label="\$\{[\w.]+\} cartes\b/g)) hits.push(`${file} : ${m[0]}`);
    }
    check(hits.length === 0, `libellés ARIA : aucun compteur suivi de « cartes » en dur (utiliser plural())${hits.length ? ` : ${hits.join(' ; ')}` : ''}`);
  }
}
