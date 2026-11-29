// Page d'un pack : visuel, répartition des chances, achat, plus grosses cartes, table de tirage, dernières ouvertures.

import { RULES } from '../config.js';
import { cardRef, dropTable, outcomeStats, packAvailable, packReturn, seriesStats, topHits } from '../catalog.js';
import { SIMULATED_NOTE, recentOpenings } from '../data/community.js';
import { giveawayById, isActive } from '../data/giveaways.js';
import { PACKS, packBySlug } from '../data/packs.js';
import { esc, eur, imgUrl, num, oneIn, pct, pctFine, plural } from '../format.js';
import { icon } from '../icons.js';
import { buyPacks, getState, giveawayEntry, isLoggedIn, pendingMessage, purchaseBlock, setSetting, subscribe, suspension } from '../store.js';
import { emptyState, note, oddsBar, oddsGrid, openingItem, packFacts, packRange, sectionHead, simulatedNote } from '../ui/blocks.js';
import { cardBack, cardImage, cardTile, rarityBadge } from '../ui/card.js';
import { drawFromPack } from '../draw.js';
import { announce } from '../ui/announce.js';
import { openModal } from '../ui/modal.js';
import { attachTilt, sfx } from '../ui/effects.js';
import { confirmDialog, toast } from '../ui/modal.js';
import { packArt, themeGlow } from '../ui/pack-art.js';
import { inWords } from '../ui/retention.js';
import { tableRootNote } from '../ui/table-root.js';
import { openTopup } from '../ui/topup.js';

/** Compte en pause ou exclu : les boutons d'achat se désactivent et la raison est écrite à côté (page, barre collante, essai). */
const isHeld = () => isLoggedIn() && Boolean(suspension());
/** Début de phrase qui dit pourquoi le compte est suspendu : pause, exclusion en cours, ou exclusion terminée sans reprise. */
const holdWhy = (sus) => (sus.kind === 'pause' ? 'Ton compte est en pause' : sus.state === 'active' ? 'Ton exclusion volontaire est en cours' : 'Ton compte reste suspendu après ton exclusion');
/** Un compte démo existe sur l'appareil mais le joueur est déconnecté : « Ouvrir » mène à la connexion, jamais à une inscription qui échouerait. */
const hasAccount = () => Boolean(getState().user);

/** Nombre de lignes de la table de tirage affichées avant « tout afficher » : 6 sur téléphone, 12 ailleurs. */
const previewRows = () => (globalThis.matchMedia?.('(max-width: 640px)').matches ? 6 : 12);

function dropRow(d) {
  return `<tr data-rarity="${d.rarity}">
    <td><span class="drop"><span class="drop__img">${cardImage(d.card)}</span><span><strong>${esc(d.card.name)}</strong><small>${esc(cardRef(d.card))} · ${esc(d.card.set)}</small></span></span></td>
    <td data-label="Palier">${rarityBadge(d.rarity)}</td>
    <td class="num" data-label="Cote">${eur(d.card.value)}</td>
    <td class="num" data-label="Tirables">×${d.copies}</td>
    <td class="num" data-label="Probabilité"><strong>${pctFine(d.p)}</strong><small class="drop__one">${oneIn(d.p)}</small></td>
    <td class="num muted" data-label="Tickets">${num(d.from)} – ${num(d.to - 1)}</td>
  </tr>`;
}

