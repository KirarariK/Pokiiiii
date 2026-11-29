// Contrôles de non-régression du lot « CSS et mobile » (lus dans les sources, sans navigateur) :
//   - collection : la barre de sélection ne déborde plus à 320 px (actions qui passent à la ligne, grille 2 × 2 sous 400 px) ;
//   - accueil membre : un pseudo de 16 caractères passe à la ligne au lieu d'être rogné ;
//   - profil : la pastille de niveau revient à la ligne (reflux à 320 px) ;
//   - classement : le pseudo passe avant le score sur téléphone, il n'est plus rogné à 0-3 px ;
//   - albums, solde, jeux de l'accueil : noms d'extension en entier, date qui revient à la ligne, illustration au-dessus du texte ;
//   - barres du bas (achat, sélection, bouton d'envoi collant de l'inscription) : la marge de défilement du bas tient compte de celles qui sont
//     présentes, sans que la barre de sélection (collante) ni la barre latérale fassent défiler la page quand elles reçoivent le focus ;
//   - albums : seule l'image d'une carte manquante est atténuée, le texte garde son contraste (neuf thèmes) ;
//   - liens du texte courant soulignés ;
//   - page d'un pack : sur bureau, l'ordre de tabulation suit l'ordre visuel (seuls des blocs sans élément focalisable changent de place).
// Ils ne remplacent pas un passage dans un navigateur (scripts/mobile-navigateur.mjs : débordement à 320 px sur les 45 pages et
// dans l'état « cartes cochées », à lancer à la main). Appelé par scripts/smoke.mjs : le défaut est une fonction `(check) => Promise`.

import fs from 'node:fs';
import { contrast } from './color-utils.mjs';
import { parseCss } from './mobile-check.mjs';

const read = (rel) => fs.readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
const selectors = (rule) => rule.sel.split(',').map((s) => s.trim().replace(/\s+/g, ' '));
const decl = (rule, prop) => (rule.body.match(new RegExp(`(?:^|;)\\s*${prop}\\s*:\\s*([^;]+)`)) || [])[1]?.trim();
/** Règles dont la liste de sélecteurs contient exactement `sel`, dans une @media qui passe `atTest`. */
const find = (rules, sel, atTest = () => true) => rules.filter((r) => selectors(r).includes(sel) && atTest(r.at));
const maxWidth = (at) => Number((at.match(/max-width:\s*(\d+)px/) || [])[1]) || null;
const minWidth = (at) => Number((at.match(/min-width:\s*(\d+)px/) || [])[1]) || null;
/** Somme des longueurs en px d'un calc() : la zone de sécurité (env(...)) vaut 0 sur un écran sans encoche. */
const px = (value = '') => [...value.replace(/env\([^)]*\)/g, '').matchAll(/(\d+(?:\.\d+)?)px/g)].reduce((s, m) => s + Number(m[1]), 0);
/** Corps d'une fonction exportée de js/ui/blocks.js (jusqu'à la suivante). */
const fnBody = (src, name) => {
  const start = src.indexOf(`export function ${name}`);
  if (start < 0) return '';
  const next = src.indexOf('\nexport ', start + 10);
  return src.slice(start, next < 0 ? undefined : next);
};
/** Ce qui se tabule : lien, bouton, résumé de <details>, champ, ou tabindex. */
const FOCUSABLE = /<(?:a|button|summary|input|select|textarea)\b|tabindex/i;

