// Détail d'un giveaway : participation gratuite, chance du joueur, tirage vérifiable, résultat, lots.
//
// Trois moments : en cours (les tickets comptent), clos (la liste est figée, le tirage a lieu à la date
// annoncée), tiré (gagnants affichés et recalculables). Aucune date ne s'affiche en compte à rebours.

import { cardRef } from '../catalog.js';
import { giveawayActivity } from '../data/community.js';
import { giveawayById } from '../data/giveaways.js';
import { packBySlug } from '../data/packs.js';
import { ago, dateFr, esc, eur, eurShort, num, pct, plural } from '../format.js';
import { icon } from '../icons.js';
import { inclusionPath, PROCEDURE_VERSION, ticketRanges, verifyInclusion, verifyProof } from '../giveaway-draw.js';
import { giveawayContext } from '../giveaway-state.js';
import { giveawayBlock, isLoggedIn, noteSeen, updateGiveaway } from '../store.js';
import { emptyState, note, sectionHead } from '../ui/blocks.js';
import { cardImage } from '../ui/card.js';
import { toast } from '../ui/modal.js';
import { copyText, dayTime, inWords, oneIn } from '../ui/retention.js';
import { holdNote, watchSuspension } from '../ui/statusbar.js';

const ACTIVITY = {
  join: { icon: 'user-plus', text: () => 'a pris son ticket gratuit' },
  open: { icon: 'package', text: (g) => `a ouvert un ${packBySlug(g.pack)?.name || 'pack'}` },
};

const short = (hex) => `${hex.slice(0, 12)}…${hex.slice(-8)}`;

/** Ticket gratuit, tickets de packs et chance : le cœur de la page pendant le giveaway. */
function chancePanel(g, ctx) {
  const pack = packBySlug(g.pack);
  const { entry, odds } = ctx;
  const perTicket = ctx.valuePerTicket;
  if (!isLoggedIn()) {
    return `<section class="panel panel--pad" data-chance>
      ${sectionHead('Ta chance', { iconName: 'ticket' })}
      <p>Un ticket gratuit par compte, sans rien acheter. Il pèse autant qu'un ticket de pack : chaque ticket a la même chance, acheter n'en change pas la valeur, seulement le nombre.</p>
      <a class="btn btn--primary" href="#/connexion?redirect=${encodeURIComponent(`/giveaways/${g.id}`)}">${icon('gift', { size: 18 })}Participer gratuitement</a>
    </section>`;
  }
  // Pause ou exclusion : le ticket gratuit ne se prend pas. Le bouton est désactivé et la raison écrite dessous.
  const held = entry.joined ? null : giveawayBlock();
  const rows = `<ul class="conds">
      <li class="cond ${entry.joined ? 'is-done' : ''}"><span class="cond__ico">${icon(entry.joined ? 'circle-check' : 'ticket', { size: 18 })}</span>
        <span class="cond__label">Ticket gratuit <span class="muted">· aucun achat</span></span>
        ${entry.joined ? '<strong>1</strong>' : `<button class="btn btn--primary btn--sm" type="button" data-join${held ? ' disabled aria-describedby="join-hold"' : ''}>Prendre mon ticket</button>`}</li>
      <li class="cond ${entry.packs ? 'is-done' : ''}"><span class="cond__ico">${icon(entry.packs ? 'circle-check' : 'package', { size: 18 })}</span>
        <span class="cond__label">Tickets de packs <span class="muted">· ${esc(pack?.name || 'pack')}, ${pack ? eur(pack.price) : ''} chacun</span></span>
        <strong>${num(entry.packs)}</strong></li>
    </ul>
    ${held ? holdNote(held, 'join-hold') : ''}`;
  const chance = odds
    ? `<div class="odds-box" data-odds>
        <p class="odds-box__big"><strong>${oneIn(odds.first)}</strong><span>pour le 1er lot</span></p>
        <p class="muted">Tu as <strong>${num(odds.tickets)} ticket${odds.tickets > 1 ? 's' : ''}</strong> sur <strong>${num(odds.total)}</strong>${ctx.lots.length > 1 ? `. Chance de gagner au moins un des <strong>${ctx.lots.length} lots</strong> débloqués à ce jour : <strong>${(odds.atLeastOne * 100).toLocaleString('fr-FR', { maximumFractionDigits: odds.atLeastOne < 0.1 ? 2 : 1 })} %</strong> (un seul lot par joueur).` : '.'}</p>
      </div>`
    : `<p class="muted">Prends ton ticket gratuit pour entrer dans le tirage. Sans ticket, tu n'as aucune chance : rien n'est fait à ta place.</p>`;
  return `<section class="panel panel--pad" data-chance>
    ${sectionHead('Ta chance', { iconName: 'ticket' })}
    ${rows}
    ${chance}
    <p class="small muted">En moyenne, un ticket vaut <strong>${eur(Math.round(perTicket))}</strong> de lots (les lots tirés répartis sur les ${num(ctx.totalTickets)} tickets, cotes indicatives). Un ${esc(pack?.name || 'pack')} coûte ${pack ? eur(pack.price) : ''} : le ticket qu'il ajoute n'est pas ce qui le justifie, regarde d'abord <a href="#/packs/${esc(g.pack)}">sa table de tirage</a>. Les tickets de packs s'ajoutent à l'achat, sans que tu aies rien à faire.</p>
  </section>`;
}

