// Liste des packs : un vrai comparateur. Prix, ce que rend la revente, chance de gain après rachat, carte médiane,
// plus grosse carte possible, et ce que donne une série de dix packs. Tout est calculé sur le coffre du moment.

import { RULES } from '../config.js';
import { outcomeStats, packAvailable, packReturn, seriesStats } from '../catalog.js';
import { PACKS } from '../data/packs.js';
import { esc, eur, oneIn, pct, pctFine, plural } from '../format.js';
import { icon } from '../icons.js';
import { LIMIT_LABELS, getState, isLoggedIn, purchaseBlock, subscribe, tightestLimit } from '../store.js';
import { note, packFacts, packTile, pageHead } from '../ui/blocks.js';
import { packArt, themeGlow } from '../ui/pack-art.js';

/** Affichage et tri choisis, gardés tant qu'on reste sur le site. */
const ui = { view: 'tiles', sort: 'price' };

const SORTS = {
  price: { label: 'Prix croissant', key: (p) => p.price },
  return: { label: 'Retour moyen, du plus haut', key: (p) => -packReturn(p) },
  gain: { label: 'Chance de gain après rachat, la plus haute', key: (p) => -(outcomeStats(p)?.gain ?? 0) },
  top: { label: 'Plus grosse carte possible', key: (p) => -(outcomeStats(p)?.top.card.value ?? 0) },
};

/** Packs triés ; ceux que le coffre ne permet pas de composer passent en dernier. */
function sorted() {
  const { key } = SORTS[ui.sort] || SORTS.price;
  return [...PACKS].sort((a, b) => Number(!packAvailable(a)) - Number(!packAvailable(b)) || key(a) - key(b) || a.price - b.price);
}

/** Case du chiffre « sur dix packs » : remplie après coup (simulation), pour ne pas bloquer l'affichage. */
const seriesCell = (pack) => `<span class="series" data-series="${pack.slug}"><span class="muted">calcul…</span></span>`;

/** Ligne du comparateur en tableau. */
function row(pack) {
  const open = packAvailable(pack);
  const name = `<a class="cmp-name" href="#/packs/${pack.slug}" style="--glow:${themeGlow(pack.theme)}"><span class="cmp-name__art" aria-hidden="true">${packArt(pack, { size: 'sm' })}</span><span>${esc(pack.name)}${pack.event ? ' <span class="badge badge--event">Événement</span>' : ''}</span></a>`;
  if (!open) return `<tr><th scope="row">${name}</th><td class="num" data-label="Prix">${eur(pack.price)}</td><td class="muted" colspan="5">En rupture : le coffre ne permet pas de composer ce pack pour l'instant.</td></tr>`;
  const [ret, gain, median, top] = packFacts(pack);
  return `<tr>
    <th scope="row">${name}</th>
    <td class="num" data-label="Prix"><strong>${eur(pack.price)}</strong></td>
    <td class="num" data-label="Retour moyen">${ret.value}</td>
    <td class="num" data-label="En gain après rachat"><strong>${gain.value}</strong> <small class="muted">${gain.extra}</small></td>
    <td class="num" data-label="Carte médiane">${median.value} <small class="muted">${median.extra}</small></td>
    <td class="num" data-label="Plus grosse carte">${top.value} <small class="muted">${top.extra}</small></td>
    <td class="num" data-label="Sur 10 packs, en gain">${seriesCell(pack)}</td>
  </tr>`;
}

function content() {
  const packs = sorted();
  if (ui.view === 'table') {
    return `<div class="table-wrap"><table class="table table--stack table--odds table--compare">
      <caption class="sr-only">Comparaison des packs, triés par ${esc(SORTS[ui.sort].label.toLowerCase())}</caption>
      <thead><tr><th scope="col">Pack</th><th class="num" scope="col">Prix</th><th class="num" scope="col">Retour moyen</th><th class="num" scope="col">En gain après rachat</th><th class="num" scope="col">Carte médiane</th><th class="num" scope="col">Plus grosse carte</th><th class="num" scope="col">Sur 10 packs, en gain</th></tr></thead>
      <tbody>${packs.map(row).join('')}</tbody>
    </table></div>`;
  }
  return `<div class="pack-grid pack-grid--compare">${packs.map((p) => packTile(p, { cls: 'pack-tile--compare', extra: packAvailable(p) ? `<span class="pack-tile__fact"><span>Sur 10 packs, en gain</span>${seriesCell(p)}</span>` : '' })).join('')}</div>`;
}

