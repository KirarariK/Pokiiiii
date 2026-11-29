// Équité prouvable : journal des tirages, graines, spécification exacte avec son exemple, racines des tables
// et vérificateur manuel. Le reçu d'un tirage seul est dans js/views/tirage.js.

import { cardById, packTable, resolveTicket } from '../catalog.js';
import { PACKS, packBySlug } from '../data/packs.js';
import { buildJournal, hasInclusionProof } from '../fair-check.js';
import { TEST_VECTOR, TICKETS, digestToTicket, isValidClientSeed, receiptPath, sha256Hex, ticketFor } from '../fair.js';
import { dateTimeFr, esc, eur, num, plural } from '../format.js';
import { icon } from '../icons.js';
import { ROLL_CAPACITY, getState, isLoggedIn, rotateSeeds } from '../store.js';
import { note, pageHead } from '../ui/blocks.js';
import { copyText, downloadText } from '../ui/clipboard.js';
import { confirmDialog, toast } from '../ui/modal.js';
import { isRollHidden, outcomeText, rollState, rollTitle, stateBadge } from '../ui/roll-view.js';
import { verifyNow } from '../ui/verify-now.js';

const short = (hex) => `${hex.slice(0, 10)}…${hex.slice(-6)}`;

const GAMES = [...PACKS.map((p) => ({ id: `pack:${p.slug}`, label: p.name })), { id: 'evolution', label: 'Évolution' }, { id: 'cashback', label: 'Roue du cashback' }];

/** Nombre de lignes du journal affichées d'abord, puis par paquets. */
const PAGE = 30;
let shown = PAGE;

/**
 * Ce qu'un ticket donne sur la table ACTUELLE du pack. Les tables changent : chaque achat retire la
 * carte gagnée du coffre, et la table du tirage suivant s'en trouve recalculée. Ce résultat vaut donc
 * pour un ticket saisi à la main ; pour un tirage de l'historique, c'est le résultat enregistré qui fait foi.
 */
function describe(game, ticket) {
  if (game.startsWith('pack:')) {
    const pack = packBySlug(game.slice(5));
    if (!pack) return '';
    const table = packTable(pack);
    if (!table.ok) return 'Pack en rupture : aucune table en cours';
    const drop = resolveTicket(pack, ticket);
    return `<strong>Sur la table actuelle</strong> (version <code>${esc(table.version)}</code>) : ${esc(drop.card.name)} (${eur(drop.card.value)}), plage ${num(drop.from)} – ${num(drop.to - 1)}.
      <span class="muted small">Ce ticket ne correspond à aucun tirage de ton historique : ce calcul ne vaut que pour la table actuelle, qui change dès qu'une carte entre au coffre ou en sort. Pour un tirage que tu as fait, ouvre son reçu depuis « Mes tirages » : il montre le résultat enregistré au moment du tirage.</span>`;
  }
  if (game === 'evolution') return 'Réussite si le ticket est inférieur au seuil affiché lors de la tentative';
  return 'Multiplicateur lu dans le barème de la roue du cashback';
}

/** Tirage de l'historique qui correspond aux graines saisies (graine serveur révélée, graine client, numéro, jeu). */
function findRoll(server, client, nonce, game) {
  if (!isLoggedIn()) return null;
  const hash = sha256Hex(server);
  return getState().rolls.find((r) => r.hash === hash && r.clientSeed === client && r.nonce === nonce && r.game === game) || null;
}

/**
 * Message affiché après l'export du journal : ce que le fichier contient, comment le contrôler, et ce qui n'y est pas encore
 * (les tirages dont la carte est à révéler, au nombre de `left`). Accordé au nombre : « 1 tirage », « 1 graine révélée ».
 * @param {{ rolls: unknown[], seeds: unknown[] }} journal  le journal exporté
 * @param {number} left  tirages laissés hors du fichier parce que leur carte n'est pas retournée
 */
export function exportMessage(journal, left) {
  const how = journal.rolls.length ? 'Contrôle-le avec « node verify.mjs coffreo-journal.json ».' : "Il ne contient aucun tirage à contrôler pour l'instant.";
  const rest = left ? ` ${plural(left, 'tirage', 'tirages')} dont la carte est à révéler ${left > 1 ? 'ne sont' : "n'est"} pas dans le fichier : ${left > 1 ? 'ils y seront' : 'il y sera'} une fois la carte retournée.` : '';
  return `Journal exporté : ${plural(journal.rolls.length, 'tirage', 'tirages')}, ${plural(journal.seeds.length, 'graine révélée', 'graines révélées')}. ${how}${rest}`;
}

