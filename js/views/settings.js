// Paramètres : thème, confort de jeu, garde-fous de jeu responsable (limites, activité, pause, exclusion), remise à zéro.

import { THEMES } from '../data/themes.js';
import { isRankPublic } from '../ranking.js';
import { dateTimeFr, esc, eur } from '../format.js';
import { icon } from '../icons.js';
import { RULES } from '../config.js';
import { activityOver, exclusionStatus, getState, isLoggedIn, isLooserLimit, limitsStatus, resetDemo, resumeAfterExclusion, setExclusion, setLimit, setPause, setSetting } from '../store.js';
import { applyTheme, currentTheme, saveTheme, themeCard, wireThemeGrid } from '../theme.js';
import { note, pageHead } from '../ui/blocks.js';
import { confirmDialog, openModal, toast } from '../ui/modal.js';

/**
 * Limites proposées. Quatre garde-fous distincts : dépenses par jour, sur 7 jours, sur 30 jours, et recharges sur 30 jours.
 * `name` : le nom du groupe de choix (`limit` pour la limite quotidienne, qui existait avant les autres).
 */
const LIMITS = [
  { kind: 'daily', name: 'limit', title: 'Limite de dépenses quotidienne', used: "Dépensé aujourd'hui", choices: [null, 20_00, 50_00, 100_00, 250_00] },
  { kind: 'weekly', name: 'limit-weekly', title: 'Limite de dépenses sur 7 jours', used: 'Dépensé sur les 7 derniers jours', choices: [null, 50_00, 100_00, 250_00, 500_00] },
  { kind: 'monthly', name: 'limit-monthly', title: 'Limite de dépenses sur 30 jours', used: 'Dépensé sur les 30 derniers jours', choices: [null, 100_00, 250_00, 500_00, 1000_00] },
  { kind: 'deposit', name: 'limit-deposit', title: 'Limite de recharge sur 30 jours', used: 'Rechargé sur les 30 derniers jours', choices: [null, 50_00, 100_00, 250_00, 500_00] },
];
const REMINDERS = [
  [15, '15 min'],
  [30, '30 min'],
  [60, '1 heure'],
];
/** Pauses courtes (heures) et exclusions longues (jours). */
const PAUSES = [
  [24, '24 heures'],
  [168, '7 jours'],
];
const EXCLUSIONS = [
  [30, '30 jours'],
  [90, '90 jours'],
  [180, '6 mois'],
  [365, '12 mois'],
];

function toggle(key, label, hint, checked) {
  return `<label class="setting">
    <span><strong>${label}</strong><small>${hint}</small></span>
    <span class="switch"><input type="checkbox" data-setting="${key}" ${checked ? 'checked' : ''}><span class="switch__track"></span></span>
  </label>`;
}

/** Un garde-fou : ce qui est compté, ce qu'il reste, les choix, et le changement en attente. */
function limitBlock(def, status, logged) {
  const { limit, used, left, pending } = status[def.kind];
  // Une valeur déjà posée (ancien état) qui n'est pas dans les choix reste affichée et sélectionnée.
  const choices = limit != null && !def.choices.includes(limit) ? [...def.choices, limit].sort((a, b) => (a ?? 0) - (b ?? 0)) : def.choices;
  const counted = logged ? `${def.used} : ${eur(used)}${left != null ? ` · il te reste ${eur(left)}` : ''}.` : 'Connecte-toi pour suivre tes dépenses.';
  return `<div class="setting setting--stack">
    <span><strong>${def.title}</strong><small>${counted} Une baisse s'applique tout de suite ; un relèvement ou un retrait attend ${RULES.limitRaiseDelayHours} heures.</small>${pending ? `<small class="setting__pending">${icon('clock', { size: 14 })}${pending.value == null ? 'Retrait de la limite' : `Passage à ${eur(pending.value)}`} prévu le ${dateTimeFr(pending.from)}.</small>` : ''}</span>
    <div class="chips" role="radiogroup" aria-label="${def.title}">
      ${choices.map((v) => `<label class="chip-radio"><input type="radio" name="${def.name}" value="${v ?? ''}" ${limit === v ? 'checked' : ''}><span>${v == null ? 'Aucune' : eur(v)}</span></label>`).join('')}
    </div>
    <div class="chips">
      <button class="btn btn--secondary btn--sm" type="button" data-apply-limit="${def.kind}" aria-label="Enregistrer : ${def.title}" ${pending ? '' : 'disabled'}>Enregistrer</button>
      <small data-limit-draft="${def.kind}" aria-live="polite"></small>
    </div>
  </div>`;
}

