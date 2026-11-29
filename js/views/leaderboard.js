// Classement des collectionneurs : collection (par défaut), dépense et dotation.
//
// Le classement par défaut ne suit pas l'argent : il compte les espèces ou les cartes rares que l'on
// possède, chaque carte pour une (la rareté se lit sur la cote, comme dans la collection). Le joueur n'y apparaît que s'il l'a choisi. Les classements de dépense et la
// dotation, qui récompensent le volume de jeu, ne sont montrés qu'aux joueurs qui ont fait ce choix.
// La dotation n'est pas un montant fixe : c'est une part de la marge du mois (RULES.leaderboardShare),
// qui ne peut pas coûter plus que ce que les joueurs classés ont rapporté.

import { RULES } from '../config.js';
import { blendedEdge } from '../economics.js';
import { esc, eur, eurShort, initials, num, pct } from '../format.js';
import { icon } from '../icons.js';
import { METRICS, collectionRows, isRankPublic, spendRows } from '../ranking.js';
import { achievementById } from '../data/achievements.js';
import { LIMIT_LABELS, isLoggedIn, noteSeen, retention, setRankPublic, spentToday, tightestLimit } from '../store.js';
import { note, pageHead, sectionHead } from '../ui/blocks.js';
import { toast } from '../ui/modal.js';
import { inWords } from '../ui/retention.js';

const ui = { tab: 'collection', metric: 'species' };

function nextMonthStart(now = new Date()) {
  return new Date(now.getFullYear(), now.getMonth() + 1, 1).getTime();
}

/**
 * Dotation du mois, en centimes. Un point vaut un euro dépensé en packs : la
 * marge derrière les points se déduit de la marge moyenne des packs.
 */
function prizePool() {
  const points = spendRows('monthly').reduce((s, r) => s + r.points, 0);
  const margin = (points / RULES.pointsPerEuro) * blendedEdge();
  return Math.round(margin * RULES.leaderboardShare * 100);
}

const RANK_ICON = { 1: 'trophy', 2: 'medal', 3: 'award' };

