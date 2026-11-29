// Accueil : le produit d'abord. Un bandeau court, les packs avec leur prix, la recherche d'une carte, les étapes,
// les jeux, les plus grosses cartes qu'un pack peut donner (avec leur vraie chance) et les ouvertures simulées.

import { CARDS, bestDropOfCard, outcomeRange, packAvailable, packCardIds, packReturn, stockCards } from '../catalog.js';
import { RULES } from '../config.js';
import { recentOpenings } from '../data/community.js';
import { returnRange } from '../data/faq.js';
import { isActive, listGiveaways } from '../data/giveaways.js';
import { PACKS, packBySlug, rarityByValue } from '../data/packs.js';
import { ago, esc, eur, eurShort, initials, oneIn, pct, pctFine, plural } from '../format.js';
import { giveawayContext } from '../giveaway-state.js';
import { icon } from '../icons.js';
import { drawableQty } from '../stock.js';
import { evolutionChance, getState, isLoggedIn } from '../store.js';
import { currentTheme, signatureCard } from '../theme.js';
import { frankness, howItWorks, oddsBar, sectionHead, simulatedNote } from '../ui/blocks.js';
import { cardImage, cardTile, rarityBadge } from '../ui/card.js';
import { cardSearch, mountCardSearch } from '../ui/card-search.js';
import { attachTilt } from '../ui/effects.js';
import { dailyCard, memberHero } from '../ui/home-member.js';
import { packArt, themeGlow } from '../ui/pack-art.js';
import { inWords } from '../ui/retention.js';

/** Onglet du tableau des ouvertures et nombre de lignes affichées, gardés tant qu'on reste sur le site. */
const ui = { feed: null, more: false };

/** Lignes du flux montrées d'abord (le reste derrière « Voir plus » : moins d'images à charger). */
const FEED_FIRST = 6;
const FEED_ALL = 12;

/**
 * Cartes mises en éventail dans le bandeau : celle qui illustre le thème choisi au centre, entourée de deux
 * autres du même univers. Seules des cartes qu'un pack peut donner sont retenues : l'image d'accroche ne
 * montre jamais une carte qu'on ne peut pas tirer (sa chance est légendée sous l'éventail).
 */
function heroCards() {
  const theme = currentTheme();
  const inPacks = packCardIds(PACKS);
  const pool = stockCards().filter((c) => inPacks.has(c.id));
  if (pool.length < 3) {
    // Coffre presque vide : décor du fonds de démonstration, sans légende de chance.
    const center = signatureCard(theme);
    return { cards: [center, ...CARDS.filter((c) => c.id !== center.id).slice(0, 2)], drawable: false };
  }
  const { types, names } = theme.match;
  const ofType = (c) => !types || types.includes(c.type);
  const center = pool.find((c) => ofType(c) && names?.test(c.nameEn)) || pool.find((c) => (types ? ofType(c) : names?.test(c.nameEn))) || pool[0];
  const kin = (c) => c.nameEn !== center.nameEn && (types ? types.includes(c.type) : names.test(c.nameEn));
  const sides = [];
  for (const c of [...pool.filter(kin), ...pool]) {
    if (sides.length >= 2) break;
    if (c.nameEn !== center.nameEn && !sides.some((s) => s.nameEn === c.nameEn)) sides.push(c);
  }
  return { cards: [center, ...sides], drawable: true };
}

/** Légende de la carte du centre : sa vraie chance dans le pack qui la propose le plus souvent. */
function heroCaption(card, drawable) {
  const best = drawable ? bestDropOfCard(card.id) : null;
  if (!best) return `<p class="hero__caption">Cartes d'illustration : ${esc(card.name)} n'est pas tirable en ce moment.</p>`;
  return `<p class="hero__caption"><strong>${esc(card.name)}</strong> (${eur(card.value)}) sort du <a href="#/packs/${best.pack.slug}">${esc(best.pack.name)}</a> à <strong>${pctFine(best.p)}</strong>, soit ${oneIn(best.p)}.</p>`;
}

/** Illustration du bandeau : l'éventail de cartes et un sachet, légendés avec la vraie chance de la carte du centre. */
function heroStage() {
  const { cards, drawable } = heroCards();
  const [a, b, c] = cards;
  return `<div class="hero__stage">
        <div class="hero__art" aria-hidden="true">
          <span class="hero__glow"></span>
          <span class="hero__card hero__card--l">${cardImage(b)}</span>
          <span class="hero__card hero__card--r">${cardImage(c)}</span>
          <span class="hero__card hero__card--c" data-tilt>${cardImage(a)}</span>
          <span class="hero__pack">${packArt(packBySlug('joyau'), { size: 'sm' })}</span>
        </div>
        ${heroCaption(a, drawable)}
      </div>`;
}

