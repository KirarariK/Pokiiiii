// Contact. En démonstration, le formulaire n'envoie rien.

import { BRAND } from '../config.js';
import { esc } from '../format.js';
import { icon } from '../icons.js';
import { note, pageHead } from '../ui/blocks.js';
import { toast } from '../ui/modal.js';

/** Un champ du formulaire : étiquette, aide et message d'erreur propres, reliés par aria-describedby. */
function field({ id, name, label, type = 'text', area = false, attrs = '', hint = '', error }) {
  const described = [hint && `${id}-hint`, `${id}-error`].filter(Boolean).join(' ');
  const control = area
    ? `<textarea class="input" id="${id}" name="${name}" required ${attrs} aria-describedby="${described}"></textarea>`
    : `<input class="input" id="${id}" name="${name}" type="${type}" required ${attrs} aria-describedby="${described}">`;
  return `<div class="field">
            <label for="${id}">${label}</label>${control}
            ${hint ? `<span class="hint" id="${id}-hint">${hint}</span>` : ''}
            <span class="field__error" id="${id}-error" data-field-error="${esc(error)}" hidden></span>
          </div>`;
}

export default {
  title: 'Contact',
  render() {
    return `
    ${pageHead({ icon: 'mail', title: 'Contact' })}
    <div class="grid-2 grid-2--wide">
      <section class="panel panel--pad">
        <h2>Formulaire de contact</h2>
        <form class="form" data-contact novalidate>
          ${field({ id: 'c-name', name: 'name', label: 'Nom complet', attrs: 'autocomplete="name" maxlength="80"', error: 'Indique ton nom.' })}
          ${field({ id: 'c-email', name: 'email', label: 'E-mail', type: 'email', attrs: 'autocomplete="email" maxlength="120"', error: 'Indique une adresse e-mail valide, par exemple nom@domaine.fr.' })}
          ${field({ id: 'c-subject', name: 'subject', label: 'Sujet', attrs: 'maxlength="120"', error: 'Indique un sujet.' })}
          ${field({ id: 'c-message', name: 'message', label: 'Message', area: true, attrs: 'rows="6" maxlength="2000"', hint: '2 000 caractères maximum', error: 'Écris ton message.' })}
          <p class="form__error" data-error role="alert" hidden></p>
          <button class="btn btn--primary btn--lg" type="submit">${icon('send', { size: 18 })}Envoyer le message</button>
        </form>
        ${note("Démonstration : le formulaire n'est relié à aucune boîte de réception, rien n'est envoyé ni conservé.", 'demo')}
      </section>
      <aside class="panel panel--pad">
        <h2>Autres moyens</h2>
        <dl class="kv kv--stack">
          <div><dt>${icon('mail', { size: 16 })} E-mail</dt><dd><a href="mailto:${esc(BRAND.email)}">${esc(BRAND.email)}</a> <span class="muted">(exemple, sans boîte derrière)</span></dd></div>
          <div><dt>${icon('map-pin', { size: 16 })} Adresse</dt><dd>${esc(BRAND.company)}<br>${esc(BRAND.address)}</dd></div>
          <div><dt>${icon('clock', { size: 16 })} Délai de réponse</dt><dd>Aucun en démonstration : personne ne lit ces messages.</dd></div>
        </dl>
      </aside>
    </div>`;
  },
  mount(root) {
    const form = root.querySelector('[data-contact]');
    const error = root.querySelector('[data-error]');

    /** Affiche ou efface le message propre à un champ. */
    const mark = (input, invalid) => {
      const msg = form.querySelector(`#${input.id}-error`);
      input.setAttribute('aria-invalid', String(invalid));
      msg.textContent = invalid ? msg.dataset.fieldError : '';
      msg.hidden = !invalid;
    };
    const onInput = (e) => {
      if (e.target.matches('.input') && e.target.getAttribute('aria-invalid') === 'true' && e.target.checkValidity()) mark(e.target, false);
    };
    const onSubmit = (e) => {
      e.preventDefault();
      const invalid = [...form.querySelectorAll('.input')].filter((input) => {
        const bad = !input.checkValidity() || !input.value.trim();
        mark(input, bad);
        return bad;
      });
      if (invalid.length) {
        error.textContent = invalid.length === 1 ? 'Un champ est à corriger.' : `${invalid.length} champs sont à corriger.`;
        error.hidden = false;
        invalid[0].focus();
        return;
      }
      error.hidden = true;
      form.reset();
      toast("Démonstration : le message n'a pas été envoyé.", 'info', 5000);
    };
    form.addEventListener('submit', onSubmit);
    form.addEventListener('input', onInput);
    return () => {
      form.removeEventListener('submit', onSubmit);
      form.removeEventListener('input', onInput);
    };
  },
};
