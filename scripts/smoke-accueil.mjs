// Contrôles du lot « accueil » : chiffres de résultat des packs (gain après rachat, médiane, séries de dix packs),
// meilleure chance d'une carte, typographie des pourcentages. Appelé par scripts/smoke.mjs.

import { RULES } from '../js/config.js';
import { bestDropOfCard, dropTable, dropsOfCard, outcomeRange, outcomeStats, packAvailable, seriesStats } from '../js/catalog.js';
import { PACKS } from '../js/data/packs.js';
import { TICKETS } from '../js/fair.js';
import { NNBSP, oneIn, pct, pctFine } from '../js/format.js';
import { seeded } from '../js/rng.js';
import fs from 'node:fs';

/** @param {(ok: boolean, message: string) => void} check */
export default function smokeAccueil(check) {
  console.log('\nAccueil : chiffres de résultat des packs');
  const open = PACKS.filter(packAvailable);
  check(open.length > 0, `${open.length} packs en vente pour les chiffres de résultat`);

  for (const pack of open) {
    const drops = dropTable(pack);
    const o = outcomeStats(pack);
    // Somme exacte des probabilités des plages de tickets, recalculée à part.
    const exact = (test) => drops.reduce((sum, d) => sum + (test(d) ? (d.to - d.from) / TICKETS : 0), 0);
    const back = (d, rate) => Math.round(d.card.value * rate);
    const gain = exact((d) => back(d, RULES.buybackRate) > pack.price);
    const refund = exact((d) => back(d, RULES.buybackRate) >= pack.price);
    check(Math.abs(o.gain - gain) < 1e-12 && Math.abs(o.refund - refund) < 1e-12, `${pack.slug} : gain après rachat ${pctFine(o.gain)} = somme exacte des plages de tickets`);
    check(o.gain <= o.refund + 1e-12 && o.refund <= o.valueAtLeastPrice + 1e-12 && o.gainLater <= o.gain + 1e-12, `${pack.slug} : gain ≤ rachat ≥ prix ≤ cote ≥ prix, et le tarif d'après la garantie n'améliore rien`);
    // Carte médiane : moins de la moitié des tirages en dessous, au moins la moitié jusqu'à elle comprise.
    const below = exact((d) => d.card.value < o.median);
    const upTo = exact((d) => d.card.value <= o.median);
    check(below < 0.5 && upTo >= 0.5 - 1e-12, `${pack.slug} : carte médiane ${(o.median / 100).toFixed(2)} € (${Math.round(o.medianPct * 100)} % du prix) au milieu de la table`);
    const maxValue = Math.max(...drops.map((d) => d.card.value));
    check(o.top.card.value === maxValue && o.top.p > 0, `${pack.slug} : la plus grosse carte possible est bien celle de la table`);
  }

  // Séries de dix packs : simulation à graine fixe, recoupée par une seconde simulation indépendante (autre graine, plus longue).
  console.log('Accueil : séries de dix packs');
  for (const pack of open) {
    const s = seriesStats(pack, 10);
    const again = seriesStats(pack, 10);
    check(s === again, `${pack.slug} : mêmes chiffres à chaque appel (graine fixe, résultat gardé)`);
    const drops = dropTable(pack);
    const ends = drops.map((d) => d.to);
    const next = seeded(`recoupement:${pack.slug}`);
    const trials = 80_000;
    const spent = 10 * pack.price;
    let wins = 0;
    const totals = [];
    for (let t = 0; t < trials; t++) {
      let total = 0;
      for (let k = 0; k < 10; k++) {
        const ticket = Math.floor(next() * TICKETS);
        total += Math.round(drops[ends.findIndex((end) => ticket < end)].card.value * RULES.buybackRate);
      }
      totals.push(total / spent);
      if (total > spent) wins++;
    }
    totals.sort((a, b) => a - b);
    const q = (x) => totals[Math.floor(x * trials)];
    check(Math.abs(s.gain - wins / trials) < 0.012, `${pack.slug} : ×10 en gain ${pctFine(s.gain)} (recoupement ${pctFine(wins / trials)}, écart < 1,2 point)`);
    check(Math.abs(s.p50 - q(0.5)) < 0.03 && s.p05 < s.p50 && s.p50 < s.p95, `${pack.slug} : ×10 médiane ${pct(s.p50 * 100)} de la mise (recoupement ${pct(q(0.5) * 100)}), 5e et 95e centiles ordonnés`);
  }
  const range = outcomeRange((o) => o.gain);
  check(range && range.low > 0 && range.high < 1 && range.low <= range.high, `fourchette du gain après rachat : ${pct(range.low * 100)} à ${pct(range.high * 100)}`);

  // Meilleure chance d'une carte : celle du pack où elle sort le plus souvent.
  console.log('Accueil : meilleure chance d’une carte');
  const sample = open.flatMap((p) => dropTable(p).slice(0, 3).map((d) => d.card.id));
  const consistent = sample.every((id) => {
    const best = bestDropOfCard(id);
    const all = dropsOfCard(id, PACKS);
    return best && all.length && Math.abs(best.p - Math.max(...all.map((x) => x.p))) < 1e-15 && best.others === all.length - 1;
  });
  check(consistent, `bestDropOfCard : ${sample.length} cartes de tête, chance = maximum des packs qui la proposent`);
  check(bestDropOfCard('zz-absente') === null, 'bestDropOfCard : null pour une carte qu’aucun pack ne propose');

  // Sachets en deux tailles : la version réduite (listes, vitrines) existe pour chaque pack et reste légère.
  console.log('Accueil : sachets en deux tailles');
  {
    const file = (rel) => new URL(`../${rel}`, import.meta.url);
    const missing = PACKS.filter((p) => !fs.existsSync(file(`assets/packs/${p.slug}-sm.webp`))).map((p) => p.slug);
    check(missing.length === 0, `chaque pack a sa version réduite assets/packs/<pack>-sm.webp (${missing.length ? `manquent : ${missing.join(', ')}` : `${PACKS.length} fichiers`})`);
    const heavy = PACKS.filter((p) => fs.existsSync(file(`assets/packs/${p.slug}-sm.webp`)) && fs.statSync(file(`assets/packs/${p.slug}-sm.webp`)).size >= fs.statSync(file(`assets/packs/${p.slug}.webp`)).size * 0.6).map((p) => p.slug);
    check(heavy.length === 0, 'chaque version réduite pèse moins de 60 % de l’illustration complète');
  }

  // Typographie : espace fine insécable avant « % », « 1 sur N » insécable.
  console.log('Accueil : typographie');
  check(pct(76) === `76${NNBSP}%` && pct(77.5) === `77,5${NNBSP}%` && pctFine(0.141) === `14,1${NNBSP}%`,'pct et pctFine : espace fine insécable avant le signe %');
  check(!/ %/.test(pct(12.3)) && !/ %/.test(pctFine(0.0123)), 'aucune espace ordinaire avant « % » (pas de « % » orphelin)');
  check(oneIn(0.0263) === '1 sur 38' && oneIn(0) === '—', 'oneIn : « 1 sur 38 », insécable');
}
