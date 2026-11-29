// Contrôles du lot « clavier et mobile » (sans navigateur : les sources sont lues, les petites fonctions sont exercées).
// Les mesures à l'écran (défilement au focus, tuile focalisée, message d'erreur de l'inscription, pastille de cote) se font dans
// scripts/mobile-navigateur.mjs (Playwright, à lancer à la main) ; ici, ce qui empêche leur retour dans les sources :
//   - collection avec une sélection : la barre collée ne fait pas défiler la page (marge posée sur le contenu, pas sur html) ;
//   - pastille « Cote à la baisse −N % » : elle passe à la ligne dans sa tuile (jamais nowrap) et son % ne reste pas seul ;
//   - ouverture : le fondu sombre du dock est recalculé à la fin de l'animation d'apparition, aux deux endroits d'affichage ;
//   - rangées horizontales (hits, derniers tirages, autres boosters) : pas d'aimantation, la tuile focalisée est amenée dans le champ ;
//   - inscription : le message d'erreur se place sous le champ fautif (même nœud, role="alert" et aria-describedby gardés) ;
//   - « Afficher plus » (Collection, Cartes, Solde) : le focus passe à la première ligne ajoutée, le nombre ajouté est annoncé ;
//   - collection : « Annuler », revente et livraison, et « Encaisser » ne laissent pas le focus tomber sur <body> ;
//   - français : « n'apparaît pas encore » (singulier), « n'apparaissent pas encore » (pluriel).
// Appelé par scripts/smoke.mjs : le défaut est une fonction `(check) => Promise`.

import fs from 'node:fs';
import './shim-storage.mjs';
import { parseCss } from './mobile-check.mjs';
import * as store from '../js/store.js';
import { focusAdded } from '../js/ui/announce.js';
import { changeFr, dropBadge } from '../js/ui/collection-bits.js';

const read = (rel) => fs.readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
const decl = (rule, prop) => (rule.body.match(new RegExp(`(?:^|;)\\s*${prop}\\s*:\\s*([^;]+)`)) || [])[1]?.trim();
const selectors = (rule) => rule.sel.split(',').map((s) => s.trim().replace(/\s+/g, ' '));
const find = (rules, sel) => rules.filter((r) => selectors(r).includes(sel));
/** Texte compris entre deux repères d'un source (le premier trouvé après `from`). */
const between = (text, from, to) => {
  const a = text.indexOf(from);
  const b = a < 0 ? -1 : text.indexOf(to, a + from.length);
  return a < 0 || b < 0 ? '' : text.slice(a, b);
};
/** Texte brut d'un fragment HTML, espaces ramenés à un seul (l'espace insécable est conservé). */
const text = (html) => html.replace(/<[^>]*>/g, ' ').replace(/[ \t\n]+/g, ' ').trim();

/** Les vues importent des modules qui s'abonnent à `window` : un faux `window` le temps de l'import, retiré aussitôt. */
async function importCollection() {
  const had = 'window' in globalThis;
  if (!had) globalThis.window = { addEventListener() {}, removeEventListener() {} };
  try {
    return (await import('../js/views/collection.js')).default;
  } finally {
    if (!had) delete globalThis.window;
  }
}