function giveawayBox(pack) {
  if (!pack.giveaway) return '';
  const g = giveawayById(pack.giveaway);
  if (!g || !isActive(g)) return '';
  const tickets = isLoggedIn() ? giveawayEntry(g.id).tickets : null;
  return `<div class="buy__gw">
    <div class="buy__gw-row">
      <span>${icon('ticket', { size: 16 })}Tes tickets</span>
      <strong>${tickets == null ? '–' : num(Number(tickets) || 0)}</strong>
    </div>
    <div class="buy__gw-row">
      <span>${icon('clock', { size: 16 })}Clôture</span>
      <strong>${inWords(g.end)}</strong>
    </div>
    <p class="small muted">${g.lots.length ? `1 pack = 1 ticket pour le <a href="#/giveaways/${g.id}">${esc(g.title)}</a>.` : `Aucun lot du <a href="#/giveaways/${g.id}">${esc(g.title)}</a> n'est au coffre pour le moment : les tickets n'y ouvrent rien tant que le coffre n'en a pas remis un.`}</p>
  </div>`;
}

const QUANTITIES = [1, 2, 3, 5, 10].filter((n) => n <= RULES.maxPacksPerOrder);

/**
 * Essai gratuit : on tire dans la vraie table du pack, avec les mêmes probabilités,
 * sans solde ni compte. Rien n'est gagné, rien n'est dépensé, le coffre ne bouge pas.
 * Le bilan cumulé montre ce que les essais auraient coûté et rendu ; la chance de chaque carte tirée est rappelée.
 * @param {object} pack
 * @param {{ onBuy?: () => void }} [opts]  onBuy : lance l'achat réel (joueur connecté), proposé dès le deuxième essai
 */
function openTrial(pack, { onBuy } = {}) {
  const stats = { n: 0, value: 0, back: 0, below: 0 };
  const rate = RULES.buybackRate;
  /** Ce que rend la carte au rachat immédiat (cote × taux, au centime), comme à la vraie revente. */
  const buyback = (card) => Math.round(card.value * rate);
  const view = (drop) => {
    const { card } = drop;
    // Un gain, c'est ce que rend le rachat, pas la cote : on ne colore en vert que ce qui rembourse le pack.
    const diff = buyback(card) - pack.price;
    const note =
      diff >= 0
        ? `<span class="pos">+${eur(diff)} au rachat immédiat, par rapport au prix du pack</span>`
        : card.value >= pack.price
          ? `<span class="muted">Cote supérieure au prix du pack, mais le rachat à ${pct(Math.round(rate * 100))} rend ${eur(Math.abs(diff))} de moins</span>`
          : `<span class="neg">−${eur(Math.abs(diff))} au rachat immédiat, par rapport au prix du pack</span>`;
    // Image légère d'abord : la haute définition se charge seulement si on la demande.
    const hi = imgUrl(card.imgHi);
    return `<div class="trial__card is-in" data-rarity="${drop.rarity}">${cardImage(card, { lazy: false })}${hi ? `<button class="btn btn--ghost btn--sm trial__hires" type="button" data-hires="${esc(hi)}">${icon('search', { size: 14 })}Haute définition</button>` : ''}</div>
      <div class="trial__info">
        ${rarityBadge(drop.rarity)}
        <strong class="trial__name">${esc(card.name)}</strong>
        <span class="trial__value">${eur(card.value)}</span>
        <span class="trial__odds">Chance de cette carte dans ce pack : <strong>${oneIn(drop.p)}</strong> (${pctFine(drop.p)}).</span>
        ${note}
      </div>`;
  };
  const tally = () => {
    if (!stats.n) return `Chaque essai tire une carte dans la table du moment, comme un vrai achat.`;
    const paid = stats.n * pack.price;
    const back = stats.back;
    return `<strong>${plural(stats.n, 'essai', 'essais')}</strong> : ${eur(paid)} de packs, ${eur(stats.value)} de cote, ${eur(back)} en rachat immédiat. Bilan <strong class="${back >= paid ? 'pos' : 'neg'}">${back >= paid ? '+' : '−'}${eur(Math.abs(back - paid))}</strong> · ${stats.below} sur ${stats.n} ${stats.below > 1 ? 'rendent' : 'rend'} moins que le prix du pack au rachat.`;
  };
  /** Suite proposée dès le deuxième essai, sans pression : une invitation, jamais un compte à rebours. */
  const next = () => {
    // Compte en pause ou exclu : le bouton est désactivé et sa raison est la phrase juste dessous (jamais une invitation refusée au clic).
    if (isLoggedIn()) return `<button class="btn btn--secondary" type="button" data-trial-buy${isHeld() ? ' disabled aria-describedby="trial-next"' : ''}>${icon('package-open', { size: 16 })}Ouvrir ce pack · ${eur(pack.price)}</button>`;
    const back = encodeURIComponent(`/packs/${pack.slug}`);
    if (hasAccount()) return `<a class="btn btn--secondary" href="#/connexion?mode=connexion&redirect=${back}" data-close>${icon('log-in', { size: 16 })}Me connecter</a>`;
    return `<a class="btn btn--secondary" href="#/connexion?mode=inscription&redirect=${back}" data-close>${icon('user-plus', { size: 16 })}Créer un compte</a>`;
  };
  /** La phrase de suite : une invitation, ou, pour un compte suspendu, la raison pour laquelle le bouton d'achat est désactivé. */
  const nextText = () => {
    if (isHeld()) return `<strong>${holdWhy(suspension())} :</strong> les achats sont suspendus, mais tu peux continuer à essayer, sans rien dépenser. <a href="#/parametres" data-close>Voir mes réglages</a>. Sinon, ferme simplement cette fenêtre.`;
    const follow = isLoggedIn()
      ? 'ouvre le pack avec ton solde'
      : hasAccount()
        ? 'connecte-toi à ton compte démo pour ouvrir le pack avec ton solde'
        : `crée un compte démo (${eur(RULES.welcomeCredit)} de crédits fictifs, un bonus à jouer ${RULES.bonus.wagering} fois : conditions détaillées à l'inscription)`;
    return `Si l'essai te plaît, la suite est à toi : ${follow}. Sinon, ferme simplement cette fenêtre.`;
  };
  openModal({
    title: `Essai gratuit · ${pack.name}`,
    body: `<p class="note note--demo">${icon('info', { size: 16 })}<span><strong>Mode essai :</strong> rien n'est gagné, rien n'est dépensé. Mêmes probabilités que le tirage réel.</span></p>
      <div class="trial" data-trial-stage><div class="trial__card">${cardBack()}</div><div class="trial__info"><strong class="trial__name">Prêt ?</strong><span class="muted">Lance un essai pour voir ce que ce pack donne.</span></div></div>
      <p class="trial__tally" data-trial-tally aria-live="polite">${tally()}</p>
      <p class="small muted trial__next" id="trial-next" data-trial-next hidden>${nextText()}</p>`,
    footer: `<button class="btn btn--secondary" type="button" data-close>Fermer</button>
             <span data-trial-cta hidden></span>
             <button class="btn btn--primary" type="button" data-trial-spin autofocus>${icon('sparkles', { size: 16 })}<span>Lancer un essai</span></button>`,
    onMount(el, close) {
      const spin = el.querySelector('[data-trial-spin]');
      spin.addEventListener('click', () => {
        if (!packAvailable(pack)) return;
        const drop = drawFromPack(pack);
        stats.n += 1;
        stats.value += drop.card.value;
        stats.back += buyback(drop.card);
        if (buyback(drop.card) < pack.price) stats.below += 1;
        el.querySelector('[data-trial-stage]').innerHTML = view(drop);
        el.querySelector('[data-trial-tally]').innerHTML = tally();
        spin.querySelector('span').textContent = 'Encore un essai';
        if (stats.n >= 2) {
          const cta = el.querySelector('[data-trial-cta]');
          if (cta.hidden) {
            cta.innerHTML = next();
            cta.hidden = false;
            const follow = el.querySelector('[data-trial-next]');
            follow.innerHTML = nextText();
            follow.hidden = false;
          }
        }
        // Un essai n'est pas une rafale : court délai entre deux tirages.
        spin.disabled = true;
        setTimeout(() => {
          spin.disabled = false;
          spin.focus({ preventScroll: true });
        }, 900);
      });
      el.addEventListener('click', (e) => {
        const hiBtn = e.target.closest('[data-hires]');
        if (hiBtn) {
          // Haute définition à la demande : l'image légère est remplacée quand la grande est chargée.
          const img = hiBtn.closest('.trial__card')?.querySelector('img');
          const big = new Image();
          hiBtn.disabled = true;
          big.onload = () => {
            if (img) img.src = big.src;
            hiBtn.remove();
          };
          big.onerror = () => {
            hiBtn.disabled = false;
          };
          big.src = hiBtn.dataset.hires;
          return;
        }
        if (e.target.closest('[data-trial-buy]')) {
          // Refus connu d'avance (pause posée depuis un autre onglet, limite atteinte) : la fenêtre reste ouverte, avec la raison.
          const blocked = purchaseBlock(pack.price);
          if (blocked) {
            toast(blocked.message, 'error');
            return;
          }
          close();
          onBuy?.();
        }
      });
    },
  });
}

