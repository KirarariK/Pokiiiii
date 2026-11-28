#!/usr/bin/env node
// Garde-fou de l'application installable et de la page d'attente.
//
//   node scripts/check-pwa.mjs
//
// Vérifie le manifest (champs, icônes présentes et de la bonne taille), son lien dans index.html,
// l'en-tête dédié de vercel.json, et que la page ne contient aucun script en ligne (CSP stricte :
// script-src 'self'). Aucun service worker : le site reste à jour à chaque déploiement.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');

let failures = 0;
const ok = (label) => console.log(`  ok   ${label}`);
const fail = (label) => {
  failures++;
  console.log(`  ÉCHEC ${label}`);
};
const expect = (condition, label) => (condition ? ok(label) : fail(label));

/** Largeur et hauteur d'un PNG, lues dans son en-tête IHDR. */
function pngSize(file) {
  const buf = fs.readFileSync(path.join(ROOT, file));
  const isPng = buf.length > 24 && buf.subarray(1, 4).toString() === 'PNG';
  return isPng ? { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) } : null;
}

console.log('Application installable');
const manifest = JSON.parse(read('manifest.webmanifest'));
for (const key of ['name', 'short_name', 'start_url', 'display', 'background_color', 'theme_color', 'lang']) expect(manifest[key], `manifest : ${key}`);
expect(['standalone', 'minimal-ui', 'fullscreen'].includes(manifest.display), 'manifest : affichage installable');

for (const [size, purpose] of [[192, 'any'], [512, 'any'], [512, 'maskable']]) {
  const icon = manifest.icons?.find((i) => i.sizes === `${size}x${size}` && i.purpose === purpose);
  if (!icon) {
    fail(`manifest : icône ${size} px (${purpose}) déclarée`);
    continue;
  }
  const real = pngSize(icon.src);
  expect(real && real.w === size && real.h === size, `icône ${icon.src} : PNG de ${size} × ${size} px`);
}

const html = read('index.html');
expect(/<link rel="manifest" href="manifest\.webmanifest">/.test(html), 'index.html : lien vers le manifest');
expect(/apple-mobile-web-app-capable/.test(html) && /apple-touch-icon/.test(html), 'index.html : balises iOS');
expect(!fs.existsSync(path.join(ROOT, 'sw.js')), 'aucun service worker');

const vercel = JSON.parse(read('vercel.json'));
const entry = vercel.headers.find((h) => h.source === '/manifest.webmanifest');
expect(entry?.headers.some((h) => h.key === 'Content-Type' && h.value === 'application/manifest+json'), 'vercel.json : type du manifest');

console.log('Page d\'attente et CSP');
expect(!/<script(?![^>]*\ssrc=)[^>]*>/.test(html), 'index.html : aucun script en ligne');
expect(!/<style[\s>]/.test(html), 'index.html : aucune balise <style> en ligne');
expect(/class="boot"/.test(html) && /<noscript>/.test(html), 'index.html : écran d\'attente et message sans JavaScript');
expect(/css\/design\.css/.test(html), 'index.html : feuille css/design.css reliée');

if (failures) {
  console.log(`\n${failures} contrôle(s) en échec.`);
  process.exit(1);
}
console.log('Application installable : tout est conforme.');
