// Récompenses : cagnotte de cashback, carnet de défis et badges de progression.
//
// Le cashback est une part de la marge théorique du site sur les mises du
// joueur. Rien n'est offert à fonds perdus : la cagnotte ne grossit que si le
// joueur joue, et la roue qui permet de la multiplier a une moyenne de ×1.
// Les taux sont dits tels qu'ils sont : combien rend vraiment un badge pour 100 € dépensés,
// et combien de packs il faut ouvrir pour gagner l'XP du badge suivant.
//
// Le carnet de défis, lui, ne demande jamais de dépenser un montant : explorer, comprendre, garder la main (seuls
// les défis de collection regardent des cartes déjà possédées). Pas d'échéance, pas de série, pas de crédits en
// récompense : certains défis donnent un titre sous le pseudo.

import { RULES } from '../config.js';
import { packAvailable, packEdge } from '../catalog.js';
import { achievementContext, progressOf } from '../achievements.js';
import { ACHIEVEMENTS, KINDS, titlesOf, weeklyIdeas } from '../data/achievements.js';
import { BADGES, cashbackPerEuro, spendForXp, xpPerEuro } from '../data/badges.js';
import { rangeText } from '../data/faq.js';
import { PACKS } from '../data/packs.js';
import { TICKETS } from '../fair.js';
import { esc, eur, num, pct, pctFine } from '../format.js';
import { icon } from '../icons.js';
import { badgeProgress, cashbackAvailable, cashbackPot, claimCashback, getState, isLoggedIn, retention, setTitle, wheelBlock } from '../store.js';
import { note, pageHead } from '../ui/blocks.js';
import { burst, countUp, sfx } from '../ui/effects.js';
import { toast } from '../ui/modal.js';
import { holdNote, watchSuspension } from '../ui/statusbar.js';

/** Dernier encaissement de cette visite, pour l'afficher après coup. */
let lastClaim = null;

const times = (x) => `×${x.toLocaleString('fr-FR')}`;

/** Marges des packs en vente : tous les taux affichés en découlent. */
const edges = () => PACKS.filter(packAvailable).map(packEdge);

const euros = (x, digits = 2) => x.toLocaleString('fr-FR', { minimumFractionDigits: digits, maximumFractionDigits: digits });
/** « 0,80 à 1,00 € » (ou « 1,00 € » si la fourchette est un point). */
const eurSpan = ({ low, high }, digits = 2) => (euros(low, digits) === euros(high, digits) ? `${euros(low, digits)} €` : `${euros(low, digits)} à ${euros(high, digits)} €`);
/** Deux chiffres significatifs : « environ 4 600 € », pas « 4 562,3 € ». */
const approx = (x) => {
  if (x < 20) return Math.round(x);
  const step = 10 ** (Math.floor(Math.log10(x)) - 1);
  return Math.round(x / step) * step;
};
const approxSpan = ({ low, high }) => (approx(low) === approx(high) ? `${num(approx(low))} €` : `${num(approx(low))} à ${num(approx(high))} €`);