/**
 * Résultat ENREGISTRÉ d'un tirage de l'historique : carte, plage, version et racine de la table sur
 * laquelle il a été fait. Il est comparé à la table actuelle, qui a pu changer depuis.
 */
export function describeRecorded(roll, ticket) {
  const o = roll.outcome || {};
  const mismatch = roll.ticket === ticket ? '' : `<span class="neg">${icon('circle-alert', { size: 15 })} Écart : le ticket enregistré pour ce tirage est ${num(roll.ticket)}, le calcul donne ${num(ticket)}.</span> `;
  if (!roll.game.startsWith('pack:') || !o.cardId) {
    let detail = outcomeText(roll);
    if (roll.game === 'evolution') detail = `${detail} : le ticket ${num(ticket)} est ${ticket < o.winBelow ? 'inférieur' : 'supérieur ou égal'} au seuil.`;
    return `${mismatch}<strong>Résultat enregistré</strong> : ${detail}`;
  }
  const pack = packBySlug(roll.game.slice(5));
  // Carte pas encore retournée : ni son nom ni sa plage (qui la désigne) ne s'affichent, comme dans le journal et le reçu.
  const hidden = isRollHidden(roll);
  const name = hidden ? outcomeText(roll) : esc(cardById(o.cardId)?.name || o.cardId);
  const range = 'from' in o && !hidden ? `, plage ${num(o.from)} – ${num(o.to - 1)}` : '';
  const inRange = !('from' in o) || (ticket >= o.from && ticket < o.to);
  const version = o.table ? `version <code>${esc(o.table)}</code>` : 'version inconnue';
  // Un tirage d'avant les preuves a gardé une empreinte à plat de la table, pas une racine d'arbre de preuve.
  const proven = hasInclusionProof(o);
  const recorded = `${mismatch}<strong>Résultat enregistré</strong> : ${name}${range}${inRange ? '' : ` <span class="neg">${icon('circle-alert', { size: 15 })} le ticket est hors de cette plage</span>`}.<br>
    <span class="muted small">Table du tirage : ${version}${o.digest ? `, ${proven ? 'racine' : 'empreinte (ancien format)'} <code>${esc(o.digest)}</code>` : ''}. <a href="#${receiptPath(roll)}">${proven ? "Voir le reçu et la preuve d'inclusion" : 'Voir le reçu'}</a>.</span>`;
  if (!pack) return recorded;
  const table = packTable(pack);
  let now;
  if (!o.digest) now = "La racine de la table de ce tirage n'a pas été enregistrée : on ne peut pas dire si la table actuelle est la même.";
  else if (!proven) now = "Comparaison impossible : l'empreinte enregistrée date d'avant l'arbre de preuve, elle ne se compare pas à la racine actuelle de la table.";
  else if (!table.ok) now = 'La table a changé depuis : ce pack est actuellement en rupture.';
  else if (table.digest === o.digest) now = `La table actuelle est toujours celle de ce tirage (version ${esc(table.version)}).`;
  else now = `La table a changé depuis (la table actuelle est la version ${esc(table.version)}). Le résultat qui fait foi est celui enregistré au moment du tirage.`;
  return `${recorded}<br><span class="muted">${now}</span>`;
}

/* ------------------------------------------------------------------ panneaux */

