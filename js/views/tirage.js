// Reçu d'un tirage : ce qui a été tiré, avec quoi, et la vérification refaite en un clic.
// Adresse : #/equite/tirage/<numéro>?h=<début de l'empreinte de la graine serveur> (voir receiptPath dans js/fair.js).

import { cardById, packTable } from '../catalog.js';
import { rarityOf } from '../collection-lib.js';
import { packBySlug } from '../data/packs.js';
import { buildJournal, hasInclusionProof } from '../fair-check.js';
import { TICKETS, hmacHex, rollMessage, receiptPath } from '../fair.js';
import { dateTimeFr, esc, num, pctFine } from '../format.js';
import { icon } from '../icons.js';
import { getState, isLoggedIn, recordRollCheck, rollByReceipt } from '../store.js';
import { emptyState, note, pageHead } from '../ui/blocks.js';
import { cardBack, cardImage, rarityBadge } from '../ui/card.js';
import { copyText, downloadText } from '../ui/clipboard.js';
import { toast } from '../ui/modal.js';
import { isRollHidden, outcomeText, receiptText, rollOdds, rollState, rollTitle, stateBadge } from '../ui/roll-view.js';
import { verifyNow } from '../ui/verify-now.js';

/** Texte entre apostrophes pour un shell : une apostrophe dans le texte est fermée, protégée, rouverte. */
const shellQuote = (text) => `'${String(text).replace(/'/g, `'\\''`)}'`;

const CHECK_ICON = { true: ['circle-check', 'pos'], false: ['circle-alert', 'neg'], null: ['info', 'muted'] };

/**
 * Liste des contrôles : un par ligne, avec ce qui a été trouvé. Tant que la carte est à révéler, le contrôle de la plage
 * dit son verdict sans citer la plage : elle désigne la carte aussi sûrement que son nom.
 */
function checksList(report, hidden = false) {
  return `<ul class="checks">${report.checks
    .map((c) => {
      const [name, cls] = CHECK_ICON[String(c.ok)];
      const detail = hidden && c.id === 'range' ? `la plage s'affichera à la révélation de la carte ; ${c.ok ? 'le ticket y tombe bien' : 'le ticket est hors de la plage'}` : c.detail;
      return `<li class="checks__item"><span class="${cls}">${icon(name, { size: 18 })}</span><span><strong>${esc(c.title)}</strong><br><span class="muted small">${esc(detail)}</span></span></li>`;
    })
    .join('')}</ul>`;
}

function statusPanel(roll, view) {
  const { state, report } = view;
  if (state === 'pending') {
    return `<section class="panel panel--pad receipt__status receipt__status--pending" aria-labelledby="receipt-status">
      <div class="section__head"><h2 id="receipt-status" tabindex="-1">${icon('lock', { size: 22 })}<span>Graine en cours</span></h2></div>
      <p>Ce tirage a été fait avec une graine serveur encore secrète. Son empreinte <code>${esc(roll.hash.slice(0, 16))}…</code> était affichée <strong>avant</strong> le tirage ; la graine elle-même sera révélée au prochain renouvellement.</p>
      <p class="muted small">En démonstration, cette graine est stockée dans ton navigateur : elle serait lisible avant sa révélation. Sur un vrai service, elle resterait côté serveur.</p>
      <button class="btn btn--primary" type="button" data-verify-now>${icon('scan-face', { size: 16 })}Vérifier maintenant</button>
    </section>`;
  }
  const ok = state === 'ok';
  const noProof = state === 'noproof';
  const verdict = roll.check ? (!roll.check.ok ? 'écart' : noProof ? "conforme, sans preuve d'inclusion" : 'conforme') : '';
  const saved = roll.check ? `<p class="muted small">Contrôle enregistré le ${dateTimeFr(roll.check.at)} : ${verdict}.</p>` : '';
  const modifier = ok ? 'ok' : noProof ? 'noproof' : 'bad';
  const title = ok ? 'Conforme' : noProof ? "Conforme, sans preuve d'inclusion" : 'Écart constaté';
  const lead = ok
    ? "Tous les calculs ont été refaits à l'instant, dans ton navigateur, à partir de la graine révélée."
    : noProof
      ? "Le ticket se recalcule bien à partir de la graine révélée. Ce tirage date d'avant l'enregistrement des preuves de table : rien ne prouve que sa carte figurait dans la table annoncée. Il est toléré, mais ce n'est pas un « conforme » complet."
      : "Un calcul ne donne pas ce que le journal a enregistré. Si tu n'as pas modifié le stockage de ton navigateur, signale-le : c'est précisément ce que ce contrôle sert à détecter.";
  return `<section class="panel panel--pad receipt__status receipt__status--${modifier}" aria-labelledby="receipt-status">
    <div class="section__head"><h2 id="receipt-status" tabindex="-1">${icon(ok ? 'circle-check' : noProof ? 'info' : 'circle-alert', { size: 22 })}<span>${title}</span></h2></div>
    <p>${lead}</p>
    ${checksList(report, isRollHidden(roll))}
    ${saved}
    ${note("« Conforme » prouve que le calcul est cohérent de bout en bout. En démonstration, il n'y a pas de serveur : la graine « serveur » vit dans ton navigateur et rien d'extérieur n'en atteste l'origine. Pour un second calcul qui ne dépend pas du code du site, utilise le vérificateur Node ci-dessous.", 'demo')}
  </section>`;
}

/** Faits du tirage : ce qui sert au calcul, dans l'ordre où il se fait. */
function factsPanel(roll, view) {
  const o = roll.outcome || {};
  const odds = rollOdds(roll);
  const message = rollMessage(roll.clientSeed, roll.nonce, roll.game);
  const digest = view.seed ? hmacHex(view.seed, message) : null;
  const pack = roll.game.startsWith('pack:') ? packBySlug(roll.game.slice(5)) : null;
  const table = pack ? packTable(pack) : null;
  // Un tirage d'avant les preuves a gardé une empreinte à plat de la table, pas une racine : elle ne se compare pas à la racine actuelle.
  const proven = hasInclusionProof(o);
  // Carte pas encore retournée : sa plage et le chemin de preuve (qui en cite les bornes) la désigneraient, ils attendent la révélation.
  const hidden = isRollHidden(roll);
  const later = '<span class="muted">visible à la révélation de la carte</span>';
  let tableNote = '';
  if (o.digest && pack) {
    if (!proven) tableNote = "Comparaison impossible : cette empreinte date d'avant l'arbre de preuve. Elle ne se compare pas à la racine actuelle de la table, et ne prouve pas que la carte tirée en faisait partie.";
    else if (!table?.ok) tableNote = 'La table de ce pack a changé depuis : il est actuellement en rupture.';
    else if (table.digest === o.digest) tableNote = "La table de ce pack n'a pas changé depuis ce tirage (même racine).";
    else tableNote = "La table de ce pack a changé depuis, ce qui est normal : chaque carte gagnée sort du coffre et chaque carte rachetée y revient. Le résultat qui fait foi est celui enregistré, avec sa preuve d'inclusion.";
  }
  return `<section class="panel panel--pad">
    <div class="section__head"><h2>${icon('list', { size: 22 })}<span>Les données du tirage</span></h2></div>
    <dl class="kv kv--stack receipt__facts">
      <div><dt>${icon('hash', { size: 15 })} Numéro</dt><dd>${num(roll.nonce)} <span class="muted">(${esc(roll.game)})</span></dd></div>
      <div><dt>${icon('fingerprint', { size: 15 })} Empreinte de la graine serveur (SHA-256), connue avant le tirage</dt><dd><code>${esc(roll.hash)}</code></dd></div>
      <div><dt>${icon('key-round', { size: 15 })} Graine serveur</dt><dd>${view.seed ? `<code>${esc(view.seed)}</code>` : '<span class="muted">pas encore révélée</span>'}</dd></div>
      <div><dt>${icon('user', { size: 15 })} Graine client</dt><dd><code>${esc(roll.clientSeed)}</code></dd></div>
      <div><dt>${icon('send', { size: 15 })} Message signé</dt><dd><code>${esc(message)}</code></dd></div>
      <div><dt>${icon('scan-face', { size: 15 })} Condensat HMAC-SHA256</dt><dd>${digest ? `<code>${esc(digest)}</code>` : '<span class="muted">calculable une fois la graine révélée</span>'}</dd></div>
      <div><dt>${icon('ticket', { size: 15 })} Ticket</dt><dd><strong>${num(roll.ticket)}</strong> sur ${num(TICKETS)}</dd></div>
      ${'from' in o ? `<div><dt>${icon('target', { size: 15 })} Plage de la carte</dt><dd>${hidden ? later : `${num(o.from)} à ${num(o.to - 1)}${odds ? ` <span class="muted">(${pctFine(odds)} des tickets)</span>` : ''}`}</dd></div>` : ''}
      ${o.digest ? `<div><dt>${icon('shield-check', { size: 15 })} ${proven ? 'Racine de la table au moment du tirage' : 'Empreinte de la table (ancien format)'}</dt><dd><code>${esc(o.digest)}</code>${tableNote ? `<br><span class="muted small">${esc(tableNote)}</span>` : ''}</dd></div>` : ''}
      ${o.proof ? `<div><dt>${icon('history', { size: 15 })} Chemin de preuve (feuille → racine)</dt><dd>${hidden ? later : `<details class="proof"><summary>${o.proof.split(',').length} étapes</summary><code class="proof__path">${esc(o.proof.split(',').join('\n'))}</code></details>`}</dd></div>` : ''}
    </dl>
  </section>`;
}

/** Refaire le calcul soi-même : les commandes sont préremplies une fois la graine révélée. */
function redoPanel(roll, view) {
  const hidden = isRollHidden(roll);
  const message = rollMessage(roll.clientSeed, roll.nonce, roll.game);
  const cmd = view.seed ? `printf '%s' ${shellQuote(message)} | openssl dgst -sha256 -hmac ${shellQuote(view.seed)}` : '';
  const digest = view.seed ? hmacHex(view.seed, message) : '';
  const convert = digest ? `node -e "console.log(Number(BigInt('0x${digest.slice(0, 13)}') * 1000000n >> 52n))"` : '';
  return `<section class="panel panel--pad">
    <div class="section__head"><h2>${icon('scale', { size: 22 })}<span>Refaire le calcul toi-même</span></h2></div>
    ${
      view.seed
        ? `<p class="muted">Sans le code du site : le premier calcul donne le condensat, le second le ticket (${num(roll.ticket)}). La graine est lue comme du <strong>texte</strong> (jamais décodée en octets).</p>
           <div class="cmd"><code>${esc(cmd)}</code><button class="btn btn--ghost btn--sm" type="button" data-copy="${esc(cmd)}">Copier</button></div>
           <div class="cmd"><code>${esc(convert)}</code><button class="btn btn--ghost btn--sm" type="button" data-copy="${esc(convert)}">Copier</button></div>
           <p class="small muted">Le premier doit afficher <code>${esc(digest.slice(0, 16))}…</code>. Tout le détail, avec un vecteur de test, est dans la <a href="#/equite?spec=1">spécification</a>.</p>`
        : `<p class="muted">Les commandes s'affichent une fois la graine serveur révélée (bouton « Vérifier maintenant »). La <a href="#/equite?spec=1">spécification exacte</a> et son vecteur de test sont déjà disponibles.</p>`
    }
    <div class="receipt__actions">
      <button class="btn btn--secondary" type="button" data-receipt-copy>${icon('file-text', { size: 16 })}Copier le reçu</button>
      <button class="btn btn--secondary" type="button" data-receipt-json ${hidden ? 'disabled' : ''}>${icon('download', { size: 16 })}Télécharger ce tirage (JSON)</button>
      <a class="btn btn--ghost" href="assets/verify.mjs" download>${icon('download', { size: 16 })}Vérificateur Node (verify.mjs)</a>
    </div>
    <p class="small muted">Le fichier JSON se contrôle avec <code>node verify.mjs tirage.json</code> : ce script n'utilise que <code>node:crypto</code>, il ne lit aucun code du site.${hidden ? ' Il contient la carte tirée : le téléchargement est disponible une fois la carte retournée.' : ''}</p>
  </section>`;
}

function cardPanel(roll) {
  const o = roll.outcome || {};
  const card = o.cardId ? cardById(o.cardId) : null;
  if (!card) return '';
  // Carte pas encore retournée : un dos de carte, sans nom, extension, rareté ni cote. Le reçu se met à jour une fois
  // la carte révélée (chaque affichage relit l'état).
  if (isRollHidden(roll)) {
    return `<div class="receipt__card receipt__card--hidden">
      ${cardBack()}
      <div>
        <p class="receipt__name">À révéler</p>
        <p class="muted small">La carte s'affichera ici une fois retournée. <a href="#/ouverture">Reprendre l'ouverture</a></p>
      </div>
    </div>`;
  }
  const owned = getState().cards.find((c) => c.roll?.hash === roll.hash && c.roll.nonce === roll.nonce);
  const rarity = owned && rarityOf(owned);
  return `<div class="receipt__card"${rarity ? ` data-rarity="${esc(rarity)}"` : ''}>
    ${cardImage(card)}
    <div>
      ${rarity ? rarityBadge(rarity) : ''}
      <p class="receipt__name">${esc(card.name)}</p>
      <p class="muted small">${esc(card.set)} · cote au tirage ${Number.isInteger(o.value) ? `${(o.value / 100).toLocaleString('fr-FR', { style: 'currency', currency: 'EUR' })}` : 'non enregistrée'}</p>
    </div>
  </div>`;
}

export default {
  nav: 'equite',
  title: (ctx) => `Reçu du tirage n° ${ctx.params.nonce}`,
  render({ params, query }) {
    const back = `<a class="btn btn--ghost btn--sm" href="#/equite">${icon('arrow-left', { size: 16 })}Équité et journal</a>`;
    if (!isLoggedIn()) {
      const redirect = encodeURIComponent(`/equite/tirage/${params.nonce}${query.h ? `?h=${query.h}` : ''}`);
      return `${pageHead({ icon: 'receipt', title: 'Reçu de tirage', actions: back })}
        ${emptyState({ iconName: 'lock', title: 'Connecte-toi pour voir ce reçu', text: "Les tirages sont enregistrés sur ton compte démo, dans ton navigateur.", action: `<a class="btn btn--primary" href="#/connexion?redirect=${redirect}">${icon('log-in', { size: 16 })}Se connecter</a>` })}`;
    }
    const roll = rollByReceipt(params.nonce, query.h);
    if (!roll) {
      return `${pageHead({ icon: 'receipt', title: 'Reçu de tirage', actions: back })}
        ${emptyState({ iconName: 'search', title: 'Tirage introuvable', text: `Aucun tirage n° ${esc(params.nonce)} dans ton journal. Il garde les derniers tirages seulement : un tirage ancien en sort, ou il appartient à un autre compte démo.`, action: `<a class="btn btn--primary" href="#/equite">Voir mon journal</a>` })}`;
    }
    const view = rollState(roll);
    const { rolls } = getState();
    const at = rolls.indexOf(roll);
    const older = rolls[at + 1];
    const newer = rolls[at - 1];
    const nav = `<nav class="receipt__nav" aria-label="Autres tirages">
      ${older ? `<a class="btn btn--ghost btn--sm" href="#${receiptPath(older)}">${icon('chevron-left', { size: 16 })}Tirage précédent</a>` : '<span></span>'}
      ${newer ? `<a class="btn btn--ghost btn--sm" href="#${receiptPath(newer)}">Tirage suivant${icon('chevron-right', { size: 16 })}</a>` : '<span></span>'}
    </nav>`;
    return `
    ${pageHead({ icon: 'receipt', title: `Reçu du tirage ${rollTitle(roll)}`, lead: `${dateTimeFr(roll.at)} · ${stateBadge(view.state)}`, actions: back })}
    <section class="panel panel--pad receipt__summary">
      ${cardPanel(roll)}
      <dl class="kv receipt__kv">
        <div><dt>Résultat</dt><dd>${outcomeText(roll)}</dd></div>
        <div><dt>Ticket</dt><dd>${num(roll.ticket)} <span class="muted">sur ${num(TICKETS)}</span></dd></div>
      </dl>
    </section>
    ${statusPanel(roll, view)}
    ${factsPanel(roll, view)}
    ${redoPanel(roll, view)}
    ${nav}`;
  },
  mount(root, { params, query, rerender }) {
    const roll = isLoggedIn() ? rollByReceipt(params.nonce, query.h) : null;
    if (!roll) return null;
    const view = rollState(roll);
    // Le résultat du contrôle est gardé : le reçu s'en souvient d'une visite à l'autre.
    if (view.state !== 'pending') recordRollCheck(roll.id, view.state !== 'bad');

    const onClick = async (e) => {
      if (e.target.closest('[data-verify-now]')) {
        const pending = getState().rolls.filter((r) => rollState(r).state === 'pending').length;
        if (await verifyNow({ pending })) {
          toast('Graines renouvelées : ce tirage est maintenant vérifiable.', 'success');
          rerender();
          // Le résultat est annoncé : le focus va au titre de l'état de vérification.
          requestAnimationFrame(() => document.getElementById('receipt-status')?.focus({ preventScroll: false }));
        }
        return;
      }
      const copy = e.target.closest('[data-copy]');
      if (copy) {
        toast((await copyText(copy.dataset.copy)) ? 'Commande copiée.' : 'Copie impossible : sélectionne le texte à la main.', 'info');
        return;
      }
      if (e.target.closest('[data-receipt-copy]')) {
        toast((await copyText(receiptText(roll, view.seed))) ? 'Reçu copié.' : 'Copie impossible : sélectionne le texte à la main.', 'info');
        return;
      }
      if (e.target.closest('[data-receipt-json]')) {
        // Le fichier contient la carte et sa plage : il attend que la carte soit retournée (le bouton est déjà inactif).
        if (isRollHidden(roll)) {
          toast('Ce fichier contient la carte tirée : il sera disponible une fois la carte retournée.', 'info');
          return;
        }
        const journal = buildJournal({ ...getState(), rolls: [roll] });
        journal.seeds = view.seed ? [{ serverSeed: view.seed, serverHash: roll.hash }] : [];
        downloadText(`coffreo-tirage-${roll.nonce}.json`, JSON.stringify(journal, null, 2));
        toast(view.seed ? 'Fichier enregistré : contrôle-le avec « node verify.mjs ».' : 'Fichier enregistré. La graine serveur n\'est pas encore révélée : il ne sera vérifiable qu\'ensuite.', 'info', 5000);
      }
    };
    root.addEventListener('click', onClick);
    return () => root.removeEventListener('click', onClick);
  },
};
