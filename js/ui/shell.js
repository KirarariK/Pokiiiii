// Habillage commun : barre latérale, barre haute, pied de page, barre d'onglets mobile.

import { BRAND, DEMO, RULES } from '../config.js';
import { esc, eur, initials, num } from '../format.js';
import { icon } from '../icons.js';
import { badgeProgress, cashbackAvailable, getState, isLoggedIn } from '../store.js';
import { currentTheme } from '../theme.js';
import { announce } from './announce.js';
import { MARK_BOX, MARK_PATH } from './logo-mark.js';

// Annonces vocales : le helper vit dans announce.js, on le réexporte ici pour les vues.
export { announce };

/** Logo : un C en porte de coffre, une carte dans son ouverture, à la couleur du thème. */
export function logoMark(size = 30) {
  const [x, y, w, h] = MARK_BOX;
  return `<svg class="logo__mark" viewBox="${x} ${y} ${w} ${h}" width="${Math.round((size * w) / h)}" height="${size}" aria-hidden="true">
    <path class="logo__front" fill-rule="evenodd" d="${MARK_PATH}"/>
  </svg>`;
}

export const logo = (cls = '') =>
  `<a class="logo ${cls}" href="#/" aria-label="${esc(BRAND.name)} — accueil">${logoMark()}<span class="logo__word">${esc(BRAND.name)}</span></a>`;

const NAV_MAIN = [
  { key: 'home', href: '#/', label: 'Accueil', icon: 'house' },
  { key: 'packs', href: '#/packs', label: 'Packs mystère', icon: 'package' },
  { key: 'evolution', href: '#/evolution', label: 'Évolution', icon: 'chevrons-up' },
  { key: 'cartes', href: '#/cartes', label: 'Cartes', icon: 'library' },
  { key: 'collection', href: '#/collection', label: 'Collection', icon: 'archive' },
  { key: 'albums', href: '#/albums', label: 'Albums', icon: 'list-checks' },
  { key: 'giveaways', href: '#/giveaways', label: 'Giveaways', icon: 'gift' },
  { key: 'recompenses', href: '#/recompenses', label: 'Récompenses', icon: 'hand-coins', dot: true },
  { key: 'classement', href: '#/classement', label: 'Classement', icon: 'trophy' },
];

const NAV_ACCOUNT = [
  { key: 'solde', href: '#/solde', label: 'Solde', icon: 'wallet' },
  { key: 'profil', href: '#/profil', label: 'Profil', icon: 'user' },
  { key: 'parametres', href: '#/parametres', label: 'Paramètres', icon: 'user-cog' },
];

/** Onglets de la barre mobile : les cinq destinations les plus utiles. */
const TABBAR = ['home', 'packs', 'evolution', 'collection', 'recompenses'];
// Libellés courts de la barre mobile : « Récompenses » (80 px) ne tient pas dans un onglet de 69 px, « Cashback » si ; « Bonus » est réservé au crédit à jouer (page Solde).
const SHORT = { packs: 'Packs', recompenses: 'Cashback' };

const navLink = (item, cls, label = item.label) =>
  `<a class="${cls}" href="${item.href}" data-nav="${item.key}">${icon(item.icon)}<span>${label}</span>${item.dot ? '<i class="nav-dot" data-daily-dot hidden role="img" aria-label="Cashback à encaisser"></i>' : ''}</a>`;

