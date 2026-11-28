// Blocs réutilisés par plusieurs pages.

import { CARDS, cardRef, packAvailable, packTiers, tierPool, topHits } from '../catalog.js';
import { ago, esc, eur, eurShort, pctFine } from '../format.js';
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
    ${note ? `<span class="simulated" title="Contenu généré pour la démonstration">${icon('radio', { size: 14 })}${esc(note)}</span>` : ''}
    ${link}
  </div>`;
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

export function packTile(pack) {
  const open = packAvailable(pack);
  return `<a class="pack-tile ${open ? '' : 'is-out'}" href="#/packs/${pack.slug}" style="--glow:${themeGlow(pack.theme)}">
    ${!open ? `<span class="badge badge--out">Rupture</span>` : pack.event ? `<span class="badge badge--event">${icon('flame', { size: 13 })}Événement</span>` : ''}
    <span class="pack-tile__stage">
      <span class="pack-tile__peek" aria-hidden="true">${cardImage(peekCard(pack))}</span>
      ${packArt(pack)}
    </span>
    <span class="pack-tile__body">
      <span class="pack-tile__name">${esc(pack.name)}</span>
      <span class="pack-tile__tag">Cartes de ${packRange(pack)}</span>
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
