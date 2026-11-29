// Profil : identité du compte démo, bilan de la semaine, vitrine et chiffres clés.
//
// Pas de vitrine de la dépense : le rang affiché est celui du classement Collection, et seulement si
// le joueur a choisi d'apparaître dans les classements. La vitrine de cartes se compose à la main.

import { bilan, periodStart } from '../bilan-calc.js';
import { cardById, cardRef } from '../catalog.js';
import { bilan as bilanCollection, rarityOf } from '../collection-lib.js';
import { heldCards } from '../collection-stats.js';
import { achievementById } from '../data/achievements.js';
import { SHOWCASE_MAX } from '../retention.js';
import { myCollectionRank } from '../ranking.js';
import { dateFr, esc, eur, initials, num, pctFine, plural } from '../format.js';
import { icon } from '../icons.js';
import { OWNED, badgeProgress, buybackOf, getState, retention, setShowcase, stats } from '../store.js';
import { pageHead, statTile } from '../ui/blocks.js';
import { cardImage, cardTile, rarityBadge } from '../ui/card.js';
import { openModal, toast } from '../ui/modal.js';
import { openShare } from '../ui/share.js';

const signed = (cents) => `${cents >= 0 ? '+' : '−'}${eur(Math.abs(cents))}`;

/** Cartes de la vitrine encore possédées (une carte revendue ou perdue en sort d'elle-même ; une carte livrée reste à toi). */
export function showcaseCards() {
  const { cards, pending } = getState();
  return retention()
    .showcase.map((uid) => cards.find((c) => c.uid === uid))
    .filter((c) => c && OWNED.includes(c.status) && !pending.includes(c.uid) && cardById(c.cardId));
}

/** Résumé des sept derniers jours, avec le lien vers le bilan complet. */
function weekPanel() {
  const state = getState();
  const now = Date.now();
  const b = bilan(state, { since: periodStart(7, now), until: now, buyback: (c) => buybackOf(c, now) });
  const quiet = !b.draws && !b.soldCount && !b.movements;
  return `<section class="panel panel--pad" data-week>
    <div class="section__head"><h2>${icon('calendar-check', { size: 22 })}<span>Ma semaine</span></h2><a class="btn btn--secondary btn--sm" href="#/bilan">Voir le bilan complet</a></div>
    ${
      quiet
        ? `<p class="muted">Rien à signaler sur les 7 derniers jours : aucun pack ouvert, aucune revente. C'est très bien aussi.</p>`
        : `<dl class="kv">
        <div><dt>Dépensé en packs</dt><dd>${eur(b.spent)} <span class="muted">· ${plural(b.draws, 'pack', 'packs')}</span></dd></div>
        <div><dt>Reçu en reventes</dt><dd>${eur(b.received)}</dd></div>
        <div><dt>Net de caisse</dt><dd><span class="${b.net >= 0 ? 'pos' : 'neg'}">${signed(b.net)}</span></dd></div>
        ${b.draws ? `<div><dt>Retour attendu · retour de tes tirages</dt><dd>${pctFine(b.expectedReturn)} · ${pctFine(b.drawnReturn)}</dd></div>` : ''}
        <div><dt>Jours d'activité</dt><dd>${num(b.activeDays)} sur 7</dd></div>
      </dl>
      ${b.hidden ? `<p class="small muted">${plural(b.hidden, 'carte à révéler n\'est', 'cartes à révéler ne sont')} pas comptée${b.hidden > 1 ? 's' : ''} avant la révélation.</p>` : ''}
      <p class="small muted">${b.draws && b.draws < 20 ? `Avec ${plural(b.draws, 'tirage', 'tirages')}, l'écart entre le retour attendu et le tien est surtout du hasard. ` : ''}Un simple décompte : aucun objectif, aucune récompense.</p>`
    }
  </section>`;
}

/**
 * « Ma meilleure carte » quand il n'y a aucune carte à montrer. Le message dit pourquoi : aucun pack ouvert, cartes encore
 * à révéler, ou cartes toutes revendues ou perdues en Évolution (des packs ont bien été ouverts, comme le dit la tuile
 * « Packs ouverts »).
 */
function bestEmpty(s, book) {
  if (s.packsOpened > 0) return `<p class="muted">Tu n'as plus de carte au coffre : celles que tu as ouvertes ont été revendues ou perdues en Évolution. <a href="#/collection">Voir ma collection</a> · <a href="#/packs">Ouvrir un pack</a></p>`;
  if (book.hidden > 0) return `<p class="muted">Ta meilleure carte s'affichera après la révélation. <a href="#/ouverture">Reprendre l'ouverture</a></p>`;
  return `<p class="muted">Tu n'as pas encore ouvert de pack. <a href="#/packs">Choisir un pack</a></p>`;
}

