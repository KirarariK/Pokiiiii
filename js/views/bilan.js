// Mon bilan : ce que j'ai dépensé, reçu, et ce que la théorie attendait.
//
// Rien à gagner sur cette page : pas de récompense, pas d'objectif, pas de « série ». Elle sert à
// comprendre ce qui s'est passé et à garder la main (limite, export de ses données). Les chiffres
// viennent des cartes et du journal du compte ; aucun n'est écrit en dur.

import { bilan, drawsCsv, movementsCsv, periodStart } from '../bilan-calc.js';
import { cardById } from '../catalog.js';
import { RULES } from '../config.js';
import { dateTimeFr, esc, eur, num, pct, pctFine, plural } from '../format.js';
import { icon } from '../icons.js';
import { MAX_TX, buybackOf, getState, limitsStatus, noteSeen } from '../store.js';
import { emptyState, note, pageHead, sectionHead, statTile } from '../ui/blocks.js';

const PERIODS = [
  [7, '7 jours'],
  [30, '30 jours'],
  [0, 'Depuis le début'],
];

/** Période affichée, gardée tant qu'on reste sur le site. */
const ui = { days: 7 };

/** « ces 3 cartes » / « cette carte » : le déterminant s'accorde au nombre, il ne se colle pas à « 1 carte ». */
const these = (n, one, many) => (n > 1 ? `ces ${num(n)} ${many}` : `cette ${one}`);

const signed = (cents) => `${cents >= 0 ? '+' : '−'}${eur(Math.abs(cents))}`;
const tone = (cents) => (cents > 0 ? 'pos' : cents < 0 ? 'neg' : '');

/** Ce que l'écart mesuré veut dire, en mots : jamais une promesse, jamais un encouragement à rejouer. */
function verdict(b) {
  if (!b.draws) return '';
  if (b.draws < 5) return `Avec ${plural(b.draws, 'tirage', 'tirages')}, l'écart ne dit rien : le hasard pèse bien plus que la théorie. Compare à nouveau quand tu en auras une vingtaine.`;
  const az = Math.abs(b.z);
  const z = az.toLocaleString('fr-FR', { maximumFractionDigits: 1 });
  const unit = az >= 2 ? 'écarts-types' : 'écart-type';
  // Sous 0,05 écart-type, l'écart est nul à l'affichage : on le dit simplement.
  const where = az < 0.05 ? "pile dans la moyenne attendue" : `${z} ${unit} ${b.z >= 0 ? 'au-dessus' : 'en dessous'} de l'attendu`;
  if (b.draws < 20) return `Tes cotes tirées sont ${where}. Sur ${plural(b.draws, 'tirage', 'tirages')} c'est le hasard qui parle : la comparaison n'est fiable qu'à partir d'une vingtaine.`;
  const share = pct(b.tail * 100);
  const how = Math.abs(b.z) < 1 ? 'Un écart ordinaire, celui que le hasard donne le plus souvent.' : Math.abs(b.z) < 2 ? 'Un écart inhabituel, mais qui arrive.' : 'Un écart rare.';
  const meaning =
    az < 0.05
      ? ''
      : b.z >= 0
      ? 'Un écart positif, c\'est de la chance : elle ne se répète pas, et sur la durée la marge du site se referme.'
      : 'Un écart négatif, c\'est de la malchance : elle ne se « rattrape » pas. Chaque tirage est indépendant, le prochain ne sait rien des précédents.';
  return `${how} Tes cotes tirées sont ${where} : environ ${share} des joueurs s'écartent au moins autant, dans un sens ou dans l'autre (approximation). ${meaning}`;
}