/**
 * Phrase de budget, calculée sans pousser à dépenser : ce que permet le solde du joueur connecté, ou l'essai
 * gratuit quand il ne permet rien. Elle suit ce que le store refuserait vraiment : pause ou exclusion, cartes à révéler
 * d'abord, et la limite de dépenses la plus serrée (celle de la barre d'état), pas le seul solde. Pour un visiteur : le
 * crédit de bienvenue et son vrai nom (un bonus à jouer) ; pour un joueur déconnecté dont le compte existe sur l'appareil :
 * la connexion, jamais une inscription qui échouerait.
 */
function budgetNote() {
  const open = PACKS.filter(packAvailable).sort((a, b) => a.price - b.price);
  if (!open.length) return '';
  const cheapest = open[0];
  if (isLoggedIn()) {
    const balance = Number.isFinite(getState().balance) ? getState().balance : 0;
    const free = "L'essai gratuit tire dans la même table, sans rien dépenser.";
    // Même ordre que l'achat : suspension, puis cartes à révéler, puis ce que le solde et la limite laissent.
    const held = purchaseBlock(cheapest.price);
    if (held?.code === 'pause') return note(`${esc(held.message)} ${free} <a href="#/parametres">Voir mes réglages</a>`, 'warn');
    const waiting = getState().pending.length;
    if (waiting > 0) return note(`<strong>${plural(waiting, 'carte', 'cartes')} à révéler.</strong> Termine d'abord ton ouverture : <a href="#/ouverture">reprendre l'ouverture</a>.`, 'info');
    if (balance < cheapest.price) return note(`Ton solde (${eur(balance)}) ne permet pas encore d'ouvrir un pack. ${free}`, 'info');
    // Ce qu'on peut dépenser : le solde, ou ce qu'il reste de la limite la plus serrée si elle est plus basse.
    const limit = tightestLimit();
    const cap = limit ? Math.min(balance, limit.left) : balance;
    if (cap < cheapest.price) return note(`Ta limite de dépenses ${LIMIT_LABELS[limit.kind]} ne laisse que <strong>${eur(limit.left)}</strong> : pas assez pour ouvrir un pack. ${free} <a href="#/parametres">Régler ma limite</a>`, 'info');
    const affordable = open.filter((p) => p.price <= cap);
    const dearest = affordable[affordable.length - 1];
    const count = (pack) => Math.min(RULES.maxPacksPerOrder, Math.floor(cap / pack.price));
    // Le pack le plus cher que le budget permet : combien on peut en ouvrir (jamais « un seul » si le budget en permet deux).
    const dearOnly = dearest.slug === cheapest.slug ? '' : count(dearest) > 1 ? `, ou jusqu'à ${plural(count(dearest), 'pack', 'packs')} ${esc(dearest.short)} (${eur(dearest.price)} l'un)` : `, ou un seul ${esc(dearest.name)} (${eur(dearest.price)})`;
    const budget = cap < balance ? `Avec ton solde de ${eur(balance)} et ta limite de dépenses ${LIMIT_LABELS[limit.kind]} (<strong>${eur(limit.left)}</strong> restants)` : `Avec ton solde de <strong>${eur(balance)}</strong>`;
    return note(`${budget}, tu peux ouvrir jusqu'à ${plural(count(cheapest), 'pack', 'packs')} ${esc(cheapest.short)}${dearOnly}.`, 'info');
  }
  // Un compte démo existe déjà sur cet appareil (joueur déconnecté) : on le mène à la connexion, pas à l'inscription.
  if (getState().user) {
    return note(`Tu es déconnecté. <a href="#/connexion?mode=connexion">Connecte-toi</a> pour retrouver ton solde et ouvrir un pack · <a href="#/packs/${cheapest.slug}?essai=1">Essayer d'abord sans compte</a>`, 'demo');
  }
  return note(
    `<strong>Compte démo :</strong> ${eur(RULES.welcomeCredit)} de crédits fictifs, à jouer ${RULES.bonus.wagering} fois en packs avant d'être retirables. Avec eux, un ${esc(cheapest.name)} (${eur(cheapest.price)}) rend en moyenne ${pct(packReturn(cheapest) * 100)}. <a href="#/connexion?mode=inscription">Voir les conditions et créer un compte</a> · <a href="#/packs/${cheapest.slug}?essai=1">Essayer d'abord sans compte</a>`,
    'demo',
  );
}

