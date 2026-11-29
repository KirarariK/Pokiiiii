// Ouverture des packs achetés : roulette carte par carte, puis récapitulatif.
//
// Les cartes sont déjà au coffre au moment où cette page s'affiche (le tirage
// a lieu à l'achat, par ticket vérifiable) : l'animation ne fait que révéler
// le résultat. Quitter la page en cours de route ne fait donc rien perdre.
//
// La bande de la roulette est HONNÊTE : les cartes qui défilent autour de la
// carte gagnée sont tirées avec les mêmes probabilités que le pack. Aucune
// « quasi-victoire » n'est fabriquée pour faire croire qu'un gros lot est
// passé près.
//
// Rythme : une carte dont le rachat ne rend pas le prix du pack se révèle vite ; une carte qui le
// rend prend son temps. Dès 5 packs, l'ouverture « en chaîne » enchaîne seule les cartes banales
// (roulette courte, miniature qui rejoint le rail) et ne s'arrête que sur les autres. On ne change
// que la durée passée sur chaque carte : ni la carte, ni la bande, ni une probabilité.
//
// Les outils de cette scène sont répartis dans js/ui/ :
//   opening-logic.js    rythme, perspective chiffrée, records (sans DOM)
//   opening-rail.js     rail des cartes révélées
//   opening-summary.js  récapitulatif et ligne de garantie de rachat
//   confirm-tap.js      revente en deux temps ; shipping.js : demande de livraison

import { RULES } from '../config.js';
import { cardById, cardRef, packAvailable } from '../catalog.js';
import { rarityOf } from '../collection-lib.js';
import { RARITIES, packBySlug } from '../data/packs.js';
import { drawFromPack } from '../draw.js';
import { esc, eur, imgUrl, num, pct } from '../format.js';
import { icon } from '../icons.js';
import { intFrom, seeded } from '../rng.js';
import { buybackOf, buybackRate, canShip, getState, markRevealed, ownedByUid, sellCards, setSetting } from '../store.js';
import { emptyState } from '../ui/blocks.js';
import { cardBack, cardImage, rarityBadge } from '../ui/card.js';
import { disarmAll, isArmed, tapTwice } from '../ui/confirm-tap.js';
import { refreshCountdowns } from '../ui/countdown.js';
import { HAPTIC_REVEAL, attachTilt, burst, countUp, haptic, motionOk, sfx, shake } from '../ui/effects.js';
import { openModal, toast } from '../ui/modal.js';
import { CHAIN_MIN, bestBefore, chainApplies, isRecord, perspectiveOf, proofHref, ratioLabel, reelPlan, spinEase, stakesOf, timingFor } from '../ui/opening-logic.js';
import { railHtml, slotAttrs, slotInner } from '../ui/opening-rail.js';
import { lockLine, summaryHtml } from '../ui/opening-summary.js';
import { packArt, packArtInfo, themeGlow } from '../ui/pack-art.js';
import { openShipping } from '../ui/collection-flows.js';
import { orderCards } from '../ui/opening-order.js';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** Au-delà, un début de session gardé dans l'onglet est considéré comme périmé (onglet resté ouvert des jours). */
const SESSION_MAX_MS = 12 * 3_600_000;
const SESSION_KEY = 'coffreo.session.v1';

/**
 * Début de la session : sert au bilan « depuis ton arrivée » du récapitulatif. Il est gardé dans l'onglet
 * (sessionStorage) : un rechargement en pleine ouverture ne remet pas le bilan à zéro. Sans stockage
 * (navigation privée, accès refusé), c'est le chargement de la page.
 */
function startOfSession() {
  const now = Date.now();
  try {
    const saved = Number(sessionStorage.getItem(SESSION_KEY));
    if (Number.isFinite(saved) && saved > 0 && saved <= now && now - saved < SESSION_MAX_MS) return saved;
    sessionStorage.setItem(SESSION_KEY, String(now));
  } catch {
    // Stockage indisponible : le repli est l'instant du chargement.
  }
  return now;
}
const sessionStart = startOfSession();

/** Charge une image ; se résout quand elle est prête, ou après `timeout` ms. */
function preload(src, timeout = 3000) {
  return new Promise((resolve) => {
    const img = new Image();
    const done = () => resolve(src);
    img.onload = done;
    img.onerror = done;
    img.src = src;
    setTimeout(done, timeout);
  });
}

const soundIcon = () => icon(getState().settings.sound ? 'volume-2' : 'volume-x');

/** Intensité des particules selon la rareté. */
const BURST = { peu_commune: 40, rare: 70, ultra_rare: 110, legendaire: 170, mythique: 240 };

/** Nombre de lamelles du haut du sachet : chacune suit la déchirure et se recourbe. */
const SLICES = 24;
/** Part de la hauteur du sachet que couvre la bande du haut (un peu plus bas que la ligne de coupe). */
const STRIP = 13;
/** Hauteur de la ligne de coupe au point i (en % de la hauteur du sachet) : des dents de scie irrégulières. */
const jag = (i) => 10.6 + (i % 2 ? 1.3 : -1.3) + Math.sin(i * 2.7) * 0.5;

/** Découpe du corps du sachet, sous la ligne de coupe. */
function bodyClip() {
  const pts = [];
  for (let i = 0; i <= SLICES; i++) pts.push(`${((i / SLICES) * 100).toFixed(2)}% ${jag(i).toFixed(2)}%`);
  return `polygon(${pts.join(', ')}, 100% 100%, 0% 100%)`;
}

/** Haut du sachet en lamelles : chacune porte sa part de l'illustration et son bout de bord déchiré. */
function stripHtml(info) {
  let out = '';
  for (let i = 0; i < SLICES; i++) {
    const yl = ((jag(i) / STRIP) * 100).toFixed(1);
    const yr = ((jag(i + 1) / STRIP) * 100).toFixed(1);
    out += `<span class="opening__slice" style="clip-path:polygon(0 0, 100% 0, 100% ${yr}%, 0 ${yl}%)"><img src="${info.src}" alt="" draggable="false"><i class="opening__sheen"></i></span>`;
  }
  return out;
}

function sceneHtml(pack, session, queue) {
  const { sound, fast, chain } = getState().settings;
  const total = session.length;
  const info = packArtInfo(pack);
  const waiting = new Set(queue.map((o) => o.uid));
  const slots = session.map((o) => (waiting.has(o.uid) ? { owned: null, card: null } : { owned: o, card: cardById(o.cardId) }));
  return `
  <section class="opening" data-phase="idle" data-total="${total}" ${total > 1 ? 'data-multi' : ''} style="--glow:${themeGlow(pack.theme)}">
    <h1 class="sr-only" tabindex="-1" data-anchor>Ouverture : ${esc(pack.name)}</h1>
    <header class="opening__bar">
      <span class="opening__title"><strong>${esc(pack.name)}</strong><span data-progress></span></span>
      <span class="opening__tools">
        <button class="btn btn--icon btn--ghost" type="button" data-sound aria-pressed="${sound}" aria-label="Son" title="Son">${soundIcon()}</button>
        <button class="btn btn--secondary btn--sm opening__tool" type="button" data-fast aria-pressed="${fast}" title="Passe la roulette et révèle la carte tout de suite" aria-label="Rapide">${icon('fast-forward', { size: 15 })}<span class="opening__tool-label">Rapide</span></button>
        ${total >= CHAIN_MIN ? `<button class="btn btn--secondary btn--sm opening__tool" type="button" data-chain aria-pressed="${chain}" title="Les cartes dont le rachat ne couvre pas le prix du pack défilent seules : l'ouverture s'arrête sur les autres" aria-label="Enchaîner">${icon('zap', { size: 15 })}<span class="opening__tool-label">Enchaîner</span></button>` : ''}
        ${total > 1 ? `<button class="btn btn--secondary btn--sm opening__tool opening__tool--skip" type="button" data-skip title="Révèle toutes les cartes restantes d'un coup">${icon('skip-forward', { size: 15 })}<span class="opening__tool-label">Tout révéler</span></button>` : ''}
      </span>
    </header>

    <div class="opening__stage">
      <span class="opening__aura" aria-hidden="true"></span>
      <span class="opening__rays" aria-hidden="true"></span>
      <span class="opening__ring" aria-hidden="true"></span>
      <canvas class="opening__fx" aria-hidden="true"></canvas>
      <canvas class="opening__sparks" aria-hidden="true"></canvas>
      <button class="opening__pack" type="button" data-open aria-label="Déchirer le pack pour l'ouvrir" style="--clip-body:${bodyClip()}">
        <span class="opening__pack-body">${packArt(pack, { lazy: false })}</span>
        ${
          info
            ? `<span class="opening__rig" aria-hidden="true" style="width:${info.width}%;aspect-ratio:${info.w}/${info.h}">
                <span class="opening__leak"></span>
                <span class="opening__slit"><span class="opening__slit-in"></span></span>
                <span class="opening__strip">${stripHtml(info)}</span>
                <span class="opening__tip"></span>
              </span>`
            : ''
        }
      </button>
      <div class="reel" data-reel hidden>
        <div class="reel__band">
          <div class="reel__window"><div class="reel__strip" data-strip></div></div>
          <span class="reel__marker" aria-hidden="true"></span>
        </div>
      </div>
      <button class="btn btn--secondary btn--sm opening__skipspin" type="button" data-skip-spin hidden>${icon('skip-forward', { size: 15 })}Passer la roulette</button>
      <div class="opening__card" data-card hidden>
        <div class="flip" data-tilt>
          <div class="flip__inner">
            <div class="flip__face flip__face--back">${cardBack()}</div>
            <div class="flip__face flip__face--front"><span class="tcg" data-front></span><span class="holo" aria-hidden="true"></span><span class="flip__glare" aria-hidden="true"></span></div>
          </div>
        </div>
      </div>
      <span class="opening__flash" aria-hidden="true"></span>
    </div>

    <p class="opening__hint" data-hint>${icon('sparkles', { size: 16 })}Glisse sur le haut du pack pour le déchirer, ou touche-le</p>
    <div class="opening__result" data-result hidden></div>
    <ol class="rail" data-rail-list aria-label="Cartes de l'ouverture" ${total > 1 ? '' : 'hidden'}>${railHtml(slots)}</ol>
    <p class="sr-only" role="status" aria-live="polite" data-live></p>
  </section>`;
}