/** Vitrine : jusqu'à six cartes choisies à la main, chacune partageable en texte. */
function showcasePanel() {
  const cards = showcaseCards();
  const owned = heldCards(getState().cards, getState().pending);
  return `<section class="panel panel--pad" data-showcase>
    <div class="section__head"><h2>${icon('star', { size: 22 })}<span>Ma vitrine</span></h2><button class="btn btn--secondary btn--sm" type="button" data-edit-showcase ${owned.length ? '' : 'disabled'}>${icon('sliders-horizontal', { size: 15 })}${cards.length ? 'Modifier' : 'Choisir mes cartes'}</button></div>
    ${
      cards.length
        ? `<div class="tile-grid tile-grid--6 showcase">
            ${cards
              .map((c) => {
                const card = cardById(c.cardId);
                return `<div class="tile-wrap">${cardTile(card, { rarity: rarityOf(c), value: c.value })}<button class="btn btn--ghost btn--sm showcase__share" type="button" data-share="${esc(c.uid)}" aria-label="Partager ${esc(card.name)}">${icon('send', { size: 14 })}Partager</button></div>`;
              })
              .join('')}
          </div>`
        : `<p class="muted">${owned.length ? `Épingle jusqu'à ${SHOWCASE_MAX} cartes que tu aimes montrer. Aucune n'est mise en vente ni visible par d'autres joueurs : la vitrine reste sur ton appareil.` : "Ta vitrine se remplira avec les cartes de ton coffre. Tu n'as pas encore de carte à y mettre."}</p>`
    }
  </section>`;
}

/** Fenêtre de choix des cartes de la vitrine : six au plus, cochées à la main. */
function openShowcasePicker(rerender) {
  const state = getState();
  const owned = heldCards(state.cards, state.pending)
    .filter((c) => cardById(c.cardId))
    .sort((a, b) => b.value - a.value)
    .slice(0, 120);
  const picked = new Set(showcaseCards().map((c) => c.uid));
  openModal({
    title: 'Ma vitrine',
    size: 'lg',
    body: `<p class="muted small">Coche jusqu'à ${SHOWCASE_MAX} cartes. <strong data-pin-count aria-live="polite"></strong></p>
      <div class="tile-grid">${owned
        .map(
          (c) => `<div class="tile-wrap" data-pin-wrap="${esc(c.uid)}">
            <label class="tile-check"><input type="checkbox" data-pin="${esc(c.uid)}" aria-label="Épingler ${esc(cardById(c.cardId).name)}" ${picked.has(c.uid) ? 'checked' : ''}></label>
            ${cardTile(cardById(c.cardId), { rarity: rarityOf(c), value: c.value })}
          </div>`,
        )
        .join('')}</div>`,
    footer: `<button class="btn btn--secondary" type="button" data-close>Annuler</button>
             <button class="btn btn--primary" type="button" data-pin-save>Enregistrer la vitrine</button>`,
    onMount(el, close) {
      const count = el.querySelector('[data-pin-count]');
      const boxes = [...el.querySelectorAll('[data-pin]')];
      const paint = () => {
        const n = boxes.filter((b) => b.checked).length;
        count.textContent = `${n} sur ${SHOWCASE_MAX} choisie${n > 1 ? 's' : ''}.`;
        boxes.forEach((b) => {
          b.disabled = !b.checked && n >= SHOWCASE_MAX;
          b.closest('.tile-wrap').classList.toggle('is-selected', b.checked);
        });
      };
      el.addEventListener('change', (e) => e.target.matches('[data-pin]') && paint());
      paint();
      el.querySelector('[data-pin-save]').addEventListener('click', () => {
        const res = setShowcase(boxes.filter((b) => b.checked).map((b) => b.dataset.pin));
        if (!res.ok) {
          toast(res.message, 'error');
          return;
        }
        toast('Vitrine enregistrée.', 'success');
        close();
        rerender();
      });
    },
  });
}

