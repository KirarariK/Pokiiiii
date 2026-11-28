// Blocs réutilisés par plusieurs pages.

import { RULES } from '../config.js';
import { CARDS, cardRef, outcomeRange, outcomeStats, packAvailable, packReturn, packTiers, tierPool, topHits } from '../catalog.js';
import { SIMULATED_NOTE } from '../data/community.js';
import { returnRange } from '../data/faq.js';
import { ago, esc, eur, eurShort, oneIn, pct, pctFine } from '../format.js';
import { icon } from '../icons.js';
import { PACKS, RARITIES } from '../data/packs.js';
import { stockVersion } from '../stock.js';
import { cardImage, rarityBadge } from './card.js';
import { packArt, themeGlow } from './pack-art.js';

/** En-tête de page : pastille d'icône, titre, sous-titre. */
export function pageHead({ icon: name, title, lead = '', actions = '' }) {
  return `<header class="page-head">
    ${name ? `<span class="page-head__ico">${icon(name, { size: 24 })}</span>` : ''}
    <div class="page-head__text">
      <h1>${esc(title)}</h1>
      ${lead ? `<p class="page-head__lead">${lead}</p>` : ''}
    </div>
    ${actions ? `<div class="page-head__actions">${actions}</div>` : ''}
  </header>`;
}

/** Titre de section avec lien optionnel à droite. */
export function sectionHead(title, { iconName = '', link = '', note = '' } = {}) {
  return `<div class="section__head">
    <h2>${iconName ? icon(iconName, { size: 22 }) : ''}<span>${esc(title)}</span></h2>
    ${note ? `<span class="simulated">${icon('radio', { size: 14 })}${esc(note)}</span>` : ''}
    ${link}
  </div>`;
}

/**
 * Mention « simulé » lisible (14 px, visible sans survol : un attribut title ne s'affiche pas au toucher).
 * Les ouvertures montrées sur le site sont de vrais tirages de la table, attribués à des pseudos fictifs.
 */
export function simulatedNote(text = SIMULATED_NOTE) {
  return `<p class="sim-note">${icon('info', { size: 16 })}<span>${esc(text)}</span></p>`;
}

/**
 * Fourchette de cotes d'un pack, « 4 à 100 € » : celle des cartes qui peuvent en sortir en ce moment,
 * élargie à l'euro (vers le bas pour la borne basse, vers le haut pour la borne haute) pour qu'aucune carte n'en dépasse.
 */
export function packRange(pack) {
  const drops = topHits(pack, Infinity);
  if (!drops.length) return `${pack.tiers[0].min} à ${eurShort(pack.tiers[pack.tiers.length - 1].max * 100)}`;
  return `${Math.floor(drops[drops.length - 1].card.value / 100)} à ${eurShort(Math.ceil(drops[0].card.value / 100) * 100)}`;
}

/** Vignette d'un pack (listes et accueil). */
let peeks = null;
let peeksVersion = -1;
/**
 * Carte qui dépasse derrière le booster d'une tuile : une des plus grosses
 * cartes du pack, différente d'un pack à l'autre pour que les tuiles se distinguent.
 */
function peekCard(pack) {
  if (!peeks || peeksVersion !== stockVersion()) {
    peeksVersion = stockVersion();
    peeks = new Map();
    const taken = new Set();
    for (const p of PACKS) {
      const hits = topHits(p, 8).map((d) => d.card);
      const card = hits.find((c) => !taken.has(c.nameEn)) || hits[0];
      if (!card) continue;
      taken.add(card.nameEn);
      peeks.set(p.slug, card);
    }
  }
  // Pack en rupture : pas de table, on garde l'habillage avec une carte du fonds.
  return peeks.get(pack.slug) || topHits(pack, 1)[0]?.card || CARDS[0];
}

/** Pourcentage arrondi à l'unité, sans décimale (« 76 % »), pour les chiffres de comparaison. */
const pctRound = (p) => pct(Math.round(p * 100));

