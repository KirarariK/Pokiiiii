#!/usr/bin/env node
// Affiche l'empreinte des règles en vigueur (retours des packs, taux de rachat, marge d'Évolution, barème de la
// roue, cashback, bonus, garde-fous). À recopier dans la dernière entrée de js/data/changelog.js quand on publie
// un changement de règle ; `npm run smoke` échoue tant qu'elle ne correspond pas.
//   node scripts/rules-fingerprint.mjs          empreinte seule
//   node scripts/rules-fingerprint.mjs --json   et les règles qui la composent

import './shim-storage.mjs';
import { CHANGELOG, rulesFingerprint, rulesSnapshot } from '../js/data/changelog.js';

const fingerprint = rulesFingerprint();
if (process.argv.includes('--json')) console.log(JSON.stringify(rulesSnapshot(), null, 2));
console.log(fingerprint);
console.log(fingerprint === CHANGELOG[0].fingerprint ? '(identique à la dernière entrée du registre)' : '(différente de la dernière entrée du registre : publier le changement dans js/data/changelog.js)');
