#!/usr/bin/env node
// Garde-fou de l'application installable et de la page d'attente.
//
//   node scripts/check-pwa.mjs
//
// Vérifie le manifest (champs, icônes présentes et de la bonne taille), son lien dans index.html,
// l'en-tête dédié de vercel.json, et que la page ne contient aucun script en ligne (CSP stricte :
// script-src 'self'). Garde aussi la CSP elle-même (vercel.json : script-src 'self' sans 'unsafe-inline' ni
// 'unsafe-eval', identique à la balise meta d'index.html), l'absence de gestionnaires on…= dans la page et dans
// les gabarits HTML du code, et l'échappement HTML (esc() neutralise < > & " '). Un échec fait échouer npm run smoke.
// Aucun service worker : le site reste à jour à chaque déploiement.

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

/** Directives d'une politique de sécurité de contenu : { 'script-src': ["'self'"], … }. */
const parseCsp = (text) => Object.fromEntries(String(text).split(';').map((d) => d.trim().split(/\s+/)).filter((d) => d[0]).map(([name, ...values]) => [name, values]));
const headerCsp = vercel.headers.find((h) => h.source === '/(.*)')?.headers.find((h) => h.key === 'Content-Security-Policy')?.value;
const metaCsp = html.match(/<meta http-equiv="Content-Security-Policy" content="([^"]*)"/)?.[1];
const csp = parseCsp(headerCsp);
// Les scripts ne viennent que du site : ni 'unsafe-inline', ni 'unsafe-eval', ni joker, ni hôte tiers, ni data: / blob:.
const scriptDirectives = ['script-src', 'script-src-elem', 'script-src-attr'].filter((name) => name in csp);
expect(Boolean(headerCsp) && JSON.stringify(csp['script-src']) === JSON.stringify(["'self'"]), "vercel.json : l'en-tête CSP contient script-src 'self' et rien d'autre");
expect(scriptDirectives.every((name) => csp[name].every((v) => v === "'self'" || v === "'none'")), "vercel.json : aucune directive de script n'autorise 'unsafe-inline', 'unsafe-eval', un joker ou un hôte tiers");
expect(csp['default-src']?.join(' ') === "'self'" && csp['object-src']?.join(' ') === "'none'" && csp['base-uri']?.join(' ') === "'self'" && csp['frame-ancestors']?.join(' ') === "'none'", "vercel.json : default-src 'self', object-src 'none', base-uri 'self', frame-ancestors 'none'");
expect(!/unsafe-eval|\*|https?:|data:|blob:/.test((csp['default-src'] ?? []).join(' ') + (csp['script-src'] ?? []).join(' ')), 'vercel.json : default-src et script-src sans joker, hôte ni schéma data: ou blob:');
// La balise <meta> d'index.html est la même politique, moins frame-ancestors (que les balises meta ne savent pas porter).
const withoutAncestors = (policy) => Object.entries(parseCsp(policy)).filter(([name]) => name !== 'frame-ancestors').map(([name, values]) => `${name} ${values.join(' ')}`).sort().join(';');
expect(Boolean(metaCsp) && withoutAncestors(metaCsp) === withoutAncestors(headerCsp), "index.html : la CSP de la balise meta est celle de vercel.json (hors frame-ancestors)");
// Rien ne s'exécute en ligne : ni gestionnaire d'événement (onclick=…), ni adresse javascript:, dans la page ni dans les gabarits HTML du code.
const handler = /<[a-z][^<>]*\son[a-z]{3,}\s*=/i;
expect(!handler.test(html) && !/href\s*=\s*["']?\s*javascript:/i.test(html), 'index.html : aucun gestionnaire on…= ni adresse javascript:');
const sources = [];
for (const dir of ['js', 'js/ui', 'js/views', 'js/data']) for (const f of fs.readdirSync(path.join(ROOT, dir))) if (f.endsWith('.js')) sources.push(`${dir}/${f}`);
const inlineHandlers = sources.filter((f) => handler.test(read(f)) || /href\s*=\s*\\?["']?\s*javascript:/i.test(read(f)));
expect(inlineHandlers.length === 0, `js/ : aucun gabarit HTML ne porte de gestionnaire on…= ni d'adresse javascript:${inlineHandlers.length ? ` (${inlineHandlers.join(', ')})` : ''}`);

console.log('Échappement HTML');
const { esc } = await import('../js/format.js');
const hostile = ['<img src=x onerror=alert(1)>', '"><script>alert(1)</script>', "' onmouseover='alert(1)", '&lt;b&gt;', '<svg/onload=alert(1)>'];
expect(esc('<>&"\'') === '&lt;&gt;&amp;&quot;&#39;', 'esc() neutralise < > & " \'');
expect(hostile.every((text) => !/[<>"']/.test(esc(text))), 'esc() : aucun texte hostile ne garde de < > " \' après échappement');
expect(esc('&lt;') === '&amp;lt;' && esc(null) === '' && esc(undefined) === '' && esc(5) === '5', 'esc() : une entité déjà écrite est protégée à son tour, null et undefined donnent un texte vide');
let leaks = 0;
for (let code = 0; code < 0x300; code++) if (/[<>"']/.test(esc(`a${String.fromCharCode(code)}b`).replace(/&(amp|lt|gt|quot|#39);/g, ''))) leaks++;
expect(leaks === 0, 'esc() : aucun caractère, pris seul, ne ressort comme balise ou guillemet');

if (failures) {
  console.log(`\n${failures} contrôle(s) en échec.`);
  process.exit(1);
}
console.log('Application installable : tout est conforme.');