/** Boutons d'achat du panneau : désactivés pour un compte suspendu (la note juste au-dessus dit pourquoi). */
const holdAttrs = () => (isHeld() ? ' disabled aria-describedby="pack-hold"' : '');

/** Panneau de jeu d'un pack en vente : ce qu'il rend, combien on en ouvre, un bouton. */
function buyPanel(pack, qty) {
  const hold = holdAttrs();
  const o = outcomeStats(pack);
  const facts = packFacts(pack);
  const rate = Math.round(RULES.buybackRate * 100);
  const later = Math.round(RULES.buybackLaterRate * 100);
  const run = seriesStats(pack, 10);
  const factTile = (f) => `<div><small>${f.label}</small><strong>${f.value}</strong>${f.extra ? `<span class="bet__extra">${f.extra}</span>` : ''}</div>`;
  return `
        <div class="buy__odds">${oddsBar(pack)}</div>
        <div class="bet__qty" role="radiogroup" aria-label="Nombre de packs">
          ${QUANTITIES.map((n) => `<button class="bet__chip ${n === qty ? 'is-active' : ''}" type="button" role="radio" aria-checked="${n === qty}" data-qty="${n}">×${n}</button>`).join('')}
        </div>
        <button class="btn btn--primary btn--lg btn--block buy__cta" type="button"${hold} data-buy>
          ${icon('package-open', { size: 20 })}<span data-buy-label></span>
        </button>
        <button class="btn btn--secondary btn--block" type="button" data-try>${icon('sparkles', { size: 18 })}Essai gratuit · sans solde</button>
        <div class="bet__facts">${facts.map(factTile).join('')}</div>
        <details class="buy__defs">
          <summary>Que veulent dire ces chiffres ?</summary>
          <dl>${facts.map((f) => `<div><dt>${f.label}</dt><dd>${f.hint}</dd></div>`).join('')}<div><dt>Palier</dt><dd>Les six paliers (de « Commune » à « Mythique ») sont propres à ce pack : ils découpent ses cartes par cote, avec les fourchettes en euros ci-dessus. Dans ta collection, la rareté d'une carte se lit sur sa seule cote, la même pour tous les packs : un palier élevé ici peut y porter un autre nom.</dd></div><div><dt>Cote</dt><dd>Valeur indicative d'une carte, en euros. Le rachat se fait sous la cote : ${pct(rate)} pendant ${RULES.buybackLockMinutes} min après l'achat, ${pct(later)} ensuite.</dd></div></dl>
        </details>
        ${oddsGrid(pack)}
        <div class="buy__honest">
          <p><strong>${pctFine(1 - o.gain)}</strong> des tirages te font perdre de l'argent, même en revendant la carte aussitôt à ${pct(rate)} de sa cote : seuls <strong>${pctFine(o.gain)}</strong> (${oneIn(o.gain)}) rapportent. Après ${RULES.buybackLockMinutes} min (${pct(later)}), ils ne sont plus que <strong>${pctFine(o.gainLater)}</strong>.</p>
          ${run ? `<p><strong>Sur 10 packs</strong> ouverts et revendus aussitôt : la moitié des séries rend moins de <strong>${pct(run.p50 * 100)}</strong> de la mise, 9 séries sur 10 rendent entre ${pct(run.p05 * 100)} et ${pct(run.p95 * 100)}, et seules <strong>${pctFine(run.gain)}</strong> (${oneIn(run.gain)}) finissent en gain. <span class="muted">Simulation de ${num(run.trials)} séries, graine fixe, sur la table du moment.</span></p>` : ''}
        </div>
        <p class="small muted center buy__foot">${isLoggedIn() ? `Solde <strong>${eur(getState().balance)}</strong> · ` : ''}Rachat ${pct(rate)} pendant ${RULES.buybackLockMinutes} min après l'achat, ${pct(later)} ensuite · <a href="#/equite">tirage vérifiable</a></p>`;
}

