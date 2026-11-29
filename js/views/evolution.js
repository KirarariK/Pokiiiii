// Évolution : miser une carte du coffre pour tenter d'en obtenir une plus cotée.
//
// Chance de réussite = (cote misée / cote visée) × (1 − marge). La jauge montre
// exactement ce qui se joue : l'aiguille s'arrête à la position du ticket tiré,
// et la zone colorée couvre les tickets gagnants.
//
// On peut viser n'importe quelle carte du coffre (recherche, ou lien depuis la fiche d'une carte :
// #/evolution?cible=<carte>), et le journal des tentatives compare le retour réel au retour théorique.
// Aucune règle ne change : ni mise multiple, ni plafond de chance relevé.

import { RULES } from '../config.js';
import { cardById, cardRef, stockCard, stockCards } from '../catalog.js';
import { fold } from '../catalogue.js';
import { evolutionJournal, rarityOf } from '../collection-lib.js';
import { TICKETS } from '../fair.js';
import { dateTimeFr, esc, eur, num, pct, pctFine, plural } from '../format.js';
import { icon } from '../icons.js';
import { drawableQty } from '../stock.js';
import { ROLL_LIMIT, evolutionChance, evolutionEdge, evolutionTotals, evolve, evolveBlock, getState, heldValue, isPending, ownedByUid, revealedVault } from '../store.js';
import { emptyState, pageHead } from '../ui/blocks.js';
import { cardImage, cardTile } from '../ui/card.js';
import { burst, motionOk, sfx } from '../ui/effects.js';
import { confirmDialog, openModal, toast } from '../ui/modal.js';
import { receiptHref } from '../ui/roll-view.js';
import { holdNote, watchSuspension } from '../ui/statusbar.js';

const MULTIPLIERS = [1.5, 2, 3, 5, 10];
const R = 92; // rayon de la jauge
const CIRC = 2 * Math.PI * R;
const FOUND = 12; // résultats de la recherche de cible
const LOG_PAGE = 10;

/** Choix en cours, conservé tant qu'on reste sur la page. */
const ui = { stakeUid: null, targetId: null, last: null, custom: null, targetQ: '', logShown: LOG_PAGE, urlKey: null };

/** Une carte peut-elle être visée avec cette mise ? (assez cotée, au coffre, différente) */
const eligible = (stake, c) => c.id !== stake.cardId && c.value >= heldValue(stake) * RULES.evolution.minRatio && drawableQty(c.id) > 0;

/** Chance et marge d'une cible pour une mise donnée. */
function targetInfo(stake, card) {
  const held = heldValue(stake);
  const multiplier = card.value / held;
  return { card, multiplier, chance: evolutionChance(held, card.value), edge: evolutionEdge(multiplier) };
}

/**
 * Cibles proposées : pour chaque multiplicateur, la carte dont la cote s'en approche le plus,
 * plus la carte choisie par le joueur (recherche ou lien) si elle est possible avec cette mise.
 */
function targetsFor(stake) {
  const held = heldValue(stake);
  const pool = stockCards().filter((c) => eligible(stake, c));
  const seen = new Set();
  const out = [];
  for (const m of MULTIPLIERS) {
    const want = held * m;
    const best = pool.filter((c) => !seen.has(c.id)).reduce((top, c) => (!top || Math.abs(c.value - want) < Math.abs(top.value - want) ? c : top), null);
    if (!best) continue;
    seen.add(best.id);
    out.push(targetInfo(stake, best));
  }
  const own = ui.custom && !seen.has(ui.custom) ? stockCard(ui.custom) : null;
  if (own && eligible(stake, own)) out.push(targetInfo(stake, own));
  return out.sort((a, b) => a.card.value - b.card.value);
}

/** Recherche d'une cible parmi les cartes du coffre que cette mise permet de viser. */
function searchTargets(stake, q) {
  const needle = fold(q.trim());
  if (!needle) return [];
  return stockCards()
    .filter((c) => eligible(stake, c) && fold(`${c.name} ${c.nameEn} ${c.set} ${c.code} ${c.number}`).includes(needle))
    .sort((a, b) => a.value - b.value || a.id.localeCompare(b.id))
    .slice(0, FOUND)
    .map((c) => targetInfo(stake, c));
}