/** Le principe du tirage, avec le texte exact du calcul pour le refaire avec n'importe quel outil. */
function procedureText(g, ctx) {
  return `<details class="acc"><summary><span>Refaire le calcul soi-même</span>${icon('chevron-down', { size: 18 })}</summary>
    <div class="acc__body prose">
      <ol>
        <li>Chaque participant a des tickets : <strong>un ticket gratuit</strong> et <strong>un ticket par pack ${esc(packBySlug(g.pack)?.short || '')}</strong> ouvert pendant le mois. Tous les tickets pèsent pareil.</li>
        <li>À la clôture, les participants sont triés par pseudo (ordre des codes, pas de langue) et leurs tickets numérotés à la suite : chacun reçoit une plage <code>[de, à[</code>. La <strong>racine</strong> est la racine d'un arbre SHA-256 de ces plages : feuille = <code>SHA256("feuille:pseudo:de-à")</code>, nœud = <code>SHA256("noeud:" + gauche + droite)</code> ; un nœud sans voisin monte tel quel.</li>
        <li>La <strong>graine</strong> est une chaîne de 64 caractères hexadécimaux, lue comme du texte. Son empreinte <code>SHA256(graine)</code> est publiée dès l'ouverture : <code>${esc(short(ctx.commit))}</code>.</li>
        <li>Le lot de rang <em>r</em> (0 pour le plus coté) va au ticket de position <code>n mod N</code> dans la liste des tickets restants, où <em>N</em> est leur nombre et <em>n</em> les 13 premiers chiffres hexadécimaux de <code>HMAC-SHA256(clé = graine, message = "giveaway:${esc(g.id)}:racine:r")</code>, lus comme un entier. Le gagnant perd tous ses tickets : il ne gagne qu'un lot.</li>
        <li>Seuls les lots <strong>débloqués par la cagnotte</strong> à la clôture sont tirés.</li>
      </ol>
      <p class="small muted">Avec OpenSSL, par exemple : <code>printf '%s' 'giveaway:${esc(g.id)}:RACINE:0' | openssl dgst -sha256 -hmac 'GRAINE'</code> (la clé est la graine écrite en hexadécimal, <em>sans</em> la décoder). Version de la procédure : ${PROCEDURE_VERSION}.</p>
    </div></details>`;
}

