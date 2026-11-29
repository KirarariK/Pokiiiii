// Accueil du joueur connecté : reprendre où il en est (ouverture en attente, limite du jour, bilan, dernière
// ouverture) et la carte du jour. Aucune pression : pas de compte à rebours, pas d'offre limitée, pas de série
// à ne pas casser ; le bilan dit les pertes comme les gains.
//
// L'état enregistré peut avoir été modifié à la main : chaque valeur lue est contrôlée avant d'être affichée.

import { bestDropOfCard, packAvailable, packCardIds, stockCards } from '../catalog.js';
import { PACKS, packBySlug, rarityByValue } from '../data/packs.js';
import { seeded } from '../rng.js';
import { ago, esc, eur, eurShort, oneIn, pctFine, plural } from '../format.js';
import { icon } from '../icons.js';
import { bilan as collectionBilan } from '../collection-lib.js';
import { cashbackAvailable, cashbackPot, getState, suspension, tightestLimit } from '../store.js';
import { cardImage, rarityBadge } from './card.js';

/** Nombre fini, sinon 0 : un état relu peut contenir autre chose que des nombres. */
const fin = (x) => (Number.isFinite(x) ? x : 0);

/** Clé du jour en heure locale (« 2026-11-28 »). */
const dayKey = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** Dernière commande, si elle a la forme attendue et un pack connu. */
function lastOrder() {
  const o = getState().lastOrder;
  if (!o || typeof o !== 'object') return null;
  const pack = packBySlug(o.pack);
  if (!pack || !Number.isFinite(o.at) || !Number.isFinite(o.qty) || o.qty < 1) return null;
  return { pack, qty: Math.floor(o.qty), at: o.at, uids: Array.isArray(o.uids) ? o.uids : [] };
}

/**
 * Pastilles utiles du joueur : au plus quatre, chacune un lien. L'ordre suit l'utilité :
 * ce qui attend une action, le garde-fou de dépense, le bilan, la dernière ouverture, la cagnotte.
 */
function pills() {
  const s = getState();
  const out = [];
  const waiting = Array.isArray(s.pending) ? s.pending.length : 0;
  if (waiting > 0) out.push({ href: '#/ouverture', icon: 'package-open', strong: 'Reprendre l\'ouverture\u00a0:', text: `${plural(waiting, 'carte à révéler', 'cartes à révéler')}` });

  // Garde-fou : la suspension en cours (pause ou exclusion), sinon la limite de dépenses la plus serrée (jour, 7 jours,
  // 30 jours), sinon l'invitation à en fixer une (jamais un encouragement à dépenser).
  const sus = suspension();
  const tight = tightestLimit();
  if (sus) {
    out.push({ href: '#/parametres', icon: 'shield-check', strong: sus.kind === 'pause' ? 'Compte en pause.' : 'Exclusion volontaire.', text: 'Achats et recharges suspendus, voir les réglages.' });
  } else if (tight) {
    const where = { daily: "Aujourd'hui", weekly: 'Sur 7 jours', monthly: 'Sur 30 jours' }[tight.kind];
    out.push({ href: '#/parametres', icon: 'shield-check', strong: `${where}\u00a0:`, text: `${eur(tight.used)} dépensés sur ${eur(tight.limit)} de limite` });
  } else out.push({ href: '#/parametres', icon: 'shield-check', strong: 'Aucune limite de dépenses.', text: 'Tu peux en fixer une.' });

  // Bilan honnête : le même que celui de la collection (cartes à révéler exclues des deux côtés, cartes expédiées non
  // revendables). Ce qui est sorti du solde en packs, ce qui en est revenu (rachats faits plus rachat des cartes gardées
  // au tarif du jour), et la différence.
  const b = collectionBilan();
  if (b.spent > 0) {
    const back = b.sold + b.vault;
    const net = back - b.spent;
    out.push({ href: '#/collection?onglet=bilan', icon: 'receipt', strong: 'Bilan des packs\u00a0:', text: `${eur(b.spent)} dépensés, ${eur(back)} récupérables (rachats faits + rachat des cartes gardées) : ${net >= 0 ? '+' : '−'}${eur(Math.abs(net))}` });
  }

  const last = lastOrder();
  if (last) {
    // Une carte pas encore révélée ne se montre nulle part : sa cote ne figure pas ici.
    const hidden = new Set(Array.isArray(s.pending) ? s.pending : []);
    const best = (s.cards || []).filter((c) => last.uids.includes(c.uid) && !hidden.has(c.uid) && Number.isFinite(c.value)).sort((a, b) => b.value - a.value)[0];
    out.push({ href: '#/collection', icon: 'history', strong: 'Dernière ouverture\u00a0:', text: `${last.qty > 1 ? `${last.qty} × ` : ''}${last.pack.short}${best ? `, meilleure carte ${eur(best.value)}` : ''}, ${ago(last.at)}` });
  }
  if (cashbackAvailable()) out.push({ href: '#/recompenses', icon: 'hand-coins', strong: 'Cagnotte\u00a0:', text: `${eur(cashbackPot())} à encaisser, sans échéance` });
  return out.slice(0, 4);
}