export default {
  nav: 'packs',
  title: 'Packs mystère',
  render() {
    const toggle = (key, label, iconName) => `<button class="tab ${ui.view === key ? 'is-active' : ''}" type="button" aria-pressed="${ui.view === key}" data-view="${key}">${icon(iconName, { size: 16 })}${label}</button>`;
    const sorting = Object.entries(SORTS)
      .map(([key, s]) => `<option value="${key}" ${ui.sort === key ? 'selected' : ''}>${s.label}</option>`)
      .join('');
    return `
    ${pageHead({ icon: 'package', title: 'Packs mystère', lead: `Compare les packs avant de choisir : ce que rend la revente, la chance de gagner de l'argent après rachat, la carte médiane et la plus grosse carte possible. Chaque pack donne <strong>une seule carte</strong>, tirée dans sa table publique ; les chiffres sont calculés sur le coffre du moment.` })}
    <div data-budget>${budgetNote()}</div>
    <div class="toolbar">
      <div class="tabs" role="group" aria-label="Affichage">${toggle('tiles', 'Vignettes', 'layout-dashboard')}${toggle('table', 'Tableau', 'list')}</div>
      <div class="toolbar__filters">
        <label class="small muted" for="packs-sort">Trier par</label>
        <select class="input input--sm" id="packs-sort" data-sort>${sorting}</select>
      </div>
    </div>
    <div data-compare>${content()}</div>
    <div class="stack">
      <p class="muted small">« En gain après rachat » : part des tirages où le rachat immédiat (${pct(RULES.buybackRate * 100)} de la cote, arrondi au centime) rend plus que le prix du pack. « Sur 10 packs » : part des séries de dix packs ouverts puis revendus aussitôt qui rapportent de l'argent, par simulation à graine fixe sur la table du moment. Le détail est sur <a href="#/transparence">Transparence</a>.</p>
      <p class="muted small center">${icon('info', { size: 14 })} Démonstration : aucune carte physique n'est expédiée, les cotes sont indicatives et ne distinguent pas l'état.</p>
    </div>`;
  },
  mount(root) {
    let timer = 0;
    let alive = true;
    /** Remplit les cases « sur 10 packs » une à une : chaque simulation prend quelques millisecondes, la page reste fluide. */
    const fill = () => {
      clearTimeout(timer);
      const cells = [...root.querySelectorAll('[data-series]')].filter((el) => el.dataset.done !== '1');
      const step = () => {
        const el = cells.shift();
        if (!el || !alive) return;
        const pack = PACKS.find((p) => p.slug === el.dataset.series);
        const s = pack && packAvailable(pack) ? seriesStats(pack, 10) : null;
        el.dataset.done = '1';
        el.innerHTML = s ? `<strong>${pctFine(s.gain)}</strong> <small class="muted">${oneIn(s.gain)}</small>` : '<span class="muted">—</span>';
        timer = setTimeout(step, 0);
      };
      timer = setTimeout(step, 30);
    };
    fill();

    const onClick = (e) => {
      const view = e.target.closest('[data-view]');
      if (!view || view.dataset.view === ui.view) return;
      ui.view = view.dataset.view;
      root.querySelectorAll('[data-view]').forEach((b) => {
        b.classList.toggle('is-active', b.dataset.view === ui.view);
        b.setAttribute('aria-pressed', String(b.dataset.view === ui.view));
      });
      root.querySelector('[data-compare]').innerHTML = content();
      fill();
    };
    const onChange = (e) => {
      if (!e.target.matches('[data-sort]')) return;
      ui.sort = e.target.value;
      root.querySelector('[data-compare]').innerHTML = content();
      fill();
    };
    root.addEventListener('click', onClick);
    root.addEventListener('change', onChange);

    // La note de budget suit le solde, la pause et les limites sans recharger la page : seule la note est redessinée
    // (pas la page, qui relancerait les simulations « sur 10 packs » et ferait perdre le focus).
    const budgetBox = root.querySelector('[data-budget]');
    let budgetHtml = budgetNote();
    const syncBudget = () => {
      const html = budgetNote();
      if (!budgetBox || html === budgetHtml) return;
      budgetHtml = html;
      budgetBox.innerHTML = html;
    };
    const unsubscribe = subscribe(syncBudget);
    // La pause et les fenêtres de limite expirent d'elles-mêmes : on relit l'horloge de temps en temps.
    const budgetTimer = setInterval(syncBudget, 15_000);
    return () => {
      alive = false;
      clearTimeout(timer);
      unsubscribe();
      clearInterval(budgetTimer);
      root.removeEventListener('click', onClick);
      root.removeEventListener('change', onChange);
    };
  },
};
