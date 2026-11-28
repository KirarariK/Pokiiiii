// Connexion / inscription au compte démo (pseudo uniquement, stocké localement).

import { BRAND, RULES } from '../config.js';
import { packBySlug } from '../data/packs.js';
import { esc, eur } from '../format.js';
import { icon } from '../icons.js';
import { getState, isLoggedIn, login, signup } from '../store.js';
import { note } from '../ui/blocks.js';
import { toast } from '../ui/modal.js';
import { logoMark } from '../ui/shell.js';

/** N'accepte qu'un chemin interne comme destination après connexion. */
function safeRedirect(value) {
  return typeof value === 'string' && /^\/[a-z0-9/_?=&%-]*$/i.test(value) && !value.startsWith('//') ? value : '/packs';
}

/** Dernière date de naissance admise (AAAA-MM-JJ) : il faut avoir l'âge minimal aujourd'hui. */
function adultBefore() {
  const d = new Date();
  d.setFullYear(d.getFullYear() - RULES.minAge);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Pack visé par la page de départ (redirect = /packs/<pack>?qty=n), ou null : l'écran dit ce que le visiteur voulait faire. */
function targetPack(redirect) {
  const m = /^\/packs\/([a-z0-9-]+)(?:\?(.*))?$/i.exec(String(redirect || ''));
  const pack = m && packBySlug(m[1]);
  if (!pack) return null;
  const qty = Math.min(RULES.maxPacksPerOrder, Math.max(1, Number.parseInt(new URLSearchParams(m[2] || '').get('qty'), 10) || 1));
  return { pack, qty };
}

/**
 * Ce que le crédit de bienvenue est vraiment, avant l'inscription et non après : un bonus à jouer, pas de l'argent
 * retirable. Les chiffres viennent de RULES (le texte suit si on les change).
 */
function bonusTerms() {
  const credit = RULES.welcomeCredit;
  const wager = RULES.bonus.wagering;
  if (!(credit > 0)) return '';
  return `<div class="auth__bonus">
    ${icon('gift', { size: 20 })}
    <div>
      <p><strong>${eur(credit)} de crédits fictifs, à jouer ${wager} fois.</strong> Ce n'est pas un solde retirable : il faut miser ${eur(credit * wager)} en packs avant que ce qui reste soit à toi.</p>
      <p class="small">En attendant, une carte payée avec ce bonus ne peut pas être expédiée, ces mises ne donnent pas de cashback, et un reliquat non joué peut être repris. <a href="#/faq">Voir la FAQ</a></p>
    </div>
  </div>`;
}

export default {
  title: 'Connexion',
  render({ query }) {
    const existing = getState().user;
    const mode = query.mode === 'inscription' || !existing ? 'inscription' : 'connexion';
    const signupMode = mode === 'inscription';
    const redirect = query.redirect ? `&redirect=${encodeURIComponent(query.redirect)}` : '';
    const target = targetPack(query.redirect);
    return `
    <section class="auth">
      <div class="auth__brand">${logoMark(44)}<h1>${esc(BRAND.name)}</h1><p class="muted">${esc(BRAND.tagline)}</p></div>
      <div class="panel panel--pad auth__card">
        ${
          target
            ? `<p class="auth__goal">${icon('package-open', { size: 18 })}<span>${signupMode ? `Pour ouvrir <strong>${target.qty > 1 ? `${target.qty} × ` : ''}${esc(target.pack.name)}</strong> (${eur(target.pack.price * target.qty)}), crée ton compte démo ou <a href="#/packs/${target.pack.slug}?essai=1">essaie d'abord sans compte</a>.` : `Connecte-toi pour ouvrir <strong>${target.qty > 1 ? `${target.qty} × ` : ''}${esc(target.pack.name)}</strong> (${eur(target.pack.price * target.qty)}), ou <a href="#/packs/${target.pack.slug}?essai=1">essaie d'abord sans compte</a>.`}</span></p>`
            : ''
        }
        <nav class="tabs tabs--full" aria-label="Accès au compte">
          <a class="tab ${!signupMode ? 'is-active' : ''}" ${!signupMode ? 'aria-current="page"' : ''} href="#/connexion?mode=connexion${redirect}">Se connecter</a>
          <a class="tab ${signupMode ? 'is-active' : ''}" ${signupMode ? 'aria-current="page"' : ''} href="#/connexion?mode=inscription${redirect}">S'inscrire</a>
        </nav>

        <form class="form" data-auth novalidate>
          <div class="field">
            <label for="auth-pseudo">Pseudo</label>
            <input class="input" id="auth-pseudo" name="pseudo" autocomplete="username" required minlength="3" maxlength="16" placeholder="${signupMode ? 'Choisis un pseudo' : 'Ton pseudo'}" value="${!signupMode && existing ? esc(existing.pseudo) : ''}" autofocus>
            <span class="hint">3 à 16 caractères : lettres, chiffres, tiret ou underscore.</span>
          </div>
          ${
            signupMode
              ? `<div class="field">
                   <label for="auth-birth">Date de naissance</label>
                   <input class="input" id="auth-birth" name="birth" type="date" autocomplete="bday" required max="${adultBefore()}">
                   <span class="hint">Réservé aux ${RULES.minAge} ans et plus. La date sert au contrôle et n'est pas enregistrée.</span>
                 </div>
                 ${bonusTerms()}
                 <label class="check"><input type="checkbox" name="terms" required><span>J'accepte les <a href="#/legal/cgu">conditions d'utilisation</a>. J'ai lu la <a href="#/legal/confidentialite">politique de confidentialité</a>.</span></label>`
              : ''
          }
          <p class="form__error" data-error role="alert" hidden></p>
          <button class="btn btn--primary btn--lg btn--block" type="submit">${icon(signupMode ? 'user-plus' : 'log-in', { size: 18 })}${signupMode ? 'Créer mon compte démo' : 'Se connecter'}</button>
        </form>

        ${note(signupMode ? "Démonstration : aucun mot de passe ni e-mail. Le compte est enregistré dans ce navigateur, rien n'est envoyé nulle part." : "Démonstration : le compte n'existe que dans ce navigateur.", 'demo')}
      </div>
    </section>`;
  },
  mount(root, { query, navigate }) {
    if (isLoggedIn()) {
      navigate(safeRedirect(query.redirect), { replace: true });
      return null;
    }
    const form = root.querySelector('[data-auth]');
    const error = root.querySelector('[data-error]');
    const signupMode = Boolean(form.elements.birth);
    const onSubmit = (e) => {
      e.preventDefault();
      form.querySelectorAll('[aria-invalid]').forEach((el) => el.removeAttribute('aria-invalid'));
      const fail = (message, field = form.elements.pseudo) => {
        error.textContent = message;
        error.hidden = false;
        field.setAttribute('aria-invalid', 'true');
        field.focus();
      };
      if (form.elements.pseudo.value.trim().length < 3) return fail('Choisis un pseudo de 3 à 16 caractères.');
      if (signupMode) {
        const birth = form.elements.birth.value;
        if (!birth) return fail('Indique ta date de naissance.', form.elements.birth);
        if (birth > adultBefore()) return fail(`Le site est réservé aux personnes de ${RULES.minAge} ans ou plus.`, form.elements.birth);
      }
      if (signupMode && !form.elements.terms.checked) return fail("Tu dois accepter les conditions d'utilisation.", form.elements.terms);
      const res = signupMode ? signup(form.elements.pseudo.value) : login(form.elements.pseudo.value);
      if (!res.ok) return fail(res.message);
      toast(signupMode ? `Bienvenue ! ${eur(RULES.welcomeCredit)} de crédits fictifs : un bonus à jouer ${RULES.bonus.wagering} fois (${eur(RULES.welcomeCredit * RULES.bonus.wagering)} de mises), détail sur la page Solde.` : 'Content de te revoir.', 'success', 5600);
      navigate(safeRedirect(query.redirect), { replace: true });
      return undefined;
    };
    form.addEventListener('submit', onSubmit);
    return () => form.removeEventListener('submit', onSubmit);
  },
};
