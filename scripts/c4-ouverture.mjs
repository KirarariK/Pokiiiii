// Contrôles de l'ouverture, lot « c4 » : actions de la carte révélée toujours atteignables, une seule annonce par revente.
//   - « Tout révéler » : le bouton « Voir le récapitulatif » est dans la zone d'actions collante (.opening__dock) ;
//   - téléphone en paysage et petit portable : la zone se colle au bas de la fenêtre, la scène n'est plus un conteneur de
//     défilement (overflow: clip), la carte passe à gauche et le résultat à droite pour que la zone ait de la place ;
//   - revente d'une carte unique : une seule annonce aux lecteurs d'écran (celle du toast, zone live globale).
// Sans navigateur : ce sont les sources qui sont lues (les mesures à l'écran se font avec Playwright, voir le rapport du lot).
// Appelé par scripts/smoke.mjs : le défaut est une fonction `(check) => Promise`.

import fs from 'node:fs';
import { parseCss } from './mobile-check.mjs';

const read = (rel) => fs.readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
const decl = (rule, prop) => (rule.body.match(new RegExp(`(?:^|;)\\s*${prop}\\s*:\\s*([^;]+)`)) || [])[1]?.trim();
const selectors = (rule) => rule.sel.split(',').map((s) => s.trim().replace(/\s+/g, ' '));
/** Règles dont la liste de sélecteurs contient exactement `sel`, avec leurs @media englobantes. */
const find = (rules, sel) => rules.filter((r) => selectors(r).includes(sel));
/** Texte compris entre deux repères d'un source (le premier trouvé après `from`). */
const between = (text, from, to) => {
  const a = text.indexOf(from);
  const b = a < 0 ? -1 : text.indexOf(to, a + from.length);
  return a < 0 || b < 0 ? '' : text.slice(a, b);
};