export default {
  nav: 'packs',
  title: 'Ouverture',
  auth: true,
  immersive: true,

  render() {
    const { pack, session, queue } = orderCards();
    if (!queue.length || !pack) {
      return emptyState({
        iconName: 'package-open',
        title: 'Rien à ouvrir pour le moment',
        text: 'Achète un pack pour lancer une ouverture. Tes cartes déjà révélées sont dans ta collection.',
        level: 1,
        action: `<div class="empty__actions"><a class="btn btn--primary" href="#/packs">Voir les packs</a><a class="btn btn--secondary" href="#/collection">Ma collection</a></div>`,
      });
    }
    return sceneHtml(pack, session, queue);
  },

  mount(root) {
    const scene = root.querySelector('.opening');
    if (!scene) return null;

    const { order, pack, session, queue } = orderCards();
    const total = session.length;
    const lockUntil = order.at + RULES.buybackLockMinutes * 60_000;

    /** Carte en cours (indice dans `queue`) et état de la séquence. */
    let index = 0;
    let busy = false;
    let alive = true;
    /** Incrémenté pour couper toute séquence en cours (« Tout révéler », récapitulatif). */
    let run = 0;
    let skipSpin = null;
    let raf = 0;
    let ripRaf = 0;
    let untilt = () => {};
    /** La roulette en cours est-elle la version courte de la chaîne ? */
    let compactNow = false;
    let announcedStart = false;

    const $ = (sel) => scene.querySelector(sel);
    const packEl = $('[data-open]');
    const anchor = $('[data-anchor]');
    const stage = $('.opening__stage');
    const live = $('[data-live]');
    const railEl = $('[data-rail-list]');
    const skipSpinEl = $('[data-skip-spin]');
    const rig = packEl.querySelector('.opening__rig');
    const slices = rig ? [...rig.querySelectorAll('.opening__slice')] : [];
    const sheens = slices.map((el) => el.lastElementChild);
    const slitEl = rig?.querySelector('.opening__slit');
    const slitIn = rig?.querySelector('.opening__slit-in');
    const leakEl = rig?.querySelector('.opening__leak');
    const tipEl = rig?.querySelector('.opening__tip');
    const sparkCanvas = $('.opening__sparks');
    /** Mesures en pixels de la bande : refaites quand la taille change. */
    const geo = { w: 0, h: 0, sh: 0, left: [], sw: [], ox: 0, oy: 0 };
    let ripping = false;
    let shown = 0;

    const focusEl = (el) => {
      try {
        el?.focus({ preventScroll: true });
      } catch {
        // Élément retiré entre-temps : rien à faire.
      }
    };

    /** Annonce courte aux lecteurs d'écran (la zone est vidée d'abord pour que le même texte soit relu). */
    function announce(text) {
      live.textContent = '';
      setTimeout(() => {
        if (alive) live.textContent = text;
      }, 60);
    }

    /**
     * Zone d'actions collée au bas de la fenêtre (opening-plus.css) : le fondu sombre derrière les boutons ne se dessine que
     * lorsqu'elle est réellement collée, c'est-à-dire quand le bas de la page dépasse de la fenêtre. Quand tout tient à
     * l'écran, la mise en page reste celle d'une zone sans fond (aucun rectangle plus sombre derrière les boutons).
     */
    let dockRaf = 0;
    const paintDock = () => {
      dockRaf = 0;
      const dock = scene.querySelector('.opening__dock');
      if (dock) dock.classList.toggle('is-stuck', dock.getBoundingClientRect().bottom >= window.innerHeight - 2);
    };
    const queueDock = () => {
      if (!dockRaf) dockRaf = requestAnimationFrame(paintDock);
    };
    /**
     * Le résultat apparaît en glissant (animation `rise`) : tant qu'elle joue, le bas de la zone est mesuré décalé de quelques dizaines
     * de pixels et la classe serait posée à tort (ni défilement ni redimensionnement ne la corrigeraient ensuite). On la recalcule donc
     * aussi quand l'animation est finie, avec un délai de secours pour un navigateur qui n'envoie pas `animationend`
     * (mouvement réduit : pas d'animation, le premier calcul suffit).
     */
    let dockTimer = 0;
    let dockEnd = null;
    const stopSettle = () => {
      clearTimeout(dockTimer);
      dockEnd?.el.removeEventListener('animationend', dockEnd.onEnd);
      dockEnd = null;
    };
    const settleDock = (result) => {
      queueDock();
      stopSettle();
      const onEnd = (e) => {
        if (e.target !== result) return; // les animations des enfants remontent aussi jusqu'ici
        stopSettle();
        queueDock();
      };
      dockEnd = { el: result, onEnd };
      result.addEventListener('animationend', onEnd);
      dockTimer = setTimeout(() => {
        stopSettle();
        queueDock();
      }, 700);
    };
    window.addEventListener('scroll', queueDock, { passive: true });
    window.addEventListener('resize', queueDock);
    // La scène change de hauteur (note de revente, image chargée, texte qui passe à la ligne) sans que la page défile.
    const sceneSize = typeof ResizeObserver === 'function' ? new ResizeObserver(queueDock) : null;
    sceneSize?.observe(scene);

    /* ------------------------------------------------------------ rail */

    /** Places (dans l'ouverture) des cartes déjà révélées. */
    const waiting = new Set(queue.map((o) => o.uid));
    const revealed = new Set(session.map((o, i) => (waiting.has(o.uid) ? -1 : i)).filter((i) => i >= 0));
    const slotOf = (owned) => session.findIndex((o) => o.uid === owned.uid);
    /** Carte d'une place, relue dans l'état (une revente la modifie sur place). */
    const rowOf = (slot) => {
      const owned = ownedByUid(session[slot].uid) || session[slot];
      return { owned, card: cardById(owned.cardId) };
    };

    /** Redessine une case du rail ; `pop` la fait rebondir (carte qui vient d'arriver). */
    function paintSlot(slot, { pop = false, delay = 0 } = {}) {
      const li = railEl.children[slot];
      if (!li) return;
      const { owned, card } = rowOf(slot);
      const on = revealed.has(slot);
      li.innerHTML = slotInner(slot, total, on ? owned : null, on ? card : null);
      const a = slotAttrs(on ? owned : null);
      li.classList.toggle('is-revealed', on);
      for (const [name, value] of [['data-rarity', a.rarity], ['data-state', a.state]]) {
        if (value) li.setAttribute(name, value);
        else li.removeAttribute(name);
      }
      if (pop && on) {
        li.style.setProperty('--delay', `${delay}ms`);
        li.classList.remove('is-new');
        void li.offsetWidth;
        li.classList.add('is-new');
        // Le rail défile pour garder la dernière arrivée en vue (sans faire bouger la page).
        const left = li.offsetLeft - railEl.clientWidth / 2 + li.offsetWidth / 2;
        railEl.scrollTo({ left: Math.max(0, left), behavior: motionOk() ? 'smooth' : 'auto' });
      }
    }

    /* ------------------------------------------------------ mise en scène */

    const tiers = new Map();
    /** Importance de la carte, fixée une fois pour toutes pour que la séquence reste cohérente. */
    function tierOf(owned) {
      if (!tiers.has(owned.uid)) tiers.set(owned.uid, stakesOf({ rank: RARITIES[owned.rarity].rank, refund: buybackOf(owned), price: pack.price }));
      return tiers.get(owned.uid);
    }
    const chainOn = () => chainApplies(total, getState().settings.chain);
    /** Carte banale d'une ouverture en chaîne : roulette courte, aucune pause. */
    const isCompact = (owned) => chainOn() && tierOf(owned) === 'plain';

    /** Place les lamelles du sachet au pixel près (pas de joint visible) et cale l'illustration dedans. */
    function layout() {
      if (!rig) return;
      const r = rig.getBoundingClientRect();
      const st = stage.getBoundingClientRect();
      geo.w = r.width;
      geo.h = r.height;
      geo.sh = Math.ceil((r.height * STRIP) / 100);
      geo.ox = r.left - st.left;
      geo.oy = r.top - st.top;
      slices.forEach((el, i) => {
        const left = Math.round((i * r.width) / SLICES);
        const right = Math.round(((i + 1) * r.width) / SLICES);
        geo.left[i] = left;
        geo.sw[i] = right - left;
        el.style.left = `${left}px`;
        el.style.width = `${right - left}px`;
        el.style.height = `${geo.sh}px`;
        const img = el.firstElementChild;
        img.style.width = `${r.width}px`;
        img.style.height = `${r.height}px`;
        img.style.left = `${-left}px`;
      });
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      sparkCanvas.width = Math.round(st.width * dpr);
      sparkCanvas.height = Math.round(st.height * dpr);
      sparkCanvas.getContext('2d').setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    /* Étincelles de feuille d'aluminium qui s'échappent du point de déchirure. */
    const sparks = [];
    let sparkRaf = 0;
    let sparkLast = 0;
    function emitSparks(x, y, count) {
      for (let i = 0; i < count && sparks.length < 140; i++) {
        const a = -Math.PI / 2 + (Math.random() - 0.5) * 2.4;
        const v = 60 + Math.random() * 220;
        sparks.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0, ttl: 0.35 + Math.random() * 0.45, size: 1 + Math.random() * 2.2, gold: Math.random() < 0.6 });
      }
      if (!sparkRaf) {
        sparkLast = performance.now();
        sparkRaf = requestAnimationFrame(drawSparks);
      }
    }
    function drawSparks(now) {
      const g = sparkCanvas.getContext('2d');
      g.lineCap = 'round';
      const dt = Math.min(0.05, (now - sparkLast) / 1000);
      sparkLast = now;
      g.clearRect(0, 0, sparkCanvas.width, sparkCanvas.height);
      for (let i = sparks.length - 1; i >= 0; i--) {
        const s = sparks[i];
        s.life += dt;
        if (s.life >= s.ttl) {
          sparks.splice(i, 1);
          continue;
        }
        s.vy += 620 * dt;
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        g.globalAlpha = 1 - s.life / s.ttl;
        g.strokeStyle = s.gold ? '#ffd166' : '#ffffff';
        g.lineWidth = s.size;
        g.beginPath();
        g.moveTo(s.x, s.y);
        g.lineTo(s.x - s.vx * 0.028, s.y - s.vy * 0.028);
        g.stroke();
      }
      g.globalAlpha = 1;
      sparkRaf = sparks.length && alive ? requestAnimationFrame(drawSparks) : 0;
    }

    const ease = (t) => t * t * (3 - 2 * t);

    /**
     * Avancement de la déchirure (0 à 1). Le haut du sachet est une chaîne de lamelles : celles que
     * la déchirure a dépassées se soulèvent et se recourbent, chacune accrochée à la suivante, comme
     * une bande de feuille qu'on pèle. Seules des transformations et des opacités changent : rien
     * n'est repeint, l'animation reste fluide même sur mobile.
     */
    const setRip = (p) => {
      const grew = p > shown;
      shown = p;
      if (!rig) return;
      if (!geo.w) layout();
      const front = p * geo.w * 1.06;
      const reach = geo.w * 0.5;
      // On remonte la chaîne de droite à gauche : chaque lamelle part du bord gauche de la précédente.
      let ax = geo.w;
      let ay = geo.sh;
      for (let i = SLICES - 1; i >= 0; i--) {
        const w = geo.sw[i];
        const center = geo.left[i] + w / 2;
        const t = Math.max(0, Math.min(1, (front - center) / reach));
        if (t <= 0) {
          slices[i].style.transform = '';
          sheens[i].style.opacity = '';
          ax = geo.left[i];
          ay = geo.sh;
          continue;
        }
        const angle = 1.35 * ease(t);
        const dx = ax - (geo.left[i] + w);
        const dy = ay - geo.sh;
        slices[i].style.transform = `translate3d(${dx.toFixed(2)}px, ${dy.toFixed(2)}px, 0) rotate(${angle.toFixed(4)}rad)`;
        // Le reflet de la feuille grandit avec la courbure : la bande prend du volume.
        sheens[i].style.opacity = (0.7 * Math.sin(Math.PI * Math.min(1, t * 1.15)) + 0.25 * t).toFixed(3);
        ax -= w * Math.cos(angle);
        ay -= w * Math.sin(angle);
      }
      const tipX = Math.min(geo.w, front);
      const tipY = (geo.h * jag(Math.round((tipX / geo.w) * SLICES))) / 100;
      slitIn.style.transform = `translateX(${((Math.min(1, p * 1.06) - 1) * 100).toFixed(2)}%)`;
      slitEl.style.opacity = Math.min(1, p * 4).toFixed(3);
      leakEl.style.transform = `scale(${Math.min(1, p * 1.06).toFixed(3)}, ${(0.35 + 0.65 * p).toFixed(3)})`;
      leakEl.style.opacity = Math.min(0.9, p * 2.2).toFixed(3);
      tipEl.style.transform = `translate3d(${tipX.toFixed(1)}px, ${tipY.toFixed(1)}px, 0)`;
      tipEl.style.opacity = Math.max(0, Math.min(1, p * 30, (1 - p) * 12)).toFixed(3);
      if (grew && p > 0.02 && p < 1) emitSparks(geo.ox + tipX, geo.oy + tipY, 2);
      if (p > 0.01 !== ripping) {
        ripping = !ripping;
        packEl.classList.toggle('is-ripping', ripping);
      }
    };
    /** Après la déchirure : les feuilles de style reprennent la main (envol de la bande, fondu de la lumière). */
    const releaseRip = () => {
      if (!rig) return;
      slitEl.style.opacity = '';
      leakEl.style.opacity = '';
      tipEl.style.opacity = '';
      emitSparks(geo.ox + geo.w / 2, geo.oy + (geo.h * 10.6) / 100, 46);
    };
    const animateRip = (from, to, ms) =>
      new Promise((resolve) => {
        cancelAnimationFrame(ripRaf);
        const t0 = performance.now();
        const step = (t) => {
          const k = Math.min(1, (t - t0) / ms);
          setRip(from + (to - from) * (1 - (1 - k) ** 3));
          if (k < 1 && alive) ripRaf = requestAnimationFrame(step);
          else resolve();
        };
        ripRaf = requestAnimationFrame(step);
      });

    /**
     * Change de phase. Le sachet n'est atteignable (clavier, lecteur d'écran) que lorsqu'il attend
     * d'être ouvert : une fois déchiré, c'est un fantôme qu'on n'a plus à tabuler.
     */
    const setPhase = (phase) => {
      scene.dataset.phase = phase;
      const idle = phase === 'idle';
      packEl.inert = !idle;
      if (!idle && packEl.contains(document.activeElement)) focusEl(anchor);
      const showSkip = phase === 'spin' && !compactNow;
      if (!showSkip && skipSpinEl.contains(document.activeElement)) focusEl(anchor);
      skipSpinEl.hidden = !showSkip;
    };

    function paintProgress() {
      const owned = queue[Math.min(index, queue.length - 1)];
      const slot = owned ? slotOf(owned) : -1;
      $('[data-progress]').innerHTML = total > 1 && slot >= 0 ? `<span class="opening__prog-word">Carte </span>${slot + 1} / ${total}` : '';
    }

    /* ----------------------------------------------- préparation des roulettes */

    const plans = new Map();
    const hiRes = new Map();
    const hiOf = (i) => {
      const owned = queue[i];
      if (!owned) return Promise.resolve();
      if (!hiRes.has(i)) hiRes.set(i, preload(imgUrl(cardById(owned.cardId).imgHi)));
      return hiRes.get(i);
    };

    /**
     * Roulette de la carte `i` : la bande (la carte gagnée à sa place, le reste tiré honnêtement) et
     * ses vignettes préchargées. Ne touche pas au DOM : elle se prépare pendant qu'on regarde la carte précédente.
     */
    function planReel(i) {
      const owned = queue[i];
      if (!owned) return null;
      const compact = isCompact(owned);
      const cached = plans.get(i);
      if (cached && cached.compact === compact) return cached;
      const card = cardById(owned.cardId);
      const geometry = reelPlan(compact);
      const next = seeded(`reel:${owned.uid}`);
      const draw = intFrom(next);
      const tiles = Array.from({ length: geometry.size }, (_, k) => (k === geometry.win ? { card, rarity: owned.rarity } : drawFromPack(pack, draw)));
      // Seules les vignettes qui défilent à l'écran sont préchargées (le reste de la bande est hors champ).
      const seen = tiles.slice(Math.max(0, geometry.start - 6));
      const plan = {
        ...geometry,
        compact,
        tiles,
        // Décalage d'arrêt à l'intérieur de la carte gagnée : purement visuel.
        jitter: (next() - 0.5) * 0.56,
        thumbs: Promise.all(seen.map((t) => preload(imgUrl(t.card.img), 1500))),
      };
      plans.set(i, plan);
      return plan;
    }

    /**
     * Prépare la carte `i` : sa roulette, et l'image haute définition des deux cartes qui viennent
     * (pas celles de tout le x10 d'un coup, qui concurrenceraient les vignettes).
     */
    function warm(i) {
      planReel(i);
      for (const k of [i, i + 1]) if (queue[k] && !isCompact(queue[k])) hiOf(k);
    }

    /** Écrit la bande de la roulette dans le DOM. */
    function paintStrip(plan) {
      $('[data-strip]').innerHTML = plan.tiles
        .map(
          (t, k) => `<span class="reel__tile" data-rarity="${esc(t.rarity)}" ${k === plan.win ? 'data-win' : ''}>
            <img src="${esc(imgUrl(t.card.img))}" alt="" width="245" height="342" draggable="false">
          </span>`,
        )
        .join('');
    }

    /**
     * Fait défiler la bande jusqu'à la carte gagnée. Un clic termine l'animation.
     * La décélération garde les derniers cartons lisibles ; une roulette complète donne un retour
     * haptique très court sur ses six dernières cartes puis un coup à l'arrêt.
     */
    function spin(plan, t, { haptics }) {
      return new Promise((resolve) => {
        const strip = $('[data-strip]');
        const windowEl = strip.parentElement;
        const first = strip.children[0];
        const pitch = first.getBoundingClientRect().width + Number.parseFloat(getComputedStyle(strip).columnGap || '0');
        const tileW = first.getBoundingClientRect().width;
        const center = windowEl.getBoundingClientRect().width / 2;
        const at = (i) => center - (i * pitch + tileW / 2);
        const from = at(plan.start);
        const to = at(plan.win) - plan.jitter * tileW;
        const t0 = performance.now();
        let lastIndex = -1;
        let lastTick = 0;
        let done = false;
        const marker = windowEl.parentElement.querySelector('.reel__marker');
        const tilesEl = strip.children;
        /** Cartes grossies en ce moment : celle sous le repère enfle en passant, comme sous une loupe. */
        const lit = new Set();
        const focus = (x) => {
          const pos = (center - x - tileW / 2) / pitch;
          const lo = Math.max(0, Math.floor(pos) - 1);
          const hi = Math.min(tilesEl.length - 1, Math.ceil(pos) + 1);
          for (const i of lit) {
            if (i < lo || i > hi) {
              tilesEl[i].style.transform = '';
              lit.delete(i);
            }
          }
          for (let i = lo; i <= hi; i++) {
            const d = Math.abs(i - pos);
            tilesEl[i].style.transform = d < 1 ? `scale(${(1 + 0.1 * (1 - d)).toFixed(3)})` : '';
            lit.add(i);
          }
        };

        const finish = () => {
          if (done) return;
          done = true;
          cancelAnimationFrame(raf);
          skipSpin = null;
          for (const i of lit) tilesEl[i].style.transform = '';
          lit.clear();
          strip.style.transform = `translate3d(${to}px, 0, 0)`;
          resolve();
        };
        skipSpin = finish;

        const frame = (now) => {
          if (!alive || done) return;
          const k = Math.min(1, (now - t0) / t.spin);
          const x = from + (to - from) * spinEase(k, t.exp);
          strip.style.transform = `translate3d(${x}px, 0, 0)`;
          focus(x);
          const under = Math.round((center - x - tileW / 2) / pitch);
          if (under !== lastIndex && now - lastTick > 40) {
            lastIndex = under;
            lastTick = now;
            sfx.tick(k);
            if (haptics && plan.win - under <= 6 && under <= plan.win) haptic(3);
            // Le repère tressaille à chaque carte qui passe.
            marker?.animate?.([{ transform: 'scaleY(1.1)' }, { transform: 'scaleY(1)' }], { duration: 120, easing: 'ease-out' });
          }
          if (k < 1) raf = requestAnimationFrame(frame);
          else finish();
        };
        strip.style.transform = `translate3d(${from}px, 0, 0)`;
        raf = requestAnimationFrame(frame);
      });
    }

    /* ------------------------------------------------------ résultat d'une carte */

    /** Mise en perspective chiffrée d'une carte : tout est calculé sur la cote, le prix du pack et le rachat. */
    function perspectiveHtml(owned, slot) {
      const buyback = buybackOf(owned);
      const p = perspectiveOf({ value: owned.value, price: pack.price, buyback });
      const history = Math.max(bestBefore(getState().cards, order.at), ...session.slice(0, Math.max(0, slot)).map((o) => o.value));
      const record = isRecord({ value: owned.value, previousBest: history, wins: p.kind === 'win' });
      const rate = Math.round(buybackRate(owned) * 100);
      let main = '';
      let gap;
      if (p.kind === 'win') {
        main = `<p class="opening__ratio" data-ratio><strong>${ratioLabel(p.ratio)}</strong> le prix du pack</p>`;
        gap = `<p class="opening__gap pos">+${eur(p.gain)} au rachat immédiat, par rapport aux ${eur(p.price)} payés</p>`;
      } else if (p.kind === 'near') {
        gap = `<p class="opening__gap">Cote au-dessus du prix du pack (${ratioLabel(p.ratio)}), mais le rachat à ${rate} % rend ${eur(-p.gain)} de moins que les ${eur(p.price)} payés.</p>`;
      } else {
        gap = `<p class="opening__gap">−${eur(-p.gain)} au rachat immédiat, par rapport aux ${eur(p.price)} payés</p>`;
      }
      const best = record ? `<p class="opening__record">${icon('trophy', { size: 16 })}Nouveau record · précédent : ${eur(history)}</p>` : '';
      // Une carte unique n'a pas de récapitulatif : son mini-bilan est ici.
      const bilan =
        total === 1
          ? `<dl class="opening__bilan"><div><dt>Pack payé</dt><dd>${eur(p.price)}</dd></div><div><dt>Cote</dt><dd>${eur(p.value)}</dd></div><div><dt>Rachat</dt><dd>${eur(p.buyback)}</dd></div></dl>`
          : '';
      return `${main}${gap}${best}${bilan}`;
    }

    function resultHtml(owned, card, slot) {
      const single = total === 1;
      const last = index === queue.length - 1;
      const locked = Date.now() < lockUntil;
      const proof = proofHref(owned.roll);
      const keep = single
        ? `<a class="btn btn--primary btn--lg" href="#/collection">${icon('archive', { size: 18 })}Garder au coffre</a>`
        : `<button class="btn btn--primary btn--lg" type="button" data-next>${icon('archive', { size: 18 })}${last ? 'Garder · voir le récapitulatif' : 'Garder · carte suivante'}${icon('arrow-right', { size: 18 })}</button>`;
      const ship = canShip(owned)
        ? `<button class="btn btn--secondary btn--lg" type="button" data-ship-one>${icon('truck', { size: 18 })}Faire livrer</button>`
        : `<button class="btn btn--secondary btn--lg" type="button" disabled aria-describedby="ship-why">${icon('truck', { size: 18 })}Faire livrer</button>`;
      return `
        <div class="opening__info">
          ${rarityBadge(rarityOf(owned), 'badge--lg')}
          <h2 class="opening__name" tabindex="-1" data-focus>${esc(card.name)}</h2>
          <p class="opening__meta">${esc(card.set)} · ${esc(cardRef(card))}</p>
          <p class="opening__value"><span data-value aria-hidden="true">${eur(0)}</span><span class="sr-only">${eur(owned.value)}</span><small>cote indicative</small></p>
          <div class="opening__persp" data-persp>${perspectiveHtml(owned, slot)}</div>
        </div>
        <div class="opening__dock">
          <div class="opening__actions" role="group" aria-label="Que faire de cette carte ?">
            <button class="btn btn--secondary btn--lg" type="button" data-sell-one>${icon('hand-coins', { size: 18 })}Revendre ${eur(buybackOf(owned))}</button>
            ${ship}
            ${keep}
          </div>
          <p class="opening__arm" data-arm-note role="status"></p>
        </div>
        ${canShip(owned) ? '' : `<p class="opening__why" id="ship-why">${icon('truck', { size: 14 })}Livraison possible une fois le bonus joué : tu peux garder la carte au coffre ou la revendre.</p>`}
        ${locked ? lockLine(lockUntil) : ''}
        <p class="opening__kept">${icon('shield-check', { size: 14 })}Ticket n° ${num(owned.roll?.ticket ?? 0)} · <a href="${proof}">Vérifier ce tirage</a></p>`;
    }

    /** Annonce lue une fois, à la révélation : carte, rareté, cote, rachat. */
    const speak = (owned, card, slot) =>
      `${total > 1 ? `Carte ${slot + 1} sur ${total}` : 'Carte révélée'} : ${card.name}, ${RARITIES[rarityOf(owned)].label.toLowerCase()}, cote ${eur(owned.value)}, rachat ${eur(buybackOf(owned))}.`;

    /** Révélation avec toute la mise en scène : la carte au centre, ses chiffres, ses suites. */
    function reveal(owned, card) {
      const slot = slotOf(owned);
      const tier = tierOf(owned);
      const rank = RARITIES[owned.rarity].rank;
      scene.dataset.rarity = rarityOf(owned);
      setPhase('revealed');
      // On ne fête que ce qui rembourse : le rachat immédiat doit atteindre le prix payé.
      // Une carte cotée juste au-dessus du prix, mais qui se revend moins que lui, n'est pas un gain.
      const won = tier !== 'plain';
      scene.dataset.won = won ? '1' : '';
      sfx.reveal(won ? owned.rarity : 'commune');
      if (won && BURST[owned.rarity]) {
        burst($('.opening__fx'), {
          color: getComputedStyle(scene).getPropertyValue('--rc').trim() || '#ffc83d',
          count: BURST[owned.rarity],
          power: 1 + rank * 0.18,
        });
      }
      // Retour haptique : seulement pour une carte qui rembourse son pack, d'autant plus fort que le palier est haut.
      if (won && HAPTIC_REVEAL[rank]) {
        haptic(HAPTIC_REVEAL[rank]);
        if (rank >= 4) shake(stage);
      }
      const result = $('[data-result]');
      result.innerHTML = resultHtml(owned, card, slot);
      result.hidden = false;
      settleDock(result);
      refreshCountdowns(result);
      countUp(result.querySelector('[data-value]'), owned.value, eur, 700 + rank * 220);
      untilt();
      untilt = attachTilt($('[data-tilt]'), 14);
      revealed.add(slot);
      paintSlot(slot, { pop: true });
      markRevealed([owned.uid]);
      const skip = $('[data-skip]');
      if (skip && index >= queue.length - 1) skip.hidden = true;
      busy = false;
      // Le focus suit l'écran : sur le nom de la carte, pour que Tab arrive sur « Revendre » puis la suite.
      focusEl(result.querySelector('[data-focus]'));
      announce(speak(owned, card, slot));
      warm(index + 1);
    }

    /** Fait partir la carte de l'endroit et de la taille qu'elle avait dans la roulette. */
    function flyFrom(rect, ms) {
      const el = $('[data-card]');
      if (!rect || !rect.width || !el.animate || !motionOk()) return;
      el.style.animation = 'none';
      const r = el.getBoundingClientRect();
      if (!r.width) return;
      const dx = rect.left + rect.width / 2 - (r.left + r.width / 2);
      const dy = rect.top + rect.height / 2 - (r.top + r.height / 2);
      el.animate(
        [
          { transform: `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px) scale(${(rect.width / r.width).toFixed(3)})` },
          { transform: 'translate(0, -3%) scale(1.07)', offset: 0.72 },
          { transform: 'none' },
        ],
        { duration: ms, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' },
      );
    }

    /**
     * Une carte banale d'une ouverture en chaîne : sa miniature quitte la roulette et rejoint sa case
     * du rail, sans résultat à lire ni clic. La carte reste consultable en touchant la case.
     */
    async function toRail(owned, ms) {
      const slot = slotOf(owned);
      const tile = $('[data-strip] [data-win]');
      const target = railEl.children[slot];
      const from = tile?.getBoundingClientRect();
      const to = target?.getBoundingClientRect();
      revealed.add(slot);
      markRevealed([owned.uid]);
      if (motionOk() && from?.width && to?.width && tile.animate) {
        const box = scene.getBoundingClientRect();
        const ghost = tile.cloneNode(true);
        ghost.removeAttribute('data-win');
        ghost.classList.add('rail__ghost');
        Object.assign(ghost.style, { left: `${from.left - box.left}px`, top: `${from.top - box.top}px`, width: `${from.width}px`, height: `${from.height}px` });
        scene.appendChild(ghost);
        const dx = to.left - from.left;
        const dy = to.top - from.top;
        const s = to.width / from.width;
        try {
          await ghost.animate(
            [{ transform: 'translate(0, 0) scale(1)' }, { transform: `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px) scale(${s.toFixed(3)})` }],
            { duration: ms, easing: 'cubic-bezier(0.4, 0, 0.2, 1)', fill: 'forwards' },
          ).finished;
        } catch {
          // Animation interrompue : on passe à la suite.
        }
        ghost.remove();
      }
      if (alive) paintSlot(slot, { pop: true });
    }

    /* ------------------------------------------------------------ séquence */

    /** Attend qu'aucune fenêtre ne soit ouverte (la chaîne ne tourne pas derrière une carte qu'on consulte). */
    async function gate() {
      while (alive && (document.documentElement.classList.contains('has-modal') || document.hidden)) await wait(150);
    }

    /**
     * Joue la carte en cours. Rend :
     *  - 'pause' : la carte est révélée et attend un geste du joueur ;
     *  - 'auto'  : carte banale d'une chaîne, déjà rangée dans le rail, on peut enchaîner ;
     *  - 'abort' : la séquence a été coupée (« Tout révéler », récapitulatif, départ de la page).
     */
    async function playCard({ ripped = false } = {}) {
      if (busy || scene.dataset.phase !== 'idle') return 'abort';
      busy = true;
      const token = run;
      const stale = () => !alive || token !== run;
      const owned = queue[index];
      const card = cardById(owned.cardId);
      const rank = RARITIES[owned.rarity].rank;
      const tier = tierOf(owned);
      const compact = isCompact(owned);
      const t = timingFor(tier, rank, { chain: compact });
      compactNow = compact;
      const animated = motionOk();
      const fast = getState().settings.fast;
      scene.dataset.rarity = '';
      scene.style.setProperty('--rc', `var(--r-${rarityOf(owned)})`);
      $('[data-hint]').hidden = true;
      if (!announcedStart) {
        announcedStart = true;
        announce('Ouverture en cours.');
      }

      const front = $('[data-front]');
      front.innerHTML = '';
      // Une carte banale de la chaîne n'est jamais affichée en grand : pas d'image haute définition à attendre.
      const ready = compact ? Promise.resolve() : hiOf(index);
      const showCard = () => {
        front.innerHTML = `<img src="${esc(imgUrl(card.imgHi))}" alt="${esc(card.name)} — ${esc(card.set)}" width="734" height="1024" draggable="false">`;
        $('[data-card]').hidden = false;
      };

      if (!animated) {
        if (compact) {
          await toRail(owned, 0);
          busy = false;
          return 'auto';
        }
        await ready;
        if (stale()) return 'abort';
        showCard();
        reveal(owned, card);
        return 'pause';
      }

      // Pack passé en rupture avec cet achat : plus de table pour garnir la roulette, on révèle directement.
      if (fast || !packAvailable(pack)) {
        // Ouverture rapide : le pack se déchire, la carte se retourne.
        sfx.tear();
        setPhase('burst');
        if (compact) {
          await wait(240);
          if (stale()) return 'abort';
          await toRail(owned, 260);
          busy = false;
          return stale() ? 'abort' : 'auto';
        }
        $('[data-card]').hidden = false;
        await Promise.all([ready, wait(420)]);
        if (stale()) return 'abort';
        showCard();
        scene.dataset.rarity = rarityOf(owned);
        setPhase('tease');
        if (tier === 'big') sfx.suspense(rank);
        await wait(tier === 'big' ? 700 : 320);
        if (stale()) return 'abort';
        sfx.flip();
        setPhase('flip');
        await wait(320);
        if (stale()) return 'abort';
        reveal(owned, card);
        return 'pause';
      }

      // Ouverture complète : le pack se déchire, puis la roulette tourne.
      const plan = planReel(index);
      // Le sachet se déchire (à la main, ou tout seul après un toucher), puis la lumière jaillit.
      setPhase('ripping');
      if (!ripped) {
        layout();
        sfx.rip(t.rip / 1000);
        await animateRip(0, 1, t.rip);
      }
      await Promise.race([plan.thumbs, wait(200)]);
      if (stale()) return 'abort';
      if (!compact) sfx.burst();
      setPhase('burst');
      releaseRip();
      if (!compact) haptic([14, 30, 38]);
      await wait(t.burst);
      if (stale()) return 'abort';
      paintStrip(plan);
      $('[data-reel]').hidden = false;
      setPhase('spin');
      if (!compact && (!document.activeElement || document.activeElement === document.body || document.activeElement === anchor)) focusEl(skipSpinEl);
      await spin(plan, t, { haptics: !compact });
      if (stale()) return 'abort';
      scene.dataset.rarity = rarityOf(owned);
      setPhase('landed');
      sfx.land();
      if (!compact) haptic(20);
      if (tier === 'big') sfx.suspense(rank);
      await Promise.all([ready, wait(t.land)]);
      if (stale()) return 'abort';
      if (compact) {
        await toRail(owned, t.fly);
        $('[data-reel]').hidden = true;
        busy = false;
        return stale() ? 'abort' : 'auto';
      }
      // La carte gagnée quitte la roulette et vient se poser au centre, au lieu d'apparaître d'un coup.
      const winRect = $('[data-strip] [data-win]')?.getBoundingClientRect();
      $('[data-reel]').hidden = true;
      showCard();
      reveal(owned, card);
      flyFrom(winRect, t.fly);
      return 'pause';
    }

    /**
     * Joue la carte en cours, puis enchaîne tant que les cartes sont banales (chaîne) : la boucle
     * s'arrête sur une carte qui demande un geste, et à la fin elle ouvre le récapitulatif.
     */
    async function runFrom({ ripped = false } = {}) {
      const mine = run;
      let first = true;
      for (;;) {
        const outcome = await playCard({ ripped: first && ripped });
        first = false;
        if (outcome !== 'auto' || mine !== run || !alive) return;
        await gate();
        if (mine !== run || !alive) return;
        if (index >= queue.length - 1) {
          await wait(motionOk() ? 650 : 0);
          if (mine === run && alive) showSummary();
          return;
        }
        index += 1;
        resetScene();
        warm(index);
        await wait(motionOk() ? 90 : 0);
        if (mine !== run || !alive) return;
      }
    }

    function resetScene() {
      cancelAnimationFrame(ripRaf);
      setRip(0);
      untilt();
      untilt = () => {};
      disarmAll();
      const result = $('[data-result]');
      result.hidden = true;
      result.innerHTML = '';
      $('[data-card]').hidden = true;
      $('[data-card]').style.animation = '';
      $('[data-reel]').hidden = true;
      scene.dataset.rarity = '';
      scene.dataset.won = '';
      delete scene.dataset.done;
      compactNow = false;
      setPhase('idle');
      paintProgress();
    }

    /** « Tout révéler » : toutes les cartes restantes se retournent d'un coup, la meilleure en vedette. */
    function revealAll() {
      run += 1;
      skipSpin?.();
      cancelAnimationFrame(raf);
      disarmAll();
      busy = false;
      const rest = queue.slice(index);
      markRevealed(queue.map((o) => o.uid));
      // Les cases du rail se retournent l'une après l'autre (d'un coup si le mouvement est réduit).
      let n = 0;
      for (const o of rest) {
        const slot = slotOf(o);
        if (slot < 0 || revealed.has(slot)) continue;
        revealed.add(slot);
        paintSlot(slot, { pop: true, delay: motionOk() ? n * 70 : 0 });
        n += 1;
      }
      const bestSlot = session.reduce((top, o, i) => (o.value > session[top].value ? i : top), 0);
      const { owned, card } = rowOf(bestSlot);
      cancelAnimationFrame(ripRaf);
      setRip(0);
      untilt();
      $('[data-reel]').hidden = true;
      $('[data-hint]').hidden = true;
      scene.dataset.rarity = rarityOf(owned);
      scene.style.setProperty('--rc', `var(--r-${rarityOf(owned)})`);
      scene.dataset.done = '1';
      scene.dataset.won = '';
      $('[data-front]').innerHTML = `<img src="${esc(imgUrl(card.imgHi))}" alt="${esc(card.name)} — ${esc(card.set)}" width="734" height="1024" draggable="false">`;
      $('[data-card]').hidden = false;
      $('[data-card]').style.animation = '';
      setPhase('revealed');
      sfx.flip();
      untilt = attachTilt($('[data-tilt]'), 14);
      const p = perspectiveOf({ value: owned.value, price: pack.price, buyback: owned.status === 'vendue' ? owned.soldFor ?? 0 : buybackOf(owned) });
      const result = $('[data-result]');
      result.innerHTML = `
        <div class="opening__info">
          <h2 class="opening__name" tabindex="-1" data-focus>${session.length} cartes révélées</h2>
          <p class="opening__meta">Meilleure carte : ${esc(card.name)}</p>
          ${rarityBadge(rarityOf(owned), 'badge--lg')}
          <p class="opening__value"><span>${eur(owned.value)}</span><small>${p.kind === 'win' ? `${ratioLabel(p.ratio)} le prix du pack` : 'cote indicative'}</small></p>
        </div>
        <div class="opening__dock">
          <div class="opening__actions"><button class="btn btn--primary btn--lg" type="button" data-summary>${icon('list', { size: 18 })}Voir le récapitulatif</button></div>
        </div>`;
      result.hidden = false;
      settleDock(result);
      $('[data-skip]').hidden = true;
      $('[data-progress]').textContent = '';
      focusEl(result.querySelector('[data-focus]'));
      announce(`${session.length} cartes révélées. Meilleure carte : ${card.name}, ${RARITIES[rarityOf(owned)].label.toLowerCase()}, cote ${eur(owned.value)}.`);
    }

    function showSummary() {
      alive = false;
      run += 1;
      cancelAnimationFrame(raf);
      untilt();
      disarmAll();
      markRevealed(queue.map((o) => o.uid));
      document.getElementById('shell')?.classList.remove('is-immersive');
      paintSummary();
      window.scrollTo(0, 0);
      focusEl(root.querySelector('[data-focus]'));
    }

    function paintSummary() {
      root.innerHTML = summaryHtml({ session, pack, order, lockUntil, sessionStart });
      refreshCountdowns(root);
    }

    /** Sélecteur de la commande qui a le focus dans le récapitulatif, pour la retrouver après un nouveau dessin. */
    function focusedKey() {
      const el = document.activeElement;
      if (!el || el === document.body || !root.contains(el)) return null;
      if (el.dataset.sell) return `[data-sell="${CSS.escape(el.dataset.sell)}"]`;
      if (el.hasAttribute('data-sell-all')) return '[data-sell-all]';
      if (el.hasAttribute('data-focus')) return '[data-focus]';
      const href = el.getAttribute('href');
      return href ? `a[href="${CSS.escape(href)}"]` : null;
    }

    /** Redessine le récapitulatif sans geste de vente (fin de la garantie, montant périmé) : le focus reste sur la même commande. */
    function repaintSummary() {
      const key = focusedKey();
      paintSummary();
      if (key) focusEl(root.querySelector(key));
    }

    /* ---------------------------------------------------------------- ventes */

    function sell(uids) {
      const res = sellCards(uids);
      if (!res.ok) {
        toast(res.message, 'error');
        return null;
      }
      sfx.coins();
      toast(`${res.count > 1 ? `${res.count} cartes revendues` : 'Carte revendue'} : +${eur(res.total)} sur ton solde.`, 'success');
      return res;
    }

    /**
     * Entre les deux touchers, la garantie de prix peut s'achever : le montant confirmé n'est alors plus
     * celui qui était affiché. On ne vend pas à un autre prix que celui qu'on a montré : on prévient.
     */
    function amountChanged(armed, current) {
      if (armed === current) return false;
      toast(`Le rachat vient de passer de ${eur(armed)} à ${eur(current)} (fin de la garantie de prix). Rien n'a été vendu.`, 'info', 6000);
      return true;
    }

    /** Page de récapitulatif redessinée après une vente ; le focus reste sur le bouton qui suit. */
    function afterSummarySale(position) {
      paintSummary();
      const buttons = root.querySelectorAll('[data-sell], [data-sell-all]');
      focusEl(buttons[Math.min(position, buttons.length - 1)] || root.querySelector('[data-focus]'));
    }

    /** Passe à la carte suivante (geste du joueur), ou au récapitulatif après la dernière. */
    function next() {
      disarmAll();
      if (index >= queue.length - 1) {
        showSummary();
        return;
      }
      index += 1;
      resetScene();
      warm(index);
      focusEl(packEl);
      // Les packs suivants s'ouvrent d'eux-mêmes : un seul geste par carte.
      setTimeout(() => alive && runFrom(), 250);
    }

    /** Carte unique revendue ou livrée : le lien principal ne parle plus de « garder au coffre ». */
    function relabelKeep(text, href) {
      const link = root.querySelector('.opening__actions a.btn--primary');
      if (!link) return;
      link.setAttribute('href', href);
      link.innerHTML = `${icon('archive', { size: 18 })}${text}`;
    }

    /** Revente de la carte affichée. */
    function sellCurrent() {
      const owned = queue[index];
      if (!sell([owned.uid])) return;
      const slot = slotOf(owned);
      paintSlot(slot);
      if (total === 1 || queue.length === 1) {
        const btn = root.querySelector('[data-sell-one]');
        if (btn) btn.outerHTML = `<span class="btn btn--secondary btn--lg is-done" aria-disabled="true">${icon('check', { size: 18 })}Revendue ${eur(owned.soldFor)}</span>`;
        root.querySelector('[data-ship-one]')?.setAttribute('disabled', '');
        root.querySelector('.opening .lock')?.remove();
        relabelKeep('Voir ma collection', '#/collection');
        // Pas d'annonce locale : le toast de sell() est déjà lu par la zone live globale (une seule lecture par vente).
        if (total > 1) focusEl(root.querySelector('[data-next]'));
        else focusEl(root.querySelector('.opening__actions a'));
      } else next();
    }

    /** Livraison de la carte affichée. */
    function shipCurrent() {
      const owned = queue[index];
      openShipping([owned.uid], () => {
        paintSlot(slotOf(owned));
        if (total === 1 || queue.length === 1) {
          const btn = root.querySelector('[data-ship-one]');
          if (btn) btn.outerHTML = `<span class="btn btn--secondary btn--lg is-done" aria-disabled="true">${icon('check', { size: 18 })}Livraison demandée</span>`;
          root.querySelector('[data-sell-one]')?.setAttribute('disabled', '');
          root.querySelector('.opening .lock')?.remove();
          relabelKeep('Suivre ma livraison', '#/livraisons');
          if (total > 1) focusEl(root.querySelector('[data-next]'));
          else focusEl(root.querySelector('.opening__actions a'));
        } else next();
      });
    }

    /** Focus sur le bouton d'une case du rail, après qu'une vente ou une livraison l'a redessinée (celui d'avant n'existe plus). */
    const focusSlot = (slot) => focusEl(railEl.children[slot]?.querySelector('button'));

    /** Carte du rail, rouverte dans une fenêtre : cote, rachat, revente en deux temps, livraison. */
    function openRailCard(slot) {
      const { owned, card } = rowOf(slot);
      if (!card) return;
      const kept = owned.status === 'coffre';
      /** Ce que la fenêtre montre du rachat, au tarif du moment (il change quand la garantie de prix s'achève). */
      const factsOf = () => {
        const buyback = buybackOf(owned);
        const p = perspectiveOf({ value: owned.value, price: pack.price, buyback });
        const line =
          p.kind === 'win'
            ? `${ratioLabel(p.ratio)} le prix du pack · +${eur(p.gain)} au rachat immédiat`
            : p.gain < 0
              ? `${eur(p.value)} de cote pour ${eur(p.price)} payés · rachat ${eur(p.buyback)} (−${eur(-p.gain)})`
              : `${eur(p.value)} de cote pour ${eur(p.price)} payés`;
        return { buyback, p, line };
      };
      const first = factsOf();
      openModal({
        title: card.name,
        size: 'sm',
        body: `<div class="railcard" data-rarity="${esc(rarityOf(owned))}">
          <div class="railcard__art">${cardImage(card, { hi: true, lazy: false })}</div>
          <div class="railcard__info">
            ${rarityBadge(rarityOf(owned), 'badge--lg')}
            <dl class="kv">
              <div><dt>Carte</dt><dd>${slot + 1} sur ${total}</dd></div>
              <div><dt>Extension</dt><dd>${esc(card.set)} · ${esc(cardRef(card))}</dd></div>
              <div><dt>Cote indicative</dt><dd><strong>${eur(owned.value)}</strong></dd></div>
              <div><dt>Rachat</dt><dd data-rail-buyback>${kept ? `<strong>${eur(first.buyback)}</strong>` : owned.status === 'vendue' ? `revendue ${eur(owned.soldFor)}` : 'en livraison'}</dd></div>
            </dl>
            <p class="opening__gap ${first.p.kind === 'win' ? 'pos' : ''}" data-rail-gap>${first.line}</p>
            <p class="opening__arm opening__arm--modal" data-arm-note role="status"></p>
            ${kept && Date.now() < lockUntil ? lockLine(lockUntil) : ''}
          </div>
        </div>`,
        footer: kept
          ? `${canShip(owned) ? `<button class="btn btn--secondary" type="button" data-modal-ship>${icon('truck', { size: 16 })}Faire livrer</button>` : ''}
             <button class="btn btn--primary" type="button" data-modal-sell>${icon('hand-coins', { size: 16 })}Revendre ${eur(first.buyback)}</button>`
          : `<button class="btn btn--secondary" type="button" data-close>Fermer</button>`,
        onMount(el, close) {
          const sellBtn = el.querySelector('[data-modal-sell]');
          /** Repeint tout ce que la fenêtre montre du rachat au tarif du moment : ligne « Rachat », écart au prix payé, bouton. */
          const repaint = () => {
            if (!sellBtn || owned.status !== 'coffre') return;
            disarmAll();
            const f = factsOf();
            const dd = el.querySelector('[data-rail-buyback]');
            if (dd) dd.innerHTML = `<strong>${eur(f.buyback)}</strong>`;
            const gap = el.querySelector('[data-rail-gap]');
            if (gap) {
              gap.textContent = f.line;
              gap.classList.toggle('pos', f.p.kind === 'win');
            }
            if (Date.now() >= lockUntil) el.querySelector('.lock')?.remove();
            sellBtn.innerHTML = `${icon('hand-coins', { size: 16 })}Revendre ${eur(f.buyback)}`;
          };
          // La garantie s'achève fenêtre ouverte : les montants affichés passent au tarif différé, et le joueur en est prévenu.
          el.addEventListener('countdown:end', () => {
            repaint();
            tellLockEnd();
          });
          sellBtn?.addEventListener('click', () => {
            // Premier toucher : ce qui est montré est le rachat d'AUJOURD'HUI, jamais celui du moment où la fenêtre s'est ouverte.
            if (!isArmed(sellBtn)) repaint();
            const amount = buybackOf(owned);
            tapTwice(sellBtn, {
              value: amount,
              armedHtml: `${icon('check', { size: 16 })}Confirmer : +${eur(amount)}`,
              note: el.querySelector('[data-arm-note]'),
              noteText: `Touche encore pour revendre pour ${eur(amount)}. Sans second toucher, rien n'est vendu.`,
              onConfirm(shown) {
                if (amountChanged(shown, buybackOf(owned))) {
                  repaint();
                  return;
                }
                if (!sell([owned.uid])) return;
                close();
                paintSlot(slot);
                focusSlot(slot);
              },
            });
          });
          el.querySelector('[data-modal-ship]')?.addEventListener('click', () => {
            close();
            openShipping([owned.uid], () => {
              paintSlot(slot);
              focusSlot(slot);
            });
          });
        },
        onClose: () => disarmAll(),
      });
    }

    /* ------------------------------------------------------------- évènements */

    const onClick = (e) => {
      // Un toucher ailleurs que sur le bouton armé annule la confirmation de revente.
      disarmAll(e.target.closest('[data-armed]'));
      if (e.target.closest('[data-sound]')) {
        const on = !getState().settings.sound;
        setSetting('sound', on);
        const btn = root.querySelector('[data-sound]');
        if (btn) {
          btn.innerHTML = soundIcon();
          btn.setAttribute('aria-pressed', String(on));
        }
        return;
      }
      const fastBtn = e.target.closest('[data-fast]');
      if (fastBtn) {
        const on = !getState().settings.fast;
        setSetting('fast', on);
        fastBtn.setAttribute('aria-pressed', String(on));
        if (on) skipSpin?.();
        return;
      }
      const chainBtn = e.target.closest('[data-chain]');
      if (chainBtn) {
        const on = !getState().settings.chain;
        setSetting('chain', on);
        chainBtn.setAttribute('aria-pressed', String(on));
        announce(on ? 'Ouverture en chaîne activée.' : 'Ouverture en chaîne coupée.');
        return;
      }
      if (e.target.closest('[data-skip-spin]') || e.target.closest('[data-reel]')) {
        skipSpin?.();
        return;
      }
      if (e.target.closest('[data-open]')) {
        if (!suppressClick && !busy && scene.dataset.phase === 'idle') runFrom();
        return;
      }
      if (e.target.closest('[data-skip]')) {
        revealAll();
        return;
      }
      if (e.target.closest('[data-summary]')) {
        showSummary();
        return;
      }
      if (e.target.closest('[data-next]')) {
        if (!busy) next();
        return;
      }
      const railBtn = e.target.closest('[data-rail]');
      if (railBtn) {
        openRailCard(Number(railBtn.dataset.rail));
        return;
      }
      const sellOne = e.target.closest('[data-sell-one]');
      if (sellOne) {
        if (busy) return;
        const owned = queue[index];
        const amount = buybackOf(owned);
        tapTwice(sellOne, {
          value: amount,
          armedHtml: `${icon('check', { size: 18 })}Confirmer : +${eur(amount)}`,
          note: root.querySelector('[data-arm-note]'),
          noteText: `Touche encore pour revendre pour ${eur(amount)}. Sans second toucher, rien n'est vendu.`,
          onConfirm(shown) {
            if (amountChanged(shown, buybackOf(owned))) refreshRates();
            else sellCurrent();
          },
        });
        return;
      }
      if (e.target.closest('[data-ship-one]')) {
        if (!busy) shipCurrent();
        return;
      }
      const one = e.target.closest('[data-sell]');
      if (one) {
        const position = [...root.querySelectorAll('[data-sell], [data-sell-all]')].indexOf(one);
        const amount = buybackOf(ownedByUid(one.dataset.sell));
        tapTwice(one, {
          value: amount,
          armedHtml: `${icon('check', { size: 14 })}Confirmer : +${eur(amount)}`,
          note: root.querySelector('[data-arm-note]'),
          noteText: `Touche encore pour revendre pour ${eur(amount)}. Sans second toucher, rien n’est vendu.`,
          onConfirm(shown) {
            if (amountChanged(shown, buybackOf(ownedByUid(one.dataset.sell)))) repaintSummary();
            else if (sell([one.dataset.sell])) afterSummarySale(position);
          },
        });
        return;
      }
      const all = e.target.closest('[data-sell-all]');
      if (all) {
        const uids = session.map((o) => ownedByUid(o.uid)).filter((o) => o && o.status === 'coffre').map((o) => o.uid);
        if (!uids.length) return;
        const amount = uids.reduce((s, id) => s + buybackOf(ownedByUid(id)), 0);
        tapTwice(all, {
          value: amount,
          armedHtml: `${icon('check', { size: 18 })}Confirmer : tout revendre +${eur(amount)}`,
          note: root.querySelector('[data-arm-note]'),
          noteText: `Touche encore pour revendre ${uids.length} cartes pour ${eur(amount)}. Sans second toucher, rien n’est vendu.`,
          onConfirm(shown) {
            const now = uids.reduce((sum, id) => sum + buybackOf(ownedByUid(id)), 0);
            if (amountChanged(shown, now)) repaintSummary();
            else if (sell(uids)) afterSummarySale(0);
          },
        });
      }
    };

    // Entrée ou Espace pendant la roulette la passe (hors d'un bouton, qui garde son propre rôle).
    const onKey = (e) => {
      if (scene.dataset.phase !== 'spin' || (e.key !== 'Enter' && e.key !== ' ')) return;
      if (e.target.closest?.('button, a, input, select, textarea')) return;
      e.preventDefault();
      skipSpin?.();
    };

    /**
     * Les montants de rachat affichés passent au tarif du moment : la carte en cours (bouton, écart au prix payé,
     * mini-bilan) ou le récapitulatif, sans perdre le focus.
     */
    function refreshRates() {
      disarmAll();
      if (root.querySelector('.summary')) {
        repaintSummary();
        return;
      }
      root.querySelector('.opening .lock')?.remove();
      const owned = queue[index];
      if (!owned || owned.status !== 'coffre') return;
      const btn = root.querySelector('[data-sell-one]');
      if (btn) btn.innerHTML = `${icon('hand-coins', { size: 18 })}Revendre ${eur(buybackOf(owned))}`;
      const persp = root.querySelector('[data-persp]');
      if (persp) persp.innerHTML = perspectiveHtml(owned, slotOf(owned));
    }

    /**
     * Prévient, une seule fois, que la garantie de prix est terminée. La zone d'annonces globale lit le texte (celle
     * de la scène n'existe plus une fois le récapitulatif affiché) ; la page et une fenêtre ouverte peuvent toutes
     * deux voir l'échéance au même instant.
     */
    let lockEndTold = false;
    function tellLockEnd() {
      if (lockEndTold) return;
      lockEndTold = true;
      toast(`La garantie de prix est terminée : le rachat passe à ${pct(RULES.buybackLaterRate * 100)} de la cote.`, 'info');
    }

    // Fin de la garantie de prix : tout ce qui est affiché passe au tarif différé, et le joueur en est prévenu.
    const onLockEnd = () => {
      refreshRates();
      tellLockEnd();
    };

    // Geste de déchirure : on glisse de gauche à droite le long du haut du pack.
    let drag = null;
    let suppressClick = false;
    let followRaf = 0;
    /** Rapproche l'affichage de la position du doigt à chaque image : le geste reste souple même si les événements arrivent par à-coups. */
    const follow = () => {
      if (!drag) return;
      const k = shown + (drag.p - shown) * 0.38;
      setRip(Math.abs(drag.p - k) < 0.002 ? drag.p : k);
      followRaf = requestAnimationFrame(follow);
    };
    const finishDrag = async (force) => {
      const d = drag;
      if (!d) return;
      drag = null;
      cancelAnimationFrame(followRaf);
      d.live?.stop();
      if (!d.moved) {
        // Un glissé dans le mauvais sens (vers la gauche) n'ouvre rien : seul un simple toucher le fait.
        if (d.off > 14) {
          suppressClick = true;
          setTimeout(() => (suppressClick = false), 80);
        }
        return; // simple toucher : le clic fera le reste
      }
      suppressClick = true;
      setTimeout(() => (suppressClick = false), 80);
      if (d.p >= 0.6 || force) {
        await animateRip(shown, 1, 160);
        runFrom({ ripped: true });
      } else await animateRip(shown, 0, 280);
    };
    const onDown = (e) => {
      if (busy || scene.dataset.phase !== 'idle' || !motionOk() || getState().settings.fast) return;
      layout();
      drag = { x: e.clientX, w: geo.w || packEl.offsetWidth, p: 0, step: 0, last: e.clientX, t: performance.now(), moved: false, off: 0, live: null };
      packEl.setPointerCapture?.(e.pointerId);
      sfx.grab();
    };
    const onMove = (e) => {
      if (!drag) return;
      const dx = e.clientX - drag.x;
      if (!drag.moved && dx < 10) {
        drag.off = Math.max(drag.off, Math.abs(dx));
        return;
      }
      if (!drag.moved) {
        drag.moved = true;
        drag.live = sfx.ripLive();
        followRaf = requestAnimationFrame(follow);
      }
      drag.p = Math.max(0, Math.min(1, dx / (drag.w * 0.92)));
      const now = performance.now();
      drag.live.set((Math.abs(e.clientX - drag.last) / Math.max(1, now - drag.t)) / 1.6, drag.p);
      drag.last = e.clientX;
      drag.t = now;
      // Un petit cran sous le doigt tous les huitièmes de la déchirure.
      if (Math.floor(drag.p * 8) > drag.step) {
        drag.step = Math.floor(drag.p * 8);
        haptic(5);
        drag.live.notch();
      }
      if (drag.p >= 1) finishDrag(true);
    };
    const onUp = () => finishDrag(false);
    const onResize = () => {
      geo.w = 0;
      if (scene.dataset.phase === 'idle') {
        layout();
        setRip(0);
      }
    };
    window.addEventListener('resize', onResize);
    packEl.addEventListener('pointerdown', onDown);
    packEl.addEventListener('pointermove', onMove);
    packEl.addEventListener('pointerup', onUp);
    packEl.addEventListener('pointercancel', onUp);

    root.addEventListener('click', onClick);
    scene.addEventListener('keydown', onKey);
    root.addEventListener('countdown:end', onLockEnd);
    paintProgress();
    if (motionOk() && !getState().settings.fast) warm(0);
    else hiOf(0);
    // Le sachet reçoit le focus (Entrée l'ouvre) ; main.js donne le focus à la page juste après le montage.
    const focusTimer = setTimeout(() => alive && scene.dataset.phase === 'idle' && focusEl(packEl), 0);

    return () => {
      alive = false;
      run += 1;
      clearTimeout(focusTimer);
      cancelAnimationFrame(raf);
      cancelAnimationFrame(ripRaf);
      cancelAnimationFrame(followRaf);
      cancelAnimationFrame(sparkRaf);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('scroll', queueDock);
      window.removeEventListener('resize', queueDock);
      sceneSize?.disconnect();
      stopSettle();
      cancelAnimationFrame(dockRaf);
      drag?.live?.stop();
      untilt();
      disarmAll();
      scene.querySelectorAll('.rail__ghost').forEach((el) => el.remove());
      root.removeEventListener('click', onClick);
      scene.removeEventListener('keydown', onKey);
      root.removeEventListener('countdown:end', onLockEnd);
    };
  },
};
