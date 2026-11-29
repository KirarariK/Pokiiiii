#!/usr/bin/env node
// Contrôles de la mise en page sur téléphone, sans navigateur : ce qui a déjà cassé une fois et se lit dans les sources
// (feuilles de style et gabarit de la page d'un pack). Ils ne remplacent pas un passage dans un navigateur : débordement
// horizontal à 320 px, solde entier dans la barre du haut, barre de sélection collante se mesurent à l'écran
// (scripts/mobile-navigateur.mjs, à lancer à la main : les 45 pages, visiteur et connecté, dont /profil, et la collection avec des cartes cochées).
//   node scripts/mobile-check.mjs        (ou via npm run smoke, qui appelle run())

import fs from 'node:fs';

const read = (rel) => fs.readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');

/**
 * Découpe une feuille de style en règles { at, sel, body } : `at` est le texte des @media englobantes, `sel` le sélecteur
 * (liste comprise), `body` les déclarations. Suffisant pour nos feuilles (pas de règles imbriquées hors @media).
 */
export function parseCss(text) {
  const rules = [];
  const stack = [];
  let buf = '';
  for (const ch of text.replace(/\/\*[\s\S]*?\*\//g, '')) {
    if (ch === '{') {
      stack.push(buf.trim());
      buf = '';
    } else if (ch === '}') {
      const head = stack.pop();
      if (buf.trim()) rules.push({ at: stack.filter((h) => h.startsWith('@')).join(' '), sel: head, body: buf.trim() });
      buf = '';
    } else buf += ch;
  }
  return rules;
}

const selectors = (rule) => rule.sel.split(',').map((s) => s.trim().replace(/\s+/g, ' '));
const decl = (rule, prop) => (rule.body.match(new RegExp(`(?:^|;)\\s*${prop}\\s*:\\s*([^;]+)`)) || [])[1]?.trim();
/** Règles dont la liste de sélecteurs contient exactement `sel`. */
const find = (rules, sel, atTest = () => true) => rules.filter((r) => selectors(r).includes(sel) && atTest(r.at));
/** Largeur maximale d'une @media (max-width: Npx), sinon null. */
const maxWidth = (at) => {
  const m = at.match(/max-width:\s*(\d+)px/);
  return m ? Number(m[1]) : null;
};
const px = (value) => Number((String(value).match(/(\d+(?:\.\d+)?)px/) || [])[1]);

/** @param {(ok: boolean, message: string) => void} check */
export function run(check) {
  const css = Object.fromEntries(['app', 'design', 'accueil', 'collection', 'confiance', 'retention'].map((n) => [n, parseCss(read(`css/${n}.css`))]));
  const all = Object.values(css).flat();

  /* Page d'un pack : le DOM suit l'ordre visuel du téléphone (tabulation et lecture), sans réordonnancement CSS. */
  const pack = read('js/views/pack.js');
  const panel = pack.slice(pack.indexOf('function buyPanel'), pack.indexOf('function outPanel'));
  const page = pack.slice(pack.indexOf('render({ params'), pack.indexOf('mount(root'));
  const inOrder = (text, marks) => {
    let last = -1;
    return marks.every((m) => {
      const at = text.indexOf(m);
      const ok = at > last;
      last = at;
      return ok;
    });
  };
  check(inOrder(panel, ['class="buy__odds"', 'class="bet__qty"', 'data-buy>', 'data-try', 'class="bet__facts"', 'class="buy__defs"', 'oddsGrid(pack)', 'class="buy__honest"', 'buy__foot']), "panneau d'achat : répartition, quantités, bouton, essai gratuit, puis les chiffres (ordre du DOM = ordre visuel du téléphone)");
  check(inOrder(page, ['class="back-link"', 'class="pack-stage"', 'class="buy panel"', 'class="others"', 'buyBar(pack)']), "page d'un pack : retour, visuel, panneau d'achat, autres boosters, puis la barre d'achat");
  check(!pack.includes('pack-page__left') && !all.some((r) => r.sel.includes('pack-page__left')), "page d'un pack : plus de conteneur « gauche » à aplatir avec display: contents");
  const mobileOrder = find(all, '.buy > *', (at) => !/min-width:\s*1024px/.test(at)).concat(all.filter((r) => /^\.buy > /.test(r.sel) && decl(r, 'order') !== undefined && !/min-width:\s*1024px/.test(r.at)));
  check(mobileOrder.length === 0, "panneau d'achat : aucun `order` sous 1024 px (le DOM n'est plus réordonné par le CSS)");

  /* Barre du haut : le solde n'est jamais rogné ; c'est la marque (puis la loupe d'un membre) qui cède la place. */
  const balance = find(css.design, '.balance');
  check(balance.some((r) => decl(r, 'flex') === 'none'), 'barre du haut : le solde ne rétrécit pas (flex: none)');
  const strong = find(css.design, '.balance strong');
  check(strong.length > 0 && strong.every((r) => /^\d+ch$/.test(decl(r, 'max-width') || '')), "barre du haut : l'ellipse du solde ne joue qu'au-delà d'une largeur démesurée (max-width en ch)");
  const word = find(css.design, '.logo--topbar .logo__word', (at) => (maxWidth(at) ?? 0) >= 480);
  check(word.some((r) => decl(r, 'display') === 'none'), 'barre du haut : le mot « Coffreo » est masqué jusqu\'à 480 px au moins');
  check(find(css.design, '.topbar:has(.balance) .logo--topbar', (at) => (maxWidth(at) ?? 0) >= 390).some((r) => decl(r, 'display') === 'none'), 'barre du haut : la marque cède la place au solde d\'un membre à 390 px');

  /* Pied de page : il garde la place de la barre d'onglets (≤ 720 px) et de la barre d'achat (≤ 1023 px). */
  const footer = find(css.design, '.footer', (at) => maxWidth(at) === 720).filter((r) => decl(r, 'padding-bottom'));
  check(footer.length > 0 && footer.every((r) => px(decl(r, 'padding-bottom')) >= 96), 'pied de page : au moins 96 px sous le texte sur téléphone (barre d\'onglets)');
  const footerBuy = find(css.accueil, '.app__col:has(.buybar) .footer');
  check(footerBuy.some((r) => maxWidth(r.at) === 1023 && px(decl(r, 'padding-bottom')) >= 120) && footerBuy.some((r) => maxWidth(r.at) === 720 && px(decl(r, 'padding-bottom')) >= 190), "pied de page : plus de place sous une page pack (barre d'achat fixe, 721-1023 px comme sur téléphone)");

  /* Collection : barre de sélection collante, onglets qui défilent au lieu de se superposer. */
  check(find(css.collection, '[data-selbar]').some((r) => decl(r, 'display') === 'contents'), 'collection : le conteneur de la barre de sélection ne fait pas de boîte (sinon « sticky » ne tient pas)');
  const tabs = css.collection.filter((r) => /\.coll-tabs\b/.test(r.sel));
  check(tabs.every((r) => !/hidden/.test(decl(r, 'overflow') || '') && !/minmax\(0/.test(decl(r, 'grid-auto-columns') || '')), 'collection : les onglets ne sont ni rognés (overflow: hidden) ni écrasés sous la largeur de leur libellé');
  check(find(css.collection, '.tabs.coll-tabs .tab', (at) => maxWidth(at) === 720).some((r) => decl(r, 'padding-inline')), "collection : le réglage des onglets passe devant `.tabs:not(.tabs--full) .tab` de app.css (spécificité)");

  /* Accueil membre et reflux à 320 px. */
  check(find(css.accueil, '.hero--compact .hero__cta', (at) => maxWidth(at) === 860).some((r) => decl(r, 'flex-wrap') === 'wrap'), 'accueil : les deux boutons du bandeau passent à la ligne au lieu de dépasser');
  check(find(css.app, '.btn', (at) => maxWidth(at) === 480).some((r) => decl(r, 'white-space') === 'normal' && decl(r, 'max-width') === '100%'), 'boutons : un libellé long passe à la ligne sous 480 px (reflux à 320 px)');
  check(find(css.app, '.input--sm').some((r) => decl(r, 'max-width') === '100%') && find(css.app, '.toolbar__filters select.input', (at) => maxWidth(at) === 720).length > 0, 'menus de tri : jamais plus larges que l\'écran');

  /* Profil connecté à 320 px (pointeur fin, ou zoom 400 % sur un écran de bureau) : la colonne du texte descend à 131 px et la pastille
     « Badge Bourgeon · 0 XP » (white-space: nowrap par défaut, 195 px) la dépassait de 15 px, d'où un défilement horizontal. */
  check(find(css.app, '.profile__badges .badge').some((r) => decl(r, 'white-space') === 'normal' && decl(r, 'max-width') === '100%'), 'profil : la pastille de niveau revient à la ligne dans sa colonne (aucun défilement horizontal à 320 px, connecté)');

  /* Collisions entre lots : une classe « nue » avec `display` ne se définit que dans une seule feuille de lot. */
  const lots = ['accueil', 'confiance', 'collection', 'retention'];
  const owners = new Map();
  for (const lot of lots) {
    for (const r of css[lot]) {
      if (r.at || decl(r, 'display') === undefined) continue;
      for (const s of selectors(r)) if (/^\.[a-z][\w-]*$/.test(s)) owners.set(s, new Set([...(owners.get(s) || []), lot]));
    }
  }
  const clashes = [...owners].filter(([, set]) => set.size > 1).map(([s, set]) => `${s} (${[...set].join(', ')})`);
  check(clashes.length === 0, `feuilles de lot : aucune classe nue définie par deux lots${clashes.length ? ` : ${clashes.join(' ; ')}` : ''}`);
}

// Lancé seul : mêmes contrôles, sortie propre.
if (import.meta.url === `file://${process.argv[1]}`) {
  let failures = 0;
  run((ok, message) => {
    if (!ok) failures++;
    console.log(`${ok ? '  ok ' : 'ÉCHEC'}  ${message}`);
  });
  console.log(failures ? `\n${failures} contrôle(s) en échec` : '\nTout est bon.');
  process.exit(failures ? 1 : 0);
}