/** Courbe en escalier du net de caisse (reventes reçues − packs payés), en SVG. Pas de script, pas de bibliothèque. */
function curve(b) {
  if (b.curve.length < 2) return '';
  const W = 640;
  const H = 180;
  const pad = { l: 8, r: 8, t: 10, b: 10 };
  const t0 = b.curve[0].at;
  const t1 = Math.max(b.until, b.curve[b.curve.length - 1].at);
  const nets = b.curve.map((p) => p.net);
  const lo = Math.min(0, ...nets);
  const hi = Math.max(0, ...nets);
  const span = hi - lo || 1;
  const x = (t) => pad.l + ((t - t0) / (t1 - t0 || 1)) * (W - pad.l - pad.r);
  const y = (v) => pad.t + (1 - (v - lo) / span) * (H - pad.t - pad.b);
  // Escalier : le net reste constant jusqu'à l'événement suivant.
  let d = `M${x(t0).toFixed(1)} ${y(0).toFixed(1)}`;
  let prev = 0;
  for (const p of b.curve) {
    d += `H${x(p.at).toFixed(1)}V${y(p.net).toFixed(1)}`;
    prev = p.net;
  }
  d += `H${x(t1).toFixed(1)}`;
  const last = b.curve[b.curve.length - 1].net;
  return `<figure class="bilan-curve">
    <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Courbe du net de caisse (reventes reçues moins packs payés) : de 0 € à ${signed(prev)} sur la période, avec un point bas à ${signed(lo)} et un point haut à ${signed(hi)}.">
      <line class="bilan-curve__zero" x1="${pad.l}" x2="${W - pad.r}" y1="${y(0).toFixed(1)}" y2="${y(0).toFixed(1)}"/>
      <path class="bilan-curve__line" d="${d}"/>
    </svg>
    <figcaption class="small muted">Net de caisse au fil de la période : de ${eur(0)} à <strong class="${tone(last)}">${signed(last)}</strong> (point bas ${signed(lo)}, point haut ${signed(hi)}). La ligne grise est le zéro ; les cartes gardées ne sont pas comptées.</figcaption>
  </figure>`;
}

function packRows(b) {
  return b.perPack
    .map(
      (r) => `<tr>
        <th scope="row"><a href="#/packs/${esc(r.pack.slug)}">${esc(r.pack.name)}</a></th>
        <td class="num" data-label="Packs ouverts">${num(r.n)}</td>
        <td class="num" data-label="Dépensé">${eur(r.spent)}</td>
        <td class="num" data-label="Cote tirée">${eur(r.value)}</td>
        <td class="num" data-label="Cote attendue">${eur(Math.round(r.expected))}</td>
      </tr>`,
    )
    .join('');
}

const LIMIT_ROWS = [
  ['daily', "aujourd'hui", 'par jour'],
  ['weekly', 'sur 7 jours', 'sur 7 jours'],
  ['monthly', 'sur 30 jours', 'sur 30 jours'],
];

/**
 * Les limites de dépenses fixées (jour, 7 jours, 30 jours) avec ce qui est déjà dépensé ; l'absence de limite n'est dite que s'il n'y en a aucune.
 * `waiting` : cartes à révéler. Une limite compte un pack dès son achat, alors que le reste de la page attend la carte retournée :
 * quand il y en a, on dit pourquoi ces chiffres peuvent dépasser « Dépensé en packs ».
 */
function limitsBlock(limits, waiting = 0) {
  const why = waiting
    ? `<p class="small muted">${waiting > 1 ? `${num(waiting)} cartes sont à révéler : leurs packs comptent` : '1 carte est à révéler : son pack compte'} déjà dans les chiffres de « Tes limites », car une limite compte un pack dès son achat, sans attendre la révélation. C'est pourquoi ils peuvent dépasser « Dépensé en packs », plus haut, qui attend la carte retournée.</p>`
    : '';
  const set = LIMIT_ROWS.filter(([kind]) => limits[kind].limit != null);
  if (!set.length) {
    return `<p class="bilan-big"><strong>${eur(limits.daily.used)}</strong> <span>dépensés aujourd'hui</span></p>
        ${why}
        <p class="small muted">Aucune limite n'est fixée : c'est la meilleure protection contre un coup de tête. <a href="#/parametres">Limites et pause</a></p>`;
  }
  return `<ul class="bilan-limits">
          ${set.map(([kind, when]) => `<li><strong>${eur(limits[kind].used)}</strong> dépensés ${when} sur ${eur(limits[kind].limit)} <span class="muted">· il reste ${eur(limits[kind].left)}</span></li>`).join('')}
        </ul>
        ${why}
        <p class="small muted">Tes limites protègent ce que tu as décidé à tête reposée. <a href="#/parametres">Limites et pause</a></p>`;
}