/**
 * Chiffres de comparaison d'un pack en vente : retour, chance de gain après rachat, carte médiane,
 * plus grosse carte possible. Tout vient de la table du moment (catalog.js) ; null si le pack est en rupture.
 * `hint` dit en une phrase ce que le chiffre mesure (« retour » et « cote » ne sont définis nulle part ailleurs).
 */
export function packFacts(pack) {
  const o = outcomeStats(pack);
  if (!o) return null;
  const rate = Math.round(RULES.buybackRate * 100);
  return [
    { key: 'return', label: 'Retour moyen', value: pctFine(packReturn(pack)), hint: `Part du prix que rend, en moyenne, la revente immédiate (${pct(rate)} de la cote).` },
    { key: 'gain', label: 'En gain après rachat', value: pctFine(o.gain), extra: oneIn(o.gain), hint: `Part des tirages où le rachat à ${pct(rate)} rend plus que le prix payé.` },
    { key: 'median', label: 'Carte médiane', value: eur(o.median), extra: `${pctRound(o.medianPct)} du prix`, hint: 'Une carte sur deux vaut moins que cette cote.' },
    { key: 'top', label: 'Plus grosse carte', value: eurShort(o.top.card.value), extra: oneIn(o.top.p), hint: `${esc(o.top.card.name)} : la plus chère que ce pack peut donner, et sa chance.` },
  ];
}

/**
 * Vignette d'un pack (liste des packs) : visuel, prix, barre de répartition et chiffres de comparaison.
 * @param {object} pack
 * @param {{ extra?: string, cls?: string }} [opts]  extra : ligne ajoutée avant le prix ; cls : classe de variante
 */
