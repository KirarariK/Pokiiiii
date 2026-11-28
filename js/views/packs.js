// Liste des packs.

import { PACKS } from '../data/packs.js';
import { packTile, pageHead } from '../ui/blocks.js';
import { icon } from '../icons.js';

export default {
  nav: 'packs',
  title: 'Packs mystère',
  render() {
    return `
    ${pageHead({ icon: 'package', title: 'Packs mystère' })}
    <div class="pack-grid pack-grid--wide">${PACKS.map(packTile).join('')}</div>
    <p class="muted small center">${icon('info', { size: 14 })} Démonstration : aucune carte physique, aucun état garanti. Les cotes ne distinguent pas l'état.</p>`;
  },
};