/** Journal : lignes empilées en cartes sur mobile, « Conforme » toujours visible, reçu en un clic. */
function journalPanel() {
  if (!isLoggedIn()) {
    return `<section class="panel panel--pad"><div class="section__head"><h2>${icon('history', { size: 22 })}<span>Mes tirages</span></h2></div>
      <p class="muted">Connecte-toi pour retrouver ton journal : chaque tirage y a son reçu, et tu peux vérifier tes tirages en un clic.</p>
      <a class="btn btn--primary" href="#/connexion?redirect=%2Fequite">${icon('log-in', { size: 16 })}Se connecter</a></section>`;
  }
  const { rolls, fair } = getState();
  const states = rolls.map((r) => ({ roll: r, ...rollState(r) }));
  const pending = states.filter((s) => s.state === 'pending').length;
  const bad = states.filter((s) => s.state === 'bad').length;
  // Les tirages d'avant les preuves de table sont comptés à part : leur ticket se vérifie, pas l'appartenance de leur carte à la table.
  const noProof = states.filter((s) => s.state === 'noproof').length;
  const conform = rolls.length - pending - bad - noProof;
  const near = rolls.length >= ROLL_CAPACITY - 25;
  const visible = states.slice(0, shown);
  return `<section class="panel panel--pad" id="journal">
    <div class="section__head"><h2>${icon('history', { size: 22 })}<span>Mes tirages</span></h2><span class="badge badge--info">${num(rolls.length)}</span></div>
    ${
      rolls.length
        ? `<p data-journal-summary>${num(rolls.length)} tirage${rolls.length > 1 ? 's' : ''} enregistré${rolls.length > 1 ? 's' : ''} : <strong class="pos">${num(conform)} conforme${conform > 1 ? 's' : ''}</strong>${noProof ? `, <strong>${num(noProof)} conforme${noProof > 1 ? 's' : ''}, sans preuve d'inclusion</strong> (d'avant les preuves de table)` : ''}${bad ? `, <strong class="neg">${num(bad)} écart${bad > 1 ? 's' : ''}</strong>` : ''}, ${num(pending)} en attente de la révélation de ${pending > 1 ? 'leur' : 'sa'} graine.</p>
           ${noProof ? note(`${num(noProof)} tirage${noProof > 1 ? 's datent' : ' date'} d'avant l'enregistrement des preuves de table : leur ticket se vérifie, mais rien ne prouve que leur carte figurait dans la table annoncée. Ils sont comptés à part et ne sont jamais déclarés « conformes » sans réserve.`, 'demo') : ''}
           <div class="journal__actions">
             ${pending ? `<button class="btn btn--primary" type="button" data-verify-now>${icon('scan-face', { size: 16 })}Vérifier mes tirages maintenant</button>` : ''}
             <button class="btn btn--secondary" type="button" data-export>${icon('download', { size: 16 })}Exporter mon journal (JSON)</button>
             <a class="btn btn--ghost" href="assets/verify.mjs" download>${icon('download', { size: 16 })}verify.mjs</a>
           </div>
           ${near ? note(`Le journal garde les ${num(ROLL_CAPACITY)} derniers tirages${rolls.length >= ROLL_CAPACITY ? ' et il est plein' : ''} : à chaque nouveau tirage, le plus ancien en sort et ne pourra plus être revérifié. Exporte-le avant.`, 'warn') : ''}
           ${note("« Conforme » dit que les calculs se recoupent de bout en bout. En démonstration, la graine « serveur » est lisible dans ton navigateur : aucun serveur indépendant n'atteste son origine. Pour un second calcul qui ne dépend pas du code du site, exporte le journal et lance le vérificateur Node.", 'demo')}
           <div class="table-wrap"><table class="table table--stack table--journal">
             <thead><tr><th>Tirage</th><th>Résultat</th><th class="num">Ticket</th><th>Vérification</th></tr></thead>
             <tbody>
               ${visible
                 .map(
                   ({ roll, state }) => `<tr>
                     <th scope="row"><a href="#${receiptPath(roll)}">${esc(rollTitle(roll))}</a><span class="muted small journal__date">${dateTimeFr(roll.at)}</span></th>
                     <td data-label="Résultat">${outcomeText(roll)}</td>
                     <td class="num" data-label="Ticket">${num(roll.ticket)}</td>
                     <td data-label="Vérification">${stateBadge(state)} <a class="btn btn--ghost btn--sm" href="#${receiptPath(roll)}" aria-label="Reçu du tirage ${esc(rollTitle(roll))}">Reçu</a></td>
                   </tr>`,
                 )
                 .join('')}
             </tbody>
           </table></div>
           ${rolls.length > shown ? `<button class="btn btn--secondary" type="button" data-more>${icon('chevron-down', { size: 16 })}Afficher les ${Math.min(PAGE, rolls.length - shown)} suivants (${num(rolls.length - shown)} restants)</button>` : ''}`
        : '<p class="muted">Aucun tirage pour le moment. Ouvre un pack : il apparaîtra ici avec son reçu.</p>'
    }
    ${
      fair.archive.length
        ? `<details class="acc"><summary><span>Graines serveur révélées (${fair.archive.length})</span>${icon('chevron-down', { size: 18 })}</summary>
            <div class="acc__body">${fair.archive
              .map((a) => `<p class="small"><code>${esc(a.serverSeed)}</code><br><span class="muted">empreinte ${esc(short(a.serverHash))} · graine client <code>${esc(a.clientSeed)}</code> · ${num(a.nonce)} tirage${a.nonce > 1 ? 's' : ''} · jusqu'au ${dateTimeFr(a.until)}</span></p>`)
              .join('')}</div></details>`
        : ''
    }
  </section>`;
}

