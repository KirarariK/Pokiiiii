#!/usr/bin/env node
// Balayage dans un vrai navigateur (à lancer à la main, il n'est pas branché sur `npm run smoke`) : aucun défilement horizontal
// à 320 px (WCAG 1.4.10) sur les 45 pages, visiteur et connecté, en pointeur fin (zoom 400 % d'un écran de bureau) et tactile,
// puis dans les états que le simple passage sur chaque page ne déclenche pas : collection avec 1 puis 12 cartes cochées (barre de
// sélection, fenêtres Livrer et Revendre), collection avec une cote à la baisse (pastille « Cote à la baisse −N % »), classement avec le
// joueur visible, profil. Il contrôle aussi quelques comportements au clavier qui se mesurent à l'écran : la barre de sélection (et la barre
// latérale) ne font pas défiler la page quand elles reçoivent le focus, aucune carte focalisée ne passe sous la barre, les rangées
// horizontales de l'accueil et de la page d'un pack montrent la tuile focalisée en entier, et l'inscription garde le champ focalisé et
// son message d'erreur au-dessus du bouton collant.
//
//   npm start                                  (serveur statique sur 4173, dans un autre terminal)
//   NODE_PATH=$(npm root -g) node scripts/mobile-navigateur.mjs [largeurs, par défaut 320] [URL de la page, par défaut http://127.0.0.1:4173/index.html]
//   exemple : node scripts/mobile-navigateur.mjs 320,360,390
//
// Il faut Playwright (installé globalement ou dans node_modules) ; sans lui, le script le dit et sort sans erreur. Sort avec le code 1 si une page
// déborde ou si un contrôle échoue.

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
/** Défile la page à une position donnée, sans animation ; position actuelle. */
const scrollTo = (p, top) => p.evaluate((y) => window.scrollTo({ top: y, behavior: 'instant' }), top);
const scrollY = (p) => p.evaluate(() => Math.round(window.scrollY));
/** Le défilement du focus est animé (défilement doux) : on attend qu'il se termine avant de mesurer. */
const SETTLE = 700;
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

      // Rangées qui défilent à l'horizontale (accueil : « Les plus grosses cartes tirables » sous 640 px ; page d'un pack : « Autres boosters ») :
      // au clavier, la tuile focalisée est visible en entier dans sa rangée (le calage du défilement en laissait 12 px sur 150).
      for (const [route, container, tile] of [['/', '.hits', '.hits > a'], ['/packs/rosee', '.others__row', '.others__row > a']]) {
        await page.goto(`${BASE}#${route}`);
        await page.waitForTimeout(500);
        const n = await page.locator(tile).count();
        if (!n || (container === '.hits' && width > 640)) continue;
        await page.locator(tile).first().focus();
        for (let i = 0; i < n; i++) {
          await page.waitForTimeout(SETTLE / 2);
          const seen = await page.evaluate((box) => {
            const el = document.activeElement.closest('a');
            const row = document.querySelector(box);
            if (!el || !row?.contains(el)) return null;
            const a = el.getBoundingClientRect();
            const b = row.getBoundingClientRect();
            return { shown: Math.round(Math.min(a.right, b.right) - Math.max(a.left, b.left)), full: Math.round(a.width) };
          }, container);
          if (seen && seen.shown < seen.full - 1) wide.push(`${route} : tuile ${i + 1} de « ${container} » focalisée mais visible sur ${seen.shown} px de ${seen.full}`);
          await page.keyboard.press('Tab');
        }
      }

      if (!logged) {
        // Inscription : au clavier, le champ qui a le focus n'est pas sous le bouton collant ; un envoi refusé montre son message
        // (au-dessus du bouton collant et de la barre d'onglets), près du champ fautif.
        await page.goto(`${BASE}#/connexion?mode=inscription`);
        await page.reload();
        await page.waitForTimeout(500);
        const zone = () => page.evaluate(() => {
          const btn = document.querySelector('.auth button[type=submit]');
          const tabs = document.querySelector('.tabbar');
          const sticky = getComputedStyle(btn).position === 'sticky';
          const tabsTop = tabs && getComputedStyle(tabs).display !== 'none' ? tabs.getBoundingClientRect().top : innerHeight;
          return Math.min(sticky ? btn.getBoundingClientRect().top - 6 : innerHeight, tabsTop, innerHeight);
        });
        // Fenêtre de 640 px, puis plus basse (petit téléphone, clavier virtuel ouvert) : c'est là que le champ de la date passait sous le bouton.
        for (const height of [640, 520]) {
          await page.setViewportSize({ width, height });
          await page.goto(`${BASE}#/connexion?mode=inscription`);
          await page.reload();
          await page.waitForTimeout(400);
          await page.locator('#auth-pseudo').focus();
          for (let i = 0; i < 8; i++) {
            await page.keyboard.press('Tab');
            await page.waitForTimeout(SETTLE / 2);
            const covered = await page.evaluate((limit) => {
              const el = document.activeElement;
              if (!el || el.matches('.auth button[type=submit]')) return null;
              const r = el.getBoundingClientRect();
              return r.bottom > limit + 0.5 && r.top < innerHeight ? `${el.id || el.name || el.tagName} (bas à ${Math.round(r.bottom)} px, bouton collant dès ${Math.round(limit)} px)` : null;
            }, await zone());
            if (covered) wide.push(`inscription (fenêtre de ${height} px de haut) : le champ focalisé est sous le bouton collant : ${covered}`);
          }
        }
        await page.setViewportSize({ width, height: 640 });
        const refusals = [
          ['rien rempli', async () => {}],
          ['mineur', async () => {
            await page.fill('#auth-pseudo', 'Testeur1');
            await page.fill('input[name=birth]', '2015-01-01');
            await page.check('input[name=terms]');
          }],
        ];
        for (const [label, fill] of refusals) {
          await page.goto(`${BASE}#/connexion?mode=inscription`);
          await page.reload();
          await page.waitForTimeout(400);
          await fill();
          await page.locator('.auth button[type=submit]').evaluate((b) => b.click());
          await page.waitForTimeout(SETTLE);
          const box = await page.evaluate(() => {
            const e = document.getElementById('auth-error');
            const r = e.getBoundingClientRect();
            return { hidden: e.hidden, top: r.top, bottom: r.bottom, role: e.getAttribute('role'), described: (document.activeElement.getAttribute('aria-describedby') || '').split(' ').includes('auth-error') };
          });
          const limit = await zone();
          if (box.hidden || box.top < 0 || box.bottom > limit + 0.5) wide.push(`inscription (${label}) : le message d'erreur n'est pas visible (${Math.round(box.top)} à ${Math.round(box.bottom)} px, zone visible jusqu'à ${Math.round(limit)} px)`);
          if (box.role !== 'alert' || !box.described) wide.push(`inscription (${label}) : le message d'erreur a perdu role="alert" ou aria-describedby`);
        }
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
        // Cote à la baisse : la pastille « Cote à la baisse −N % » reste dans sa tuile (pas de défilement horizontal, pas de chevauchement).
        await page.evaluate(async () => {
          const st = await import('./js/store.js');
          const { setPrice } = await import('./js/stock.js');
          st.getState().cards.forEach((c) => setPrice(c.cardId, Math.round(c.value * 0.75)));
        });
        await page.goto(`${BASE}#/collection`);
        await page.reload();
        await page.waitForTimeout(700);
        const drop = await page.evaluate(() => {
          const out = [];
          const rects = [];
          for (const tile of document.querySelectorAll('.tile-wrap')) {
            const d = tile.querySelector('.delta');
            if (!d) continue;
            const a = d.getBoundingClientRect();
            const t = tile.getBoundingClientRect();
            rects.push(a);
            if (a.left < t.left - 0.5 || a.right > t.right + 0.5) out.push('déborde de sa tuile');
          }
          rects.forEach((a, i) => rects.slice(i + 1).forEach((b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom && out.push('chevauche une autre pastille')));
          return { count: rects.length, problems: [...new Set(out)], sw: document.documentElement.scrollWidth - document.documentElement.clientWidth };
        });
        if (!drop.count) wide.push('collection avec cote à la baisse : aucune pastille affichée (état non atteint)');
        if (drop.sw > 1) wide.push(`/collection avec cote à la baisse (+${drop.sw}px)`);
        for (const problem of drop.problems) wide.push(`collection avec cote à la baisse : la pastille ${problem}`);

        // Clavier, avec une sélection : la barre de sélection collée et la barre latérale ne font pas défiler la page quand elles
        // reçoivent le focus, et aucune carte focalisée ne passe sous la barre. Puis « Annuler » : le focus ne tombe pas sur <body>.
        await page.evaluate(async () => {
          const st = await import('./js/store.js');
          for (let i = 0; i < 3; i++) st.buyPacks('rosee', 10); // 10 packs par commande au plus : de quoi faire défiler la page
          st.markRevealed([...st.getState().pending]);
        });
        await page.goto(`${BASE}#/collection`);
        await page.reload();
        await page.waitForTimeout(700);
        await page.locator('.tile-check input').first().evaluate((box) => { if (!box.checked) box.click(); });
        await page.waitForTimeout(300);
        for (const sel of ['[data-clear]', '[data-ship]', '[data-sell-selected]']) {
          await scrollTo(page, 400);
          await page.waitForTimeout(100);
          const before = await scrollY(page);
          await page.locator(`.selbar ${sel}`).focus();
          await page.waitForTimeout(SETTLE);
          const after = await scrollY(page);
          if (Math.abs(after - before) > 2) wide.push(`collection avec sélection : focaliser « ${sel} » de la barre fait défiler la page (${before} → ${after} px)`);
        }
        await scrollTo(page, 400);
        await page.locator('[data-sel-jump]').focus();
        await page.keyboard.press('Enter');
        await page.waitForTimeout(SETTLE);
        const jumped = await scrollY(page);
        if (Math.abs(jumped - 400) > 40) wide.push(`collection avec sélection : le lien « Aller aux actions de la sélection » fait défiler la page (400 → ${jumped} px)`);
        const side = page.locator('.sidebar a');
        if ((await side.count()) && (await side.first().isVisible())) {
          for (let i = 0; i < (await side.count()); i++) {
            await scrollTo(page, 0);
            await side.nth(i).focus();
            await page.waitForTimeout(SETTLE / 2);
            const y = await scrollY(page);
            if (y > 40) wide.push(`collection avec sélection : focaliser le lien ${i + 1} de la barre latérale fait défiler la page (0 → ${y} px)`);
          }
        }
        await scrollTo(page, 0);
        const under = [];
        const tilesNow = await page.locator('.coll-grid .tile-wrap').count();
        for (let i = 0; i < Math.min(12, tilesNow); i++) {
          for (const kind of ['input[data-select]', 'button[data-detail]']) {
            const el = page.locator('.coll-grid .tile-wrap').nth(i).locator(kind);
            if (!(await el.count())) continue;
            await el.focus();
            await page.waitForTimeout(SETTLE);
            const hit = await page.evaluate(() => {
              const a = document.activeElement.getBoundingClientRect();
              const bar = document.querySelector('.selbar')?.getBoundingClientRect();
              const covered = bar && Math.min(a.bottom, bar.bottom) - Math.max(a.top, bar.top) > 0 && a.right > bar.left && a.left < bar.right;
              return covered ? `${Math.round(a.top)}–${Math.round(a.bottom)} px sous la barre (${Math.round(bar.top)}–${Math.round(bar.bottom)} px)` : '';
            });
            if (hit) under.push(`${kind.split('[')[0]} de la carte ${i + 1} : ${hit}`);
          }
        }
        if (under.length) wide.push(`collection avec sélection : focus de carte sous la barre de sélection (${under.join(', ')})`);
        await page.locator('.selbar [data-clear]').focus();
        await page.keyboard.press('Enter');
        await page.waitForTimeout(400);
        if (await page.evaluate(() => document.activeElement === document.body)) wide.push('collection : après « Annuler », le focus est tombé sur <body>');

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
      console.log(`${width} px ${touch ? 'tactile' : 'pointeur fin'}, ${logged ? 'connecté' : 'visiteur'} : ${ROUTES.length} pages | erreurs JS ${errors.length} | anomalies ${wide.join(' ; ') || 'aucune'}`);
      await ctx.close();
    }
  }
}

await browser.close();
console.log(bad ? `\n${bad} anomalie(s)` : '\nAucune anomalie.');
process.exit(bad ? 1 : 0);