/**
 * La phrase qui dit combien un pack rend, calculée sur les packs en vente. Sur ordinateur elle est dans le bandeau ;
 * sur mobile elle passe juste sous la vitrine (le premier écran garde la place pour les prix) : jamais cachée.
 */
function fineLine(where) {
  const ret = returnRange();
  if (!ret) return '';
  return `<p class="hero__fine hero__fine--${where}">En moyenne, un pack rend <strong>${pct(ret.low * 100)} à ${pct(ret.high * 100)}</strong> de son prix en revente immédiate : le site garde le reste. <a href="#/transparence">Tous les chiffres</a></p>`;
}

/** Bandeau du visiteur : ce qu'on vend, la règle, deux boutons, et la franchise sur le retour. */
function visitorHero() {
  const open0 = PACKS.find(packAvailable) || PACKS[0];
  return `
    <section class="hero hero--compact" aria-labelledby="home-title">
      <div class="hero__copy">
        <h1 id="home-title">Un pack, une carte&nbsp;: <em>chaque chance est affichée.</em></h1>
        <p class="hero__lead">Packs mystère de cartes Pokémon, en démonstration (crédits fictifs). Tu vois la chance de chaque carte avant d'ouvrir.</p>
        <div class="hero__cta">
          <a class="btn btn--primary btn--lg" href="#/packs">Ouvrir un pack${icon('arrow-right', { size: 18 })}</a>
          <a class="btn btn--secondary btn--lg" href="#/packs/${open0.slug}?essai=1">${icon('sparkles', { size: 18 })}Essai gratuit</a>
        </div>
        ${fineLine('in')}
      </div>
      ${heroStage()}
    </section>`;
}

/** Vitrine : les sachets debout côte à côte, chacun sur son halo, du moins cher au plus cher, avec leur prix. */
function showcase() {
  return `<div class="vitrine">
    <div class="vitrine__head">
      <h2 id="packs-title">${icon('package', { size: 20 })}<span>Les ${PACKS.length} packs</span></h2>
      <a class="link-more" href="#/packs">Comparer les packs${icon('arrow-right', { size: 15 })}</a>
    </div>
    <div class="vitrine__row">${PACKS.map((p, i) => {
    const open = packAvailable(p);
    return `<a class="vpack ${open ? '' : 'is-out'}" href="#/packs/${p.slug}" style="--glow:${themeGlow(p.theme)};--i:${i}">
      ${!open ? `<span class="badge badge--out">Rupture</span>` : p.event ? `<span class="badge badge--event">${icon('flame', { size: 12 })}Événement</span>` : ''}
      <span class="vpack__stage">${packArt(p, { lazy: i > 3, size: 'sm' })}</span>
      <span class="vpack__name">${esc(p.short || p.name)}</span>
      <strong class="vpack__price">${eurShort(p.price)}</strong>
      <span class="vpack__tag">${open ? `retour moyen ${pct(packReturn(p) * 100)}` : "indisponible pour l'instant"}</span>
      ${open ? oddsBar(p, { mini: true }) : ''}
    </a>`;
  }).join('')}</div></div>`;
}

/** Anneau de jauge : part colorée = chance de réussite. */
function ring(chance) {
  const r = 42;
  const len = 2 * Math.PI * r;
  return `<span class="gauge-mini">
    <svg viewBox="0 0 100 100" aria-hidden="true">
      <circle cx="50" cy="50" r="${r}" class="gauge-mini__track"></circle>
      <circle cx="50" cy="50" r="${r}" class="gauge-mini__fill" stroke-dasharray="${(len * chance).toFixed(1)} ${len.toFixed(1)}" transform="rotate(-90 50 50)"></circle>
    </svg>
    <strong>${pct(chance * 100)}</strong>
  </span>`;
}