function seedsPanel() {
  if (!isLoggedIn()) {
    return `<section class="panel panel--pad"><div class="section__head"><h2>${icon('key-round', { size: 22 })}<span>Tes graines</span></h2></div>
      <p class="muted">Connecte-toi pour voir l'empreinte de ta graine serveur, choisir ta graine client et vérifier tes tirages.</p>
      <a class="btn btn--primary" href="#/connexion?redirect=%2Fequite">${icon('log-in', { size: 16 })}Se connecter</a></section>`;
  }
  const f = getState().fair;
  return `<section class="panel panel--pad">
    <div class="section__head"><h2>${icon('key-round', { size: 22 })}<span>Tes graines en cours</span></h2></div>
    <dl class="kv kv--stack seeds">
      <div><dt>${icon('fingerprint', { size: 15 })} Empreinte de la graine serveur (SHA-256)</dt><dd><code>${esc(f.serverHash)}</code></dd></div>
      <div><dt>${icon('user', { size: 15 })} Graine client</dt><dd><code>${esc(f.clientSeed)}</code></dd></div>
      <div><dt>${icon('fingerprint', { size: 15 })} Empreinte de la graine serveur suivante</dt><dd><code>${esc(f.next.serverHash)}</code></dd></div>
      <div><dt>${icon('hash', { size: 15 })} Prochain tirage</dt><dd>n° ${num(f.nonce)} · ${num(f.nonce)} tirage${f.nonce > 1 ? 's' : ''} depuis le ${dateTimeFr(f.since)}</dd></div>
    </dl>
    <form class="form seeds__form" data-rotate novalidate>
      <div class="field">
        <label for="seed-client">Nouvelle graine client <span class="muted">(facultatif)</span></label>
        <input class="input" id="seed-client" name="client" maxlength="64" autocomplete="off" spellcheck="false" placeholder="Laisse vide pour une graine aléatoire">
        <span class="hint">4 à 64 caractères, sans espace ni deux-points.</span>
      </div>
      <button class="btn btn--primary" type="submit">${icon('rotate-cw', { size: 16 })}Renouveler mes graines</button>
    </form>
    <p class="small muted">Renouveler révèle la graine serveur en cours : tous les tirages faits avec elle deviennent vérifiables ci-dessus. La graine serveur qui prend le relais est celle dont l'empreinte est affichée ci-dessus : elle est fixée avant que tu choisisses ta graine client.</p>
  </section>`;
}

function principlePanel() {
  return `<section class="panel panel--pad prose">
    <h2>${icon('dices', { size: 22 })}Le principe</h2>
    <ol>
      <li><strong>Avant de jouer</strong>, nous créons une graine serveur secrète et nous t'en montrons l'empreinte SHA-256. Une empreinte ne permet pas de retrouver la graine, mais elle nous empêche d'en changer.</li>
      <li><strong>Tu choisis ta graine client</strong> (ou tu gardes celle tirée au hasard). L'empreinte de la graine serveur suivante est déjà affichée à ce moment-là : elle ne peut pas être fabriquée après coup pour s'accorder à ton choix.</li>
      <li><strong>À chaque tirage</strong>, le ticket vaut <code>HMAC-SHA256(graine serveur, « graine client:numéro:jeu »)</code>, ramené à un nombre entre 0 et ${num(TICKETS - 1)}. La table publiée sur la page du pack dit quelle carte correspond à ce ticket.</li>
      <li><strong>La table elle-même est engagée</strong> par une racine (un arbre de Merkle de ses cartes et de leurs plages de tickets). Chaque tirage garde la racine de sa table et la preuve que sa carte en faisait partie. Comme chaque carte gagnée sort du coffre, chaque tirage d'une commande se fait sur sa propre table.</li>
      <li><strong>Quand tu renouvelles tes graines</strong> (ou avec « Vérifier maintenant »), l'ancienne graine serveur est révélée : tu vérifies que son empreinte est bien celle annoncée, et tu recalcules tous tes tickets.</li>
    </ol>
  </section>`;
}