/** Tirage : empreinte avant, liste figée à la clôture, gagnants après. */
function drawPanel(g, ctx) {
  const { phase, proof } = ctx;
  const when = `<strong>${dayTime(g.drawAt)}</strong>`;
  let body = '';
  if (phase === 'active') {
    body = `<p>Le tirage a lieu le ${when}, après la clôture du ${dayTime(g.end)}. Avant, voici ce qui est déjà publié : l'<strong>empreinte de la graine</strong>, qui ne permet pas de la retrouver mais empêche d'en changer.</p>
      <dl class="kv kv--stack"><div><dt>${icon('fingerprint', { size: 15 })} Empreinte de la graine (SHA-256)</dt><dd><code>${esc(ctx.commit)}</code></dd></div></dl>
      <p class="small muted">À la clôture, la liste des tickets est figée et sa racine publiée ; la graine est révélée au tirage.</p>`;
  } else {
    const mine = ctx.user && ctx.entry.tickets > 0 ? proof.entries.findIndex((e) => e[0] === ctx.user.pseudo) : -1;
    const ranges = ticketRanges(proof.entries);
    const range = mine >= 0 ? ranges[mine] : null;
    const included = range ? verifyInclusion(range, inclusionPath(ranges, mine), proof.root) : false;
    body = `<dl class="kv kv--stack">
        <div><dt>${icon('fingerprint', { size: 15 })} Empreinte de la graine (SHA-256), publiée à l'ouverture</dt><dd><code>${esc(proof.commit)}</code></dd></div>
        <div><dt>${icon('hash', { size: 15 })} Racine des ${num(proof.total)} tickets, figée à la clôture</dt><dd><code>${esc(proof.root)}</code></dd></div>
        ${range ? `<div><dt>${icon('ticket', { size: 15 })} Tes tickets</dt><dd>n° ${num(range.from)} à ${num(range.to - 1)} · ${included ? '<span class="pos">preuve d\'inclusion vérifiée</span>' : '<span class="neg">preuve d\'inclusion en échec</span>'}</dd></div>` : ''}
      </dl>`;
    if (phase === 'closed') {
      body += `<p>Le tirage aura lieu le ${when} (${inWords(g.drawAt)}). La liste est figée : plus aucun ticket ne peut s'y ajouter ni en sortir sans que la racine change. La graine sera révélée à ce moment.</p>`;
    } else {
      body += `<dl class="kv kv--stack"><div><dt>${icon('key-round', { size: 15 })} Graine révélée au tirage</dt><dd><code>${esc(proof.seed)}</code></dd></div></dl>
        <div class="draw__actions">
          <button class="btn btn--primary" type="button" data-verify-draw>${icon('scan-face', { size: 16 })}Vérifier le tirage</button>
          <button class="btn btn--secondary" type="button" data-copy-proof>${icon('file-text', { size: 16 })}Copier la preuve (texte)</button>
        </div>
        <div class="draw__out" data-draw-out aria-live="polite" hidden></div>`;
    }
  }
  return `<section class="panel panel--pad" data-draw>
    ${sectionHead('Tirage vérifiable', { iconName: 'shield-check' })}
    ${body}
    ${note("Démonstration : sans serveur, la graine est dérivée de l'identifiant du giveaway (elle est donc lisible d'avance) et les participants sont simulés. Ce qui est réel et testable, c'est la procédure : mêmes données, même résultat, et le moindre ticket modifié change la racine et les gagnants. Sur un vrai service, la graine resterait secrète jusqu'au tirage et l'empreinte serait publiée avant l'ouverture.", 'demo')}
    ${procedureText(g, ctx)}
  </section>`;
}

/** Résultats : lot par lot, avec le gagnant. Seul le joueur est un gagnant « réel » de la démo, et son gain est fictif. */
function resultsPanel(g, ctx) {
  const { proof, user, myRank } = ctx;
  const lotById = new Map(g.lots.map((c) => [c.id, c]));
  const verdict = !user
    ? ''
    : ctx.tooLate
      ? `<p class="join__status">${icon('info', { size: 18 })}Ton compte a été créé après la clôture de ce giveaway : tu n'y participais pas.</p>`
      : ctx.entry.tickets === 0
        ? `<p class="join__status">${icon('info', { size: 18 })}Tu n'avais aucun ticket sur ce giveaway.</p>`
        : myRank
          ? `<p class="join__status is-ok">${icon('badge-check', { size: 18 })}Tu as remporté le lot n° ${myRank} : ${esc(lotById.get(proof.winners[myRank - 1].lot)?.name || '')}. C'est un gain fictif : rien n'est ajouté à ton coffre et aucune carte n'est expédiée.</p>`
          : `<p class="join__status">${icon('info', { size: 18 })}Tu avais ${num(ctx.entry.tickets)} ticket${ctx.entry.tickets > 1 ? 's' : ''} sur ${num(proof.total)}, soit ${oneIn(ctx.entry.tickets / proof.total)} pour le 1er lot : pas de lot cette fois.</p>`;
  return `<section class="panel panel--pad" data-results>
    ${sectionHead('Résultats', { iconName: 'award', note: 'Participants simulés' })}
    ${verdict}
    <ol class="winners">
      ${proof.winners
        .map((w) => {
          const card = lotById.get(w.lot);
          const me = user && w.pseudo === user.pseudo;
          return `<li class="${me ? 'is-me' : ''}"><span class="winners__rank">${w.rank}</span><span class="winners__who">${esc(w.pseudo)}${me ? '<span class="badge badge--me">Toi</span>' : ' <span class="muted small">simulé</span>'}</span><span class="muted">${esc(card?.name || '')} · ${eur(card?.value || 0)}</span></li>`;
        })
        .join('')}
    </ol>
    ${g.lots.length > proof.lots.length ? `<p class="small muted">${g.lots.length - proof.lots.length} lot${g.lots.length - proof.lots.length > 1 ? 's' : ''} non débloqué${g.lots.length - proof.lots.length > 1 ? 's' : ''} à la clôture : ${g.lots.length - proof.lots.length > 1 ? 'ils ne sont pas tirés' : "il n'est pas tiré"}.</p>` : ''}
  </section>`;
}