/** Les trois jeux à côté des packs : Évolution, viser une carte, giveaway en cours. Deux cartes par éventail : moins d'images. */
function games(drawable) {
  const pool = stockCards().length >= 2 ? stockCards() : CARDS;
  const stake = [...pool].reverse().find((c) => c.value >= 18_00) || pool[pool.length - 1];
  const target = [...pool].reverse().find((c) => c.value >= stake.value * 2 && c.nameEn !== stake.nameEn) || pool[0];
  // « Vise une carte » promet de trouver le pack d'où elle sort : on n'y montre que des cartes que l'on peut tirer.
  const wanted = (drawable.length >= 2 ? drawable : pool).slice(0, 2);
  const g = listGiveaways().find((x) => isActive(x) && x.lots.length);
  // Même calcul que la page du giveaway (ventes simulées + packs du joueur) : la somme est celle des lots débloqués.
  const gCtx = g ? giveawayContext(g, Date.now(), { proof: false }) : null;
  const evoChance = evolutionChance(stake.value, target.value);
  return `<div class="games">
    <a class="game" href="#/evolution">
      <span class="game__art game__art--evo" aria-hidden="true">
        <span class="game__card">${cardImage(stake)}</span>
        ${ring(evoChance)}
        <span class="game__card game__card--big">${cardImage(target)}</span>
      </span>
      <span class="game__body"><strong>Évolution</strong><small>Mise une carte, vise plus haut. Exemple ci-contre : ${pct(evoChance * 100)} de réussite, échec = carte perdue.</small></span>
      ${icon('arrow-right', { size: 18 })}
    </a>
    <a class="game" href="#/cartes">
      <span class="game__art game__art--fan" aria-hidden="true">${wanted.map((c) => cardImage(c)).join('')}</span>
      <span class="game__body"><strong>Vise une carte</strong><small>Trouve le pack d'où elle sort, et à quelle chance</small></span>
      ${icon('arrow-right', { size: 18 })}
    </a>
    ${
      g
        ? `<a class="game" href="#/giveaways/${g.id}">
            <span class="game__art game__art--fan" aria-hidden="true">${g.lots.slice(0, 2).map((c) => cardImage(c)).join('')}</span>
            <span class="game__body"><strong>${esc(g.title)}</strong><small>${gCtx.pool.funded ? `${eurShort(gCtx.lotsValue)} de lots débloqués (ventes simulées)` : `${eurShort(gCtx.lotsValue)} de lots`} · fin ${inWords(g.end)}</small></span>
            ${icon('arrow-right', { size: 18 })}
          </a>`
        : `<a class="game" href="#/recompenses">
            <span class="game__art game__art--fan" aria-hidden="true">${pool.slice(3, 5).map((c) => cardImage(c)).join('')}</span>
            <span class="game__body"><strong>Cashback</strong><small>Une part de la marge te revient</small></span>
            ${icon('arrow-right', { size: 18 })}
          </a>`
    }
  </div>`;
}

/** Choix de l'onglet : les ouvertures du joueur d'abord dès qu'il en a, sinon le flux simulé. */
function activeFeed() {
  if (ui.feed) return ui.feed;
  return isLoggedIn() && revealedDraws().length ? 'mine' : 'all';
}

/** Cartes tirées dans un pack et déjà révélées : une carte à révéler ne se montre pas, même dans « Mes ouvertures ». */
function revealedDraws() {
  const { cards, pending } = getState();
  return cards.filter((c) => packBySlug(c.pack) && !pending.includes(c.uid));
}

/** Lignes du tableau des ouvertures selon l'onglet (et le nombre voulu). */
function feedRows(tab, count) {
  if (tab === 'mine') {
    return revealedDraws()
      .sort((a, b) => b.at - a.at)
      .slice(0, count)
      .map((c) => ({ at: c.at, pseudo: getState().user.pseudo, pack: packBySlug(c.pack), card: CARDS.find((x) => x.id === c.cardId) || stockCards().find((x) => x.id === c.cardId), value: c.value }))
      .filter((r) => r.card);
  }
  const rows = recentOpenings(null, tab === 'big' ? 80 : count).map((r) => ({ ...r, value: r.card.value }));
  return tab === 'big' ? rows.filter((r) => r.value >= r.pack.price * 2).slice(0, count) : rows;
}

/**
 * Part des tirages qui valent au moins deux fois le pack, d'après les tables : l'onglet « Gros lots » ne montre
 * que ces tirages, qui sont rares. On le dit, avec le chiffre calculé.
 */