export function renderShell() {
  return `
  <div class="app" id="shell">
    <aside class="sidebar" id="sidebar" aria-label="Navigation principale">
      <div class="sidebar__head">
        ${logo()}
        <button class="btn btn--icon btn--ghost sidebar__close" type="button" data-action="nav-close" aria-label="Fermer le menu">${icon('x')}</button>
      </div>
      <nav class="sidebar__nav">
        <p class="nav-label">Jouer</p>
        ${NAV_MAIN.map((i) => navLink(i, 'nav-item')).join('')}
        <p class="nav-label">Compte</p>
        ${NAV_ACCOUNT.map((i) => navLink(i, 'nav-item')).join('')}
      </nav>
      <div class="sidebar__foot">
        <a class="nav-item nav-item--plain" href="#/equite" data-nav="equite">${icon('shield-check')}<span>Équité prouvable</span></a>
        <button class="nav-item nav-item--plain" type="button" data-action="theme">${icon('palette')}<span>Thème : <strong data-theme-name>${esc(currentTheme().name)}</strong></span></button>
      </div>
    </aside>
    <div class="app__backdrop" data-action="nav-close" aria-hidden="true"></div>

    <div class="app__col">
      ${DEMO ? `<div class="demo-bar" role="region" aria-label="Version de démonstration">${icon('info', { size: 15 })}<span><strong>Version de démonstration</strong> · crédits fictifs, aucun paiement réel, aucune carte expédiée · ${RULES.minAge}+</span></div>` : ''}
      <header class="topbar">
        <button class="btn btn--icon btn--ghost topbar__menu" type="button" data-action="nav-open" aria-label="Ouvrir le menu" aria-controls="sidebar" aria-expanded="false">${icon('menu')}</button>
        ${logo('logo--topbar')}
        <button class="btn btn--icon btn--ghost topbar__search-open" type="button" data-action="search-open" aria-label="Rechercher une carte" aria-controls="topbar-search" aria-expanded="false">${icon('search')}</button>
        <form class="topbar__search" id="topbar-search" role="search" aria-label="Recherche rapide d'une carte" data-search>
          ${icon('search', { size: 17 })}
          <input type="search" name="q" placeholder="Rechercher une carte" aria-label="Rechercher une carte" autocomplete="off" enterkeyhint="search">
          <button class="btn btn--icon btn--ghost btn--sm topbar__search-close" type="button" data-action="search-close" aria-label="Fermer la recherche">${icon('x', { size: 18 })}</button>
        </form>
        <span class="topbar__spacer"></span>
        <div class="topbar__account" id="topbar-account"></div>
      </header>
      <div class="statusbar" id="statusbar"></div>
      <main id="main" class="view" tabindex="-1"></main>
      ${renderFooter()}
    </div>

    <nav class="tabbar" aria-label="Navigation rapide">
      ${TABBAR.map((key) => NAV_MAIN.find((i) => i.key === key)).map((i) => navLink(i, 'tabbar__item', SHORT[i.key] || i.label)).join('')}
    </nav>
  </div>`;
}

/** Les coordonnées de la société sont encore des gabarits : on ne les affiche pas tels quels. */
const isTemplate = (text) => /^\[.*\]$/.test(String(text || '').trim()) || /@exemple\./.test(String(text || ''));

/** Dernière ligne du pied de page : société et contact, ou mention de démonstration tant qu'ils ne sont pas renseignés. */
function legalLine(year) {
  if (isTemplate(BRAND.company) || isTemplate(BRAND.email)) {
    return `© ${year} ${esc(BRAND.name)} · Site de démonstration, société fictive · <a href="#/contact">Contact</a>`;
  }
  return `© ${year} ${esc(BRAND.name)} · ${esc(BRAND.company)} · <a href="mailto:${esc(BRAND.email)}">${esc(BRAND.email)}</a>`;
}