function gauge(chance) {
  const arc = chance * CIRC;
  return `<div class="gauge" data-gauge>
    <svg viewBox="0 0 220 220" aria-hidden="true">
      <circle class="gauge__track" cx="110" cy="110" r="${R}"/>
      <circle class="gauge__win" cx="110" cy="110" r="${R}" stroke-dasharray="${arc.toFixed(2)} ${(CIRC - arc).toFixed(2)}" transform="rotate(-90 110 110)"/>
    </svg>
    <span class="gauge__needle" data-needle><i></i></span>
    <span class="gauge__center"><strong data-chance>${chance ? pctFine(chance) : '—'}</strong><small>de réussite</small></span>
  </div>`;
}

function slot(title, body) {
  return `<section class="panel evo__slot"><h2>${title}</h2>${body}</section>`;
}

/** Bouton de cible : image, nom, cote, multiplicateur, chance et retour exact. */
const targetButton = (t, checked, attr = 'data-target', radio = true) => `<button class="evo__target" type="button" ${radio ? `role="radio" aria-checked="${checked}"` : ''} ${attr}="${esc(t.card.id)}">
    <span class="evo__target-img">${cardImage(t.card)}</span>
    <span class="evo__target-name">${esc(t.card.name)}</span>
    <span class="evo__target-meta"><strong>${eur(t.card.value)}</strong><span>×${t.multiplier.toLocaleString('fr-FR', { maximumFractionDigits: 1 })}</span></span>
    <span class="evo__target-chance">${pctFine(t.chance)}</span>
    <span class="evo__target-return">retour ${pctFine(1 - t.edge)}</span>
  </button>`;

/** Choix de la carte à miser : les cartes révélées du coffre (jamais une carte pas encore vue), avec la chance de chacune si une cible est déjà choisie. */
function openPicker(rerender) {
  const aim = ui.custom ? stockCard(ui.custom) : null;
  const all = revealedVault().sort((a, b) => b.value - a.value);
  const cards = aim ? all.filter((o) => aim.value >= heldValue(o) * RULES.evolution.minRatio && aim.id !== o.cardId) : all;
  openModal({
    title: 'Choisir la carte à miser',
    size: 'lg',
    body: `<p class="muted small">La carte misée quitte ton coffre : elle évolue en cas de réussite, elle est perdue en cas d'échec.</p>
      ${aim ? `<p class="small">Pour viser <strong>${esc(aim.name)}</strong> (${eur(aim.value)}) : ${cards.length ? 'la chance dépend de la carte misée.' : `aucune de tes cartes ne convient. Il faut une carte cotée ${eur(Math.floor(aim.value / RULES.evolution.minRatio))} au plus.`}</p>` : ''}
      <div class="tile-grid">${cards
        .map((o) =>
          cardTile(cardById(o.cardId), {
            rarity: rarityOf(o),
            value: heldValue(o),
            tag: 'button',
            attrs: `type="button" data-pick="${esc(o.uid)}"`,
            extra: aim ? `<span class="tile__status">${pctFine(evolutionChance(heldValue(o), aim.value))} de réussite</span>` : '',
          }),
        )
        .join('')}</div>`,
    onMount(el, close) {
      el.addEventListener('click', (e) => {
        const pick = e.target.closest('[data-pick]');
        if (!pick) return;
        ui.stakeUid = pick.dataset.pick;
        ui.targetId = ui.custom;
        ui.last = null;
        close();
        rerender();
      });
    },
  });
}