export default {
  nav: 'profil',
  title: 'Mon profil',
  auth: true,
  render() {
    const { user, xp } = getState();
    const badge = badgeProgress().current;
    const s = stats();
    const best = s.best ? cardById(s.best.cardId) : null;
    // Écart honnête : les cartes encore au coffre comptent pour leur rachat (voir l'onglet Bilan de la collection).
    const book = bilanCollection();
    const net = book.gap;
    const title = retention().title ? achievementById(retention().title)?.title : '';
    const rank = myCollectionRank('species');

    return `
    ${pageHead({ icon: 'user', title: 'Mon profil' })}

    <section class="panel profile">
      <span class="avatar avatar--xl" aria-hidden="true">${esc(initials(user.pseudo))}</span>
      <div class="profile__id">
        <h2>${esc(user.pseudo)}</h2>
        ${title ? `<p class="profile__title" data-title>${icon('award', { size: 15 })}${esc(title)}</p>` : ''}
        <p class="muted">Compte démo créé le ${dateFr(user.since)}</p>
        <p class="profile__badges">
          ${rank ? `<span class="badge badge--info" title="Rang dans le classement Collection, calculé face à des joueurs fictifs">${icon('trophy', { size: 13 })}#${num(rank)} en collection · simulé</span>` : ''}
          <a class="badge badge--info" href="#/recompenses">${icon(badge.icon, { size: 13 })}${esc(badge.name)} · ${num(Math.floor(xp))} XP</a>
        </p>
      </div>
      <div class="profile__actions">
        <a class="btn btn--secondary" href="#/parametres">${icon('user-cog', { size: 16 })}Paramètres</a>
        <button class="btn btn--ghost" type="button" data-action="logout">${icon('log-out', { size: 16 })}Se déconnecter</button>
      </div>
    </section>

    ${weekPanel()}

    <div class="stats stats--4">
      ${statTile({ iconName: 'package-open', label: 'Packs ouverts', value: num(s.packsOpened) })}
      ${statTile({ iconName: 'vault', label: 'Cartes au coffre', value: num(s.vaultCount), hint: `${eur(s.vaultValue)} de cote · ${eur(book.vault)} au rachat` })}
      ${statTile({ iconName: 'arrow-up-right', label: 'Dépensé en packs', value: eur(book.spent), hint: book.hidden ? `sans ${plural(book.hidden, 'carte à révéler', 'cartes à révéler')}` : '' })}
      ${statTile({ iconName: 'arrow-down-left', label: 'Reçu en reventes', value: eur(s.received), hint: `écart avec la dépense (reçu + rachat du coffre − dépensé) : ${signed(net)}${book.shipped ? ` · ${eur(book.shipped)} de cartes expédiées non comptées` : ''}` })}
    </div>

    ${showcasePanel()}

    <section class="panel panel--pad">
      <div class="section__head"><h2>${icon('star', { size: 22 })}<span>Ma meilleure carte</span></h2></div>
      ${
        best
          ? `<div class="best" data-rarity="${esc(rarityOf(s.best))}">
              <span class="best__img">${cardImage(best, { hi: true })}</span>
              <div>
                ${rarityBadge(rarityOf(s.best), 'badge--lg')}
                <h3>${esc(best.name)}</h3>
                <p class="muted">${esc(best.set)} · ${esc(cardRef(best))}</p>
                <p class="best__value">${eur(s.best.value)}</p>
                <div class="profile__actions">
                  <a class="btn btn--secondary" href="#/collection">${icon('archive', { size: 16 })}Voir ma collection</a>
                  <button class="btn btn--ghost" type="button" data-share="${esc(s.best.uid)}">${icon('send', { size: 16 })}Partager</button>
                </div>
              </div>
            </div>`
          : bestEmpty(s, book)
      }
    </section>

    <div class="grid-2">
      <a class="panel panel--pad link-card" href="#/solde">${icon('wallet', { size: 22 })}<span><strong>Mon solde</strong><small>Recharges, reventes et mouvements</small></span>${icon('chevron-right', { size: 18 })}</a>
      <a class="panel panel--pad link-card" href="#/bilan">${icon('calendar-check', { size: 22 })}<span><strong>Mon bilan</strong><small>Dépensé, reçu, réel contre attendu, export</small></span>${icon('chevron-right', { size: 18 })}</a>
      <a class="panel panel--pad link-card" href="#/livraisons">${icon('truck', { size: 22 })}<span><strong>Mes livraisons</strong><small>Suivre mes demandes d'envoi</small></span>${icon('chevron-right', { size: 18 })}</a>
    </div>`;
  },
  mount(root, { rerender }) {
    const onClick = (e) => {
      if (e.target.closest('[data-edit-showcase]')) {
        openShowcasePicker(rerender);
        return;
      }
      const share = e.target.closest('[data-share]');
      if (share) {
        const owned = getState().cards.find((c) => c.uid === share.dataset.share);
        if (owned) openShare(owned);
      }
    };
    root.addEventListener('click', onClick);
    return () => root.removeEventListener('click', onClick);
  },
};