function bigNote() {
  const big = outcomeRange((o) => o.big2x);
  if (!big) return '';
  const range = pct(big.low * 100) === pct(big.high * 100) ? pct(big.low * 100) : `${pct(big.low * 100)} à ${pct(big.high * 100)}`;
  return `<p class="sim-note sim-note--plain">${icon('percent', { size: 16 })}<span>Seuls ${range} des tirages (selon le pack) valent au moins deux fois son prix : cet onglet ne montre que ces tirages rares, pas le quotidien. Les autres onglets montrent tous les tirages.</span></p>`;
}

/**
 * Le rachat immédiat (cote × taux de la garantie, arrondi au centime) rend-il au moins le prix du pack ? C'est la règle
 * de refundChance (catalog.js) et de perspectiveOf (ui/opening-logic.js) : la cote seule ne dit pas si l'on récupère sa mise.
 * Exportée, avec feedSplit, pour scripts/smoke-honnetete.mjs.
 */
export const refunds = (value, price) => Math.round(value * RULES.buybackRate) >= price;

/** Répartition des lignes : rachat sous le prix payé, rachat couvert jusqu'à une cote de ×2, cote de ×2 et plus (le « normal » avant l'exceptionnel). */
export function feedSplit(rows) {
  if (rows.length < 3) return '';
  const high = rows.filter((r) => r.value >= r.pack.price * 2).length;
  const low = rows.filter((r) => r.value < r.pack.price * 2 && !refunds(r.value, r.pack.price)).length;
  const mid = rows.length - low - high;
  const part = (n, cls) => (n ? `<span class="split__seg ${cls}" style="flex-grow:${n}"></span>` : '');
  return `<div class="split" role="img" aria-label="Sur ces ${rows.length} ouvertures : ${low} dont le rachat immédiat est sous le prix payé, ${mid} dont le rachat couvre le prix avec une cote jusqu'à deux fois le prix, ${high} dont la cote vaut au moins deux fois le prix.">
    <span class="split__bar">${part(low, 'is-low')}${part(mid, 'is-mid')}${part(high, 'is-high')}</span>
    <span class="split__legend"><span class="split__k is-low">${low} rachat sous le prix payé</span><span class="split__k is-mid">${mid} rachat ≥ prix, cote jusqu'à ×2</span><span class="split__k is-high">${high} cote ×2 et plus</span></span>
  </div>`;
}

function feed() {
  const tab = activeFeed();
  const count = ui.more ? FEED_ALL : FEED_FIRST;
  const rows = feedRows(tab, count);
  const button = (key, label) => `<button class="tab ${tab === key ? 'is-active' : ''}" type="button" role="tab" aria-selected="${tab === key}" data-feed="${key}">${label}</button>`;
  const canMore = !ui.more && rows.length >= FEED_FIRST && tab !== 'big';
  return `
    <div class="section__head">
      <h2>${icon('radio', { size: 20 })}<span>${tab === 'mine' ? 'Mes dernières ouvertures' : 'Ouvertures récentes'}</span></h2>
      <div class="tabs" role="tablist" aria-label="Ouvertures">${button('all', 'Tout')}${button('big', 'Gros lots')}${isLoggedIn() ? button('mine', 'Les miennes') : ''}</div>
    </div>
    ${tab === 'mine' ? '' : simulatedNote()}
    ${tab === 'big' ? bigNote() : ''}
    ${tab === 'mine' ? '' : feedSplit(rows)}
    ${
      rows.length
        ? `<ul class="feed" aria-label="${tab === 'mine' ? 'Mes dernières ouvertures' : 'Dernières ouvertures simulées'}">${rows
            .map(({ at, pseudo, pack, card, value }) => {
              const mult = value / pack.price;
              return `<li class="feed__row">
                <span class="feed__who"><span class="avatar avatar--sm" aria-hidden="true">${esc(initials(pseudo))}</span><span class="feed__name">${esc(pseudo)}</span></span>
                <span class="feed__card"><span class="drop__img">${cardImage(card)}</span><span class="feed__what"><strong>${esc(card.name)}</strong><span class="feed__sub"><a href="#/packs/${pack.slug}">${esc(pack.short)}</a>${rarityBadge(rarityByValue(value))}</span></span></span>
                <span class="feed__gain"><span class="mult ${refunds(value, pack.price) ? 'is-up' : ''}">×${mult.toLocaleString('fr-FR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}</span><span class="feed__value">${eur(value)}</span></span>
                <span class="feed__when muted">${ago(at)}</span>
              </li>`;
            })
            .join('')}</ul>
          ${canMore ? `<button class="btn btn--secondary btn--sm feed__more" type="button" data-feed-more>${icon('chevron-down', { size: 16 })}Voir ${FEED_ALL - FEED_FIRST} ouvertures de plus</button>` : ''}`
        : `<p class="muted">${tab === 'mine' ? "Tu n'as encore rien ouvert." : tab === 'big' ? 'Aucun gros lot parmi les ouvertures récentes : ils sont rares.' : 'Aucune ouverture pour le moment.'}</p>`
    }`;
}