/**
 * Ce que ferait « Enregistrer » pour le choix en cours, ou '' s'il ne changerait rien. Un choix de limite n'est jamais
 * appliqué par la seule sélection (les flèches du clavier traversent les options) : il attend ce bouton, au clavier
 * comme à la souris. Même règle que le store : une baisse est immédiate, un relèvement ou un retrait attend.
 * Le choix ne vaut que s'il est enregistré : sans le bouton il est perdu (on le dit). S'il est déjà celui qui attend son
 * délai, « Enregistrer » ne ferait que repousser l'échéance : on dit qu'il est déjà enregistré, et le bouton se désactive.
 * @param {number|null} current  limite en vigueur
 * @param {{ value: number|null, from: number }|null} pending  changement déjà en attente, ou null
 * @param {number|null} chosen   valeur cochée
 */
export function limitDraftText(current, pending, chosen) {
  if (chosen === current) return pending ? 'Enregistrer garde ta limite actuelle et annule le changement prévu.' : '';
  if (pending && chosen === pending.value) return `Déjà enregistré : ce changement prendra effet le ${dateTimeFr(pending.from)}.`;
  const what = chosen == null ? 'Aucune limite' : eur(chosen);
  const effect = isLooserLimit(current, chosen) ? `prendra effet ${RULES.limitRaiseDelayHours} heures après l'enregistrement` : "s'appliquera tout de suite";
  return `${what} : choix pas encore enregistré. Avec « Enregistrer », il ${effect} ; sans, il sera perdu.`;
}

/** Le choix coché est-il déjà le changement en attente (hors limite en vigueur) ? « Enregistrer » ne ferait que repousser son échéance. */
const isAlreadyPending = (current, pending, chosen) => Boolean(pending) && chosen !== current && chosen === pending.value;

/** Dépensé, rechargé, reçu en reventes et bilan sur 7 et 30 jours : des chiffres, sans commentaire. */
function activityPanel() {
  if (!isLoggedIn()) return '';
  const w = activityOver(7);
  const m = activityOver(30);
  const waiting = getState().pending.length;
  const net =(v) => `<strong class="${v.net >= 0 ? 'pos' : 'neg'}">${v.net >= 0 ? '+' : '−'}${eur(Math.abs(v.net))}</strong>`;
  return `<section class="panel panel--pad" id="activite">
    <div class="section__head"><h2>${icon('activity', { size: 22 })}<span>Mon activité</span></h2></div>
    <p class="muted">Ce que tu as dépensé, rechargé et reçu en reventes, comme sur ton solde : un pack compte dès son achat, même si sa carte attend sa révélation (la page Bilan, elle, la compte une fois la carte retournée).${waiting ? ` ${waiting > 1 ? `${waiting} cartes sont à révéler : leurs packs sont` : '1 carte est à révéler : son pack est'} déjà dans ces chiffres.` : ''} Le bilan est ce que tu as reçu moins ce que tu as dépensé en packs : il ne compte pas la valeur des cartes que tu gardes.</p>
    <div class="table-wrap"><table class="table activity">
      <thead><tr><th><span class="sr-only">Mesure</span></th><th class="num">7 derniers jours</th><th class="num">30 derniers jours</th></tr></thead>
      <tbody>
        <tr><th scope="row">Dépensé en packs</th><td class="num">${eur(w.spent)}</td><td class="num">${eur(m.spent)}</td></tr>
        <tr><th scope="row">Rechargé</th><td class="num">${eur(w.deposited)}</td><td class="num">${eur(m.deposited)}</td></tr>
        <tr><th scope="row">Reçu en reventes</th><td class="num">${eur(w.received)}</td><td class="num">${eur(m.received)}</td></tr>
        <tr><th scope="row">Bilan</th><td class="num">${net(w)}</td><td class="num">${net(m)}</td></tr>
      </tbody>
    </table></div>
    <p class="small muted">Démonstration : ces chiffres sont des crédits fictifs, gardés dans ton navigateur. Ils survivent à la réinitialisation de la démo, pour que les limites ne puissent pas être contournées en effaçant le compte.</p>
  </section>`;
}