export default async function c5CssMobile(check) {
  console.log('\nCSS et mobile : barre de sélection, pseudos, classement, albums, barres fixes, contraste, liens, ordre de tabulation');
  const css = Object.fromEntries(['app', 'design', 'accueil', 'collection', 'retention'].map((n) => [n, parseCss(read(`css/${n}.css`))]));
  const all = Object.values(css).flat();

  /* Collection à 320 px : la barre de sélection ne dépasse plus (elle élargissait la page et les fenêtres Livrer / Revendre). */
  const coll = css.collection;
  check(find(coll, '.selbar__actions', (at) => maxWidth(at) === 720).some((r) => decl(r, 'flex-wrap') === 'wrap' && decl(r, 'min-width') === '0'), 'collection : les actions de la barre de sélection passent à la ligne (jamais nowrap) au lieu de dépasser');
  check(!coll.some((r) => selectors(r).includes('.selbar__actions') && decl(r, 'flex-wrap') === 'nowrap'), 'collection : aucune règle ne remet les actions de la barre de sélection sur une seule ligne');
  check(find(coll, '.selbar', (at) => maxWidth(at) === 720).some((r) => decl(r, 'max-width') === '100%'), 'collection : la barre de sélection ne dépasse jamais la largeur de l\'écran');
  const narrow = (at) => maxWidth(at) === 400;
  check(find(coll, '.selbar', narrow).some((r) => decl(r, 'display') === 'grid') && find(coll, '.selbar__actions', narrow).some((r) => decl(r, 'display') === 'contents'), 'collection : sous 400 px, la barre de sélection est une grille de deux rangées (compteur et Annuler, Livrer et Revendre)');

  /* Accueil membre : le pseudo (16 caractères, un seul mot) passe à la ligne. */
  check(find(css.accueil, '.hero--member h1').some((r) => decl(r, 'overflow-wrap') === 'anywhere'), 'accueil membre : un pseudo de 16 caractères passe à la ligne dans le mot (overflow-wrap: anywhere) au lieu d\'être rogné par le bandeau');

  /* Profil : la pastille de niveau (white-space: nowrap par défaut) revient à la ligne. */
  const badge = find(css.app, '.profile__badges .badge');
  check(badge.some((r) => decl(r, 'white-space') === 'normal' && decl(r, 'max-width') === '100%'), 'profil : la pastille « Badge … · N XP » revient à la ligne dans sa colonne (reflux à 320 px, pointeur fin)');
  check(!all.some((r) => selectors(r).some((s) => s.includes('.profile__badges')) && decl(r, 'white-space') === 'nowrap'), 'profil : aucune règle ne remet la pastille de niveau sur une seule ligne');

  /* Classement : le pseudo passe avant le score ; le bloc du score ne réserve plus sa largeur naturelle. */
  const lb = (sel, atTest) => find(css.retention, sel, atTest);
  const phone = (at) => maxWidth(at) === 640;
  check(lb('.lb-row', phone).some((r) => decl(r, 'display') === 'grid') && lb('.lb-row__pts', phone).some((r) => decl(r, 'display') === 'contents'), 'classement : sur téléphone, la ligne est une grille et le bloc du score n\'a pas de boîte (le score et sa légende se placent dans la grille)');
  check(lb('.lb-row__name', phone).some((r) => decl(r, 'white-space') === 'normal' && decl(r, 'overflow-wrap') === 'anywhere'), 'classement : sur téléphone, le pseudo passe à la ligne (jusque dans le mot) au lieu d\'être rogné');
  check(lb('.lb-row > .avatar', (at) => maxWidth(at) === 340).some((r) => decl(r, 'display') === 'none'), 'classement : à 340 px et moins, l\'avatar décoratif cède sa place au pseudo');

  /* Albums, solde, accueil à 320 px. */
  check(!all.some((r) => selectors(r).includes('.album__name') && (decl(r, 'white-space') === 'nowrap' || /ellipsis/.test(decl(r, 'text-overflow') || ''))), 'albums : le nom d\'une extension n\'est ni coupé ni rogné par « … » (« Destinées Occultes » et sa variante restent distinctes)');
  check(find(css.app, '.table--tx td:nth-child(1)', (at) => maxWidth(at) === 640).some((r) => decl(r, 'white-space') === 'normal'), 'solde : la date revient à la ligne dans sa colonne au lieu de passer sous l\'icône de l\'opération');
  check(find(css.app, '.game__art', (at) => maxWidth(at) === 380).some((r) => decl(r, 'grid-column') === '1 / -1'), 'accueil : sous 380 px, l\'illustration des cartes « Jeux » passe au-dessus du texte (le texte garde toute la largeur)');

  /* Barres fixes : la marge de défilement du bas laisse la place des barres présentes (hauteurs mesurées avec une marge de 16 px :
     barre d'achat 103 px, barre de sélection de 112 à 137 px ; décalage du bord : 76 / 80 px sur téléphone, 10 / 16 px ailleurs). */
  const pad = (sel, atTest) => Math.max(0, ...find(css.design, sel, atTest).map((r) => px(decl(r, 'scroll-padding-bottom'))));
  check(pad('html:has(.buybar)', (at) => maxWidth(at) === 720) >= 76 + 103 + 16, 'barres fixes : sur téléphone, la marge de défilement du bas dépasse la barre d\'achat (76 px au-dessus de la barre d\'onglets, 103 px de haut)');
  check(pad('html:has(.buybar)', (at) => minWidth(at) === 721 && maxWidth(at) === 1023) >= 10 + 103 + 16, 'barres fixes : sur tablette, la marge de défilement du bas dépasse la barre d\'achat');
  check(pad('html:has(.buybar)', (at) => minWidth(at) === 1024) >= 16 + 103 + 16, 'barres fixes : sur bureau, la marge de défilement du bas dépasse la barre d\'achat (affichée elle aussi sur bureau)');
  /* Barre de sélection de la collection : collante (comme la barre latérale), donc toujours dans les derniers pixels de la fenêtre. Une marge posée
     sur html s'appliquerait aussi à son propre focus et au focus de la barre latérale : la page défilerait jusqu'en bas à chaque Tab vers elles.
     La marge se pose sur les éléments focalisables du contenu (hors de la barre) et s'ajoute à la marge de base de html. */
  const baseDesk = Math.max(0, ...css.app.filter((r) => !r.at && selectors(r).includes('html')).map((r) => px(decl(r, 'scroll-padding-bottom'))));
  const baseMobile = Math.max(0, ...css.design.filter((r) => maxWidth(r.at) === 720 && selectors(r).includes('html')).map((r) => px(decl(r, 'scroll-padding-bottom'))));
  const selMargin = (atTest) => css.design.filter((r) => /^body:has\(\.selbar\) \.view :is\(/.test(r.sel) && atTest(r.at));
  const selDesk = selMargin((at) => !at);
  const selMobile = selMargin((at) => maxWidth(at) === 720);
  const marginOf = (rules) => Math.max(0, ...rules.map((r) => px(decl(r, 'scroll-margin-bottom'))));
  check(!css.design.some((r) => /html:has\(\.selbar\)/.test(r.sel)), 'barres du bas : aucune marge de défilement sur html:has(.selbar) (le focus de la barre de sélection et de la barre latérale ferait défiler la page jusqu\'en bas)');
  check(selDesk.length > 0 && selMobile.length > 0 && [...selDesk, ...selMobile].every((r) => /:not\(\.selbar, \.selbar \*\)/.test(r.sel) && !/\.sidebar/.test(r.sel)), 'barres du bas : la marge de la barre de sélection se pose sur les éléments focalisables du contenu, jamais sur la barre elle-même ni sur la barre latérale');
  check(baseDesk + marginOf(selDesk) >= 16 + 137 + 16 && baseMobile + marginOf(selMobile) >= 80 + 119 + 16, 'barres du bas : la marge du contenu (marge de base de html + marge de l\'élément) dépasse la barre de sélection de la collection (téléphone et bureau)');
  check(css.design.some((r) => maxWidth(r.at) === 720 && /^\.selbar, \.selbar :is\(/.test(r.sel) && /^-\d+px$/.test(decl(r, 'scroll-margin-bottom') || '')), 'barres du bas : sur téléphone, la barre de sélection collée dans la zone de la barre d\'onglets ne fait pas défiler la page quand elle reçoit le focus (marge négative)');
  /* Inscription et connexion : le bouton d'envoi est collé au-dessus de la barre d'onglets ; le champ focalisé et le message d'erreur restent au-dessus. */
  const submit = css.accueil.filter((r) => maxWidth(r.at) === 720 && selectors(r).includes(".auth .form > button[type='submit']") && decl(r, 'position') === 'sticky');
  const submitBottom = Math.max(0, ...submit.map((r) => px(decl(r, 'bottom'))));
  check(submit.length > 0 && pad('html:has(.auth)', (at) => maxWidth(at) === 720) >= submitBottom + 44 + 6 + 16, `inscription : sur téléphone, la marge de défilement du bas dépasse le bouton d'envoi collant (${submitBottom} px au-dessus du bord, 44 px de haut au moins, 6 px de halo) : un champ focalisé n'est jamais recouvert`);
  check(!css.design.some((r) => /:has\([^)]*(?:buybar|selbar)[^)]*\)/.test(r.sel) && /hidden/.test(r.sel)), 'barres fixes : la marge ne dépend pas de [hidden] (la barre d\'achat apparaît au premier défilement, la marge doit déjà être là au premier Tab)');
  check(css.design.some((r) => maxWidth(r.at) === 720 && selectors(r).includes('html') && px(decl(r, 'scroll-padding-bottom')) >= 100), 'barres fixes : la barre d\'onglets du téléphone garde sa marge de défilement (au moins 100 px)');

  /* Cartes manquantes d'un album : l'atténuation ne touche que l'image, le texte garde son contraste. */
  const tile = css.collection.filter((r) => selectors(r).includes('.tile.is-missing') || selectors(r).includes('.tile.is-missing:hover'));
  check(tile.every((r) => decl(r, 'opacity') === undefined && decl(r, 'filter') === undefined), 'albums : la tuile d\'une carte manquante n\'est pas atténuée en bloc (ni opacity ni filter sur .tile.is-missing)');
  check(find(css.collection, '.tile.is-missing .tcg').some((r) => decl(r, 'opacity') !== undefined), 'albums : l\'image d\'une carte manquante reste atténuée (.tile.is-missing .tcg)');
  check(find(css.collection, '.tile.is-missing:focus-visible .tcg').some((r) => decl(r, 'opacity') === '1' && decl(r, 'filter') === 'none') && find(css.collection, '.tile.is-missing:hover .tcg').length > 0, 'albums : le focus clavier lève l\'atténuation comme le survol');
  const themes = {};
  for (const m of read('css/themes.css').matchAll(/(?::root,\s*)?\[data-theme='(\w+)'\]\s*\{([^}]*)\}/g)) {
    themes[m[1]] = Object.fromEntries([...m[2].matchAll(/(--[\w-]+):\s*(#[0-9a-fA-F]{6})\s*;/g)].map((v) => [v[1], v[2].toLowerCase()]));
  }
  const weak = [];
  for (const [id, t] of Object.entries(themes)) {
    // « BS 1 » et « Pas au coffre » sont en --muted, le nom en --text, la cote en --text : à pleine opacité sur les trois fonds de panneau.
    for (const bg of [t['--surface'], t['--surface-2'], t['--surface-3']]) for (const fg of [t['--muted'], t['--text-2']]) if (fg && bg && contrast(fg, bg) < 4.5) weak.push(id);
  }
  check(Object.keys(themes).length === 9 && weak.length === 0, `albums : le texte d'une carte manquante (--muted, --text-2) atteint 4,5:1 sur les fonds de panneau dans les ${Object.keys(themes).length} thèmes${weak.length ? ` (en défaut : ${[...new Set(weak)].join(', ')})` : ''}`);

  /* Liens dans le texte courant : soulignés (WCAG 1.4.1), pas seulement colorés. */
  const underlined = css.app.filter((r) => decl(r, 'text-decoration') === 'underline').flatMap(selectors);
  for (const sel of ['.stat__hint a:not(.btn)', '.kv dd a:not(.btn)', '.bilan__notes a:not(.btn)']) check(underlined.includes(sel), `liens : « ${sel} » est souligné`);
  check(!all.some((r) => selectors(r).some((s) => /^(?:\.stat__hint a|\.kv dd a|\.bilan__notes a)(?::not\(\.btn\))?$/.test(s)) && decl(r, 'text-decoration') === 'none'), 'liens : aucune règle ne retire le soulignement des liens du texte courant');

  /* Page d'un pack sur bureau : l'ordre de tabulation (celui du DOM) suit l'ordre visuel. Seuls les blocs qui ne contiennent
     aucun élément focalisable changent de place ; ce qui se tabule garde l'ordre du DOM. */
  const desk = css.accueil.filter((r) => minWidth(r.at) === 1024 && /^\.buy > /.test(r.sel) && decl(r, 'order') !== undefined);
  const moved = desk.flatMap((r) => selectors(r).map((s) => [s.replace(/^\.buy > \.?/, ''), Number(decl(r, 'order'))])).filter(([s, o]) => s !== '*' && o !== 5);
  const head = new Set(['eyebrow', 'buy__gw', 'buy__rule']);
  const reordered = moved.map(([name]) => name).filter((name) => !head.has(name) && name !== 'h1');
  check(reordered.length > 0 && reordered.every((n) => ['bet__facts', 'buy__odds', 'odds'].includes(n)), `page d'un pack (bureau) : seuls les chiffres, la répartition et la table des paliers changent de place (${reordered.join(', ')})`);
  const pack = read('js/views/pack.js');
  const panel = pack.slice(pack.indexOf('function buyPanel'), pack.indexOf('function outPanel'));
  const blocks = read('js/ui/blocks.js');
  const line = (marker) => panel.split('\n').find((l) => l.includes(marker)) || '';
  check(!FOCUSABLE.test(line('class="bet__facts"')) && !FOCUSABLE.test(line('class="buy__odds"')) && !FOCUSABLE.test(fnBody(blocks, 'oddsGrid')) && !FOCUSABLE.test(fnBody(blocks, 'oddsBar')), 'page d\'un pack (bureau) : les blocs déplacés par le CSS (chiffres, répartition, table des paliers) ne contiennent ni lien, ni bouton, ni champ');
  const at = (marker) => panel.indexOf(marker);
  const tabOrder = ['class="bet__qty"', 'data-buy>', 'data-try', '<details class="buy__defs">', 'buy__foot'].map(at);
  check(tabOrder.every((p, i) => p > (tabOrder[i - 1] ?? -1)), 'page d\'un pack (bureau) : quantités, « Ouvrir », « Essai gratuit », « Que veulent dire ces chiffres ? », puis le lien du pied se suivent dans l\'ordre du DOM (et donc de la tabulation)');
  check(!find(css.accueil, '.buy > .buy__defs', (a) => minWidth(a) === 1024).some((r) => decl(r, 'order') !== undefined && decl(r, 'order') !== '5'), 'page d\'un pack (bureau) : « Que veulent dire ces chiffres ? » (un résumé qui se tabule) garde sa place dans l\'ordre du DOM');
  const render = pack.slice(pack.indexOf('render({ params'), pack.indexOf('mount(root'));
  const headAt = ['class="eyebrow"', '<h1', '${giveawayBox(pack)}', 'class="buy__rule"', 'buyPanel(pack, qty)'].map((m) => render.indexOf(m));
  check(headAt.every((p, i) => p > (headAt[i - 1] ?? -1)), 'page d\'un pack : le titre, le giveaway et la règle (ordre 0 sur bureau) précèdent le panneau d\'achat dans le DOM');
}