export function packTile(pack, { extra = '', cls = '' } = {}) {
  const open = packAvailable(pack);
  const facts = open ? packFacts(pack) : null;
  return `<a class="pack-tile ${cls} ${open ? '' : 'is-out'}" href="#/packs/${pack.slug}" style="--glow:${themeGlow(pack.theme)}">
    ${!open ? `<span class="badge badge--out">Rupture</span>` : pack.event ? `<span class="badge badge--event">${icon('flame', { size: 13 })}Événement</span>` : ''}
    <span class="pack-tile__stage">
      <span class="pack-tile__peek" aria-hidden="true">${cardImage(peekCard(pack))}</span>
      ${packArt(pack, { size: 'sm' })}
    </span>
    <span class="pack-tile__body">
      <span class="pack-tile__name">${esc(pack.name)}</span>
      <span class="pack-tile__tag">Cartes de ${packRange(pack)}</span>
      ${open ? oddsBar(pack, { mini: true }) : ''}
      ${
        facts
          ? `<span class="pack-tile__facts">${facts.map((f) => `<span class="pack-tile__fact"><span>${f.label}</span><strong>${f.value}</strong>${f.extra ? `<small>${f.extra}</small>` : ''}</span>`).join('')}</span>`
          : `<span class="pack-tile__tag">Le coffre ne permet pas de le composer pour l'instant.</span>`
      }
      ${extra}
      <span class="pack-tile__foot"><strong>${eur(pack.price)}</strong><span class="pack-tile__go"><span>Voir</span>${icon('arrow-right', { size: 15 })}</span></span>
    </span>
  </a>`;
}

/**
 * Cotes réelles d'un palier : la plus basse et la plus haute carte au coffre qu'il contient.
 * Les bornes nominales du pack (3 à 5 €, 201 à 380 €…) sont des plafonds de sélection : la carte la plus chère
 * d'un palier est souvent plus basse que son plafond, et c'est elle qu'on montre.
 */
function tierSpan(pack, index, tier) {
  const values = tier.count ? tierPool(pack, index).map((card) => card.value) : [];
  if (!values.length) return `${tier.min} € – ${tier.max} €`;
  const low = Math.min(...values);
  const high = Math.max(...values);
  return low === high ? eurShort(low) : `${eurShort(low)} – ${eurShort(high)}`;
}

/** Grille des répartitions d'un pack : la probabilité de chaque palier, et les vraies cotes des cartes qu'il contient. */
export function oddsGrid(pack) {
  return `<div class="odds">
    ${packTiers(pack)
      .map(
        (t, i) => `<div class="odds__cell ${t.count ? '' : 'is-empty'}" data-rarity="${t.rarity}">
          <span class="odds__range">${tierSpan(pack, i, t)}</span>
          <strong class="odds__p">${t.count ? pctFine(t.p) : '—'}</strong>
          <span class="odds__rarity">${RARITIES[t.rarity].label}</span>
        </div>`,
      )
      .join('')}
  </div>`;
}

/** Une ligne du flux « dernières ouvertures ». */
export function openingItem({ at, pseudo, pack, card, rarity }, now = Date.now()) {
  return `<article class="pull" data-rarity="${rarity}">
    <span class="pull__img">${cardImage(card)}${rarityBadge(rarity)}</span>
    <span class="pull__body">
      <span class="pull__name">${esc(card.name)}</span>
      <span class="pull__meta">${esc(cardRef(card))} · <strong>${eur(card.value)}</strong></span>
      <span class="pull__who">${esc(pseudo)} · ${esc(pack.short)} · ${ago(at, now)}</span>
    </span>
  </article>`;
}

/** État vide. */
export function emptyState({ iconName = 'package-open', title, text = '', action = '', level = 2 }) {
  return `<div class="empty">
    <span class="empty__ico">${icon(iconName, { size: 30 })}</span>
    <h${level}>${esc(title)}</h${level}>
    ${text ? `<p>${text}</p>` : ''}
    ${action}
  </div>`;
}

/** Tuile de chiffre clé. */
export function statTile({ iconName, label, value, hint = '' }) {
  return `<div class="stat">
    <span class="stat__label">${icon(iconName, { size: 16 })}${esc(label)}</span>
    <strong class="stat__value">${value}</strong>
    ${hint ? `<span class="stat__hint">${hint}</span>` : ''}
  </div>`;
}

/** Bandeau d'information. type : 'demo' | 'info' | 'warn'. */
export function note(html, type = 'info') {
  const names = { demo: 'info', info: 'info', warn: 'triangle-alert' };
  return `<p class="note note--${type}">${icon(names[type] || 'info', { size: 16 })}<span>${html}</span></p>`;
}

/* ------------------------------------------------- répartition des chances */

/**
 * Barre de répartition d'un pack : un segment par palier de cote, de la largeur exacte de sa probabilité
 * (couleur de rareté du thème). Une ligne marque l'endroit où le rachat immédiat rembourse le prix du pack :
 * tout ce qui est à sa gauche rend moins que la mise. Les chiffres restent affichés à côté (grille des
 * répartitions) : rien n'est caché ni déformé, seul un palier de moins de 4 px garde 4 px pour rester visible.
 * @param {object} pack
 * @param {{ mini?: boolean }} [opts]  mini : version de 6 px pour les vignettes (décorative, sans légende)
 */
export function oddsBar(pack, { mini = false } = {}) {
  const o = outcomeStats(pack);
  const tiers = packTiers(pack)
    .map((t, i) => ({ ...t, index: i }))
    .filter((t) => t.count && t.p > 0);
  if (!o || !tiers.length) return '';
  const rate = Math.round(RULES.buybackRate * 100);
  const below = 1 - o.refund;
  const label = `Répartition des tirages du ${pack.name} par palier de cote : ${tiers.map((t) => `${tierSpan(pack, t.index, t)}, ${pctFine(t.p)}`).join(' ; ')}. Le rachat à ${pct(rate)} rend moins que le prix payé pour ${pctFine(below)} des tirages.`;
  const segments = tiers.map((t) => `<span class="oddsbar__seg" data-rarity="${t.rarity}" style="flex-grow:${(t.p * 100).toFixed(4)}"></span>`).join('');
  const cut = `<span class="oddsbar__cut" style="left:${(below * 100).toFixed(3)}%"></span>`;
  if (mini) return `<span class="oddsbar oddsbar--mini" aria-hidden="true"><span class="oddsbar__track">${segments}${cut}</span></span>`;
  return `<div class="oddsbar">
    <div class="oddsbar__track" role="img" aria-label="${esc(label)}">${segments}${cut}</div>
    <p class="oddsbar__legend">
      <span class="oddsbar__loss">${icon('chevron-left', { size: 14 })}Rend moins que le prix payé : <strong>${pctFine(below)}</strong></span>
      <span class="oddsbar__win">Au moins le prix payé : <strong>${pctFine(o.refund)}</strong>${icon('chevron-right', { size: 14 })}</span>
    </p>
  </div>`;
}

/* ------------------------------------------------------- comment ça marche */

/**
 * Liste d'étapes numérotées. Chaque étape : { icon, title, text } (text est du HTML déjà échappé).
 * Sur mobile : une colonne, sans carrousel.
 */
export function steps(items, { label = 'Étapes' } = {}) {
  return `<ol class="steps" aria-label="${esc(label)}">
    ${items
      .map(
        (s, i) => `<li class="step">
          <span class="step__n" aria-hidden="true">${i + 1}</span>
          <span class="step__ico" aria-hidden="true">${icon(s.icon, { size: 22 })}</span>
          <div class="step__body"><h3>${esc(s.title)}</h3><p>${s.text}</p></div>
        </li>`,
      )
      .join('')}
  </ol>`;
}

/**
 * Les trois étapes du parcours, avec la règle « 1 pack = 1 carte » : tous les chiffres viennent de RULES et des
 * packs en vente (aucun texte figé). Utilisé sur l'accueil ; réutilisable (FAQ, page d'un pack).
 */
export function howItWorks() {
  const rate = Math.round(RULES.buybackRate * 100);
  const later = Math.round(RULES.buybackLaterRate * 100);
  const open = PACKS.filter(packAvailable);
  const prices = open.map((p) => p.price);
  const priceText = prices.length ? `de ${eurShort(Math.min(...prices))} à ${eurShort(Math.max(...prices))}` : 'affiché sur chaque pack';
  return steps(
    [
      { icon: 'package', title: 'Choisis un pack', text: `Le prix est fixe (${priceText}) et la chance de chaque carte est affichée <strong>avant</strong> de payer.` },
      {
        icon: 'package-open',
        title: 'Ouvre-le : 1 pack = 1 carte',
        text: `Une seule carte est tirée dans la table publique du pack. Elle ne contient que des cartes réellement <strong>au coffre</strong>, le stock du site. Le tirage est <a href="#/equite">vérifiable</a>.`,
      },
      { icon: 'archive', title: 'Garde-la, fais-la évoluer ou revends-la', text: `Le site te la rachète à <strong>${pct(rate)}</strong> de sa cote pendant ${RULES.buybackLockMinutes} minutes après l'achat, ${pct(later)} ensuite.` },
    ],
    { label: 'Comment ça marche' },
  );
}

/**
 * Franchise sur le retour, calculée sur les packs en vente : ce que rendent 100 € de packs, la part des tirages
 * qui rapportent de l'argent après rachat. Sans urgence ni mise en scène : le chiffre qui dérange est dit en clair.
 */
export function frankness() {
  const ret = returnRange();
  const gain = outcomeRange((o) => o.gain);
  if (!ret || !gain) return '';
  const range = (a, b, fmt) => (fmt(a) === fmt(b) ? fmt(a) : `${fmt(a)} à ${fmt(b)}`);
  const euros = (x) => `${Math.round(x * 100)} €`;
  return `<p class="franchise">${icon('scale', { size: 18 })}<span><strong>En moyenne, 100 € de packs rendent ${range(ret.low, ret.high, euros)} de cartes</strong> (revente immédiate) : le site garde le reste. Après rachat, ${range(gain.low, gain.high, (x) => pct(x * 100))} des tirages seulement rapportent de l'argent ; tous les autres rendent moins que le prix payé. <a href="#/transparence">Tous les chiffres</a></span></p>`;
}
