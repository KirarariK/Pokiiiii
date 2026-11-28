// Accueil du joueur connecté : reprendre où il en est (ouverture en attente, limite du jour, bilan, dernière
// ouverture) et la carte du jour. Aucune pression : pas de compte à rebours, pas d'offre limitée, pas de série
// à ne pas casser ; le bilan dit les pertes comme les gains.
//
// L'état enregistré peut avoir été modifié à la main : chaque valeur lue est contrôlée avant d'être affichée.

import { bestDropOfCard, packAvailable, packCardIds, stockCards } from '../catalog.js';
import { PACKS, packBySlug } from '../data/packs.js';
import { seeded } from '../rng.js';
import { ago, esc, eur, eurShort, oneIn, pctFine, plural } from '../format.js';
import { icon } from '../icons.js';
import { cashbackAvailable, cashbackPot, dailyLimit, getState, spentToday, stats } from '../store.js';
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

  // Garde-fou : la dépense du jour face à la limite, ou l'invitation à en fixer une (jamais un encouragement à dépenser).
  const { daily } = dailyLimit();
  if (Number.isFinite(daily)) out.push({ href: '#/parametres', icon: 'shield-check', strong: 'Aujourd\'hui\u00a0:', text: `${eur(spentToday())} dépensés sur ${eur(daily)} de limite` });
  else out.push({ href: '#/parametres', icon: 'shield-check', strong: 'Aucune limite de dépenses.', text: 'Tu peux en fixer une.' });

  // Bilan honnête : ce qui est sorti du solde en packs, ce qui en est revenu (rachats faits, plus le rachat des cartes
  // gardées au tarif du jour) et la différence. Les cartes gardées comptent : sinon une ouverture récente paraîtrait perdue.
  const bought = fin(s.totals?.bought);
  if (bought > 0) {
    const back = fin(s.totals?.sold) + fin(stats().vaultBuyback);
    const net = back - bought;
    out.push({ href: '#/solde', icon: 'receipt', strong: 'Bilan des packs\u00a0:', text: `${eur(bought)} dépensés, ${eur(back)} récupérables (rachats faits + rachat des cartes gardées) : ${net >= 0 ? '+' : '−'}${eur(Math.abs(net))}` });
  }

  const last = lastOrder();
  if (last) {
    const best = (s.cards || []).filter((c) => last.uids.includes(c.uid) && Number.isFinite(c.value)).sort((a, b) => b.value - a.value)[0];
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
      <p class="muted small">${esc(card.set)} · ${eurShort(card.value)} ${rarityBadge(best.rarity)}</p>
      <p>Sort du <a href="#/packs/${best.pack.slug}">${esc(best.pack.name)}</a> (${eurShort(best.pack.price)}) à <strong>${pctFine(best.p)}</strong>, soit ${oneIn(best.p)}.</p>
      <div class="daily-card__actions">
        <a class="btn btn--secondary btn--sm" href="#/packs/${best.pack.slug}">Voir le pack</a>
        <a class="btn btn--ghost btn--sm" href="#/packs/${best.pack.slug}?essai=1">${icon('sparkles', { size: 15 })}Essayer sans payer</a>
      </div>
      <p class="hint">Choisie chaque jour d'après la date, parmi les cartes que les packs peuvent donner. Rien à acheter, aucune offre.</p>
    </div>
  </aside>`;
}
