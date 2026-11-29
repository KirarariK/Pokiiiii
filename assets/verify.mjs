#!/usr/bin/env node
// Vérificateur indépendant des tirages de Coffreo.
//
//   node verify.mjs journal.json     contrôle chaque tirage dont la graine serveur a été révélée
//   node verify.mjs --exemple        rejoue le vecteur de test de la spécification (docs/EQUITE_SPEC.md)
//
// Le journal s'exporte depuis la page « Équité » du site. Ce script n'utilise que `node:crypto` et `node:fs` :
// il ne lit AUCUN code du site, c'est ce qui en fait un second calcul indépendant du premier.
//
// Quatre verdicts par tirage : « conforme », « conforme, sans preuve d'inclusion », « ÉCART » et « en cours » (graine
// pas encore révélée). Le deuxième ne concerne que les tirages de pack d'AVANT l'enregistrement des preuves de table
// (pas de marque `pv` dans leur résultat) : leur ticket est vérifié, pas l'appartenance de leur carte à la table. Ils sont
// tolérés, comptés à part, et « Tout est conforme. » n'est écrit que s'il n'en reste aucun. Un tirage marqué `pv` dont
// la preuve manque est un écart.
// « Tout est conforme. » n'est jamais écrit sans qu'au moins un tirage ait été contrôlé : un journal sans aucun tirage
// dit « Aucun tirage à contrôler dans ce fichier : rien n'a été vérifié. ». Le champ `withheld` du journal (nombre de
// tirages laissés hors du fichier parce que leur carte est à révéler) est repris comme réserve, et retire aussi la phrase.
// Code de sortie : 0 aucun écart (lire le message final : « Tout est conforme. » ou les réserves), 1 au moins un écart,
// 2 fichier ou usage invalide.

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

/**
 * Écarts d'un tirage dont la graine serveur est connue (liste vide : conforme) et, pour un tirage de pack, s'il est conforme
 * SANS preuve d'inclusion (ancien format, d'avant l'enregistrement des preuves : `noProof`).
 */
function problems(roll, seed, table) {
  const o = roll.outcome && typeof roll.outcome === 'object' ? roll.outcome : {};
  const game = String(roll.game);
  const out = [];
  let noProof = false;
  if (sha(seed) !== roll.hash) out.push("la graine ne correspond pas à l'empreinte annoncée");
  const ticket = ticketOf(seed, roll.clientSeed, roll.nonce, roll.game);
  if (ticket !== roll.ticket) out.push(`ticket recalculé ${ticket}, journal ${roll.ticket}`);
  // Le résultat attendu dépend du jeu, pas de ce que le journal contient : un résultat retiré est un écart.
  if (game.startsWith('pack:')) {
    if (!(Number.isInteger(o.from) && Number.isInteger(o.to))) out.push('plage de la carte absente ou illisible');
    else {
      if (!(roll.ticket >= o.from && roll.ticket < o.to)) out.push(`ticket ${roll.ticket} hors de la plage ${o.from}-${o.to - 1}`);
      if (typeof o.proof === 'string' && Number.isInteger(o.value) && typeof o.digest === 'string') {
        const why = inclusion(o);
        if (why) out.push(`preuve d'inclusion : ${why}`);
      } else if (Number.isInteger(o.pv) || typeof o.proof === 'string') out.push("preuve d'inclusion absente ou incomplète alors que ce tirage doit en avoir une");
      else noProof = true;
    }
  } else if (game === 'evolution') {
    if (typeof o.win !== 'boolean' || !Number.isInteger(o.winBelow)) out.push('résultat ou seuil de la tentative absent');
    else if (o.win !== roll.ticket < o.winBelow) out.push(`résultat incohérent avec le seuil ${o.winBelow}`);
  } else if (game === 'cashback') {
    if (!Number.isFinite(o.factor)) out.push('multiplicateur absent');
    else if (wheel(roll.ticket, table) !== o.factor) out.push(`multiplicateur ×${o.factor} différent du barème de la roue`);
  }
  return { out, noProof };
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
  const seeds = new Map(journal.seeds.filter((s) => s && typeof s === 'object').map((s) => [sha(String(s.serverSeed)), String(s.serverSeed)]));
  const table = Array.isArray(journal.wheel) && journal.wheel.length ? journal.wheel : [[1, TICKETS]];
  const seen = new Set();
  // Champ additif : tirages que l'export a écartés (carte à révéler). Il n'est que déclaratif, mais c'est une réserve à lire.
  const withheld = Number.isInteger(journal.withheld) && journal.withheld > 0 ? journal.withheld : 0;
  let ok = 0;
  let noProof = 0;
  let pending = 0;
  let bad = 0;
  for (const roll of journal.rolls) {
    if (!roll || typeof roll !== 'object') {
      bad++;
      console.log('  ÉCART     entrée du journal illisible');
      continue;
    }
    const name = `n° ${roll.nonce} (${roll.label || roll.game}, graine ${String(roll.hash).slice(0, 8)}…)`;
    const seed = seeds.get(roll.hash);
    if (!seed) {
      pending++;
      console.log(`  en cours  ${name} : graine serveur pas encore révélée`);
      continue;
    }
    const { out: found, noProof: legacy } = problems(roll, seed, table);
    const key = `${roll.hash}:${roll.nonce}`;
    if (seen.has(key)) found.push('numéro de tirage en double pour cette graine');
    seen.add(key);
    if (found.length) {
      bad++;
      console.log(`  ÉCART     ${name} : ${found.join(' ; ')}`);
    } else if (legacy) {
      noProof++;
      console.log(`  conforme, sans preuve d'inclusion  ${name}`);
    } else {
      ok++;
      console.log(`  conforme  ${name}`);
    }
  }
  console.log(`\n${journal.rolls.length} tirage(s) : ${ok} conforme(s), ${noProof ? `${noProof} conforme(s) sans preuve d'inclusion, ` : ''}${bad} écart(s), ${pending} en attente de la révélation de leur graine.`);
  if (noProof) {
    console.log(`Réserve : ${noProof} tirage(s) de pack d'avant l'enregistrement des preuves n'ont pas de preuve d'inclusion. Leur ticket est vérifié, pas l'appartenance de leur carte à la table annoncée : ils ne sont pas comptés « conformes ».`);
  }
  if (withheld) {
    const many = withheld > 1;
    console.log(`Réserve : ${withheld} tirage${many ? 's' : ''} dont la carte est à révéler ${many ? 'ne sont' : "n'est"} pas dans ce fichier, donc ${many ? "n'ont" : "n'a"} pas été contrôlé${many ? 's' : ''}. Exporte à nouveau le journal une fois ${many ? 'les cartes retournées' : 'la carte retournée'}.`);
  }
  if (!journal.rolls.length) console.log("Aucun tirage à contrôler dans ce fichier : rien n'a été vérifié.");
  else if (!bad && !pending && !noProof && !withheld && ok) console.log('Tout est conforme.');
  return bad ? 1 : 0;
}

process.exitCode = main(process.argv.slice(2));
