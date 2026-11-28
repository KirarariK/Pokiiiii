// Liste des giveaways : en cours (participation gratuite possible) et historique (avec ta participation).

import { giveawayPhase, isActive, listGiveaways } from '../data/giveaways.js';
import { dateFr, esc, eurShort, num } from '../format.js';
import { icon } from '../icons.js';
import { giveawayContext } from '../giveaway-state.js';
import { isLoggedIn } from '../store.js';
import { emptyState, pageHead } from '../ui/blocks.js';
import { cardImage } from '../ui/card.js';
import { dayTime, inWords, oneIn } from '../ui/retention.js';

const ui = { tab: 'actifs', sort: 'value' };

/** Ligne « ta participation » d'une carte de la liste. */
function mine(g, ctx) {
  if (!isLoggedIn()) return active(g) ? 'Participation gratuite : un ticket par compte, sans achat.' : '';
  if (ctx.tooLate) return 'Ton compte a été créé après la clôture.';
  if (!ctx.entry.tickets) return active(g) ? 'Tu peux prendre ton ticket gratuit.' : "Tu n'avais pas de ticket.";
  const chance = ctx.odds ? ` · ${oneIn(ctx.odds.first)} pour le 1er lot` : '';
  const won = ctx.myRank ? ` · <strong class="pos">lot n° ${ctx.myRank} gagné (fictif)</strong>` : '';
  return `Tes tickets : <strong>${num(ctx.entry.tickets)}</strong>${chance}${won}`;
}

const active = (g) => isActive(g);

function giveawayCard(g) {
  const ctx = giveawayContext(g, Date.now(), { proof: false });
  const open = ctx.phase === 'active';
  const { pool } = ctx;
  const phaseBadge = open ? '' : `<span class="badge badge--info">${ctx.phase === 'drawn' ? 'Tiré' : 'Clos · tirage à venir'}</span>`;
  const when = open
    ? `Clôture ${inWords(g.end)} · tirage le ${dayTime(g.drawAt)}`
    : ctx.phase === 'closed'
      ? `Clos le ${dateFr(g.end)} · tirage le ${dayTime(g.drawAt)} (${inWords(g.drawAt)})`
      : `Clos le ${dateFr(g.end)} · tiré le ${dayTime(g.drawAt)}`;
  const line = mine(g, ctx);
  return `<article class="panel gw-card">
    <div class="gw-card__top">
      <div>
        <h2>${esc(g.title)} <span class="gw-card__month">${esc(g.month)}</span></h2>
        <p class="gw-card__value">${open && pool.funded ? `${eurShort(pool.pool)} de lots débloqués sur ${eurShort(g.total)} · ${pool.unlocked} gagnants sur ${g.lots.length} <span class="simulated" title="Les ventes de packs qui débloquent les lots sont générées pour la démonstration">${icon('info', { size: 13 })}Ventes simulées</span>` : `${eurShort(g.total)} de lots · ${ctx.lots.length} gagnant${ctx.lots.length > 1 ? 's' : ''} <span class="simulated" title="Participants et ventes générés pour la démonstration">${icon('info', { size: 13 })}Participants simulés</span>`}</p>
      </div>
      ${phaseBadge}
    </div>
    <div class="gw-card__lots">
      ${g.lots
        .slice(0, 9)
        .map((c) => `<span class="gw-lot">${cardImage(c)}<span class="gw-lot__name">${esc(c.name)}</span></span>`)
        .join('')}
    </div>
    <div class="gw-card__foot">
      <div>
        <span class="muted small">${when}</span>
        ${line ? `<span class="gw-card__mine">${line}</span>` : ''}
      </div>
      <a class="btn ${open ? 'btn--primary' : 'btn--secondary'} btn--lg" href="#/giveaways/${esc(g.id)}">${open ? 'Voir le giveaway' : ctx.phase === 'drawn' ? 'Voir les résultats' : 'Voir la liste figée'}${icon('arrow-right', { size: 18 })}</a>
    </div>
  </article>`;
}

export default {
  nav: 'giveaways',
  title: 'Giveaways',
  render() {
    const now = Date.now();
    const all = listGiveaways(now);
    const showActive = ui.tab === 'actifs';
    const list = all
      .filter((g) => isActive(g, now) === showActive)
      .sort((a, b) => (showActive ? (ui.sort === 'value' ? b.total - a.total : a.end - b.end) : b.end - a.end));
    return `
    ${pageHead({ icon: 'gift', title: 'Giveaways', lead: 'Un ticket gratuit par compte, sans rien acheter. Le tirage est vérifiable : tu peux le recalculer toi-même.' })}
    <div class="toolbar">
      <div class="tabs" role="tablist" aria-label="Giveaways">
        <button class="tab ${showActive ? 'is-active' : ''}" type="button" role="tab" aria-selected="${showActive}" data-tab="actifs">En cours</button>
        <button class="tab ${!showActive ? 'is-active' : ''}" type="button" role="tab" aria-selected="${!showActive}" data-tab="historique">Historique</button>
      </div>
      ${
        showActive
          ? `<label class="toolbar__filters"><span class="muted small">Trier par</span>
        <select class="input input--sm" data-sort>
          <option value="value" ${ui.sort === 'value' ? 'selected' : ''}>Valeur la plus élevée</option>
          <option value="end" ${ui.sort === 'end' ? 'selected' : ''}>Date de clôture</option>
        </select>
      </label>`
          : ''
      }
    </div>
    <div class="stack">
      ${list.length ? list.map(giveawayCard).join('') : emptyState({ iconName: 'gift', title: showActive ? 'Aucun giveaway en cours' : 'Aucun giveaway terminé', text: 'Reviens bientôt.' })}
    </div>`;
  },
  mount(root, { rerender }) {
    const onClick = (e) => {
      const tab = e.target.closest('[data-tab]');
      if (!tab) return;
      ui.tab = tab.dataset.tab;
      rerender();
    };
    const onChange = (e) => {
      if (!e.target.matches('[data-sort]')) return;
      ui.sort = e.target.value;
      rerender();
    };
    root.addEventListener('click', onClick);
    root.addEventListener('change', onChange);
    return () => {
      root.removeEventListener('click', onClick);
      root.removeEventListener('change', onChange);
    };
  },
};