/** Pause courte et exclusion longue : état en cours, ou choix proposés. */
function suspendBlocks(limits) {
  const paused = limits.pauseUntil > Date.now();
  const ex = exclusionStatus();
  const excluded = ex.state !== 'none';
  let exclusion;
  if (ex.state === 'active') {
    exclusion = `<small><strong>Exclusion en cours jusqu'au ${dateTimeFr(ex.until)}.</strong> Achats, recharges, évolutions, roue et participations sont suspendus. Elle ne peut ni être levée ni être raccourcie, même en réinitialisant la démo. Tu peux la prolonger.</small>`;
  } else if (ex.state === 'ended') {
    exclusion = `<small><strong>Ton exclusion s'est terminée le ${dateTimeFr(ex.until)}.</strong> Le compte reste suspendu tant que tu ne décides pas de reprendre. Si tu reprends, ce ne sera effectif qu'après ${RULES.limitRaiseDelayHours} heures.</small>
      <button class="btn btn--secondary btn--sm" type="button" data-resume>Reprendre le jeu</button>`;
  } else if (ex.state === 'resuming') {
    exclusion = `<small><strong>Reprise demandée :</strong> le jeu redevient possible le ${dateTimeFr(ex.resume)}.</small>`;
  } else {
    exclusion = `<small>Pour ceux qui veulent s'arrêter durablement. Achats, recharges, évolutions, roue et participations sont suspendus pour la durée choisie, sans retour en arrière possible. À la fin, la reprise est une décision de ta part, effective ${RULES.limitRaiseDelayHours} heures plus tard.</small>`;
  }
  return `<div class="setting setting--stack">
      <span><strong>Faire une pause</strong><small>${paused ? `Achats et évolutions suspendus jusqu'au ${dateTimeFr(limits.pauseUntil)}.` : 'Une pause courte. Elle suspend les achats, les recharges, les évolutions, la roue et les participations. Elle ne peut pas être levée avant son terme.'}</small></span>
      <div class="chips">
        ${PAUSES.map(([hours, label]) => `<button class="btn btn--secondary btn--sm" type="button" data-pause="${hours}" ${paused || excluded ? 'disabled' : ''}>${label}</button>`).join('')}
      </div>
    </div>
    <div class="setting setting--stack" id="exclusion">
      <span><strong>Exclusion volontaire</strong>${exclusion}</span>
      ${ex.state === 'none' || ex.state === 'active' ? `<div class="chips" role="group" aria-label="Durée de l'exclusion">${EXCLUSIONS.map(([days, label]) => `<button class="btn btn--secondary btn--sm" type="button" data-exclude="${days}">${ex.state === 'active' ? `Prolonger de ${label}` : label}</button>`).join('')}</div>` : ''}
    </div>`;
}

export default {
  nav: 'parametres',
  title: 'Paramètres',
  render() {
    const { settings, limits } = getState();
    const reminder = settings.realityCheck || 60;
    const logged = isLoggedIn();
    const theme = currentTheme();
    const status = limitsStatus();
    return `
    ${pageHead({ icon: 'user-cog', title: 'Paramètres' })}

    <section class="panel panel--pad">
      <div class="section__head"><h2>${icon('palette', { size: 22 })}<span>Thème</span></h2><span class="badge badge--info">${theme.name} · ${theme.mood}</span></div>
      <p class="muted">Une ambiance par type. Le thème est gardé sur cet appareil, que tu sois connecté ou non.</p>
      <div class="theme-grid" role="radiogroup" aria-label="Thèmes" data-theme-grid>
        ${THEMES.map((t) => themeCard(t, { selected: t.id === theme.id })).join('')}
      </div>
    </section>

    <section class="panel panel--pad">
      <div class="section__head"><h2>${icon('sliders-horizontal', { size: 22 })}<span>Confort de jeu</span></h2></div>
      <div class="settings">
        ${toggle('sound', 'Sons', "Effets sonores pendant l'ouverture des packs", settings.sound)}
        ${toggle('motion', 'Animations', 'Roulette, particules et inclinaison des cartes', settings.motion)}
        ${toggle('fast', 'Ouverture rapide', 'Passe la roulette : la carte se révèle tout de suite', settings.fast)}
        ${toggle('chain', 'Ouverture en chaîne', "Dès 5 packs : les cartes dont le rachat ne couvre pas le prix du pack défilent seules, l'ouverture ne s'arrête que sur les autres", settings.chain)}
        ${toggle('haptics', 'Vibrations', "Retour haptique à la révélation d'une belle carte ; sur un téléphone qui ne vibre pas, une courte secousse de l'écran", settings.haptics)}
        <div class="setting"><span><strong>Classements</strong><small>${logged ? (isRankPublic() ? 'Tu apparais dans les classements (pseudo seul), tu peux en sortir à tout moment' : 'Tu n\'apparais pas dans les classements : rien de ce que tu fais n\'y est montré') : 'Connecte-toi pour choisir si tu apparais ou non'}</small></span><a class="btn btn--secondary btn--sm" href="#/classement">Choisir</a></div>
        <div class="setting"><span><strong>Langue</strong><small>D'autres langues viendront plus tard</small></span><span class="muted setting__value">${icon('globe', { size: 16 })}Français</span></div>
      </div>
    </section>

    ${activityPanel()}

    <section class="panel panel--pad" id="jeu-responsable">
      <div class="section__head"><h2>${icon('shield', { size: 22 })}<span>Jeu responsable</span></h2></div>
      <p class="muted">Ouvrir des packs doit rester un plaisir. Ces garde-fous s'appliquent à ce que tu as décidé à tête reposée : on les resserre tout de suite, on ne les desserre qu'après ${RULES.limitRaiseDelayHours} heures.</p>
      <div class="settings">
        ${LIMITS.map((def) => limitBlock(def, status, logged)).join('')}
        <div class="setting setting--stack">
          <span><strong>Rappel de session</strong><small>Un point régulier sur le temps passé, ton bilan de la session et tes 7 derniers jours.</small></span>
          <div class="chips" role="radiogroup" aria-label="Rappel de session">
            ${REMINDERS.map(([v, label]) => `<label class="chip-radio"><input type="radio" name="reminder" value="${v}" ${reminder === v ? 'checked' : ''}><span>${label}</span></label>`).join('')}
          </div>
        </div>
        ${suspendBlocks(limits)}
      </div>
      ${note("Démonstration : ces garde-fous sont gardés dans ton navigateur. Effacer les données du site les efface aussi. Sur un vrai service, limites, pause et exclusion seraient tenues par le serveur et ne dépendraient pas de ton appareil.", 'demo')}
      <p class="small muted">Besoin d'en parler ? <strong>Joueurs Info Service : 09 74 75 13 13</strong> (appel non surtaxé), ou <a href="https://www.joueurs-info-service.fr" target="_blank" rel="noopener noreferrer">joueurs-info-service.fr</a>, où tu peux aussi faire le point sur ta pratique. <a href="#/transparence">En savoir plus</a></p>
    </section>

    <section class="panel panel--pad">
      <div class="section__head"><h2>${icon('rotate-ccw', { size: 22 })}<span>Données de la démonstration</span></h2></div>
      ${note('Ton compte, ton solde et ta collection sont enregistrés uniquement dans ce navigateur. Le thème est conservé à part.', 'demo')}
      <button class="btn btn--danger" type="button" data-reset>${icon('trash-2', { size: 16 })}Réinitialiser la démo</button>
    </section>`;
  },
  mount(root, { rerender, navigate }) {
    wireThemeGrid(root.querySelector('[data-theme-grid]'), {
      onSelect(id) {
        saveTheme(id);
        const theme = applyTheme(id);
        const tag = root.querySelector('.section__head .badge');
        if (tag) tag.textContent = `${theme.name} · ${theme.mood}`;
      },
    });

    /** Fenêtre d'engagement d'une exclusion : il faut cocher la case pour la valider. */
    const confirmExclusion = (days, label, extend) =>
      new Promise((resolve) => {
        let done = false;
        openModal({
          title: extend ? `Prolonger l'exclusion de ${label} ?` : `T'exclure pendant ${label} ?`,
          size: 'sm',
          body: `<p>Pendant <strong>${esc(label)}</strong>, achats, recharges, évolutions, roue et participations seront suspendus. Ta collection et ton solde restent accessibles, et tu peux toujours revendre une carte.</p>
            <ul class="steps">
              <li>L'exclusion <strong>ne peut pas être levée ni raccourcie</strong>, même en réinitialisant la démo.</li>
              <li>À son terme, rien ne reprend tout seul : tu devras le demander, et ce ne sera effectif qu'après ${RULES.limitRaiseDelayHours} heures.</li>
            </ul>
            <label class="check"><input type="checkbox" data-understood><span>J'ai compris que je ne pourrai pas annuler cette exclusion.</span></label>
            <p class="small muted">Si le jeu te pose problème : Joueurs Info Service, 09 74 75 13 13 (appel non surtaxé).</p>`,
          footer: `<button class="btn btn--secondary" type="button" data-close>Annuler</button>
                   <button class="btn btn--danger" type="button" data-go disabled>Je m'exclus</button>`,
          onMount(el, close) {
            const go = el.querySelector('[data-go]');
            el.querySelector('[data-understood]').addEventListener('change', (e) => {
              go.disabled = !e.target.checked;
            });
            go.addEventListener('click', () => {
              done = true;
              close();
            });
          },
          onClose() {
            resolve(done);
          },
        });
      });

    /** Valeur cochée d'un groupe de limite (centimes, null pour « Aucune »), ou undefined si rien n'est coché. */
    const chosenOf = (def) => {
      const radio = root.querySelector(`input[name="${def.name}"]:checked`);
      return radio ? (radio.value === '' ? null : Number(radio.value)) : undefined;
    };
    /** Bouton « Enregistrer » et phrase d'un groupe : ce que le choix en cours ferait, sans rien enregistrer. */
    const paintDraft = (def) => {
      const { limit, pending } = limitsStatus()[def.kind];
      const chosen = chosenOf(def);
      const button = root.querySelector(`[data-apply-limit="${def.kind}"]`);
      const hint = root.querySelector(`[data-limit-draft="${def.kind}"]`);
      if (button) button.disabled = chosen === undefined || (chosen === limit && !pending) || isAlreadyPending(limit, pending, chosen);
      if (hint) hint.textContent = chosen === undefined ? '' : limitDraftText(limit, pending, chosen);
    };
    LIMITS.forEach(paintDraft);

    /**
     * Redessine la page en gardant les choix de limite pas encore enregistrés : rerender() refait tout le HTML, donc
     * décocherait les groupes qu'on n'a pas enregistrés. `saved` : le groupe qu'on vient d'enregistrer, qui repart de
     * la limite en vigueur.
     */
    const rerenderKeepingDrafts = (saved) => {
      const drafts = LIMITS.filter((def) => def !== saved).map((def) => [def, chosenOf(def)]);
      rerender();
      for (const [def, value] of drafts) {
        if (value === undefined) continue;
        const radio = root.querySelector(`input[name="${def.name}"][value="${value ?? ''}"]`);
        if (radio) radio.checked = true;
        paintDraft(def);
      }
    };

    const onChange = (e) => {
      const setting = e.target.closest('[data-setting]');
      if (setting) {
        setSetting(setting.dataset.setting, setting.checked);
        return;
      }
      const def = LIMITS.find((l) => l.name === e.target.name);
      if (def) {
        // Sélectionner n'enregistre rien : une flèche du clavier traverse les options. Le bouton « Enregistrer » décide.
        paintDraft(def);
        return;
      }
      if (e.target.name === 'reminder') {
        const minutes = Number(e.target.value);
        setSetting('realityCheck', minutes);
        toast(`Rappel toutes les ${minutes} minutes.`, 'success');
      }
    };
    const onClick = async (e) => {
      const apply = e.target.closest('[data-apply-limit]');
      if (apply) {
        const def = LIMITS.find((l) => l.kind === apply.dataset.applyLimit);
        const value = def ? chosenOf(def) : undefined;
        if (value === undefined) return;
        // Déjà en attente : un nouvel enregistrement ne ferait que repousser l'échéance (le bouton est alors inactif).
        const { limit, pending } = limitsStatus()[def.kind];
        if (isAlreadyPending(limit, pending, value)) return;
        const res = setLimit(def.kind, value);
        if (!res.ok) toast(res.message, 'error');
        else if (res.from) toast(`C'est noté : le changement prendra effet le ${dateTimeFr(res.from)}. D'ici là, ta limite actuelle reste en place.`, 'info', 6000);
        else toast(value == null ? `${def.title} : aucune.` : `${def.title} fixée à ${eur(value)}.`, 'success');
        // Seul ce groupe est enregistré : les choix pas encore enregistrés des autres groupes restent cochés.
        rerenderKeepingDrafts(def);
        // Le focus reste dans le groupe : sur le bouton s'il reste actif, sinon sur le choix coché.
        const again = root.querySelector(`[data-apply-limit="${def.kind}"]`);
        const target = again && !again.disabled ? again : root.querySelector(`input[name="${def.name}"]:checked`);
        target?.focus({ preventScroll: true });
        return;
      }
      const pause = e.target.closest('[data-pause]');
      if (pause) {
        const hours = Number(pause.dataset.pause);
        const label = pause.textContent.trim();
        const ok = await confirmDialog({
          title: 'Mettre mon compte en pause ?',
          confirm: `Pause de ${label}`,
          body: `<p>Achats, recharges, évolutions, roue et participations seront suspendus pendant <strong>${label}</strong>. Ta collection et ton solde restent accessibles.</p><p class="muted small">La pause ne peut pas être annulée avant son terme, même en réinitialisant la démo.</p>`,
        });
        if (!ok) return;
        setPause(hours);
        toast('Ton compte est en pause.', 'info');
        rerenderKeepingDrafts();
        return;
      }
      const exclude = e.target.closest('[data-exclude]');
      if (exclude) {
        const days = Number(exclude.dataset.exclude);
        const label = EXCLUSIONS.find(([d]) => d === days)?.[1] || `${days} jours`;
        const extend = exclusionStatus().state === 'active';
        if (!(await confirmExclusion(days, label, extend))) return;
        const res = setExclusion(days);
        if (!res.ok) {
          toast(res.message, 'error');
          return;
        }
        toast(`Exclusion enregistrée jusqu'au ${dateTimeFr(res.until)}.`, 'info', 6000);
        rerenderKeepingDrafts();
        return;
      }
      if (e.target.closest('[data-resume]')) {
        const ok = await confirmDialog({
          title: 'Reprendre le jeu ?',
          confirm: 'Demander la reprise',
          body: `<p>Ton exclusion est terminée. Si tu reprends, le jeu ne redeviendra possible qu'après <strong>${RULES.limitRaiseDelayHours} heures</strong> : le temps de t'assurer que c'est bien ce que tu veux.</p><p class="muted small">Tes limites de dépenses et de recharge restent en place.</p>`,
        });
        if (!ok) return;
        const res = resumeAfterExclusion();
        if (res.ok) toast(`Reprise demandée : le jeu redevient possible le ${dateTimeFr(res.from)}.`, 'info', 6000);
        else toast(res.message, 'error');
        rerenderKeepingDrafts();
        return;
      }
      if (e.target.closest('[data-reset]')) {
        const ok = await confirmDialog({
          title: 'Réinitialiser la démo ?',
          confirm: 'Tout effacer',
          danger: true,
          body: '<p>Ton compte démo, ton solde fictif, ta collection, tes tirages et tes réglages seront effacés de ce navigateur.</p><p class="muted small">Cette action est définitive. Tes limites, ton activité des 30 derniers jours, une pause ou une exclusion en cours sont conservées.</p>',
        });
        if (!ok) return;
        resetDemo();
        toast('La démo a été réinitialisée.', 'success');
        navigate('/');
      }
    };
    root.addEventListener('change', onChange);
    root.addEventListener('click', onClick);
    return () => {
      root.removeEventListener('change', onChange);
      root.removeEventListener('click', onClick);
    };
  },
};
