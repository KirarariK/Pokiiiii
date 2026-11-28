// Partager une trouvaille : un texte brut, que le joueur relit puis copie ou envoie.
//
// Pas d'image : les visuels des cartes viennent de pokemontcg.io, et les exporter dans un canvas
// ajouterait un usage de visuels protégés (et dépend des en-têtes de l'hébergeur). Pas de lien vers
// un « profil public » non plus : sans serveur, personne d'autre que le joueur ne peut ouvrir ce
// lien, et le texte le dit.

import { cardById } from '../catalog.js';
import { BRAND } from '../config.js';
import { packBySlug } from '../data/packs.js';
import { esc, eur, num } from '../format.js';
import { icon } from '../icons.js';
import { openModal, toast } from './modal.js';
import { copyText } from './retention.js';

/**
 * Texte de partage d'une carte du joueur. Il contient ce qu'il faut pour vérifier le tirage (numéro et
 * ticket), la cote indicative, et rappelle que c'est une démonstration.
 * @param {{ cardId: string, pack: string, value: number, roll?: { nonce: number, ticket: number } }} owned
 */
export function shareText(owned) {
  const card = cardById(owned.cardId);
  const pack = packBySlug(owned.pack);
  const where = pack ? ` dans un ${pack.name}` : owned.pack === 'evolution' ? ' grâce à une Évolution' : '';
  const proof = owned.roll ? `, tirage n° ${num(owned.roll.nonce)}, ticket ${num(owned.roll.ticket)} sur 1 000 000` : '';
  return `J'ai obtenu ${card ? card.name : 'une carte'} (cote indicative ${eur(owned.value)})${where} sur ${BRAND.name}${proof}. Démonstration : crédits fictifs, aucune carte réelle, lien non public (le tirage ne se vérifie que dans mon navigateur).`;
}

/** Ouvre la fenêtre de partage : texte à relire, bouton pour le copier, et pour l'envoyer si le navigateur sait le faire. */
export function openShare(owned) {
  const text = shareText(owned);
  const canShare = typeof navigator.share === 'function';
  openModal({
    title: 'Partager ma trouvaille',
    size: 'sm',
    body: `<p class="muted small">Voici le texte, tel qu'il sera copié. Relis-le : rien n'est envoyé nulle part sans ton geste.</p>
      <label class="sr-only" for="share-text">Texte à partager</label>
      <textarea class="input share__text" id="share-text" readonly rows="6" data-share-text>${esc(text)}</textarea>
      <p class="small muted">Sans serveur, ce texte ne mène à aucune page publique : le tirage se vérifie uniquement sur ton appareil, page « Équité ».</p>`,
    footer: `<button class="btn btn--secondary" type="button" data-close>Fermer</button>
             ${canShare ? `<button class="btn btn--secondary" type="button" data-share-send>${icon('send', { size: 16 })}Envoyer…</button>` : ''}
             <button class="btn btn--primary" type="button" data-share-copy autofocus>${icon('file-text', { size: 16 })}Copier le texte</button>`,
    onMount(el) {
      const area = el.querySelector('[data-share-text]');
      el.querySelector('[data-share-copy]').addEventListener('click', async () => {
        if (await copyText(text)) toast('Texte copié dans le presse-papiers.', 'success');
        else {
          // Pas d'accès au presse-papiers : on sélectionne le texte, il suffit de le copier à la main.
          area.focus();
          area.select();
          toast('Copie automatique impossible : le texte est sélectionné, copie-le à la main.', 'info', 5000);
        }
      });
      el.querySelector('[data-share-send]')?.addEventListener('click', async () => {
        try {
          await navigator.share({ title: `${BRAND.name} : ma trouvaille`, text });
        } catch {
          // Partage annulé par le joueur : rien à faire.
        }
      });
    },
  });
}