function cashbackPanel() {
  const logged = isLoggedIn();
  const { current } = badgeProgress();
  const pot = logged ? cashbackPot() : 0;
  const ready = logged && cashbackAvailable();
  const missing = RULES.cashback.minimum - pot;
  const es = edges();
  const per100 = es.length ? cashbackPerEuro(current, es) : null;

  // Pause ou exclusion : la roue est suspendue (l'encaissement tel quel ne l'est pas). Le bouton est désactivé et dit pourquoi.
  const wheelHeld = ready ? wheelBlock() : null;
  const actions = !logged
    ? `<a class="btn btn--primary btn--lg" href="#/connexion?redirect=%2Frecompenses">${icon('log-in', { size: 18 })}Me connecter</a>`
    : `<div class="daily__actions">
         <button class="btn btn--primary btn--lg" type="button" data-claim="cash" ${ready ? '' : 'disabled'}>${icon('hand-coins', { size: 20 })}Encaisser ${eur(pot)}</button>
         <button class="btn btn--secondary btn--lg" type="button" data-claim="wheel" ${ready && !wheelHeld ? '' : 'disabled'}${wheelHeld ? ' aria-describedby="wheel-hold"' : ''}>${icon('dices', { size: 20 })}Tenter la roue</button>
       </div>
       ${wheelHeld ? holdNote(wheelHeld, 'wheel-hold') : ''}
       ${ready ? '' : `<p class="small muted">Encore ${eur(missing)} avant de pouvoir encaisser (minimum ${eur(RULES.cashback.minimum)}). La cagnotte grossit à chaque pack acheté et à chaque évolution tentée, sauf sur la part payée avec un bonus.</p>`}`;

  return `<section class="panel daily">
    <canvas class="daily__fx" aria-hidden="true"></canvas>
    <div class="daily__main">
      <p class="eyebrow">${icon('hand-coins', { size: 15 })}Cashback</p>
      <h2>Ta cagnotte</h2>
      ${
        lastClaim
          ? `<p class="daily__amount"><span data-amount>${eur(0)}</span></p>
             <p class="muted">Crédités sur ton solde${lastClaim.ticket != null ? ` : la roue a donné ${times(lastClaim.factor)} sur ${eur(lastClaim.base)}. Ticket n° ${num(lastClaim.ticket)} · <a href="#${esc(lastClaim.receipt || '/equite')}">vérifier</a>` : '.'}</p>`
          : `<p class="daily__amount">${eur(pot)}</p>`
      }
      <p class="muted">${logged ? `Ton ${esc(current.name)} te reverse` : 'Chaque joueur récupère de'} <strong>${logged ? pct(current.cashback * 100) : `${pct(BADGES[0].cashback * 100)} à ${pct(BADGES[BADGES.length - 1].cashback * 100)}`}</strong> de la marge du site sur ${logged ? 'tes' : 'ses'} mises. Tu peux encaisser le montant tel quel, ou le jouer à la roue.</p>
      ${per100 ? `<p class="rate-line" data-rate="cashback">${icon('percent', { size: 16 })}<span>Concrètement : <strong>environ ${eurSpan({ low: per100.low * 100, high: per100.high * 100 })} pour 100 € dépensés en packs</strong>${logged ? '' : ' au premier badge'}, parce que la marge d'un pack va de ${rangeText({ low: Math.min(...es), high: Math.max(...es) })}. Rien sur la part payée avec un bonus.</span></p>` : ''}
      ${actions}
    </div>
    <div class="daily__side">
      <table class="table daily__table">
        <thead><tr><th>Roue</th><th class="num">Probabilité</th></tr></thead>
        <tbody>
          ${RULES.cashback.wheel.map(([mult, tickets]) => `<tr><td>${times(mult)}</td><td class="num">${pctFine(tickets / TICKETS)}</td></tr>`).join('')}
        </tbody>
      </table>
      <p class="small muted">En moyenne ×1 : sur la durée, la roue ne change pas ce que tu touches, seulement la façon de le toucher.</p>
    </div>
  </section>`;
}

/** Exemple d'XP, calculé sur les packs réels en vente : le moins cher et le plus cher. */
function xpExample() {
  const open = PACKS.filter(packAvailable);
  if (!open.length) return `Chaque euro de marge rapporte ${RULES.xpPerEuroOfMargin} XP.`;
  const xp = (pack) => Math.round((pack.price / 100) * packEdge(pack) * RULES.xpPerEuroOfMargin);
  const cheap = open.reduce((a, b) => (a.price <= b.price ? a : b));
  const dear = open.reduce((a, b) => (a.price >= b.price ? a : b));
  const rate = xpPerEuro(edges());
  return `1 € dépensé en packs rapporte ${rate.low === rate.high ? euros(rate.low, 1) : `${euros(rate.low, 1)} à ${euros(rate.high, 1)}`} XP, selon la marge du pack : un ${esc(cheap.name)} (${eur(cheap.price)}) en rapporte environ ${num(xp(cheap))}, un ${esc(dear.name)} (${eur(dear.price)}) environ ${num(xp(dear))}.`;
}

function badgesPanel() {
  const logged = isLoggedIn();
  const xp = logged ? Math.floor(getState().xp) : 0;
  const { current, next, ratio } = badgeProgress();
  const es = edges();
  const cost = (b) => (es.length && b.xp ? `, environ ${approxSpan(spendForXp(b.xp, es))} de packs au total` : '');
  return `<section class="panel panel--pad">
    <div class="section__head"><h2>${icon('award', { size: 22 })}<span>Badges</span></h2>${logged ? `<span class="badge badge--info">${num(xp)} XP</span>` : ''}</div>
    <p class="muted">L'XP suit la marge du site sur tes mises : ${xpExample()} Elle s'obtient en misant : un pack payé, ou une carte engagée en Évolution (l'XP suit alors la marge de l'Évolution). Chaque badge augmente ta part de cashback. Les défis du carnet, eux, ne rapportent pas d'XP.</p>
    ${
      logged && next
        ? `<div class="xpbar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(ratio * 100)}" aria-label="Avancement vers ${esc(next.name)}">
             <span class="xpbar__fill" style="width:${Math.round(ratio * 100)}%"></span>
           </div>
           <p class="small muted">Encore <strong>${num(Math.ceil(next.xp - getState().xp))} XP</strong> avant le ${esc(next.name)}${es.length ? `, soit environ ${approxSpan(spendForXp(next.xp - getState().xp, es))} de packs` : ''}.</p>`
        : ''
    }
    <ol class="badges">
      ${BADGES.map((b) => {
        const reached = logged && xp >= b.xp;
        const isCurrent = logged && b.id === current.id;
        const per = es.length ? cashbackPerEuro(b, es) : null;
        return `<li class="badge-row ${reached ? 'is-reached' : ''} ${isCurrent ? 'is-current' : ''}">
          <span class="badge-row__ico" data-theme="${b.theme}">${icon(b.icon, { size: 22 })}</span>
          <span class="badge-row__name"><strong>${esc(b.name)}</strong><small>${b.xp ? `à partir de ${num(b.xp)} XP${cost(b)}` : 'dès le premier pack'}</small></span>
          <span class="badge-row__perk">Cashback : ${pct(b.cashback * 100)} de la marge${per ? `<small>≈ ${eurSpan({ low: per.low * 100, high: per.high * 100 })} pour 100 € dépensés</small>` : ''}</span>
          ${isCurrent ? '<span class="badge badge--me">Ton badge</span>' : reached ? icon('check', { size: 18, label: 'Atteint' }) : icon('lock', { size: 16, label: 'Pas encore atteint' })}
        </li>`;
      }).join('')}
    </ol>
  </section>`;
}

/* ------------------------------------------------------------ carnet de défis */

function quest(a, ctx, logged) {
  const p = logged ? progressOf(a, ctx) : { have: 0, goal: a.check(ctx).goal ?? 1, done: false };
  const bar =
    p.goal > 1 && !p.done
      ? `<div class="xpbar xpbar--thin" role="progressbar" aria-valuemin="0" aria-valuemax="${p.goal}" aria-valuenow="${p.have}" aria-label="Avancement : ${esc(a.name)}"><span class="xpbar__fill" style="width:${Math.round((p.have / p.goal) * 100)}%"></span></div>`
      : '';
  return `<li class="quest ${p.done ? 'is-done' : ''}" data-quest="${esc(a.id)}">
    <span class="quest__ico">${icon(a.icon, { size: 20 })}</span>
    <div class="quest__body">
      <strong>${esc(a.name)}</strong>
      <p class="muted small">${esc(a.text)}</p>
      ${bar}
      <p class="quest__tags">${a.needsCards ? `<span class="tag">Demande des cartes que tu possèdes déjà</span>` : `<span class="tag tag--free">Sans rien acheter</span>`}${a.title ? `<span class="tag">Titre : ${esc(a.title)}</span>` : ''}</p>
    </div>
    <span class="quest__state">${p.done ? `${icon('circle-check', { size: 18 })}<span>Fait</span>` : p.goal > 1 ? `<span>${num(p.have)} / ${num(p.goal)}</span>` : '<span class="muted">À faire</span>'}</span>
  </li>`;
}

function carnetPanel() {
  const logged = isLoggedIn();
  const ctx = achievementContext();
  const r = retention();
  const done = ACHIEVEMENTS.filter((a) => (logged ? progressOf(a, ctx).done : false)).length;
  const titles = titlesOf(r.achievements);
  const ideas = weeklyIdeas();
  const withCards = ACHIEVEMENTS.filter((a) => a.needsCards).length;
  const free = ACHIEVEMENTS.length - withCards;
  const withTitle = ACHIEVEMENTS.filter((a) => a.title).length;
  return `<section class="panel panel--pad" data-carnet>
    <div class="section__head"><h2>${icon('list-checks', { size: 22 })}<span>Carnet de défis</span></h2><span class="badge badge--info">${logged ? `${done} sur ${ACHIEVEMENTS.length}` : `${ACHIEVEMENTS.length} défis`}</span></div>
    <p class="muted">Des défis pour explorer le site, comprendre ses règles et garder la main. <strong>${num(free)} sur ${num(ACHIEVEMENTS.length)} se font sans rien acheter.</strong> Les ${num(withCards)} défis « Collection » regardent les cartes que tu possèdes déjà, qui ne viennent que des packs ouverts : aucun ne demande de dépenser un montant précis. Aucun n'a d'échéance, aucune série n'est à ne pas casser : un défi non fait n'est jamais raté, il reste là. Pas de crédits ni d'XP à gagner : ${num(withTitle)} défis donnent un titre sous ton pseudo.</p>
    ${!logged ? `<p class="join__status">${icon('info', { size: 18 })}<span><a href="#/connexion?redirect=%2Frecompenses">Connecte-toi</a> pour suivre ta progression.</span></p>` : ''}
    <div class="ideas" data-ideas>
      <h3>${icon('target', { size: 18 })}Idées de la semaine</h3>
      <p class="small muted">Trois suggestions, qui changent chaque semaine. Rien n'expire.</p>
      <ul class="ideas__list">${ideas.map((a) => `<li class="${logged && progressOf(a, ctx).done ? 'is-done' : ''}">${icon(a.icon, { size: 16 })}<span>${esc(a.name)}</span>${logged && progressOf(a, ctx).done ? icon('circle-check', { size: 16, label: 'Fait' }) : ''}</li>`).join('')}</ul>
    </div>
    ${
      logged && titles.length
        ? `<div class="setting setting--stack" data-titles>
            <span><strong>Ton titre</strong><small>Affiché sous ton pseudo sur ton profil. Un titre se garde une fois obtenu.</small></span>
            <div class="chips" role="radiogroup" aria-label="Titre affiché">
              <label class="chip-radio"><input type="radio" name="title" value="" ${r.title == null ? 'checked' : ''}><span>Aucun</span></label>
              ${titles.map((t) => `<label class="chip-radio"><input type="radio" name="title" value="${esc(t.id)}" ${r.title === t.id ? 'checked' : ''}><span>${esc(t.title)}</span></label>`).join('')}
            </div>
          </div>`
        : ''
    }
    ${Object.entries(KINDS)
      .map(
        ([kind, meta]) => `<div class="quests">
          <h3>${icon(meta.icon, { size: 18 })}${meta.label}</h3>
          <ul>${ACHIEVEMENTS.filter((a) => a.kind === kind).map((a) => quest(a, ctx, logged)).join('')}</ul>
        </div>`,
      )
      .join('')}
  </section>`;
}

export default {
  nav: 'recompenses',
  title: 'Récompenses',
  render() {
    return `
    ${pageHead({ icon: 'hand-coins', title: 'Récompenses' })}
    ${cashbackPanel()}
    ${carnetPanel()}
    ${badgesPanel()}
    ${note('Le cashback rend une partie de ce que le jeu coûte en moyenne : il ne rend jamais le jeu gagnant.', 'info')}`;
  },
  mount(root, { rerender }) {
    if (lastClaim && !lastClaim.shown) {
      lastClaim.shown = true;
      countUp(root.querySelector('[data-amount]'), lastClaim.amount, eur, 900);
      burst(root.querySelector('.daily__fx'), { color: getComputedStyle(document.documentElement).getPropertyValue('--primary').trim(), count: lastClaim.factor >= 2 ? 160 : 60, power: 1.1 });
      sfx.coins();
    } else if (lastClaim) {
      const el = root.querySelector('[data-amount]');
      if (el) el.textContent = eur(lastClaim.amount);
    }
    const onClick = (e) => {
      const btn = e.target.closest('[data-claim]');
      if (!btn) return;
      const res = claimCashback(btn.dataset.claim);
      if (!res.ok) {
        toast(res.message, 'error');
        return;
      }
      lastClaim = { ...res, shown: false };
      // L'animation du montant n'est pas lue par un lecteur d'écran : le message, si.
      toast(res.ticket != null ? `La roue a donné ${times(res.factor)} : ${eur(res.amount)} crédités sur ton solde.` : `${eur(res.amount)} de cashback crédités sur ton solde.`, 'success');
      rerender();
      // La cagnotte est vide : le bouton est redessiné désactivé et ne peut plus recevoir le focus (il retomberait sur <body>).
      // Il passe au titre du bloc, qui précède le nouveau montant.
      const active = document.activeElement;
      const title = root.querySelector('.daily__main h2');
      if (title && (!active || active === document.body || active.disabled)) {
        title.tabIndex = -1;
        title.focus({ preventScroll: true });
      }
    };
    const onChange = (e) => {
      if (e.target.name !== 'title') return;
      const res = setTitle(e.target.value || null);
      if (!res.ok) {
        toast(res.message, 'error');
        return;
      }
      toast(e.target.value ? 'Titre mis à jour sur ton profil.' : 'Titre retiré de ton profil.', 'success');
    };
    root.addEventListener('click', onClick);
    root.addEventListener('change', onChange);
    // Pause ou exclusion qui commence ou se termine pendant que la page est ouverte : la roue et sa raison se redessinent.
    const unwatch = watchSuspension(rerender);
    return () => {
      unwatch();
      root.removeEventListener('click', onClick);
      root.removeEventListener('change', onChange);
      // En quittant la page, le dernier encaissement n'est plus affiché.
      if (!location.hash.startsWith('#/recompenses')) lastClaim = null;
    };
  },
};