/** Panneau d'un pack que le coffre ne permet pas de composer. */
function outPanel() {
  return `<div class="buy__out">
    <strong>${icon('archive', { size: 18 })}En rupture</strong>
    <p class="muted">Le coffre ne contient pas assez de cartes pour composer ce pack en ce moment.</p>
    <a class="btn btn--secondary btn--block" href="#/packs">Voir les autres packs</a>
  </div>`;
}

/**
 * Barre d'achat collante (mobile et tablette) : le prix, ce que rend le pack en moyenne, le choix du nombre de packs
 * et le même bouton que le panneau. Elle n'apparaît que lorsque le vrai bouton est hors de l'écran. Rien d'autre :
 * ni compte à rebours, ni argument de rareté ou d'urgence.
 */
function buyBar(pack) {
  // Compte suspendu : la barre porte elle-même la raison (la note du haut de page n'est pas dans la vue quand la barre apparaît).
  const sus = isHeld() ? suspension() : null;
  const info = sus
    ? `<span class="buybar__why" id="buybar-hold"><strong>${holdWhy(sus)}</strong> : achats suspendus. <a href="#/parametres">Voir mes réglages</a></span>`
    : `<span>Retour moyen <strong>${pctFine(packReturn(pack))}</strong> · rachat ${Math.round(RULES.buybackRate * 100)}\u00a0%</span>`;
  return `<div class="buybar" data-buybar hidden role="region" aria-label="Ouvrir ${esc(pack.name)}">
    <p class="buybar__line">${info}<button class="buybar__link" type="button" data-scroll="drops" aria-label="Voir les probabilités de chaque carte">Probabilités</button></p>
    <div class="buybar__row">
      <div class="buybar__qty" role="group" aria-label="Nombre de packs">
        <button class="btn btn--secondary btn--icon" type="button" data-step="-1" aria-label="Un pack de moins">${icon('minus', { size: 18 })}</button>
        <output class="buybar__count" data-bar-qty aria-live="polite">×1</output>
        <button class="btn btn--secondary btn--icon" type="button" data-step="1" aria-label="Un pack de plus">${icon('plus', { size: 18 })}</button>
      </div>
      <button class="btn btn--primary btn--lg" type="button"${sus ? ' disabled aria-describedby="buybar-hold"' : ''} data-buy-bar><span data-bar-label></span></button>
    </div>
  </div>`;
}