/** Journal des tentatives et bilan : retour réel contre retour théorique. */
function journalSection() {
  const totals = evolutionTotals();
  const log = evolutionJournal();
  if (!totals.n && !log.length) return '';
  const real = totals.staked > 0 ? totals.gained / totals.staked : null;
  const theo = totals.staked > 0 ? totals.theo / totals.staked : null;
  // Des tentatives d'avant l'enregistrement des cotes comptent dans les totaux, pas dans le retour réel : on ne mélange pas les deux.
  const unpriced = Math.max(0, totals.n - totals.valued);
  const shown = log.slice(0, ui.logShown);
  // Chaque tentative renvoie à son reçu précis : le journal des tirages la retrouve par son identifiant.
  const rollsById = new Map(getState().rolls.map((x) => [x.id, x]));
  const name = (c) => (c ? esc(c.name) : 'carte inconnue');
  const outcome = real == null ? '' : `retour réel <strong>${pct(real * 100)}</strong> de la cote misée, pour un retour théorique de <strong>${pct(theo * 100)}</strong>.`;
  const head = `<strong>${plural(totals.n, 'tentative', 'tentatives')}, ${plural(totals.wins, 'réussie', 'réussies')}</strong>`;
  return `<section class="panel panel--pad">
    <div class="section__head"><h2>${icon('history', { size: 22 })}<span>Mes tentatives</span></h2></div>
    ${
      unpriced
        ? `<p>${head}.</p>${outcome ? `<p>Sur ${plural(totals.valued, 'tentative chiffrée', 'tentatives chiffrées')} (${plural(totals.valuedWins, 'réussie', 'réussies')}) : ${outcome}</p>` : ''}`
        : `<p>${head}${outcome ? ` : ${outcome}` : '.'}</p>`
    }
    <p class="small muted">${real != null ? 'Le retour réel compare ce que tes réussites ont rapporté (en cote) à ce que tu as misé. ' : ''}${unpriced ? `${plural(unpriced, 'tentative sans cotes enregistrées ne figure', 'tentatives sans cotes enregistrées ne figurent')} que dans les totaux. ` : ''}Sur peu de tentatives, l'écart avec le théorique est normal : c'est du hasard. Sur la durée, le retour tend vers le théorique, qui est toujours inférieur à 100 %.</p>
    ${
      shown.length
        ? `<div class="table-wrap"><table class="table table--stack table--evo">
            <thead><tr><th>Date</th><th>Carte misée</th><th>Carte visée</th><th class="num">Chance</th><th class="num">Ticket</th><th>Résultat</th></tr></thead>
            <tbody>${shown
              .map(
                (r) => `<tr>
                  <td class="nowrap muted" data-label="Date">${dateTimeFr(r.at)}</td>
                  <td data-label="Carte misée">${name(r.stake)}${r.staked != null ? ` <span class="muted small">${eur(r.staked)}</span>` : ''}</td>
                  <td data-label="Carte visée">${name(r.target)}${r.targetValue != null ? ` <span class="muted small">${eur(r.targetValue)}</span>` : ''}</td>
                  <td class="num" data-label="Chance">${r.chance != null ? pctFine(r.chance) : '—'}</td>
                  <td class="num" data-label="Ticket">${num(r.ticket)}</td>
                  <td data-label="Résultat"><span class="${r.win ? 'pos' : 'neg'}">${r.win ? 'Réussie' : 'Échec'}</span> · <a href="${receiptHref(rollsById.get(r.id))}">vérifier</a></td>
                </tr>`,
              )
              .join('')}</tbody>
          </table></div>
          ${log.length > shown.length ? `<button class="btn btn--secondary" type="button" data-more-log>${icon('chevron-down', { size: 16 })}Afficher plus de tentatives</button>` : ''}
          <p class="small muted">Le journal garde les tentatives parmi les ${num(ROLL_LIMIT)} derniers tirages du compte (toutes parties confondues) ; les totaux ci-dessus, eux, sont cumulés sans limite.</p>`
        : ''
    }
  </section>`;
}