/** Bandeau du joueur connecté. `stage` : l'illustration de droite (la même que celle du visiteur). */
export function memberHero(stage) {
  const s = getState();
  const pseudo = esc(String(s.user?.pseudo ?? '').slice(0, 24));
  const open0 = PACKS.find(packAvailable) || PACKS[0];
  return `
    <section class="hero hero--compact hero--member" aria-labelledby="home-title">
      <div class="hero__copy">
        <h1 id="home-title">Bonjour <em>${pseudo}</em></h1>
        <ul class="member-pills" aria-label="Où tu en es">
          ${pills()
            .map((p) => `<li><a class="member-pill" href="${p.href}">${icon(p.icon, { size: 18 })}<span><strong>${p.strong}</strong> ${p.text}</span></a></li>`)
            .join('')}
        </ul>
        <div class="hero__cta">
          <a class="btn btn--primary btn--lg" href="#/packs">Ouvrir un pack · solde ${eur(fin(s.balance))}${icon('arrow-right', { size: 18 })}</a>
          <a class="btn btn--secondary btn--lg" href="#/packs/${open0.slug}?essai=1">${icon('sparkles', { size: 18 })}Essai gratuit</a>
        </div>
      </div>
      ${stage}
    </section>`;
}

/**
 * Carte du jour : une carte parmi celles qu'un pack peut donner, choisie par la date (la même toute la journée,
 * pour tout le monde, sans lien avec le compte). Elle montre d'où elle sort et sa chance exacte. Pas d'offre.
 */
export function dailyCard() {
  const inPacks = packCardIds(PACKS);
  const pool = stockCards()
    .filter((c) => inPacks.has(c.id))
    .sort((a, b) => a.id.localeCompare(b.id));
  if (!pool.length) return '';
  const card = pool[Math.floor(seeded(`jour:${dayKey()}`)() * pool.length)];
  const best = bestDropOfCard(card.id);
  if (!best) return '';
  return `<aside class="daily-card" aria-labelledby="daily-title">
    <span class="daily-card__img">${cardImage(card)}</span>
    <div class="daily-card__body">
      <p class="eyebrow">${icon('calendar', { size: 15 })}Carte du jour</p>
      <h3 id="daily-title">${esc(card.name)}</h3>
      <p class="muted small">${esc(card.set)} · ${eurShort(card.value)} ${rarityBadge(rarityByValue(card.value))}</p>
      <p>Sort du <a href="#/packs/${best.pack.slug}">${esc(best.pack.name)}</a> (${eurShort(best.pack.price)}) à <strong>${pctFine(best.p)}</strong>, soit ${oneIn(best.p)}.</p>
      <div class="daily-card__actions">
        <a class="btn btn--secondary btn--sm" href="#/packs/${best.pack.slug}">Voir le pack</a>
        <a class="btn btn--ghost btn--sm" href="#/packs/${best.pack.slug}?essai=1">${icon('sparkles', { size: 15 })}Essayer sans payer</a>
      </div>
      <p class="hint">Choisie chaque jour d'après la date, parmi les cartes que les packs peuvent donner. Rien à acheter, aucune offre.</p>
    </div>
  </aside>`;
}