export default {
  nav: 'profil',
  title: 'Mon bilan',
  auth: true,
  render() {
    const state = getState();
    const now = Date.now();
    const b = bilan(state, { since: periodStart(ui.days, now), until: now, buyback: (c) => buybackOf(c, now) });
    const label = ui.days ? `des ${ui.days} derniers jours` : 'depuis le début';
    const limits = limitsStatus(now);
    const empty = !b.draws && !b.soldCount && !b.movements;
    const gap = b.value - b.expected;
    // Le fichier des tirages ne contient que les cartes révélées (drawsCsv écarte `pending`) : la phrase sous les boutons compte pareil.
    const waiting = new Set(state.pending);
    const revealedCount = state.cards.filter((c) => !waiting.has(c.uid)).length;
    const waitingCount = state.cards.length - revealedCount;

    return `
    ${pageHead({ icon: 'calendar-check', title: 'Mon bilan', lead: 'Ce que tu as dépensé, ce que tu as reçu, et ce que la théorie attendait. Rien à gagner ici : seulement comprendre.' })}

    <div class="toolbar">
      <div class="tabs" role="tablist" aria-label="Période du bilan">
        ${PERIODS.map(([d, l]) => `<button class="tab ${ui.days === d ? 'is-active' : ''}" type="button" role="tab" aria-selected="${ui.days === d}" data-period="${d}">${l}</button>`).join('')}
      </div>
    </div>

    ${
      empty
        ? emptyState({ iconName: 'calendar-check', title: `Rien à signaler sur ${ui.days ? `les ${ui.days} derniers jours` : 'ton compte'}`, text: "Aucun pack ouvert, aucune revente, aucun mouvement sur cette période. C'est très bien aussi.", action: '<a class="btn btn--secondary" href="#/profil">Retour au profil</a>' })
        : `
    ${b.hidden ? note(`${plural(b.hidden, 'carte à révéler n\'est', 'cartes à révéler ne sont')} pas comptée${b.hidden > 1 ? 's' : ''} : ${b.hidden > 1 ? 'ni leur prix ni leur cote n\'entrent' : 'ni son prix ni sa cote n\'entrent'} dans ces chiffres avant la révélation. <a href="#/ouverture">Reprendre l'ouverture</a>`, 'info') : ''}
    <section class="panel panel--pad" data-bilan="money">
      ${sectionHead('Argent', { iconName: 'wallet' })}
      <div class="stats stats--4">
        ${statTile({ iconName: 'arrow-up-right', label: 'Dépensé en packs', value: eur(b.spent), hint: `${plural(b.draws, 'pack ouvert', 'packs ouverts')}` })}
        ${statTile({ iconName: 'arrow-down-left', label: 'Reçu en reventes', value: eur(b.received), hint: plural(b.soldCount, 'carte revendue', 'cartes revendues') })}
        ${statTile({ iconName: 'scale', label: 'Net de caisse', value: `<span class="${tone(b.net)}">${signed(b.net)}</span>`, hint: 'reçu − dépensé' })}
        ${statTile({ iconName: 'vault', label: 'Cartes gardées', value: eur(b.heldValue), hint: `${plural(b.heldCount, 'carte', 'cartes')} · cote, pas de l'argent` })}
      </div>
      ${b.sellableCount ? `<p class="muted">Si tu revendais aujourd'hui ${b.sellableCount < b.heldCount ? (b.sellableCount > 1 ? `les ${num(b.sellableCount)} cartes de ton coffre` : 'la carte de ton coffre') : these(b.sellableCount, 'carte', 'cartes')} au tarif de rachat en vigueur, ${b.sellableCount > 1 ? 'elles rendraient' : 'elle rendrait'} <strong>${eur(b.heldBuyback)}</strong> : le net serait alors de <strong class="${tone(b.net + b.heldBuyback)}">${signed(b.net + b.heldBuyback)}</strong>. Une cote n'est pas de l'argent tant que la carte n'est pas revendue.</p>` : ''}
      ${b.heldCount > b.sellableCount ? `<p class="small muted">${plural(b.heldCount - b.sellableCount, 'carte', 'cartes')} ${b.heldCount - b.sellableCount > 1 ? 'sont' : 'est'} en livraison ou livrée${b.heldCount - b.sellableCount > 1 ? 's' : ''} : ${b.heldCount - b.sellableCount > 1 ? 'elles ne sont' : 'elle n\'est'} plus revendable${b.heldCount - b.sellableCount > 1 ? 's' : ''}, ${b.heldCount - b.sellableCount > 1 ? 'elles comptent' : 'elle compte'} pour ${b.heldCount - b.sellableCount > 1 ? 'leur' : 'sa'} cote dans « Cartes gardées » mais pas dans le net ci-dessus.</p>` : ''}
      ${b.shipping ? `<p class="small muted">Frais de livraison payés : ${eur(b.shipping)}. Ils sont dans le relevé de ton solde, mais pas dans le net ci-dessus, qui ne compare que les packs et les reventes.</p>` : ''}
      ${b.deposits || b.cashback ? `<p class="small muted">Sur la période, ${b.deposits ? `${eur(b.deposits)} de recharges (crédits fictifs)` : ''}${b.deposits && b.cashback ? ' et ' : ''}${b.cashback ? `${eur(b.cashback)} de cashback encaissé` : ''}. Ils ne sont pas comptés dans le net.</p>` : ''}
      ${b.evolutions ? `<p class="small muted">Évolutions tentées : ${num(b.evolutions)}, dont ${num(b.evolutionWins)} réussie${b.evolutionWins > 1 ? 's' : ''}. Elles ne sont pas comptées dans les tirages de packs ci-dessous.</p>` : ''}
      ${curve(b)}
    </section>

    <section class="panel panel--pad" data-bilan="expected">
      ${sectionHead('Réel contre attendu', { iconName: 'scan-face' })}
      ${
        b.draws
          ? `<p class="muted">Chaque pack a un retour théorique : la part de son prix qu'on récupère en moyenne en revendant aussitôt la carte à ${Math.round(RULES.buybackRate * 100)} % de sa cote. Voici ce que la théorie attendait de ${b.draws > 1 ? `tes ${num(b.draws)} tirages` : 'ton tirage'} ${label}, et ${b.draws > 1 ? "ce qu'ils ont donné" : "ce qu'il a donné"}.</p>
      <div class="bilan-compare">
        <div class="bilan-compare__row"><span>Retour attendu</span><span class="bilan-bar"><i style="width:${Math.min(100, b.expectedReturn * 100).toFixed(1)}%"></i></span><strong>${pctFine(b.expectedReturn)}</strong></div>
        <div class="bilan-compare__row"><span>Retour de tes tirages</span><span class="bilan-bar bilan-bar--mine"><i style="width:${Math.min(100, b.drawnReturn * 100).toFixed(1)}%"></i></span><strong>${pctFine(b.drawnReturn)}</strong></div>
      </div>
      <dl class="kv">
        <div><dt>Cote attendue des cartes tirées</dt><dd>${eur(Math.round(b.expected))}</dd></div>
        <div><dt>Cote réellement tirée</dt><dd>${eur(b.value)} <span class="${tone(gap)}">(${signed(Math.round(gap))})</span></dd></div>
        <div><dt>Tirages qui rendent moins que le prix du pack, revendus aussitôt</dt><dd>${num(b.below)} sur ${num(b.draws)}</dd></div>
      </dl>
      <p>${verdict(b)}</p>
      ${b.estimated ? `<p class="small muted">${plural(b.estimated, 'tirage', 'tirages')} date${b.estimated > 1 ? 'nt' : ''} d'avant l'enregistrement de la cote attendue : elle est estimée sur la table actuelle du pack.</p>` : ''}
      <div class="table-wrap"><table class="table table--stack">
        <thead><tr><th>Pack</th><th class="num">Packs ouverts</th><th class="num">Dépensé</th><th class="num">Cote tirée</th><th class="num">Cote attendue</th></tr></thead>
        <tbody>${packRows(b)}</tbody>
      </table></div>`
          : `<p class="muted">Aucun pack ouvert sur cette période : il n'y a rien à comparer.</p>`
      }
    </section>

    <div class="grid-2">
      <section class="panel panel--pad" data-bilan="days">
        ${sectionHead("Jours d'activité", { iconName: 'calendar' })}
        <p class="bilan-big"><strong>${num(b.activeDays)}</strong> <span>jour${b.activeDays > 1 ? 's' : ''} avec de l'activité ${ui.days ? `sur ${ui.days} jours` : 'depuis le début'}</span></p>
        <p class="small muted">Un jour compte dès qu'un pack a été ouvert, une carte revendue ou un mouvement enregistré. C'est un simple décompte : il n'y a rien à atteindre, rien à ne pas interrompre, aucune récompense.</p>
      </section>
      <section class="panel panel--pad" data-bilan="limit">
        ${sectionHead('Tes limites', { iconName: 'shield' })}
        ${limitsBlock(limits, waitingCount)}
      </section>
    </div>`
    }

    <section class="panel panel--pad" data-bilan="export">
      ${sectionHead('Mes données', { iconName: 'download' })}
      <p class="muted">Récupère tes mouvements et tes tirages dans des fichiers CSV (séparateur « ; », ouverts tels quels par un tableur). Les tirages portent leur ticket : tu peux les vérifier sur la page <a href="#/equite">Équité</a>.</p>
      <div class="draw__actions">
        <button class="btn btn--secondary" type="button" data-export="movements">${icon('download', { size: 16 })}Mouvements (CSV)</button>
        <button class="btn btn--secondary" type="button" data-export="draws">${icon('download', { size: 16 })}Tirages (CSV)</button>
      </div>
      <p class="small muted" data-export-note>${state.tx.length >= MAX_TX ? `Le journal ne garde que les ${MAX_TX} derniers mouvements : le fichier des mouvements s'arrête là. Les tirages, eux, sont tous conservés.` : `${plural(state.tx.length, 'mouvement', 'mouvements')} et ${plural(revealedCount, 'carte', 'cartes')}, de ${state.user ? `ton compte créé le ${dateTimeFr(state.user.since)}` : 'ton compte'}.`}${waitingCount ? ` ${plural(waitingCount, 'carte à révéler est absente', 'cartes à révéler sont absentes')} du fichier des tirages tant qu${waitingCount > 1 ? "'elles ne sont pas retournées" : "'elle n'est pas retournée"}.` : ''}</p>
    </section>
    ${note('Tout ceci reste dans ton navigateur : le bilan est calculé sur ton appareil, rien n\'est envoyé. Les crédits sont fictifs ; sur un vrai service, ces chiffres seraient des euros.', 'demo')}`;
  },
  mount(root, { rerender }) {
    const download = (name, text) => {
      const blob = new Blob([`﻿${text}`], { type: 'text/csv;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = name;
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    };
    const onClick = (e) => {
      const period = e.target.closest('[data-period]');
      if (period) {
        ui.days = Number(period.dataset.period);
        rerender();
        return;
      }
      const exp = e.target.closest('[data-export]');
      if (!exp) return;
      const { tx, cards } = getState();
      const day = new Date().toISOString().slice(0, 10);
      if (exp.dataset.export === 'movements') download(`coffreo-mouvements-${day}.csv`, movementsCsv(tx));
      else download(`coffreo-tirages-${day}.csv`, drawsCsv(cards, cardById, getState().pending));
      noteSeen('export');
    };
    root.addEventListener('click', onClick);
    return () => root.removeEventListener('click', onClick);
  },
};