/** Une ligne : rang, avatar, pseudo (et titre du joueur), score et sa légende. */
function row(r, score, unit, sub = '') {
  const title = r.me && retention().title ? achievementById(retention().title)?.title : '';
  return `<li class="lb-row ${r.rank <= 3 ? `lb-row--top lb-row--${r.rank}` : ''} ${r.me ? 'is-me' : ''}">
    <span class="lb-row__rank">${RANK_ICON[r.rank] ? icon(RANK_ICON[r.rank], { size: 20, label: `${r.rank}e place` }) : `#${r.rank}`}</span>
    <span class="avatar avatar--sm" aria-hidden="true">${esc(initials(r.pseudo))}</span>
    <span class="lb-row__name">${esc(r.pseudo)}${r.me ? '<span class="badge badge--me">Toi</span>' : ''}${title ? `<small class="lb-row__title">${esc(title)}</small>` : ''}</span>
    <span class="lb-row__pts"><strong>${num(score)}</strong><small>${unit}${sub ? ` · ${sub}` : ''}</small></span>
  </li>`;
}

function list(rows, render) {
  const top = rows.slice(0, 20);
  const me = rows.find((r) => r.me);
  return `<ol class="lb">${top.map(render).join('')}</ol>
    ${me && me.rank > 20 ? `<p class="lb__sep" aria-hidden="true">···</p><ol class="lb">${render(me)}</ol>` : ''}`;
}

/** Choix de visibilité : désactivé par défaut, réversible à tout moment. */
function visibilityPanel() {
  const logged = isLoggedIn();
  const on = isRankPublic();
  return `<section class="panel panel--pad" data-visibility>
    ${sectionHead('Apparaître dans les classements', { iconName: 'eye' })}
    <p class="muted">Par défaut, tu n'apparais dans aucun classement : tu peux les regarder sans y figurer. Aucun autre joueur réel ne te verrait de toute façon, ils sont simulés.</p>
    ${
      logged
        ? `<label class="setting">
            <span><strong>Apparaître avec mon pseudo</strong><small>${on ? 'Tu figures dans le classement Collection dès que tu as un score, et tu vois ceux de dépense.' : 'Tu es hors classement. Les classements de dépense et la dotation ne te sont pas montrés.'}</small></span>
            <span class="switch"><input type="checkbox" data-rank-public="1" ${on ? 'checked' : ''}><span class="switch__track"></span></span>
          </label>`
        : `<p class="muted small"><a href="#/connexion?redirect=%2Fclassement">Connecte-toi</a> pour choisir d'apparaître.</p>`
    }
  </section>`;
}

function collectionBoard() {
  const m = METRICS[ui.metric];
  const rows = collectionRows(ui.metric);
  const me = rows.find((r) => r.me);
  return `<section class="panel panel--pad">
    ${sectionHead('Classement Collection', { iconName: 'library', note: 'Joueurs fictifs' })}
    <div class="chips" role="radiogroup" aria-label="Mesure du classement">
      ${Object.entries(METRICS)
        .map(([key, meta]) => `<label class="chip-radio"><input type="radio" name="metric" data-metric="${key}" value="${key}" ${ui.metric === key ? 'checked' : ''}><span>${meta.label}</span></label>`)
        .join('')}
    </div>
    <p class="muted small">${m.note} Il ne dépend pas de l'argent dépensé.</p>
    ${list(rows, (r) => row(r, r[ui.metric], m.unit, ui.metric === 'species' && r.albums ? `${r.albums} album${r.albums > 1 ? 's' : ''} complet${r.albums > 1 ? 's' : ''}` : ''))}
    ${
      !isLoggedIn()
        ? `<p class="center muted small"><a href="#/connexion?redirect=%2Fclassement">Connecte-toi</a> pour voir ta collection.</p>`
        : !isRankPublic()
          ? `<p class="center muted small">Tu n'apparais pas dans ce classement. Active l'option ci-dessus pour y figurer.</p>`
          : !me
            ? `<p class="center muted small">Tu seras classé dès ta première ${ui.metric === 'rares' ? 'carte rare' : 'carte'} : sans score, on ne te classe pas.</p>`
            : `<p class="center muted small">Tu es <strong>#${me.rank}</strong> sur ${rows.length}, parmi des joueurs fictifs.</p>`
    }
  </section>`;
}

export function spendBoard(period) {
  const rows = spendRows(period);
  const title = period === 'monthly' ? 'Dépense du mois' : 'Dépense totale';
  const sub = period === 'monthly' ? 'Points du mois en cours : remise à zéro le 1er de chaque mois.' : "Points cumulés depuis l'ouverture du compte.";
  // La limite de dépenses la plus serrée (jour, 7 ou 30 jours) : « aucune limite » seulement s'il n'y en a aucune.
  const tight = tightestLimit();
  const limitText = !tight
    ? " et tu n'as fixé aucune limite"
    : tight.kind === 'daily'
      ? ` sur ta limite de ${eur(tight.limit)}`
      : ` ; ${LIMIT_LABELS[tight.kind]}, tu en es à ${eur(tight.used)} sur ta limite de ${eur(tight.limit)}`;
  return `<section class="panel panel--pad">
    ${sectionHead(title, { iconName: 'trending-up', note: 'Joueurs fictifs' })}
    <p class="muted small">${sub} 1 € de packs = 1 point : ce classement mesure ce qu'on dépense, pas ce qu'on possède.</p>
    ${note(`Viser ce classement coûte presque toujours plus que ce qu'il rapporte. Aujourd'hui, tu as dépensé ${eur(spentToday())}${limitText} : <a href="#/parametres">limites et pause</a>.`, 'warn')}
    ${list(rows, (r) => row(r, r.points, 'points'))}
  </section>`;
}

function rewards() {
  const pool = prizePool();
  const [first, second, third, rest] = RULES.leaderboardSplit;
  const tiers = [
    { rank: '1er', icon: 'trophy', tone: 'gold', amount: pool * first },
    { rank: '2e', icon: 'medal', tone: 'silver', amount: pool * second },
    { rank: '3e', icon: 'award', tone: 'bronze', amount: pool * third },
    { rank: '4e – 10e', icon: 'star', tone: '', amount: (pool * rest) / 7, each: true },
  ];
  return `<section class="panel panel--pad">
    ${sectionHead('Dotation du mois', { iconName: 'gift', note: 'Estimation sur joueurs fictifs' })}
    <p class="muted">Environ <strong>${eurShort(Math.round(pool / 100) * 100)}</strong> à ce jour, estimés d'après les points de joueurs fictifs et versés en crédits fictifs aux dix premiers du classement de dépense. Viser le classement coûte presque toujours plus que ce qu'il rapporte : la dotation est une part de la marge du site sur les joueurs classés (${pct(RULES.leaderboardShare * 100)}), jamais un cadeau.</p>
    <div class="grid-4">
      ${tiers
        .map(
          (r) => `<article class="reward ${r.tone ? `reward--${r.tone}` : ''}">
            <span class="reward__ico">${icon(r.icon, { size: 30 })}</span>
            <span class="reward__rank">${r.rank}</span>
            <h3>${eur(Math.round(r.amount))}</h3>
            <p class="muted small">${r.each ? 'chacun, en crédits' : 'en crédits'}</p>
          </article>`,
        )
        .join('')}
    </div>
  </section>`;
}

export default {
  nav: 'classement',
  title: 'Classement',
  render() {
    const spendTabs = isRankPublic();
    if (!spendTabs && ui.tab !== 'collection') ui.tab = 'collection';
    const tabs = [['collection', 'Collection']];
    if (spendTabs) tabs.push(['monthly', 'Dépense du mois'], ['total', 'Dépense totale'], ['rewards', 'Dotation']);
    return `
    ${pageHead({ icon: 'trophy', title: 'Classement des collectionneurs', lead: "Ce que tu possèdes, pas ce que tu as dépensé : le classement par défaut compte des cartes, pas des euros (seule la rareté se lit sur la cote)." })}

    ${visibilityPanel()}

    ${
      ui.tab === 'collection'
        ? ''
        : `<p class="rule-line">
      <span>${icon('package', { size: 16 })}<strong>1 € de packs = 1 point</strong></span>
      <span>${icon('clock', { size: 16 })}Remise à zéro ${inWords(nextMonthStart())}</span>
      <span>${icon('gift', { size: 16 })}Dotation : ${pct(RULES.leaderboardShare * 100)} de la marge du mois</span>
    </p>`
    }

    <div class="tabs ${tabs.length > 1 ? 'tabs--full' : ''}" role="tablist" aria-label="Classements">
      ${tabs.map(([key, label]) => `<button class="tab ${ui.tab === key ? 'is-active' : ''}" type="button" role="tab" aria-selected="${ui.tab === key}" data-tab="${key}">${label}</button>`).join('')}
    </div>
    ${!spendTabs ? `<p class="muted small">Les classements de dépense et la dotation ne sont montrés qu'aux joueurs qui choisissent d'apparaître dans les classements.</p>` : ''}

    ${ui.tab === 'rewards' ? rewards() : ui.tab === 'collection' ? collectionBoard() : spendBoard(ui.tab)}`;
  },
  mount(root, { rerender }) {
    const onClick = (e) => {
      const tab = e.target.closest('[data-tab]');
      if (!tab) return;
      ui.tab = tab.dataset.tab;
      rerender();
    };
    const onChange = (e) => {
      if (e.target.matches('[data-rank-public]')) {
        const on = e.target.checked;
        setRankPublic(on);
        noteSeen('rank-choice');
        if (!on) ui.tab = 'collection';
        toast(on ? 'Tu apparais dans les classements.' : 'Tu n’apparais plus dans les classements.', 'success');
        rerender();
        return;
      }
      if (e.target.name === 'metric' && METRICS[e.target.value]) {
        ui.metric = e.target.value;
        rerender();
      }
    };
    root.addEventListener('click', onClick);
    root.addEventListener('change', onChange);
    return () => {
      root.removeEventListener('click', onClick);
      root.removeEventListener('change', onChange);
    };
  },
};
