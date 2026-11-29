// Racine de la table d'un pack, affichée sur sa page. L'attribut data-root est lu au moment de l'achat :
// si la table a changé entre l'affichage et le clic, l'achat est refusé (voir buyPacks dans js/store.js).

import { packTable } from '../catalog.js';
import { esc } from '../format.js';
import { returnChangeNote } from './changelog-view.js';

/** Paragraphe « version + racine » de la table du moment, avec la racine complète à la demande. */
export function tableRootNote(pack) {
  const table = packTable(pack);
  if (!table.ok) return '';
  return `<div class="muted small table-root" data-table-root data-root="${esc(table.digest)}">
    <p>Table du coffre en direct : elle change à chaque carte qui entre ou sort. Version <code>${esc(table.version)}</code>. Le premier tirage se fait sur la table que tu vois : si elle change avant ton clic, l'achat est refusé. Dans une commande de plusieurs packs, chaque tirage suivant se fait sur la table recalculée après la carte gagnée.</p>
    <details class="proof"><summary>Racine complète de la table</summary><code class="proof__path">${esc(table.digest)}</code><a href="#/equite?spec=1">Comment la vérifier</a></details>
    ${returnChangeNote(pack.slug)}
  </div>`;
}