export default {
  nav: 'evolution',
  title: 'Évolution',
  auth: true,

  render({ query }) {
    const { edgeMin, edgeMax } = RULES.evolution;
    const percent = (x) => `${Math.round(x * 100)} %`;
    // Arrivée depuis une fiche de carte (?carte=<exemplaire>&cible=<carte visée>) : on reprend l'adresse une seule fois.
    const key = `${query.carte || ''}|${query.cible || ''}`;
    if (key !== ui.urlKey) {
      ui.urlKey = key;
      if (!ui.last || ui.last.shown) {
        const o = query.carte ? ownedByUid(query.carte) : null;
        if (o && o.status === 'coffre' && !isPending(o.uid)) {
          ui.stakeUid = o.uid;
          ui.last = null;
        }
        if (query.cible && stockCard(query.cible)) {
          ui.custom = query.cible;
          ui.targetId = query.cible;
          ui.last = null;
        }
      }
    }
    const head = pageHead({
      icon: 'chevrons-up',
      title: 'Évolution',
      lead: 'Mise une carte, vise plus haut. Échec : la carte misée est perdue.',
    });
    const vault = revealedVault();
    if (!vault.length && !ui.last && !evolutionTotals().n) {
      return `${head}${emptyState({ iconName: 'vault', title: 'Aucune carte à miser', text: "Il te faut au moins une carte au coffre (déjà révélée) pour tenter une évolution.", action: '<a class="btn btn--primary" href="#/packs">Ouvrir un pack</a>' })}`;
    }

    const stake = ui.stakeUid ? ownedByUid(ui.stakeUid) : null;
    const stakeOk = stake && stake.status === 'coffre' && !isPending(stake.uid);
    const stakeCard = stake ? cardById(stake.cardId) : null;
    const targets = stakeOk ? targetsFor(stake) : [];
    if (stakeOk && !targets.some((t) => t.card.id === ui.targetId)) ui.targetId = targets.find((t) => t.card.id === ui.custom)?.card.id || targets[0]?.card.id || null;
    const target = targets.find((t) => t.card.id === ui.targetId) || null;
    const aimed = !stakeOk && ui.custom && !ui.last ? stockCard(ui.custom) : null;
    const last = ui.last;
    const found = stakeOk && !last ? searchTargets(stake, ui.targetQ) : [];

    const left = last
      ? `<span class="evo__card ${last.win ? '' : 'is-lost'}">${cardImage(cardById(last.stakeId), { hi: true })}</span>
         <p class="evo__name">${esc(cardById(last.stakeId).name)}</p><p class="muted">${last.win ? 'Carte consommée' : 'Carte perdue'}</p>`
      : stakeOk
        ? `<span class="evo__card">${cardImage(stakeCard, { hi: true })}</span>
           <p class="evo__name">${esc(stakeCard.name)}</p><p class="evo__value">${eur(heldValue(stake))}</p>
           <button class="btn btn--secondary btn--sm" type="button" data-choose>${icon('refresh-cw', { size: 15 })}Changer de carte</button>`
        : `<button class="evo__empty" type="button" data-choose>${icon('plus', { size: 28 })}<span>Choisir une carte</span></button>
           <p class="muted small">${num(vault.length)} carte${vault.length > 1 ? 's' : ''} au coffre</p>`;

    const right = last
      ? `<span class="evo__card ${last.win ? 'is-won' : 'is-ghost'}">${cardImage(cardById(last.targetId), { hi: true })}</span>
         <p class="evo__name">${esc(cardById(last.targetId).name)}</p><p class="evo__value">${eur(cardById(last.targetId).value)}</p>`
      : target
        ? `<span class="evo__card is-ghost">${cardImage(target.card, { hi: true })}</span>
           <p class="evo__name">${esc(target.card.name)}</p><p class="evo__value">${eur(target.card.value)}</p>
           <p class="muted small">${esc(cardRef(target.card))} · ×${target.multiplier.toLocaleString('fr-FR', { maximumFractionDigits: 1 })}</p>`
        : aimed
          ? `<span class="evo__card is-ghost">${cardImage(aimed, { hi: true })}</span>
             <p class="evo__name">${esc(aimed.name)}</p><p class="evo__value">${eur(aimed.value)}</p>
             <p class="muted small">Choisis la carte à miser pour voir ta chance.</p>`
          : `<div class="evo__empty evo__empty--static">${icon('target', { size: 28 })}<span>Carte visée</span></div><p class="muted small">Choisis d'abord la carte à miser.</p>`;

    // Compte en pause ou exclu : le bouton est désactivé et la raison écrite dessous, avant toute confirmation « Miser … ».
    const held = evolveBlock();
    const middle = last
      ? `${gauge(last.chance)}
         <p class="evo__verdict ${last.win ? 'is-win' : 'is-fail'}" data-verdict hidden>${icon(last.win ? 'sparkles' : 'circle-x', { size: 20 })}${last.win ? 'Évolution réussie !' : "L'évolution a échoué"}</p>
         <p class="small muted" data-ticket hidden>Ticket n° ${num(last.ticket)} · il fallait moins de ${num(last.winBelow)} · <a href="#${esc(last.receipt || '/equite')}">vérifier</a></p>
         <div class="evo__after" data-after hidden>
           ${last.win ? `<a class="btn btn--secondary" href="#/collection">${icon('archive', { size: 16 })}Voir ma collection</a>` : ''}
           <button class="btn btn--primary" type="button" data-again>${icon('rotate-cw', { size: 16 })}Nouvelle tentative</button>
         </div>`
      : `${gauge(target ? target.chance : 0)}
         <button class="btn btn--primary btn--lg" type="button" data-evolve ${target && !held ? '' : 'disabled'}${held ? ' aria-describedby="evo-hold"' : ''}>${icon('chevrons-up', { size: 20 })}Tenter l'évolution</button>
         ${held ? holdNote(held, 'evo-hold') : `<p class="small muted center">En cas d'échec, la carte misée est perdue.</p>`}`;

    return `
    ${head}
    <div class="evo">
      ${slot('Carte misée', left)}
      <section class="panel evo__core">${middle}<canvas class="evo__fx" aria-hidden="true"></canvas></section>
      ${slot('Carte visée', right)}
    </div>

    ${
      stakeOk && !last && targets.length
        ? `<section class="panel panel--pad">
            <div class="section__head"><h2>${icon('target', { size: 22 })}<span>Choisis ta cible</span></h2></div>
            <div class="evo__targets" role="radiogroup" aria-label="Carte visée">
              ${targets.map((t) => targetButton(t, t.card.id === ui.targetId)).join('')}
            </div>
            <label class="coll-search evo__search">${icon('search', { size: 17 })}<span class="sr-only">Chercher une autre carte à viser</span><input class="input" type="search" data-target-q placeholder="Viser une autre carte : nom, extension, référence" value="${esc(ui.targetQ)}" autocomplete="off" maxlength="60"></label>
            <div data-target-found>${foundHtml(found)}</div>
          </section>`
        : ''
    }
    ${journalSection()}

    <section class="panel panel--pad prose">
      <h2>${icon('info', { size: 22 })}Les règles</h2>
      <ul>
        <li><strong>Chance de réussite</strong> = cote misée ÷ cote visée × (1 − marge). La marge du site va de ${percent(edgeMin)} pour la plus petite marche à ${percent(edgeMax)} pour les plus grands écarts : plus tu vises haut, plus le jeu coûte cher.</li>
        <li><strong>Réussite</strong> : ta carte est remplacée par la carte visée, rangée dans ton coffre. <strong>Échec</strong> : la carte misée est perdue.</li>
        <li>En moyenne, une tentative rend <strong>de ${percent(1 - edgeMin)} à ${percent(1 - edgeMax)} de la cote misée</strong>, selon la cible. Le retour exact est affiché sous chaque carte : sur la durée, ce jeu coûte plus qu'il ne rapporte.</li>
        <li>Le tirage est <a href="#/equite">vérifiable</a> : la zone colorée de la jauge couvre exactement les tickets gagnants.</li>
      </ul>
    </section>`;
  },

  mount(root, { rerender }) {
    // Après une tentative : l'aiguille tourne jusqu'à la position du ticket, puis le verdict s'affiche.
    if (ui.last && !ui.last.shown) {
      const last = ui.last;
      const needle = root.querySelector('[data-needle]');
      root.querySelector('.evo')?.scrollIntoView({ block: 'center' });
      const animated = motionOk();
      const fast = getState().settings.fast;
      const angle = (last.ticket / TICKETS) * 360;
      const duration = !animated ? 0 : fast ? 1200 : 4200;
      const settle = () => {
        last.shown = true;
        root.querySelector('[data-gauge]')?.classList.add(last.win ? 'is-win' : 'is-fail');
        root.querySelectorAll('[data-verdict], [data-ticket], [data-after]').forEach((el) => {
          el.hidden = false;
        });
        if (last.win) {
          sfx.win();
          burst(root.querySelector('.evo__fx'), { color: getComputedStyle(document.documentElement).getPropertyValue('--primary').trim(), count: 140, power: 1.3 });
        } else sfx.fail();
      };
      if (needle) {
        needle.style.transition = duration ? `transform ${duration}ms cubic-bezier(0.12, 0.72, 0.1, 1)` : 'none';
        requestAnimationFrame(() => {
          needle.style.transform = `rotate(${(duration ? 5 * 360 : 0) + angle}deg)`;
        });
        if (duration) sfx.charge();
      }
      const timer = setTimeout(settle, duration + 80);
      root.dataset.evoTimer = String(timer);
    }

    let searchTimer = 0;
    const onClick = async (e) => {
      if (e.target.closest('[data-choose]')) {
        openPicker(rerender);
        return;
      }
      const pick = e.target.closest('[data-target]');
      if (pick) {
        ui.targetId = pick.dataset.target;
        rerender();
        return;
      }
      // Cible trouvée par la recherche : elle rejoint les cibles proposées et se sélectionne.
      const found = e.target.closest('[data-target-found-pick]');
      if (found) {
        ui.custom = found.dataset.targetFoundPick;
        ui.targetId = ui.custom;
        rerender();
        return;
      }
      if (e.target.closest('[data-more-log]')) {
        ui.logShown += LOG_PAGE;
        rerender();
        return;
      }
      if (e.target.closest('[data-again]')) {
        ui.last = null;
        ui.stakeUid = null;
        ui.targetId = null;
        rerender();
        return;
      }
      if (e.target.closest('[data-evolve]')) {
        const stake = ownedByUid(ui.stakeUid);
        const target = stockCard(ui.targetId) || cardById(ui.targetId);
        if (!stake || !target) return;
        // Refus connu d'avance (pause posée depuis un autre onglet) : jamais une confirmation qui promet une chance, puis un refus.
        const held = evolveBlock();
        if (held) {
          toast(held.message, 'error');
          return;
        }
        const stakeCard = cardById(stake.cardId);
        const chance = evolutionChance(heldValue(stake), target.value);
        const ok = await confirmDialog({
          title: "Tenter l'évolution ?",
          confirm: `Miser ${stakeCard.name}`,
          body: `<p>Tu mises <strong>${esc(stakeCard.name)}</strong> (${eur(heldValue(stake))}) pour tenter d'obtenir <strong>${esc(target.name)}</strong> (${eur(target.value)}).</p>
                 <p>Chance de réussite : <strong>${pctFine(chance)}</strong>.</p>
                 <p class="muted small">En cas d'échec, ta carte est définitivement perdue.</p>`,
        });
        if (!ok) return;
        const res = evolve(stake.uid, target.id);
        if (!res.ok) {
          toast(res.message, 'error');
          return;
        }
        ui.last = { win: res.win, chance: res.chance, ticket: res.ticket, receipt: res.receipt, winBelow: res.winBelow, stakeId: stake.cardId, targetId: target.id, shown: false };
        ui.custom = null;
        rerender();
      }
    };
    // Recherche d'une cible : seule la liste de résultats est redessinée (le champ garde le focus).
    const onInput = (e) => {
      if (!e.target.matches('[data-target-q]')) return;
      ui.targetQ = e.target.value;
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => {
        const stake = ownedByUid(ui.stakeUid);
        const el = root.querySelector('[data-target-found]');
        if (stake && el) el.innerHTML = foundHtml(searchTargets(stake, ui.targetQ));
      }, 160);
    };
    root.addEventListener('click', onClick);
    root.addEventListener('input', onInput);
    // Pause ou exclusion qui commence ou se termine pendant que la page est ouverte : bouton et raison se redessinent
    // (pas pendant l'animation du dernier tirage, que le rendu relancerait).
    const unwatch = watchSuspension(rerender, { skip: () => Boolean(ui.last) });
    return () => {
      unwatch();
      root.removeEventListener('click', onClick);
      root.removeEventListener('input', onInput);
      clearTimeout(searchTimer);
      clearTimeout(Number(root.dataset.evoTimer));
      // En quittant la page, la tentative affichée est rangée : on repart d'une page vierge.
      if (ui.last?.shown && !location.hash.startsWith('#/evolution')) {
        ui.last = null;
        ui.stakeUid = null;
        ui.targetId = null;
      }
    };
  },
};

/** Résultats de la recherche de cible. */
function foundHtml(found) {
  if (!ui.targetQ.trim()) return '';
  if (!found.length) return `<p class="muted small">Aucune carte du coffre ne correspond avec cette mise (il faut une carte cotée au moins ${RULES.evolution.minRatio.toLocaleString('fr-FR')} fois ta mise).</p>`;
  return `<div class="evo__targets evo__targets--found" aria-label="Résultats de la recherche">${found.map((t) => targetButton(t, false, 'data-target-found-pick', false)).join('')}</div>`;
}