/** Spécification exacte, vecteur de test, et le piège qui fait échouer les recalculs. */
function specPanel() {
  const v = TEST_VECTOR;
  const cmd = `printf '%s' '${v.message}' | openssl dgst -sha256 -hmac '${v.serverSeed}'`;
  return `<section class="panel panel--pad prose" id="specification" aria-labelledby="spec-title">
    <h2 id="spec-title" tabindex="-1">${icon('scale', { size: 22 })}Spécification exacte</h2>
    <p>Tout ce qu'il faut pour refaire un tirage <strong>sans le code du site</strong>, avec n'importe quel outil.</p>
    <ol>
      <li><strong>Clé</strong> : la graine serveur, ses <strong>64 caractères hexadécimaux lus comme du texte</strong> (en ASCII). Elle n'est pas décodée en 32 octets.</li>
      <li><strong>Message</strong> : <code>graine client:numéro:jeu</code>, en UTF-8. Le jeu vaut <code>pack:rosee</code>, <code>evolution</code> ou <code>cashback</code>.</li>
      <li><strong>Condensat</strong> : <code>HMAC-SHA256(clé, message)</code>, en hexadécimal minuscule.</li>
      <li><strong>Ticket</strong> : les <strong>13 premiers chiffres hexadécimaux</strong> forment un entier <code>n</code> de 52 bits ; <code>ticket = ⌊ n × 1 000 000 / 2<sup>52</sup> ⌋</code>, en entiers exacts.</li>
      <li><strong>Carte</strong> : celle dont la plage <code>[de, à[</code> contient le ticket dans la table du pack (les plages se suivent et couvrent exactement 0 à 1 000 000, sans trou).</li>
      <li><strong>Racine de la table</strong> : <code>feuille = SHA-256("L|" id "|" cote "|" de "|" à)</code> pour chaque carte dans l'ordre des tickets ; <code>nœud = SHA-256("N|" gauche "|" droite "|" de "|" à)</code>, où <em>de</em> est le début de la plage de gauche et <em>à</em> la fin de celle de droite. Les nœuds s'apparient deux par deux de gauche à droite ; un dernier nœud sans voisin remonte tel quel. La racine est le sommet de l'arbre ; le chemin de preuve d'un tirage liste les frères rencontrés de la feuille à la racine (<code>g:empreinte:borne</code> ou <code>d:empreinte:borne</code>).</li>
    </ol>
    <h3>Exemple à refaire</h3>
    <dl class="kv kv--stack vector">
      <div><dt>Graine serveur (SHA-256 de « coffreo-vecteur-de-test »)</dt><dd><code>${esc(v.serverSeed)}</code></dd></div>
      <div><dt>Graine client · numéro · jeu</dt><dd><code>${esc(v.clientSeed)}</code> · ${v.nonce} · <code>${esc(v.game)}</code></dd></div>
      <div><dt>Condensat attendu</dt><dd><code>${esc(v.digest)}</code></dd></div>
      <div><dt>Ticket attendu</dt><dd><strong>${num(v.ticket)}</strong></dd></div>
    </dl>
    <div class="cmd"><code>${esc(cmd)}</code><button class="btn btn--ghost btn--sm" type="button" data-copy="${esc(cmd)}">Copier</button></div>
    <details class="proof"><summary>Exemple de table à cinq cartes (racine)</summary>
      <p class="small muted">Cartes <code>(id, cote en centimes, de, à)</code> : <code>(sv1-1, 450, 0, 300000)</code>, <code>(sv1-2, 300, 300000, 600000)</code>, <code>(sv1-3, 250, 600000, 800000)</code>, <code>(sv1-4, 125, 800000, 950000)</code>, <code>(sv1-5, 90, 950000, 1000000)</code>. Racine attendue :</p>
      <code class="proof__path">acf4bfa3698db62de0446350b5b27ae62a35abdf5db20ee3eefaa1afe7164d91</code>
    </details>
    <p class="note note--warn">${icon('triangle-alert', { size: 16 })}<span><strong>Piège classique</strong> : avec <code>-macopt hexkey:…</code> (graine décodée en octets), le même message donne le ticket <strong>${num(v.wrongTicket)}</strong>, pas ${num(v.ticket)}. Ce n'est pas le site qui diffère : la clé se lit comme du texte.</span></p>
    <div class="spec__actions">
      <button class="btn btn--secondary" type="button" data-example>${icon('check', { size: 16 })}Essayer l'exemple dans le vérificateur</button>
      <a class="btn btn--ghost" href="assets/verify.mjs" download>${icon('download', { size: 16 })}verify.mjs</a>
    </div>
  </section>`;
}