export default async function c4Ouverture(check) {
  console.log("\nOuverture (c4) : zone d'actions collante à toutes les tailles, une seule annonce par revente");
  const view = read('js/views/opening.js');
  const css = parseCss(read('css/opening-plus.css'));
  const app = parseCss(read('css/app.css'));
  const html = read('index.html');
  const dockSel = ".opening[data-phase='revealed'] .opening__dock";

  /* Défaut 9 : « Tout révéler » garde son bouton dans la zone collante, comme la carte révélée une à une. */
  const revealAll = between(view, 'function revealAll()', 'function showSummary()');
  check(
    /<div class="opening__dock">\s*<div class="opening__actions">\s*<button[^>]*data-summary[^>]*>[\s\S]*?<\/button><\/div>\s*<\/div>/.test(revealAll),
    "« Tout révéler » : le bouton « Voir le récapitulatif » est dans la zone d'actions collante (.opening__dock)",
  );
  const single = between(view, 'function resultHtml(', '/** Annonce lue une fois');
  check(single.includes('class="opening__dock"') && single.includes('data-sell-one'), "carte révélée une à une : les actions restent dans la même zone collante");

  /* Défaut 10 et 11 : la scène ne bloque plus le sticky, la zone se colle à toutes les tailles. */
  const scene = find(css, '.opening').filter((r) => !r.at && decl(r, 'overflow') !== undefined);
  check(scene.length > 0 && scene.every((r) => decl(r, 'overflow') === 'clip'), "scène d'ouverture : overflow: clip à toutes les tailles (hidden, dans app.css, en ferait un conteneur de défilement : plus de sticky)");
  check(
    app.some((r) => !r.at && selectors(r).includes('.opening') && decl(r, 'overflow') === 'hidden') && html.indexOf('css/app.css') < html.indexOf('css/opening-plus.css'),
    "feuilles : opening-plus.css passe après app.css, c'est elle qui remplace overflow: hidden",
  );
  const dock = find(css, dockSel).filter((r) => !r.at);
  check(dock.length > 0 && dock.some((r) => decl(r, 'position') === 'sticky' && decl(r, 'bottom') === '0'), "zone d'actions : collée au bas de la fenêtre sans condition de largeur (petit portable, tablette, paysage)");
  check(dock.some((r) => decl(r, 'margin') && decl(r, 'padding')), "zone d'actions : le remplissage est compensé par des marges négatives (rien ne bouge quand tout tient à l'écran)");
  const fade = find(css, `${dockSel}.is-stuck`).filter((r) => !r.at);
  check(dock.every((r) => decl(r, 'background') === undefined) && fade.some((r) => /linear-gradient/.test(decl(r, 'background') || '')), "zone d'actions : le fondu sombre n'existe qu'une fois la zone collée (classe is-stuck), pas de rectangle derrière les boutons quand tout tient");
  check(/classList\.toggle\('is-stuck'/.test(view) && /removeEventListener\('scroll', queueDock\)/.test(view) && /sceneSize\?\.disconnect\(\)/.test(view), 'ouverture : la classe is-stuck suit le défilement et la hauteur de la scène, et ses écouteurs sont retirés au démontage');

  // Paysage peu haut : téléphone (≤ 480 px de haut) et petite fenêtre (jusqu'à 619 px, là où la grande mise en page deux colonnes n'est pas encore prévue).
  const phoneLandscape = /orientation:\s*landscape\)\s*and\s*\(max-height:\s*480px/;
  const lowLandscape = /orientation:\s*landscape\)\s*and\s*\(min-width:\s*560px\)\s*and\s*\(max-height:\s*619px/;
  const grid = css.filter((r) => selectors(r).includes(".opening[data-phase='revealed']") && decl(r, 'display') === 'grid');
  check(grid.some((r) => /min-width:\s*1000px\)\s*and\s*\(min-height:\s*620px/.test(r.at) && lowLandscape.test(r.at)), 'écran large et paysage peu haut : la carte à gauche, le résultat à droite (la zone ne se colle que dans la colonne de son résultat)');
  const phoneDock = css.filter((r) => selectors(r).includes(dockSel) && r.at && /width:\s*calc\(100% \+ 24px\)/.test(r.body));
  check(phoneDock.length === 1 && /max-width:\s*720px/.test(phoneDock[0].at) && phoneLandscape.test(phoneDock[0].at), 'téléphone : la zone débordante et les tailles compactes valent en portrait (≤ 720 px) comme en paysage (≤ 480 px de haut)');
  check(css.some((r) => selectors(r).includes('.is-immersive .topbar') && decl(r, 'position') === 'static' && phoneLandscape.test(r.at)), "téléphone en paysage : la barre du haut ne reste pas collée pendant l'ouverture (elle prendrait un sixième de la hauteur)");
  const toasts = css.filter((r) => r.sel.includes('.toasts') && lowLandscape.test(r.at));
  check(toasts.length > 0 && toasts.every((r) => /^(\d+px|calc\(var\(--sidebar-w\) \+ \d+px\))$/.test(decl(r, 'left') || '')) && toasts.some((r) => decl(r, 'transform') === 'none'), 'paysage peu haut : les notifications se posent dans la colonne de la carte (à droite de la barre latérale), pas sur les actions');

  const stuckToasts = css.filter((r) => r.sel.includes('.toasts') && r.sel.includes('.opening__dock.is-stuck') && /min-width:\s*1000px\)\s*and\s*\(min-height:\s*620px|min-width:\s*1024px\)\s*and\s*\(min-height:\s*620px/.test(r.at));
  check(stuckToasts.length === 2 && stuckToasts.some((r) => decl(r, 'transform') === 'none') && stuckToasts.some((r) => /--sidebar-w/.test(decl(r, 'left') || '')), 'écran large : quand la zone d\'actions est collée, les notifications se posent sous la carte (à droite de la barre latérale) et pas sur les boutons');

  /* Défaut 49 : une revente est annoncée une seule fois (le toast passe déjà par la zone live globale). */
  const sellCurrent = between(view, 'function sellCurrent()', 'function shipCurrent()');
  check(sellCurrent.includes('sell([owned.uid])') && !/\bannounce\(/.test(sellCurrent), 'revente à l\'ouverture : pas de seconde annonce locale en plus du toast');
  const sell = between(view, 'function sell(uids)', 'function amountChanged');
  check(/toast\([\s\S]*?sur ton solde/.test(sell), 'revente à l\'ouverture : le toast annonce le montant (ce qui reste lu aux lecteurs d\'écran)');
  const modal = read('js/ui/modal.js');
  check(/export function toast\([\s\S]*?announce\(text/.test(modal), 'toast : le texte est lu par la zone live globale');
}