/**
 * Ce qui empêche d'acheter, dit sur la page du pack avant le clic : des cartes à révéler d'abord (la révélation ne
 * se perd jamais), ou un compte suspendu (pause ou exclusion volontaire). Rien si le joueur peut acheter.
 */
function holdNotice() {
  if (!isLoggedIn()) return '';
  const sus = suspension();
  if (sus) {
    const why = holdWhy(sus);
    // L'identifiant sert au bouton d'achat désactivé (aria-describedby) : la raison est lue avec lui.
    return note(`<strong>${why} :</strong> les achats sont suspendus. <a href="#/parametres">Voir mes réglages</a>`, 'warn').replace('<p ', '<p id="pack-hold" ');
  }
  const waiting = getState().pending.length;
  if (waiting > 0) return note(`<strong>${plural(waiting, 'carte', 'cartes')} à révéler.</strong> Termine d'abord ton ouverture : <a href="#/ouverture">reprendre l'ouverture</a>.`, 'info');
  return '';
}

export default {
  nav: 'packs',
  title: (ctx) => packBySlug(ctx.params.slug)?.name || 'Pack introuvable',
  render({ params, query }) {
    const pack = packBySlug(params.slug);
    if (!pack) {
      return emptyState({ title: 'Pack introuvable', text: "Ce pack n'existe pas ou n'est plus proposé.", action: '<a class="btn btn--primary" href="#/packs">Voir les packs</a>' });
    }
    const asked = Math.min(RULES.maxPacksPerOrder, Math.max(1, Number.parseInt(query.qty, 10) || 1));
    // La quantité se choisit parmi les jetons proposés : on retient le plus proche par défaut.
    const qty = QUANTITIES.reduce((best, n) => (Math.abs(n - asked) < Math.abs(best - asked) ? n : best), QUANTITIES[0]);
    const open = packAvailable(pack);
    const others = PACKS.filter((p) => p.slug !== pack.slug);
    const hits = topHits(pack, 10);
    const drops = dropTable(pack);
    const copies = drops.reduce((sum, d) => sum + d.copies, 0);
    const pulls = recentOpenings(pack.slug, 5);
    const rows = previewRows();

    return `
    <a class="back-link" href="#/packs">${icon('arrow-left', { size: 16 })}Tous les packs</a>
    <div class="pack-page" style="--glow:${themeGlow(pack.theme)}">
      <div class="pack-stage">
        ${open ? `<span class="badge badge--stock">${icon('check', { size: 13 })}En stock</span>` : `<span class="badge badge--out">Rupture</span>`}
        ${pack.event ? `<span class="badge badge--event">${icon('flame', { size: 13 })}Événement</span>` : ''}
        <span class="pack-stage__glow"></span>
        <span class="pack-stage__art" data-tilt>${packArt(pack, { lazy: false })}</span>
      </div>

      <section class="buy panel" aria-labelledby="pack-title">
        <p class="eyebrow">${esc(pack.tagline)}</p>
        <h1 id="pack-title">${esc(pack.name)}</h1>
        ${giveawayBox(pack)}
        ${holdNotice()}
        <p class="buy__rule"><strong>1 pack = 1 carte</strong>, tirée dans la table ci-dessous. Cartes de ${packRange(pack)}${open ? ` · ${num(drops.length)} cartes différentes tirables (${num(copies)} exemplaires tirables)` : ''}</p>

        ${open ? buyPanel(pack, qty) : outPanel()}
      </section>

      <div class="others">
        <h2 class="others__title">Autres boosters</h2>
        <div class="others__row">
          ${others
            .map((p) => {
              const live = packAvailable(p);
              return `<a class="other" href="#/packs/${p.slug}" title="${esc(p.name)}" style="--glow:${themeGlow(p.theme)}">
                ${packArt(p, { size: 'sm' })}<span class="other__price">${eur(p.price)}</span><span class="other__ret">${live ? `retour ${pct(packReturn(p) * 100)}` : 'rupture'}</span>
              </a>`;
            })
            .join('')}
        </div>
      </div>
      ${open ? buyBar(pack) : ''}
    </div>

    ${open ? `<section class="section panel panel--pad">
      ${sectionHead('Les plus gros hits', { iconName: 'star' })}
      <div class="tile-grid tile-grid--5 hits" tabindex="0" role="region" aria-label="${hits.length === 1 ? 'La carte la plus chère de ce pack, avec sa chance' : `Les ${hits.length} cartes les plus chères de ce pack, avec leur chance`}">
        ${hits.map(({ card, rarity, p }) => cardTile(card, { rarity, extra: `<span class="tile__odds"><span>${oneIn(p)}</span><small>${pctFine(p)}</small></span>` })).join('')}
      </div>
    </section>

    <section class="section panel panel--pad" data-drops-section tabindex="-1">
      ${sectionHead(`Contenu du pack · ${num(drops.length)} cartes différentes`, { iconName: 'list' })}
      ${tableRootNote(pack)}
      <div class="table-wrap"><table class="table table--drops table--stack">
        <thead><tr><th>Carte</th><th>Palier</th><th class="num">Cote</th><th class="num" title="Exemplaires qui peuvent encore sortir de ce pack. Ceux mis de côté pour un giveaway en cours ne comptent pas : la page Cartes, elle, compte tout le coffre.">Tirables</th><th class="num">Probabilité</th><th class="num">Tickets</th></tr></thead>
        <tbody data-drops>${drops.slice(0, rows).map(dropRow).join('')}</tbody>
      </table></div>
      ${drops.length > rows ? `<button class="btn btn--secondary" type="button" data-drops-more>${icon('chevron-down', { size: 16 })}Afficher les ${num(drops.length)} cartes différentes</button>` : ''}
    </section>` : ''}

    <section class="section panel panel--pad">
      ${sectionHead('Les dernières ouvertures', { iconName: 'zap' })}
      ${simulatedNote(SIMULATED_NOTE)}
      <div class="pulls" ${pulls.length ? 'tabindex="0" role="region" aria-label="Dernières ouvertures simulées"' : ''}>
        ${pulls.length ? pulls.map((p) => openingItem(p)).join('') : '<p class="muted">Aucune ouverture récente.</p>'}
      </div>
    </section>
`;
  },

  mount(root, { params, query, navigate, rerender }) {
    const pack = packBySlug(params.slug);
    if (!pack) return null;

    const label = root.querySelector('[data-buy-label]');
    // Pack en rupture : pas de panneau de jeu, seul le visuel reste animé.
    if (!label) return attachTilt(root.querySelector('[data-tilt]'), 16);
    const bar = root.querySelector('[data-buybar]');
    const barLabel = root.querySelector('[data-bar-label]');
    const barQty = root.querySelector('[data-bar-qty]');
    let qty = Number(root.querySelector('.bet__chip.is-active')?.dataset.qty) || 1;
    const paint = () => {
      label.textContent = `Ouvrir ${qty > 1 ? `${qty} packs` : ''} · ${eur(pack.price * qty)}`.replace('  ', ' ');
      if (barLabel) barLabel.textContent = `Ouvrir · ${eur(pack.price * qty)}`;
      if (barQty) barQty.textContent = `×${qty}`;
      root.querySelectorAll('.bet__chip').forEach((chip) => {
        const on = Number(chip.dataset.qty) === qty;
        chip.classList.toggle('is-active', on);
        chip.setAttribute('aria-checked', String(on));
      });
    };
    paint();

    /**
     * Ce qui s'oppose à l'achat maintenant, dit par un toast : compte en pause ou exclu, limite de dépenses dépassée
     * (mêmes mots que le refus du store, voir purchaseBlock), puis cartes encore à révéler (on y retourne d'abord, pour
     * que leur révélation ne soit jamais sautée). Même ordre que buyPacks. Vrai si l'achat doit s'arrêter là.
     */
    const stopped = () => {
      const blocked = purchaseBlock(pack.price * qty);
      if (blocked) {
        toast(blocked.message, 'error');
        return true;
      }
      const waiting = getState().pending.length;
      if (waiting > 0) {
        toast(pendingMessage(waiting), 'info');
        navigate('/ouverture');
        return true;
      }
      return false;
    };

    const buy = async () => {
      if (!isLoggedIn()) {
        // Un compte existe sur l'appareil : connexion (pseudo prérempli). Sinon : inscription.
        navigate(`/connexion?mode=${hasAccount() ? 'connexion' : 'inscription'}&redirect=${encodeURIComponent(`/packs/${pack.slug}?qty=${qty}`)}`);
        return;
      }
      // Rien de ce qui suit ne doit promettre un achat que le store refuserait : refus avant la recharge et avant la confirmation.
      if (stopped()) return;
      const total = pack.price * qty;
      const balance = getState().balance;
      if (balance < total) {
        // Après la recharge, la page se redessine : la quantité choisie est reportée dans l'adresse pour ne pas être perdue.
        openTopup({
          need: total - balance,
          onDone: () => {
            history.replaceState(null, '', `#/packs/${pack.slug}?qty=${qty}`);
            rerender();
          },
        });
        return;
      }
      // Premier achat : on rappelle que la carte est tirée dès la confirmation. Ensuite, un clic suffit,
      // sauf pour un gros achat (100 € ou 5 packs et plus) : la confirmation reste proportionnée à la mise.
      const first = !getState().settings.instant;
      const confirmed = first || total >= 10_000 || qty >= 5;
      if (confirmed) {
        const ok = await confirmDialog({
          title: "Confirmer l'ouverture",
          confirm: 'Ouvrir',
          body: `<p><strong>${plural(qty, 'pack', 'packs')} ${esc(pack.name)}</strong> pour <strong>${eur(total)}</strong> de crédits fictifs.</p>
                 <p class="muted small">Démonstration : rien n'est vendu. La carte est tirée dès que tu confirmes${first ? " ; ce rappel ne s'affichera plus pour les petits achats" : ''}.</p>`,
        });
        if (!ok) return;
        // La fenêtre est restée ouverte un moment (autre onglet, pause posée entre-temps) : on refait les contrôles.
        if (stopped()) return;
      }
      // Verrou de table : l'achat porte la racine affichée sur la page ; si la table a changé depuis, il est refusé.
      // `strictPending` : le store refuse aussi, même si des cartes sont apparues à révéler depuis le dernier contrôle.
      const res = buyPacks(pack.slug, qty, root.querySelector('[data-table-root]')?.dataset.root, { strictPending: true });
      if (!res.ok) {
        toast(res.message, res.code === 'pending' ? 'info' : 'error');
        if (res.code === 'pending') navigate('/ouverture');
        if (res.code === 'table') rerender();
        return;
      }
      // Le rappel du premier achat n'est consommé que par un achat qui a eu lieu.
      if (confirmed) setSetting('instant', true);
      sfx.tap();
      if (res.short) toast(`Le coffre n'a permis d'ouvrir que ${plural(res.pulls.length, 'pack', 'packs')} : tu n'as payé que ceux-là.`, 'info');
      navigate('/ouverture');
      return true;
    };
    /** Vrai pendant un achat, et après un achat réussi jusqu'au changement de page : un double clic n'achète pas deux fois. */
    let buying = false;
    const startBuy = () => {
      if (buying) return;
      buying = true;
      buy().then(
        (done) => {
          buying = done === true;
        },
        () => {
          buying = false;
        },
      );
    };

    const goDrops = () => {
      const section = root.querySelector('[data-drops-section]');
      if (!section) return;
      const calm = matchMedia('(prefers-reduced-motion: reduce)').matches || document.documentElement.dataset.motion === 'off';
      section.scrollIntoView({ behavior: calm ? 'auto' : 'smooth', block: 'start' });
      section.focus({ preventScroll: true });
    };

    const onClick = (e) => {
      const chip = e.target.closest('.bet__chip');
      if (chip) {
        qty = Number(chip.dataset.qty);
        paint();
        return;
      }
      const step = e.target.closest('[data-step]');
      if (step) {
        const at = QUANTITIES.indexOf(qty);
        qty = QUANTITIES[Math.min(QUANTITIES.length - 1, Math.max(0, at + Number(step.dataset.step)))];
        paint();
        return;
      }
      if (e.target.closest('[data-scroll="drops"]')) {
        goDrops();
        return;
      }
      if (e.target.closest('[data-try]')) {
        openTrial(pack, { onBuy: startBuy });
        return;
      }
      const more = e.target.closest('[data-drops-more]');
      if (more) {
        const body = root.querySelector('[data-drops]');
        const shown = body.children.length;
        body.innerHTML = dropTable(pack).map(dropRow).join('');
        more.remove();
        // Le bouton disparaît : le focus passerait sur <body>. Il va à la première ligne ajoutée, et le nombre de lignes est annoncé.
        const first = body.children[shown] || root.querySelector('[data-drops-section]');
        first?.setAttribute('tabindex', '-1');
        first?.focus({ preventScroll: true });
        const added = body.children.length - shown;
        if (added > 0) announce(`${plural(added, 'ligne ajoutée', 'lignes ajoutées')} au tableau : les ${num(body.children.length)} cartes différentes sont affichées.`);
        return;
      }
      if (e.target.closest('[data-buy], [data-buy-bar]')) startBuy();
    };
    root.addEventListener('click', onClick);

    // Barre d'achat : visible seulement quand le vrai bouton n'est pas à l'écran (la tabbar du bas le masque : marge de 72 px).
    let watcher = null;
    const cta = root.querySelector('[data-buy]');
    if (bar && cta && 'IntersectionObserver' in window) {
      watcher = new IntersectionObserver(([entry]) => {
        bar.hidden = entry.isIntersecting;
      }, { rootMargin: matchMedia('(max-width: 720px)').matches ? '0px 0px -72px 0px' : '0px' });
      watcher.observe(cta);
    }

    // Arrivée depuis « Essai gratuit » : la fenêtre s'ouvre d'elle-même, puis l'adresse est nettoyée (sans nouveau rendu) :
    // un deuxième clic sur le même bouton, plus tard, rouvre bien la fenêtre.
    if (query.essai) {
      history.replaceState(null, '', `#/packs/${pack.slug}${query.qty ? `?qty=${encodeURIComponent(query.qty)}` : ''}`);
      openTrial(pack, { onBuy: startBuy });
    }
    // Pause ou exclusion qui commence ou se termine pendant que la page est ouverte : bouton et note se redessinent.
    const wasHeld = Boolean(root.querySelector('[data-buy]')?.disabled);
    const syncHold = () => {
      if (isHeld() !== wasHeld) rerender();
    };
    const unsubscribe = subscribe(syncHold);
    const holdTimer = setInterval(syncHold, 15_000);
    const untilt = attachTilt(root.querySelector('[data-tilt]'), 16);
    return () => {
      root.removeEventListener('click', onClick);
      watcher?.disconnect();
      unsubscribe();
      clearInterval(holdTimer);
      untilt();
    };
  },
};