/** Cagnotte : ce que les ventes du pack ont déjà financé, et ce qu'il manque pour le lot suivant. */
function poolPanel(g, pool) {
  const pack = packBySlug(g.pack);
  const ratio = Math.min(100, Math.round((pool.pool / g.total) * 100));
  return `<section class="panel panel--pad">
    ${sectionHead('Cagnotte', { iconName: 'trending-up', note: 'Ventes simulées' })}
    <p class="pool__amount"><strong>${eur(pool.pool)}</strong> <span class="muted">sur ${eur(g.total)}</span></p>
    <div class="xpbar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${ratio}" aria-label="Cagnotte du giveaway"><span class="xpbar__fill" style="width:${ratio}%"></span></div>
    <p class="muted">${pct(g.fundRate * 100)} du prix de chaque ${esc(pack.name)} vendu alimente la cagnotte, soit ${eur(Math.round(pool.perTicket))} par pack. Les lots se débloquent du plus petit au plus gros : <strong>${pool.unlocked} sur ${g.lots.length}</strong> à ce jour, pour ${num(pool.tickets)} packs vendus. Une fois tous les lots débloqués, la cagnotte ne grossit plus : le surplus n'est pas reporté sur le giveaway suivant, chaque mois repart de ses seules ventes.</p>
    ${pool.next ? `<p class="pool__next">${icon('lock', { size: 16 })}<span>Prochain lot : <strong>${esc(pool.next.card.name)}</strong> (${eur(pool.next.card.value)}), dans <strong>${num(pool.next.missing)} pack${pool.next.missing > 1 ? 's' : ''}</strong>.</span></p>` : `<p class="pool__next is-full">${icon('circle-check', { size: 16 })}<span>Tous les lots sont débloqués.</span></p>`}
  </section>`;
}