/** Racines des tables en cours : ce que la page du pack affiche, et ce que chaque tirage enregistre. */
function tablesPanel() {
  const rows = PACKS.map((pack) => {
    const table = packTable(pack);
    return `<tr>
      <th scope="row"><a href="#/packs/${pack.slug}">${esc(pack.name)}</a></th>
      <td data-label="Cartes" class="num">${table.ok ? num(table.drops.length) : '—'}</td>
      <td data-label="Racine">${table.ok ? `<code class="root">${esc(table.digest)}</code> <button class="btn btn--ghost btn--sm" type="button" data-copy="${esc(table.digest)}">Copier</button>` : '<span class="muted">En rupture : aucune table en cours</span>'}</td>
    </tr>`;
  }).join('');
  return `<section class="panel panel--pad" id="tables">
    <div class="section__head"><h2>${icon('shield-check', { size: 22 })}<span>Racines des tables en cours</span></h2></div>
    <p class="muted">Chaque pack est tiré sur une table : ses cartes, leurs cotes et leurs plages de tickets. Sa <strong>racine</strong> la résume en 64 caractères (les 12 premiers sont la « version » affichée sur la page du pack). Elle change dès qu'une carte entre au coffre ou en sort. L'achat refuse de partir si la racine affichée sur la page du pack n'est plus la bonne.</p>
    <div class="table-wrap"><table class="table table--stack table--roots">
      <thead><tr><th>Pack</th><th class="num">Cartes</th><th>Racine (SHA-256)</th></tr></thead>
      <tbody>${rows}</tbody>
    </table></div>
    ${note("Démonstration : ces racines sont calculées et gardées dans ton navigateur. Sur un vrai service, chaque racine serait publiée et datée avant le tirage, et l'historique de toutes les racines serait archivé : ici, seule la racine de chaque tirage est conservée, avec la preuve que la carte tirée en faisait partie.", 'demo')}
  </section>`;
}

function verifierPanel() {
  return `<section class="panel panel--pad" id="verifier">
    <div class="section__head"><h2>${icon('scan-face', { size: 22 })}<span>Vérifier un tirage à la main</span></h2></div>
    <p class="muted">Recalcule un ticket à partir d'une graine serveur révélée. Le calcul est fait deux fois, par le code du site puis par le navigateur lui-même (Web Crypto) : un écart entre les deux serait signalé.</p>
    <form class="form" data-verify novalidate>
      <div class="field"><label for="v-server">Graine serveur (révélée)</label><input class="input" id="v-server" name="server" autocomplete="off" spellcheck="false" required></div>
      <div class="field-row">
        <div class="field"><label for="v-client">Graine client</label><input class="input" id="v-client" name="client" autocomplete="off" spellcheck="false" required></div>
        <div class="field"><label for="v-nonce">Numéro du tirage</label><input class="input" id="v-nonce" name="nonce" type="number" min="0" step="1" inputmode="numeric" required></div>
      </div>
      <div class="field"><label for="v-game">Jeu</label>
        <select class="input" id="v-game" name="game">${GAMES.map((g) => `<option value="${g.id}">${esc(g.label)}</option>`).join('')}</select>
      </div>
      <button class="btn btn--secondary" type="submit">${icon('check', { size: 16 })}Calculer le ticket</button>
      <div class="verify" data-verify-out aria-live="polite" hidden></div>
    </form>
  </section>`;
}