export default async function d4ClavierMobile(check) {
  console.log('\nClavier et mobile (d4) : barre de sélection, pastille de cote, dock de l\'ouverture, rangées, inscription, « Afficher plus », focus perdu');
  const css = Object.fromEntries(['app', 'design', 'accueil', 'collection'].map((n) => [n, parseCss(read(`css/${n}.css`))]));
  const all = Object.values(css).flat();

  /* Défaut 7 : la pastille de cote à la baisse reste dans sa tuile. */
  const delta = find(css.collection, '.tile .delta');
  check(delta.some((r) => decl(r, 'white-space') === 'normal' && decl(r, 'max-width') === '100%'), 'pastille « Cote à la baisse » : dans une tuile, elle passe à la ligne et ne dépasse jamais sa largeur (white-space: normal, max-width: 100%)');
  check(!all.some((r) => selectors(r).some((s) => /^\.tile\s+\.delta/.test(s)) && decl(r, 'white-space') === 'nowrap'), 'pastille « Cote à la baisse » : aucune règle ne la remet sur une seule ligne dans une tuile');
  const badge = dropBadge({ change: -0.25, current: 7500, drawn: 10000 });
  check(/Cote à la baisse −25 %/.test(badge) && !/−25 %/.test(badge) && changeFr(0.08) === '+8 %', 'pastille « Cote à la baisse » : « −25 % » avec une espace insécable (le signe % ne reste pas seul en début de ligne)');
  check(dropBadge({ change: 0.1, current: 11000, drawn: 10000 }) === '' && dropBadge({ change: -0.001, current: 9990, drawn: 10000 }) === '', 'pastille « Cote à la baisse » : rien affiché pour une hausse ou un écart sous 1 %');

  /* Défaut 8 : le fondu du dock de l'ouverture est recalculé quand l'animation d'apparition est finie. */
  const opening = read('js/views/opening.js');
  const settle = between(opening, 'const settleDock', '/* ----');
  check(/animationend/.test(opening.slice(opening.indexOf('let dockTimer'), opening.indexOf('const settleDock'))) && /animationend/.test(settle) && /e\.target !== result/.test(settle) && /setTimeout\(/.test(settle), 'ouverture : le dock est recalculé à la fin de l\'animation d\'apparition (animationend du résultat, délai de secours)');
  const shows = [...opening.matchAll(/result\.hidden = false;\n\s*(\w+)\(/g)].map((m) => m[1]);
  check(shows.length === 2 && shows.every((name) => name === 'settleDock'), `ouverture : aux deux endroits où le résultat s'affiche (carte révélée, « Tout révéler »), le dock est recalculé par settleDock (${shows.join(', ')})`);
  check(/stopSettle\(\)/.test(between(opening, 'return () => {\n      alive = false;', '};\n  },')) && /clearTimeout\(dockTimer\)/.test(between(opening, 'const stopSettle', 'const settleDock')), 'ouverture : le délai de secours et l\'écouteur du dock sont retirés en quittant la page');

  /* Défaut 9 : rangées horizontales sans aimantation ; le focus clavier amène la tuile dans le champ. */
  const snapped = all.filter((r) => /(?:^|[\s,])(?:\.hits|\.others__row|\.other|\.pack-page ~ \.section \.pulls(?: > \.pull)?|\.hits > \.tile)(?:$|,)/.test(r.sel) && (decl(r, 'scroll-snap-type') || decl(r, 'scroll-snap-align')));
  check(snapped.length === 0, `rangées horizontales (hits, derniers tirages, autres boosters) : aucune aimantation (scroll-snap) : elle recalait le défilement du focus${snapped.length ? ` (${snapped.map((r) => r.sel).join(' ; ')})` : ''}`);
  const main = read('js/main.js');
  const rowFocus = between(main, 'function onRowFocus', "/** Tableaux défilants");
  check(/'\.hits > \*, \.pulls > \*, \.others__row > \*'/.test(rowFocus) && /scrollIntoView\(\{ inline: 'nearest', block: 'nearest' \}\)/.test(rowFocus) && /:focus-visible/.test(rowFocus) && /addEventListener\('focusin', onRowFocus\)/.test(main), 'rangées horizontales : un écouteur focusin délégué amène la tuile focalisée au clavier dans le champ (scrollIntoView inline/block nearest)');

  /* Défauts 10 et 11 : le message d'erreur de l'inscription suit le champ fautif. */
  const auth = read('js/views/auth.js');
  const fail = between(auth, 'const fail = (message', 'if (form.elements.pseudo.value.trim()');
  check(/id="auth-error"[^>]*role="alert"|role="alert"[^>]*id="auth-error"/.test(auth) && /\.after\(error\)/.test(fail) && /error\.hidden = true;[\s\S]*\.after\(error\);[\s\S]*error\.textContent = message;[\s\S]*error\.hidden = false;/.test(fail), 'inscription : le même nœud d\'erreur (role="alert") est déplacé sous le champ fautif (masqué, déplacé, écrit, affiché) : l\'annonce n\'est pas perdue');
  check(/describe\(field, true\)/.test(fail) && /scrollIntoView\(\{ block: 'nearest' \}\)/.test(fail), 'inscription : le champ garde aria-describedby vers le message, et le message est ramené dans la zone visible');

  /* Défaut 12 : « Afficher plus » donne le focus à la première ligne ajoutée et annonce le nombre ajouté. */
  const calls = [];
  const el = (name, opts = {}) => ({ name, tabIndex: 0, matches: () => Boolean(opts.focusable), querySelector: () => opts.inner, focus(o) { if (opts.boom) throw new Error('détaché'); calls.push([name, o?.preventScroll === true, this.tabIndex]); } });
  focusAdded(el('tuile', { focusable: true }), { fallback: el('bouton') });
  focusAdded(el('carte', { inner: el('case') }), { fallback: el('bouton') });
  focusAdded(el('ligne'), { row: true });
  focusAdded(undefined, { fallback: el('bouton') });
  focusAdded(el('vide', { inner: null }), { fallback: el('bouton') });
  focusAdded(null, {});
  let boom = false;
  try {
    focusAdded(el('détaché', { focusable: true, boom: true }), {});
  } catch {
    boom = true;
  }
  check(JSON.stringify(calls) === JSON.stringify([['tuile', true, 0], ['case', true, 0], ['ligne', true, -1], ['bouton', true, 0], ['bouton', true, 0]]) && !boom, 'focusAdded : focus (sans défiler) sur la ligne ajoutée si elle se tabule, sinon sur son premier élément focalisable, sinon sur le bouton ; une ligne de tableau reçoit le focus (tabindex -1) ; un élément retiré ne fait pas d\'erreur');
  const sources = { collection: read('js/views/collection.js'), cards: read('js/views/cards.js'), wallet: read('js/views/wallet.js') };
  for (const [name, marker] of [['collection', "[data-more]'))"], ['cards', "[data-more]'))"], ['wallet', "[data-more-tx]'))"]]) {
    const handler = between(sources[name], `closest('${marker.slice(0, -2)}`, 'return;');
    check(/focusAdded\(/.test(handler) && /message:/.test(handler) && /plural\(/.test(handler), `« Afficher plus » (${name}) : le focus passe à la première ligne ajoutée et le nombre ajouté est annoncé`);
  }
  check(/focusAdded\(rows\[before\], \{[\s\S]*?row: true/.test(between(sources.collection, "closest('[data-more-orders]')", 'return;')), '« Afficher plus de commandes » (collection, onglet Bilan) : même chose, sur la première ligne ajoutée du tableau');

  /* Défaut 13 : le focus ne tombe pas sur <body> quand le contrôle qui l'avait disparaît. */
  const coll = sources.collection;
  check(/function afterAction\(\) \{[\s\S]*?rerender\(\);\s*keepFocus\(\);/.test(coll), 'collection : après une revente ou une livraison (la barre ou la carte disparaît), le focus est replacé (keepFocus)');
  check(/const hadFocus = Boolean\(bar\?\.contains\(document\.activeElement\)\);[\s\S]*?if \(hadFocus && !bar\.firstElementChild\) keepFocus\(\);/.test(coll), 'collection : « Annuler » vide la barre qui porte le focus, il est replacé (keepFocus)');
  check(/\[data-select-all\]'\) \|\| heading\)\?\.focus\(\)/.test(coll) && /has-modal/.test(between(coll, 'function keepFocus', 'function afterAction')), 'collection : keepFocus vise « Tout sélectionner » (à défaut le titre) et laisse le focus d\'une fenêtre ouverte tranquille');
  const claim = between(read('js/views/rewards.js'), 'const onClick = (e) => {', 'const onChange');
  check(/rerender\(\);[\s\S]*\.daily__main h2[\s\S]*title\.focus\(/.test(claim), 'récompenses : après « Encaisser » (le bouton est redessiné désactivé), le focus passe au titre de la cagnotte');
  check(find(css.design, "h1[tabindex='-1']:focus").some((r) => selectors(r).includes("h2[tabindex='-1']:focus")), 'titres focalisés par script (h1, h2) : pas d\'anneau sur un élément inerte');

  /* Défaut 22 (d) : « n'apparaît pas encore » au singulier, « n'apparaissent pas encore » au pluriel. */
  const view = await importCollection();
  store.resetDemo();
  // Les garde-fous survivent à resetDemo (limites, pause, exclusion laissées par d'autres contrôles) : remis à zéro dans l'état.
  Object.assign(store.getState().limits, { daily: null, weekly: null, monthly: null, deposit: null, pauseUntil: 0, pending: null, pend: {}, exclusion: null });
  store.signup('Clavier');
  store.deposit(100_00);
  store.buyPacks('rosee', 1);
  const one = text(view.render({ query: {} }));
  store.markRevealed(store.getState().pending.slice());
  store.buyPacks('rosee', 2);
  const many = text(view.render({ query: {} }));
  check(/Elle n'apparaît pas encore dans ta collection/.test(one) && /Elles n'apparaissent pas encore dans ta collection/.test(many) && !/apparaîtent|apparaîssent|apparaissait/.test(one + many), 'collection, cartes à révéler : « Elle n\'apparaît pas encore » (singulier), « Elles n\'apparaissent pas encore » (pluriel)');
  store.resetDemo();
}
