#!/usr/bin/env node
// Balayage dans un vrai navigateur (à lancer à la main, il n'est pas branché sur `npm run smoke`) : aucun défilement horizontal
// à 320 px (WCAG 1.4.10) sur les 45 pages, visiteur et connecté, en pointeur fin (zoom 400 % d'un écran de bureau) et tactile,
// puis dans les états que le simple passage sur chaque page ne déclenche pas : collection avec 1 puis 12 cartes cochées (barre de
// sélection, fenêtres Livrer et Revendre), classement avec le joueur visible, profil.
//
//   npm start                                  (serveur statique sur 4173, dans un autre terminal)
//   NODE_PATH=$(npm root -g) node scripts/mobile-navigateur.mjs [largeurs, par défaut 320] [URL de la page, par défaut http://127.0.0.1:4173/index.html]
//   exemple : node scripts/mobile-navigateur.mjs 320,360,390
//
// Il faut Playwright (installé globalement ou dans node_modules) ; sans lui, le script le dit et sort sans erreur. Sort avec le code 1 si une page déborde.

import { createRequire } from 'node:module';

const widths = (process.argv[2] || '320').split(',').map(Number);
const BASE = process.argv[3] || 'http://127.0.0.1:4173/index.html';
const ROUTES = ['/', '/packs', '/packs/rosee', '/packs/prisme', '/packs/orage', '/packs/millesime', '/packs/brasier', '/packs/canopee', '/packs/zenith', '/packs/joyau', '/ouverture', '/evolution', '/collection', '/livraisons', '/giveaways', '/giveaways/brasier', '/giveaways/aurore', '/recompenses', '/classement', '/solde', '/profil', '/parametres', '/connexion', '/equite', '/equite/tirage/1', '/regles', '/bilan', '/albums', '/albums/base1', '/collection?onglet=bilan', '/collection?onglet=livraison', '/collection?onglet=historique', '/packs/rosee?essai=1', '/cartes', '/cartes?q=pika', '/admin', '/admin/stock', '/faq', '/transparence', '/contact', '/legal/cgv', '/legal/cgu', '/legal/confidentialite', '/legal/mentions', '/inconnue'];

let chromium;
try {
  ({ chromium } = createRequire(import.meta.url)('playwright'));
} catch {
  console.log('Playwright est introuvable : balayage non lancé (NODE_PATH=$(npm root -g) si Playwright est installé globalement).');
  process.exit(0);
}

const overflow = (p) => p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const browser = await chromium.launch(process.env.HTTPS_PROXY ? { proxy: { server: process.env.HTTPS_PROXY, bypass: '127.0.0.1,localhost' } } : {});
let bad = 0;

for (const width of widths) {
  for (const touch of [false, true]) {
    for (const logged of [false, true]) {
      const ctx = await browser.newContext({ viewport: { width, height: 640 }, deviceScaleFactor: 1, locale: 'fr-FR', isMobile: touch, hasTouch: touch });
      const page = await ctx.newPage();
      const errors = [];
      page.on('pageerror', (e) => errors.push(e.message));
      await page.goto(`${BASE}#/`);
      await page.evaluate(() => localStorage.setItem('coffreo.theme.v1', JSON.stringify({ id: 'feu', at: 1 })));
      if (logged) {
        await page.goto(`${BASE}#/connexion?mode=inscription`);
        await page.reload();
        await page.waitForTimeout(500);
        await page.fill('#auth-pseudo', 'DRAGONMASTER2024'); // 16 caractères : le plus long pseudo accepté
        await page.fill('input[name=birth]', '1990-05-17');
        await page.check('input[name=terms]');
        await page.click('button[type=submit]');
        await page.waitForTimeout(600);
        await page.evaluate(() => {
          const s = JSON.parse(localStorage.getItem('coffreo.demo.v1'));
          s.settings.realityCheck = 0;
          s.balance = 90_000_000;
          localStorage.setItem('coffreo.demo.v1', JSON.stringify(s));
        });
        await page.reload();
        await page.waitForTimeout(500);
        await page.evaluate(async () => {
          const st = await import('./js/store.js');
          st.buyPacks('rosee', 4);
          st.markRevealed([...st.getState().pending]);
        });
      } else {
        await page.reload();
        await page.waitForTimeout(300);
      }

      const wide = [];
      for (const route of ROUTES) {
        await page.goto(`${BASE}#${route}`);
        await page.waitForTimeout(330);
        const w = await overflow(page);
        if (w > 1) wide.push(`${route} (+${w}px)`);
      }

      if (logged) {
        // Collection : la barre de sélection (nombre de cartes et montant variables) et les fenêtres qu'elle ouvre.
        await page.goto(`${BASE}#/collection`);
        await page.reload();
        await page.waitForTimeout(700);
        const boxes = await page.locator('.tile-check input').count();
        for (const k of [1, Math.min(boxes, 12)]) {
          // clic par le script : la barre de sélection collante peut recouvrir une case, et un clic réel tomberait dessus
          for (let i = 0; i < k; i++) await page.locator('.tile-check input').nth(i).evaluate((box) => { if (!box.checked) box.click(); });
          await page.waitForTimeout(250);
          const w = await overflow(page);
          if (w > 1) wide.push(`/collection avec ${k} carte(s) cochée(s) (+${w}px)`);
          for (const label of ['Livrer', 'Revendre']) {
            const button = page.locator('.selbar .btn', { hasText: label }).first();
            if (!(await button.count())) continue;
            await button.click();
            await page.waitForTimeout(350);
            const state = await page.evaluate(() => {
              const dialog = document.querySelector('.modal__dialog');
              return { sw: document.documentElement.scrollWidth - document.documentElement.clientWidth, over: dialog ? Math.round(dialog.getBoundingClientRect().right - innerWidth) : 0 };
            });
            if (state.sw > 1 || state.over > 0) wide.push(`fenêtre ${label} avec ${k} carte(s) (+${state.sw}px, fenêtre +${state.over}px)`);
            await page.keyboard.press('Escape');
            await page.waitForTimeout(250);
          }
        }
        // Classement : le joueur choisit d'apparaître, tous les onglets.
        await page.goto(`${BASE}#/classement`);
        await page.waitForTimeout(400);
        const visible = page.locator('[data-rank-public]');
        if (await visible.count()) {
          await visible.evaluate((e) => e.click());
          await page.waitForTimeout(400);
        }
        for (const tab of ['collection', 'monthly', 'total', 'rewards']) {
          const t = page.locator(`[data-tab="${tab}"]`);
          if (!(await t.count())) continue;
          await t.click();
          await page.waitForTimeout(300);
          const w = await overflow(page);
          if (w > 1) wide.push(`/classement onglet ${tab} (+${w}px)`);
        }
      }

      bad += wide.length;
      console.log(`${width} px ${touch ? 'tactile' : 'pointeur fin'}, ${logged ? 'connecté' : 'visiteur'} : ${ROUTES.length} pages | erreurs JS ${errors.length} | débordements ${wide.join(', ') || 'aucun'}`);
      await ctx.close();
    }
  }
}

await browser.close();
console.log(bad ? `\n${bad} débordement(s)` : '\nAucun débordement.');
process.exit(bad ? 1 : 0);