/** Ce que la démonstration prouve, et ce qu'elle ne prouve pas : dit une fois, clairement. */
function limitsPanel() {
  return `<section class="panel panel--pad">
    <div class="section__head"><h2>${icon('info', { size: 22 })}<span>Ce qui est prouvé, et ce qui ne l'est pas</span></h2></div>
    <div class="cols">
      <div>
        <h3 class="pos">${icon('circle-check', { size: 18 })} Prouvé, vérifiable par toi</h3>
        <ul>
          <li>Le ticket découle de la graine serveur, de ta graine client et du numéro, et d'eux seuls.</li>
          <li>La graine serveur n'a pas changé après coup : son empreinte était affichée avant le tirage.</li>
          <li>La carte reçue est celle de la plage de ce ticket, dans une table qui couvre tous les tickets sans trou ni recouvrement.</li>
        </ul>
      </div>
      <div>
        <h3 class="neg">${icon('circle-alert', { size: 18 })} Non prouvé dans cette démonstration</h3>
        <ul>
          <li><strong>Il n'y a pas de serveur</strong> : la graine « serveur » est lisible dans ton navigateur avant sa révélation. Un journal fabriqué à la main passerait donc les contrôles.</li>
          <li>Aucune publication <strong>horodatée</strong> des racines avant le tirage : ici, la racine est affichée avant l'achat et conservée sur ton appareil seulement.</li>
          <li>Les anciennes tables ne sont pas archivées : on prouve que ta carte était dans la table de sa racine, pas ce que contenait le reste de la table.</li>
          <li>Aucun audit du générateur.</li>
        </ul>
      </div>
    </div>
  </section>`;
}

/** Calcul du ticket par le navigateur (Web Crypto) : second calcul, indépendant du SHA-256 écrit à la main dans le site. */
async function webCryptoCheck(server, client, nonce, game) {
  try {
    const enc = new TextEncoder();
    const key = await crypto.subtle.importKey('raw', enc.encode(server), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(`${client}:${nonce}:${game}`)));
    const digest = Array.from(sig, (b) => b.toString(16).padStart(2, '0')).join('');
    return { digest, ticket: digestToTicket(digest) };
  } catch {
    return null;
  }
}