export default {
  nav: 'giveaways',
  title: (ctx) => {
    const g = giveawayById(ctx.params.id);
    return g ? `${g.title} · ${g.month}` : 'Giveaway introuvable';
  },
  render({ params }) {
    const now = Date.now();
    const g = giveawayById(params.id, now);
    if (!g) return emptyState({ iconName: 'gift', title: 'Giveaway introuvable', action: '<a class="btn btn--primary" href="#/giveaways">Tous les giveaways</a>' });
    // Les lots d'un giveaway en cours sont des cartes du coffre : sans carte éligible (coffre vidé, inventaire réel
    // sans Feu de 40 à 220 €), il n'y a rien à tirer. On le dit au lieu de planter sur « 1er lot ».
    if (!g.lots.length) {
      return emptyState({
        iconName: 'gift',
        title: 'Aucun lot au coffre pour ce giveaway',
        text: "Les lots d'un giveaway sont des cartes du coffre, et aucune carte éligible n'y est pour le moment : il n'y a rien à gagner, donc le ticket gratuit n'est pas proposé. Les lots reviennent dès qu'une carte éligible rejoint le coffre.",
        action: '<a class="btn btn--primary" href="#/giveaways">Tous les giveaways</a>',
      });
    }
    const ctx = giveawayContext(g, now);
    const active = ctx.phase === 'active';
    const [first, ...rest] = g.lots;
    const feed = active ? giveawayActivity(g, 14, now) : [];
    const { pool } = ctx;
    const locked = (card) => pool.funded && pool.need.get(card.id) > pool.tickets;
    const lockTag = (card) => (locked(card) ? `<span class="lot__lock">${icon('lock', { size: 13 })}à ${num(pool.need.get(card.id))} packs</span>` : '');
    const status = active
      ? `Clôture ${inWords(g.end, now)} (le ${dayTime(g.end)}), tirage le ${dayTime(g.drawAt)}.`
      : ctx.phase === 'closed'
        ? `Clos le ${dateFr(g.end)} · tirage le ${dayTime(g.drawAt)}.`
        : `Clos le ${dateFr(g.end)} · tiré le ${dayTime(g.drawAt)}.`;

    return `
    <a class="back-link" href="#/giveaways">${icon('arrow-left', { size: 16 })}Tous les giveaways</a>

    <header class="gw-hero">
      <div class="gw-hero__cards" aria-hidden="true">${g.lots.slice(0, 5).map((c) => cardImage(c, { lazy: false })).join('')}</div>
      <h1>${esc(g.title)} <span class="gw-hero__month">${esc(g.month)}</span></h1>
      <p class="page-head__lead">${esc(g.intro)}</p>
      <p class="gw-hero__when">${icon('calendar', { size: 16 })}${status}</p>
    </header>

    <div class="stats">
      <div class="stat"><span class="stat__label">${icon('circle-dollar-sign', { size: 16 })}${pool.funded ? 'Lots débloqués' : 'Valeur totale'}</span><strong class="stat__value">${eurShort(ctx.lotsValue)}</strong>${pool.funded ? `<span class="stat__hint">sur ${eurShort(g.total)} possibles (${plural(pool.unlocked, 'lot', 'lots')} sur ${g.lots.length}) · ventes simulées</span>` : ''}</div>
      <div class="stat"><span class="stat__label">${icon('users', { size: 16 })}Participants</span><strong class="stat__value">${num(ctx.participants)}</strong><span class="stat__hint">simulés${ctx.entry.tickets ? ' + toi' : ''} · ${num(ctx.sim.participants - ctx.sim.buyers)} sans acheter</span></div>
      <div class="stat"><span class="stat__label">${icon('ticket', { size: 16 })}Tickets</span><strong class="stat__value">${num(ctx.totalTickets)}</strong><span class="stat__hint">${num(ctx.sim.participants)} gratuits + ${num(ctx.sim.packs)} de packs (simulés)${ctx.entry.tickets ? (ctx.entry.tickets > 1 ? ` + tes ${num(ctx.entry.tickets)}` : ' + ton ticket') : ''}</span></div>
    </div>

    ${active ? chancePanel(g, ctx) : ''}
    ${ctx.phase === 'drawn' ? resultsPanel(g, ctx) : ''}
    ${!active && ctx.phase !== 'drawn' ? resultsWaiting(g, ctx) : ''}
    ${active && pool.funded ? poolPanel(g, pool) : ''}
    ${drawPanel(g, ctx)}

    ${
      active
        ? `<section class="panel panel--pad">
            ${sectionHead('Activité en direct', { iconName: 'activity', note: 'Flux simulé' })}
            <ul class="feed">
              ${feed.map((ev) => `<li class="feed__row">${icon(ACTIVITY[ev.type].icon, { size: 16 })}<span><strong>${esc(ev.pseudo)}</strong> ${ACTIVITY[ev.type].text(g)}</span><time>${ago(ev.at, now)}</time></li>`).join('')}
            </ul>
          </section>`
        : ''
    }

    <section class="panel panel--pad">
      ${sectionHead(pool.funded ? `Jusqu'à ${plural(g.lots.length, 'lot', 'lots')} à gagner` : `${plural(g.lots.length, 'lot', 'lots')} à gagner`, { iconName: 'trophy' })}
      <article class="lot-first ${locked(first) ? 'is-locked' : ''}">
        <span class="lot-first__img">${cardImage(first, { hi: true })}</span>
        <div>
          <span class="badge badge--gold">${icon('trophy', { size: 13 })}1er lot</span>
          <h3>${esc(first.name)} <span class="muted">${esc(cardRef(first))}</span></h3>
          <p class="muted">${esc(first.set)}</p>
          <p class="lot-first__value">${eur(first.value)}</p>
          ${lockTag(first)}
        </div>
      </article>
      <div class="lots">
        ${rest
          .map(
            (c, i) => `<article class="lot ${locked(c) ? 'is-locked' : ''}">
              ${cardImage(c)}
              <span class="lot__rank">Lot n°${i + 2}</span>
              <span class="lot__name">${esc(c.name)}</span>
              <span class="lot__value">${eur(c.value)}</span>
              <span class="lot__set">${esc(c.set)}</span>
              ${lockTag(c)}
            </article>`,
          )
          .join('')}
      </div>
      <p class="muted small center">${pool.funded ? 'Seuls les lots débloqués à la clôture sont tirés au sort.' : `${plural(g.lots.length, 'lot', 'lots')} au total.`} Cotes indicatives. Les lots sont fictifs : aucune carte n'est expédiée.</p>
    </section>`;
  },
  mount(root, { params, rerender }) {
    let busy = false;
    const onClick = async (e) => {
      if (e.target.closest('[data-join]')) {
        const res = updateGiveaway(params.id, { joined: true });
        if (!res.ok) {
          toast(res.message, 'error');
          return;
        }
        toast('Ton ticket gratuit est pris : tu es dans le tirage.', 'success');
        rerender();
        return;
      }
      const g = giveawayById(params.id);
      if (!g) return;
      if (e.target.closest('[data-verify-draw]') && !busy) {
        busy = true;
        const ctx = giveawayContext(g);
        // On recalcule à partir de la seule preuve : liste de tickets, graine, lots.
        const unlocked = new Set(ctx.lots.map((c) => c.id));
        const result = verifyProof(JSON.parse(JSON.stringify(ctx.proof)), { commit: ctx.commit, unlocked });
        const out = root.querySelector('[data-draw-out]');
        out.hidden = false;
        out.innerHTML = `<p class="draw__verdict ${result.ok ? 'is-ok' : 'is-fail'}">${icon(result.ok ? 'badge-check' : 'circle-alert', { size: 20 })}<strong>${result.ok ? 'Conforme' : 'Écart constaté'}</strong></p>
          <ul class="checks">${result.steps.map((s) => `<li class="${s.ok ? 'is-ok' : 'is-fail'}">${icon(s.ok ? 'circle-check' : 'circle-x', { size: 16 })}<span>${esc(s.label)}</span></li>`).join('')}</ul>
          <p class="small muted">Recalculé dans ton navigateur, à partir de la liste des tickets, de la graine et des lots.</p>`;
        noteSeen('giveaway-verify');
        busy = false;
        return;
      }
      if (e.target.closest('[data-copy-proof]')) {
        const ctx = giveawayContext(g);
        const text = JSON.stringify(ctx.proof);
        if (await copyText(text)) toast('Preuve copiée : graine, liste des tickets, lots et gagnants.', 'success');
        else toast("Copie impossible ici : le navigateur n'a pas donné accès au presse-papiers.", 'error');
      }
    };
    root.addEventListener('click', onClick);
    // Pause ou exclusion qui commence ou se termine pendant que la page est ouverte : le bouton et sa raison se redessinent.
    const unwatch = watchSuspension(rerender);
    return () => {
      unwatch();
      root.removeEventListener('click', onClick);
    };
  },
};

/** Giveaway clos, tirage pas encore effectué : on dit quand, et on ne montre aucun gagnant. */
function resultsWaiting(g, ctx) {
  const { entry, user } = ctx;
  const mine = !user
    ? ''
    : ctx.tooLate
      ? 'Ton compte a été créé après la clôture : tu ne participes pas à ce tirage.'
      : entry.tickets
        ? `Tu as <strong>${num(entry.tickets)} ticket${entry.tickets > 1 ? 's' : ''}</strong> dans la liste figée${ctx.odds ? ` : ${oneIn(ctx.odds.first)} pour le 1er lot` : ''}.`
        : "Tu n'as aucun ticket sur ce giveaway.";
  return `<section class="panel panel--pad" data-results>
    ${sectionHead('Résultats', { iconName: 'award' })}
    <p><strong>Tirage le ${dayTime(g.drawAt)}</strong> (${inWords(g.drawAt)}). Aucun gagnant n'est affiché avant cette date.</p>
    ${mine ? `<p>${mine}</p>` : ''}
  </section>`;
}
