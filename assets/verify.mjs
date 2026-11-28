#!/usr/bin/env node
// Vérificateur indépendant des tirages de Coffreo.
//
//   node verify.mjs journal.json     contrôle chaque tirage dont la graine serveur a été révélée
//   node verify.mjs --exemple        rejoue le vecteur de test de la spécification (docs/EQUITE_SPEC.md)
//
// Le journal s'exporte depuis la page « Équité » du site. Ce script n'utilise que `node:crypto` et `node:fs` :
// il ne lit AUCUN code du site, c'est ce qui en fait un second calcul indépendant du premier.
// Code de sortie : 0 tout est conforme, 1 au moins un écart, 2 fichier ou usage invalide.

import { createHash, createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';

const TICKETS = 1_000_000;
const sha = (text) => createHash('sha256').update(text, 'utf8').digest('hex');

/** Ticket = ⌊ n × 1 000 000 / 2^52 ⌋, n = les 13 premiers chiffres hexadécimaux du HMAC. La clé est la graine LUE COMME TEXTE. */
function ticketOf(seed, client, nonce, game) {
  const digest = createHmac('sha256', seed).update(`${client}:${nonce}:${game}`, 'utf8').digest('hex');
  return Number((BigInt(`0x${digest.slice(0, 13)}`) * BigInt(TICKETS)) >> 52n);
}

/** Refait le chemin de la feuille à la racine d'une table. Rend '' si tout est bon, sinon la raison de l'écart. */
function inclusion(o) {
  let { from, to } = o;
  if (!(Number.isInteger(from) && Number.isInteger(to) && from >= 0 && to > from && to <= TICKETS)) return 'plage de la carte impossible';
  let hash = sha(`L|${o.cardId}|${o.value}|${from}|${to}`);
  for (const step of o.proof ? o.proof.split(',') : []) {
    const [side, sibling, text] = step.split(':');
    const bound = Number(text);
    if (!/^[0-9a-f]{64}$/.test(sibling) || !Number.isInteger(bound)) return 'chemin de preuve illisible';
    if (side === 'g' && bound < from) {
      hash = sha(`N|${sibling}|${hash}|${bound}|${to}`);
      from = bound;
    } else if (side === 'd' && bound > to && bound <= TICKETS) {
      hash = sha(`N|${hash}|${sibling}|${from}|${bound}`);
      to = bound;
    } else return 'les plages du chemin se chevauchent';
  }
  if (from !== 0 || to !== TICKETS) return `les plages du chemin couvrent ${from} à ${to}, pas toute la table`;
  return hash === o.digest ? '' : `racine recalculée ${hash}, annoncée ${o.digest}`;
}

/** Multiplicateur de la roue : barème cumulé [[multiplicateur, tickets], …]. */
function wheel(ticket, table) {
  let cursor = 0;
  for (const [factor, tickets] of table) if (ticket < (cursor += tickets)) return factor;
  return table.at(-1)[0];
}

/** Écarts d'un tirage dont la graine serveur est connue (liste vide : conforme). */
function problems(roll, seed, table) {
  const o = roll.outcome || {};
  const out = [];
  if (sha(seed) !== roll.hash) out.push("la graine ne correspond pas à l'empreinte annoncée");
  const ticket = ticketOf(seed, roll.clientSeed, roll.nonce, roll.game);
  if (ticket !== roll.ticket) out.push(`ticket recalculé ${ticket}, journal ${roll.ticket}`);
  if ('from' in o) {
    if (!(roll.ticket >= o.from && roll.ticket < o.to)) out.push(`ticket ${roll.ticket} hors de la plage ${o.from}-${o.to - 1}`);
    if (typeof o.proof === 'string' && Number.isInteger(o.value)) {
      const why = inclusion(o);
      if (why) out.push(`preuve d'inclusion : ${why}`);
    }
  } else if ('win' in o) {
    if (o.win !== roll.ticket < o.winBelow) out.push(`résultat incohérent avec le seuil ${o.winBelow}`);
  } else if ('factor' in o && wheel(roll.ticket, table) !== o.factor) out.push(`multiplicateur ×${o.factor} différent du barème de la roue`);
  return out;
}

function main(args) {
  if (args.includes('--exemple')) {
    const seed = sha('coffreo-vecteur-de-test');
    const ticket = ticketOf(seed, 'vecteur-1', 7, 'pack:rosee');
    console.log(`graine ${seed}\nticket de « vecteur-1:7:pack:rosee » : ${ticket} (attendu 151896)`);
    return ticket === 151_896 ? 0 : 1;
  }
  const file = args.find((a) => !a.startsWith('--'));
  if (!file) {
    console.error('Usage : node verify.mjs journal.json   (ou --exemple)');
    return 2;
  }
  let journal;
  try {
    journal = JSON.parse(readFileSync(file, 'utf8'));
  } catch (err) {
    console.error(`Lecture impossible : ${err.message}`);
    return 2;
  }
  if (journal?.format !== 'coffreo-journal' || !Array.isArray(journal.rolls) || !Array.isArray(journal.seeds)) {
    console.error("Ce fichier n'est pas un journal exporté par la page Équité de Coffreo.");
    return 2;
  }
  // Les graines sont indexées par l'empreinte que NOUS calculons, pas par celle que le fichier prétend.
  const seeds = new Map(journal.seeds.map((s) => [sha(String(s.serverSeed)), String(s.serverSeed)]));
  const table = Array.isArray(journal.wheel) && journal.wheel.length ? journal.wheel : [[1, TICKETS]];
  const seen = new Set();
  let ok = 0;
  let pending = 0;
  let bad = 0;
  for (const roll of journal.rolls) {
    const name = `n° ${roll.nonce} (${roll.label || roll.game}, graine ${String(roll.hash).slice(0, 8)}…)`;
    const seed = seeds.get(roll.hash);
    if (!seed) {
      pending++;
      console.log(`  en cours  ${name} : graine serveur pas encore révélée`);
      continue;
    }
    const found = problems(roll, seed, table);
    const key = `${roll.hash}:${roll.nonce}`;
    if (seen.has(key)) found.push('numéro de tirage en double pour cette graine');
    seen.add(key);
    if (found.length) {
      bad++;
      console.log(`  ÉCART     ${name} : ${found.join(' ; ')}`);
    } else {
      ok++;
      console.log(`  conforme  ${name}`);
    }
  }
  console.log(`\n${journal.rolls.length} tirage(s) : ${ok} conforme(s), ${bad} écart(s), ${pending} en attente de la révélation de leur graine.`);
  if (!bad && !pending) console.log('Tout est conforme.');
  return bad ? 1 : 0;
}

process.exitCode = main(process.argv.slice(2));