export default {
  nav: 'equite',
  title: 'Équité prouvable',
  render() {
    const logged = isLoggedIn();
    return `
    ${pageHead({ icon: 'shield-check', title: 'Équité prouvable', lead: 'Chaque tirage est fixé avant que tu joues, et tu peux le recalculer après coup.' })}
    ${logged ? `${journalPanel()}${seedsPanel()}${principlePanel()}` : `${principlePanel()}${journalPanel()}`}
    ${specPanel()}
    ${tablesPanel()}
    ${verifierPanel()}
    ${limitsPanel()}`;
  },
  mount(root, { query, rerender }) {
    if (query.spec) requestAnimationFrame(() => document.getElementById('spec-title')?.scrollIntoView({ block: 'start' }));

    const showVerification = async (form) => {
      const server = form.elements.server.value.trim();
      const client = form.elements.client.value.trim();
      const nonce = Number.parseInt(form.elements.nonce.value, 10);
      const game = form.elements.game.value;
      const out = form.querySelector('[data-verify-out]');
      out.hidden = false;
      if (!server || !client || !Number.isInteger(nonce) || nonce < 0) {
        out.innerHTML = `<p class="neg">Renseigne la graine serveur, la graine client et le numéro du tirage.</p>`;
        return;
      }
      const ticket = ticketFor(server, client, nonce, game);
      const browser = await webCryptoCheck(server, client, nonce, game);
      // Un tirage de l'historique garde son résultat d'origine ; la table actuelle n'est qu'un point de comparaison.
      const roll = findRoll(server, client, nonce, game);
      const isVector = server === TEST_VECTOR.serverSeed && client === TEST_VECTOR.clientSeed && nonce === TEST_VECTOR.nonce && game === TEST_VECTOR.game;
      let agree = `<span class="muted">Le calcul du navigateur n'est pas disponible ici (contexte non sécurisé) : seul le calcul du site est affiché.</span>`;
      if (browser) {
        agree = browser.ticket === ticket
          ? `<span class="pos">${icon('circle-check', { size: 15 })} Les deux calculs coïncident.</span>`
          : `<span class="neg">${icon('circle-alert', { size: 15 })} Les deux calculs diffèrent : le code du site et le navigateur ne donnent pas le même ticket. Ne te fie à aucun des deux et refais le calcul avec un outil indépendant.</span>`;
      }
      out.innerHTML = `<dl class="kv kv--stack">
        <div><dt>Empreinte de cette graine serveur</dt><dd><code>${esc(sha256Hex(server))}</code></dd></div>
        <div><dt>Ticket, calcul du site</dt><dd><strong>${num(ticket)}</strong> sur ${num(TICKETS)}</dd></div>
        <div><dt>Ticket, calcul du navigateur (Web Crypto)</dt><dd>${browser ? `<strong>${num(browser.ticket)}</strong>` : '—'} <span class="small">${agree}</span></dd></div>
        ${isVector ? `<div><dt>Vecteur de test de la spécification</dt><dd>${ticket === TEST_VECTOR.ticket ? `<span class="pos">${icon('circle-check', { size: 15 })} Ticket attendu : ${num(TEST_VECTOR.ticket)}. Conforme.</span>` : `<span class="neg">Ticket attendu : ${num(TEST_VECTOR.ticket)}.</span>`}</dd></div>` : `<div><dt>Résultat</dt><dd data-verify-result="${roll ? 'recorded' : 'current'}">${roll ? describeRecorded(roll, ticket) : describe(game, ticket)}</dd></div>`}
      </dl>`;
    };

    const onSubmit = async (e) => {
      const rotate = e.target.closest('[data-rotate]');
      if (rotate) {
        e.preventDefault();
        const client = rotate.elements.client.value.trim();
        if (client && !isValidClientSeed(client)) {
          toast('Graine client invalide : 4 à 64 caractères, sans espace ni deux-points.', 'error');
          return;
        }
        const ok = await confirmDialog({
          title: 'Renouveler mes graines ?',
          confirm: 'Renouveler',
          body: '<p>La graine serveur en cours sera révélée et remplacée. Tes tirages passés deviendront vérifiables ; les suivants utiliseront la nouvelle paire.</p>',
        });
        if (!ok) return;
        const res = rotateSeeds(client);
        if (!res.ok) {
          toast(res.message, 'error');
          return;
        }
        toast('Graines renouvelées : tes anciens tirages sont vérifiables.', 'success');
        rerender();
        return;
      }
      const verify = e.target.closest('[data-verify]');
      if (verify) {
        e.preventDefault();
        await showVerification(verify);
      }
    };

    const onClick = async (e) => {
      if (e.target.closest('[data-verify-now]')) {
        const pending = getState().rolls.filter((r) => rollState(r).state === 'pending').length;
        if (await verifyNow({ pending })) {
          toast('Graines renouvelées : tes tirages sont vérifiables.', 'success');
          rerender();
        }
        return;
      }
      if (e.target.closest('[data-more]')) {
        shown += PAGE;
        rerender();
        return;
      }
      if (e.target.closest('[data-export]')) {
        // Le fichier cite la carte et sa plage de chaque tirage : ceux dont la carte n'est pas retournée n'y figurent pas encore.
        const state = getState();
        const kept = state.rolls.filter((r) => !isRollHidden(r));
        const left = state.rolls.length - kept.length;
        // Le fichier garde la trace de l'omission (`withheld`), sans dire de quelles cartes il s'agit : le vérificateur la rappelle.
        const journal = buildJournal({ ...state, rolls: kept }, Date.now(), left);
        downloadText('coffreo-journal.json', JSON.stringify(journal, null, 2));
        toast(exportMessage(journal, left), 'success', left ? 9000 : 6000);
        return;
      }
      const copy = e.target.closest('[data-copy]');
      if (copy) {
        toast((await copyText(copy.dataset.copy)) ? 'Copié.' : 'Copie impossible : sélectionne le texte à la main.', 'info');
        return;
      }
      if (e.target.closest('[data-example]')) {
        const form = root.querySelector('[data-verify]');
        form.elements.server.value = TEST_VECTOR.serverSeed;
        form.elements.client.value = TEST_VECTOR.clientSeed;
        form.elements.nonce.value = TEST_VECTOR.nonce;
        form.elements.game.value = TEST_VECTOR.game;
        await showVerification(form);
        form.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    };
    root.addEventListener('submit', onSubmit);
    root.addEventListener('click', onClick);
    return () => {
      root.removeEventListener('submit', onSubmit);
      root.removeEventListener('click', onClick);
      // Un nouveau rendu de la même page garde la longueur du journal affichée ; quitter la page la remet à zéro.
      if (!location.hash.startsWith('#/equite')) shown = PAGE;
    };
  },
};
