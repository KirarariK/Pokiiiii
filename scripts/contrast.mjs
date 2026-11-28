#!/usr/bin/env node
// Garde-fou de contraste (WCAG 2.1 AA) pour les neuf thèmes de css/themes.css.
//
//   node scripts/contrast.mjs
//
// Il lit le fichier généré, pas les palettes : ce qui est contrôlé est ce que le navigateur reçoit.
// Texte : 4,5:1 au moins (7:1 pour le texte principal). Contrôles (champs, interrupteurs, pastilles
// de choix) et anneau de focus : 3:1 au moins contre les fonds qui les entourent.
// Les couples « composites » reproduisent les mélanges de css/app.css et css/design.css
// (color-mix sur un fond) : badges de rareté, erreurs de formulaire, bandeaux d'état, pastilles.
// Sort avec le code 1 si un couple est sous le seuil.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { contrast, mix } from './color-utils.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const css = fs.readFileSync(path.join(ROOT, 'css/themes.css'), 'utf8');

/** { theme: { '--bg': '#0a0c14', … } } : seules les couleurs #rrggbb nous intéressent. */
const themes = {};
for (const m of css.matchAll(/(?::root,\s*)?\[data-theme='(\w+)'\]\s*\{([^}]*)\}/g)) {
  const vars = {};
  for (const v of m[2].matchAll(/(--[\w-]+):\s*(#[0-9a-fA-F]{6})\s*;/g)) vars[v[1]] = v[2].toLowerCase();
  themes[m[1]] = vars;
}
if (Object.keys(themes).length < 9) {
  console.error(`css/themes.css : ${Object.keys(themes).length} thèmes lus au lieu de 9.`);
  process.exit(1);
}

let failures = 0;
let checks = 0;
const check = (theme, label, fg, bg, min) => {
  checks++;
  const ratio = contrast(fg, bg);
  if (ratio < min) {
    failures++;
    console.log(`  ÉCHEC ${theme} : ${label} ${fg} sur ${bg} = ${ratio.toFixed(2)} (minimum ${min})`);
  }
};

const RARITIES = ['commune', 'peu_commune', 'rare', 'ultra_rare', 'legendaire', 'mythique'];

for (const [id, t] of Object.entries(themes)) {
  const v = (name) => {
    if (!t[name]) throw new Error(`${id} : variable ${name} absente de css/themes.css`);
    return t[name];
  };
  const bgs = [v('--bg'), v('--bg-2'), v('--surface'), v('--surface-2')];

  /* ---- texte sur les fonds de page et de panneau ---- */
  for (const bg of bgs) {
    check(id, 'texte', v('--text'), bg, 7);
    check(id, 'texte secondaire', v('--text-2'), bg, 4.5);
    check(id, 'texte discret', v('--muted'), bg, 4.5);
    check(id, 'couleur principale en texte', v('--primary-text'), bg, 4.5);
    check(id, 'accent en texte', v('--accent-text'), bg, 4.5);
    check(id, 'lien', v('--link'), bg, 4.5);
    check(id, 'succès', v('--success'), bg, 4.5);
    check(id, 'danger (texte)', v('--danger-text'), bg, 4.5);
    for (const r of RARITIES) check(id, `rareté ${r}`, v(`--r-${r}`), bg, 4.5);
  }
  check(id, 'texte sur surface 3', v('--text'), v('--surface-3'), 7);
  check(id, 'texte secondaire sur surface 3', v('--text-2'), v('--surface-3'), 4.5);
  check(id, 'texte discret sur surface 3', v('--muted'), v('--surface-3'), 4.5);

  /* ---- boutons et pastilles pleines ---- */
  check(id, 'bouton principal (début)', v('--on-primary'), v('--primary'), 4.5);
  check(id, 'bouton principal (fin)', v('--on-primary'), v('--primary-2'), 4.5);
  check(id, 'pastille de succès', v('--on-success'), v('--success'), 4.5);

  /* ---- composites : les mélanges réellement peints ---- */
  for (const base of [v('--surface'), v('--bg-2'), v('--bg')]) {
    // .eyebrow : couleur principale sur un voile de 12 % de couleur principale
    check(id, 'eyebrow', v('--primary-text'), mix(v('--primary'), base, 0.12), 4.5);
    // .form__error : texte d'erreur sur un voile de 14 % de danger
    check(id, 'erreur de formulaire', v('--danger-text'), mix(v('--danger'), base, 0.14), 4.5);
    // .btn--danger : texte mélangé (68 % danger, 32 % texte) sur un voile de 16 % de danger
    check(id, 'bouton danger', mix(v('--danger'), v('--text'), 0.68), mix(v('--danger'), base, 0.16), 4.5);
    // .mult.is-up : gain sur un voile de 18 % de succès
    check(id, 'multiplicateur gagnant', mix(v('--success'), v('--text'), 0.68), mix(v('--success'), base, 0.18), 4.5);
    // .note--info / .statusbar__item : texte secondaire, lien et titres sur un voile d'accent
    check(id, "bandeau d'information (démo, 20 %)", v('--text-2'), mix(v('--accent'), base, 0.2), 4.5);
    check(id, "bandeau d'information", v('--text-2'), mix(v('--accent'), base, 0.12), 4.5);
    check(id, 'lien dans un bandeau', v('--link'), mix(v('--accent'), base, 0.12), 4.5);
    // .statusbar__item--pause / .note--warn : texte sur un voile d'avertissement
    check(id, 'bandeau de pause', v('--text-2'), mix(v('--warning'), base, 0.15), 4.5);
    check(id, 'bandeau d\'erreur', v('--text-2'), mix(v('--danger'), base, 0.14), 4.5);
  }
  for (const r of RARITIES) {
    // .badge--rarity : teinte de rareté (68 %) mêlée au texte, sur un voile de 20 % de la rareté
    const rc = v(`--r-${r}`);
    check(id, `badge de rareté ${r}`, mix(rc, v('--text'), 0.68), mix(rc, v('--surface'), 0.2), 4.5);
  }

  /* ---- composants d'interface : 3:1 (WCAG 1.4.11) ---- */
  for (const bg of bgs) {
    check(id, 'bordure de champ et de contrôle', v('--control-border'), bg, 3);
    check(id, 'anneau de focus', v('--primary'), bg, 3);
  }
}

/* ---- theme-color d'avant le premier affichage : doit suivre --bg ---- */
const init = fs.readFileSync(path.join(ROOT, 'js/theme-init.js'), 'utf8');
for (const [id, t] of Object.entries(themes)) {
  const m = init.match(new RegExp(`${id}:\\s*'(#[0-9a-fA-F]{6})'`));
  checks++;
  if (!m) {
    failures++;
    console.log(`  ÉCHEC ${id} : couleur absente de js/theme-init.js (theme-color avant le premier affichage)`);
  } else if (m[1].toLowerCase() !== t['--bg']) {
    failures++;
    console.log(`  ÉCHEC ${id} : js/theme-init.js a ${m[1]}, css/themes.css a ${t['--bg']} (relancer npm run themes et recopier --bg)`);
  }
}

if (failures) {
  console.log(`\n${failures} contrôle(s) en échec sur ${checks}.`);
  process.exit(1);
}
console.log(`Contrastes : ${checks} contrôles sur ${Object.keys(themes).length} thèmes, tous conformes (WCAG AA).`);