/** Les plus grosses cartes qu'un pack peut donner : chacune porte sa vraie chance (pack où elle sort le plus souvent). */
function topCards(drawable) {
  const top = drawable.slice(0, 6);
  if (!top.length) return '';
  const vault = stockCards();
  const inPacks = packCardIds(PACKS);
  const evoOnly = vault.filter((c) => !inPacks.has(c.id) && drawableQty(c.id) > 0).length;
  return `<section class="section section--lazy">
    ${sectionHead('Les plus grosses cartes tirables', { iconName: 'vault', link: `<a class="link-more" href="#/cartes">Toutes les cartes${icon('arrow-right', { size: 15 })}</a>` })}
    <p class="muted small">Les cartes les plus chères qu'un pack peut donner en ce moment, avec la chance exacte du pack où elles sortent le plus souvent.</p>
    <div class="tile-grid tile-grid--6 hits" tabindex="0" role="region" aria-label="Les plus grosses cartes tirables, avec leur chance">
      ${top
        .map((card) => {
          const best = bestDropOfCard(card.id);
          const extra = best
            ? `<span class="tile__odds"><span><strong>${esc(best.pack.short)}</strong> · ${oneIn(best.p)}</span><small>${pctFine(best.p)}${best.others ? ` · +${best.others} autre${best.others > 1 ? 's' : ''} pack${best.others > 1 ? 's' : ''}` : ''}</small></span>`
            : `<span class="tile__status tile__status--off">Aucun pack ne la propose</span>`;
          return cardTile(card, { tag: 'a', attrs: `href="#/cartes?q=${encodeURIComponent(card.name)}"`, extra });
        })
        .join('')}
    </div>
    ${evoOnly ? `<p class="muted small">${plural(evoOnly, 'autre carte du coffre ne sort', 'autres cartes du coffre ne sortent')} d'aucun pack : ${evoOnly > 1 ? 'elles restent trouvables' : 'elle reste trouvable'} dans <a href="#/cartes">Cartes</a>, avec la mention « Évolution seulement ».</p>` : ''}
  </section>`;
}

export default {
  nav: 'home',
  title: '',
  render() {
    const vault = stockCards();
    // Seules les cartes présentes dans une table de pack sont mises en avant ; les autres restent dans Cartes.
    const inPacks = packCardIds(PACKS);
    const drawable = vault.filter((c) => inPacks.has(c.id));
    return `
    ${isLoggedIn() ? memberHero(heroStage()) : visitorHero()}

    <section class="section section--vitrine" aria-labelledby="packs-title">
      ${showcase()}
      ${fineLine('after')}
    </section>

    ${cardSearch({ aside: isLoggedIn() ? dailyCard() : '' })}

    <section class="section" aria-labelledby="how-title">
      <div class="section__head"><h2 id="how-title">${icon('list-checks', { size: 22 })}<span>Comment ça marche</span></h2></div>
      ${howItWorks()}
      ${frankness()}
    </section>

    <section class="section section--lazy">
      ${sectionHead('Jeux', { iconName: 'gamepad-2' })}
      ${games(drawable)}
    </section>

    ${topCards(drawable)}

    <section class="section panel panel--pad section--lazy" data-live>${feed()}</section>`;
  },
  mount(root) {
    const untilt = attachTilt(root.querySelector('[data-tilt]'), 12);
    const unsearch = mountCardSearch(root);
    const live = () => root.querySelector('[data-live]');
    const onClick = (e) => {
      const tab = e.target.closest('[data-feed]');
      if (tab) {
        ui.feed = tab.dataset.feed;
        live().innerHTML = feed();
        live().querySelector('[data-feed].is-active')?.focus({ preventScroll: true });
        return;
      }
      if (e.target.closest('[data-feed-more]')) {
        ui.more = true;
        live().innerHTML = feed();
        live().querySelector('.feed__row:nth-child(7) a')?.focus({ preventScroll: true });
      }
    };
    root.addEventListener('click', onClick);
    return () => {
      untilt();
      unsearch();
      root.removeEventListener('click', onClick);
    };
  },
};