function renderFooter() {
  const year = new Date().getFullYear();
  return `
  <footer class="footer">
    <div class="footer__grid">
      <div class="footer__brand">
        ${logo()}
        <p>${esc(BRAND.baseline)}<br>Un pack ne donne que des cartes du coffre, et chaque carte affiche sa probabilité.</p>
      </div>
      <div>
        <h2 class="footer__title">Jouer</h2>
        <a href="#/packs">Packs mystère</a>
        <a href="#/evolution">Évolution</a>
        <a href="#/cartes">Cartes</a>
        <a href="#/giveaways">Giveaways</a>
        <a href="#/recompenses">Cashback et badges</a>
        <a href="#/classement">Classement</a>
      </div>
      <div>
        <h2 class="footer__title">Confiance</h2>
        <a href="#/regles">Règles du jeu</a>
        <a href="#/equite">Équité prouvable</a>
        <a href="#/transparence">Transparence et jeu responsable</a>
        <a href="#/faq">FAQ</a>
        <a href="#/contact">Contact</a>
        <a href="#/admin">Espace admin</a>
      </div>
      <div>
        <h2 class="footer__title">Légal</h2>
        <a href="#/legal/cgv">Conditions générales de vente</a>
        <a href="#/legal/cgu">Conditions d'utilisation</a>
        <a href="#/legal/confidentialite">Politique de confidentialité</a>
        <a href="#/legal/mentions">Mentions légales</a>
      </div>
    </div>
    <div class="footer__legal">
      <p><span class="age-pill">${RULES.minAge}+</span> Réservé aux personnes majeures. Les jeux d'argent et de hasard peuvent être dangereux : pertes d'argent, conflits familiaux, addiction… Retrouve nos conseils sur <a href="https://www.joueurs-info-service.fr" target="_blank" rel="noopener noreferrer">joueurs-info-service.fr</a> (09 74 75 13 13, appel non surtaxé).</p>
      <p>Site de démonstration : aucun argent réel, rien n'est vendu. Site indépendant : ni édité, ni approuvé, ni parrainé par The Pokémon Company, Nintendo, Creatures Inc. ou GAME FREAK inc. Pokémon et les noms des cartes sont des marques de leurs titulaires, cités pour désigner les cartes. Les packs sont composés par le site : ce ne sont pas des produits officiels. Visuels : pokemontcg.io. Cotes indicatives.</p>
      <p>${legalLine(year)}</p>
    </div>
  </footer>`;
}

/** Zone compte de la barre haute : badge, solde et avatar, ou boutons de connexion. */
export function renderAccount() {
  if (!isLoggedIn()) {
    // Sur petit écran, « Connexion » se réduit à son icône (le texte reste lu par les lecteurs d'écran).
    return `<a class="btn btn--ghost topbar__login" href="#/connexion">${icon('log-in', { size: 18 })}<span class="topbar__login-text">Connexion</span></a>
            <a class="btn btn--primary" href="#/connexion?mode=inscription">Inscription</a>`;
  }
  const { user, balance, xp } = getState();
  const { current, next, ratio } = badgeProgress();
  return `<a class="xp" href="#/recompenses" title="${esc(current.name)} · ${num(Math.floor(xp))} XP${next ? ` · prochain badge à ${num(next.xp)} XP` : ''}" aria-label="${esc(current.name)}, ${num(Math.floor(xp))} XP">
            <span class="xp__ring" style="--p:${Math.round(ratio * 100)}">${icon(current.icon, { size: 16 })}</span>
          </a>
          <a class="balance" href="#/solde" title="Mon solde" aria-label="Solde : ${esc(eur(balance))}">${icon('wallet', { size: 18 })}<strong>${eur(balance)}</strong></a>
          <button class="btn btn--primary btn--sm topbar__topup" type="button" data-action="topup" aria-label="Recharger">${icon('plus', { size: 16 })}<span>Recharger</span></button>
          <a class="avatar" href="#/profil" title="${esc(user.pseudo)}" aria-label="${esc(initials(user.pseudo))} · Mon profil">${esc(initials(user.pseudo))}</a>`;
}

/** Pastille « cashback à encaisser » dans la navigation. */
export function paintDailyDot() {
  const show = isLoggedIn() && cashbackAvailable();
  document.querySelectorAll('[data-daily-dot]').forEach((el) => {
    el.hidden = !show;
  });
}

/** Surligne l'entrée de navigation correspondant à la page courante. */
export function setActiveNav(key) {
  document.querySelectorAll('[data-nav]').forEach((a) => {
    const active = a.dataset.nav === key;
    a.classList.toggle('is-active', active);
    if (active) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
}
