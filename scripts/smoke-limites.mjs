// Contrôles du jeu responsable étendu (lot « confiance ») : limites sur 7 et 30 jours, limite de recharge,
// exclusion, activité, états altérés. Appelé par scripts/smoke-confiance.mjs.

import { packAvailable } from '../js/catalog.js';
import { RULES, STORAGE_KEY } from '../js/config.js';
import { PACKS } from '../js/data/packs.js';
import * as store from '../js/store.js';

export default async function limitsChecks(check) {
  console.log('\nConfiance : jeu responsable étendu');
  const st = () => store.getState();
  const cheap = PACKS.filter(packAvailable).sort((a, b) => a.price - b.price)[0];
  const hours = (h) => h * 3_600_000;
  const dayKeyAgo = (n) => {
    const d = new Date();
    d.setDate(d.getDate() - n);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };

  store.resetDemo();
  store.signup('Prudent');
  store.deposit(500_00);
  // Limite sur 7 jours : refus de l'achat qui la dépasserait, avec ce qu'il reste. L'activité survit à la
  // réinitialisation : les limites se posent donc par rapport à ce qui est déjà compté.
  const base7 = store.activityOver(7).spent;
  check(store.setLimit('weekly', base7 + 20_00).ok && st().limits.weekly === base7 + 20_00, 'limite sur 7 jours posée');
  check(store.buyPacks(cheap.slug, 2).ok, `limite sur 7 jours : deux packs à ${cheap.price / 100} € passent`);
  const over = store.buyPacks(cheap.slug, 1);
  check(over.code === 'limit' && over.message.includes('sur 7 jours') && over.message.includes('il te reste') && store.limitsStatus().weekly.left === 20_00 - 2 * cheap.price, `limite sur 7 jours : le troisième est refusé (« ${over.message} »)`);
  // Une baisse est immédiate, un relèvement attend 48 h, un retrait aussi.
  const raise = store.setLimit('weekly', base7 + 100_00);
  check(st().limits.weekly === base7 + 20_00 && raise.from > Date.now() + hours(RULES.limitRaiseDelayHours - 1) && st().limits.pend.weekly?.value === base7 + 100_00, `limite sur 7 jours : relèvement différé de ${RULES.limitRaiseDelayHours} h`);
  check(store.buyPacks(cheap.slug, 1).code === 'limit', 'limite sur 7 jours : tant que le relèvement attend, la limite en vigueur bloque');
  const lower = store.setLimit('weekly', base7 + 18_00);
  check(st().limits.weekly === base7 + 18_00 && lower.from === null && !st().limits.pend.weekly, 'limite sur 7 jours : une baisse est immédiate et annule le relèvement en attente');
  store.setLimit('weekly', null);
  check(st().limits.weekly === base7 + 18_00 && st().limits.pend.weekly?.value === null, 'limite sur 7 jours : un retrait est différé aussi');
  st().limits.pend.weekly.from = Date.now() - 1;
  check(store.limitsStatus().weekly.limit === null && !st().limits.pend.weekly, 'limite sur 7 jours : le changement prend effet à son échéance');
  check(store.buyPacks(cheap.slug, 1).ok, 'limite sur 7 jours levée : l’achat passe');
  check(store.setLimit('inconnue', 5).code === 'kind' && store.setLimit('weekly', Number.NaN).code === 'amount', 'limite : type inconnu ou montant invalide refusés');

  // Limite sur 30 jours : elle compte aussi ce qui a été dépensé il y a plus d'une semaine.
  st().activity.days[dayKeyAgo(12)] = { spent: 90_00, deposited: 0, received: 0 };
  check(store.activityOver(30).spent - store.activityOver(7).spent === 90_00, 'activité : une dépense d’il y a 12 jours compte dans les 30 jours, pas dans les 7');
  st().activity.days[dayKeyAgo(33)] = { spent: 1_000_00, deposited: 0, received: 0 };
  check(store.activityOver(30).spent === store.activityOver(7).spent + 90_00, 'activité : une dépense d’il y a 33 jours ne compte plus dans les 30 jours');
  const spent30 = store.activityOver(30).spent;
  store.setLimit('monthly', spent30 + cheap.price);
  check(store.buyPacks(cheap.slug, 1).ok && store.limitsStatus().monthly.left === 0, 'limite sur 30 jours : l’achat qui tombe pile sur la limite passe, il ne reste rien');
  const monthly = store.buyPacks(cheap.slug, 1);
  check(monthly.code === 'limit' && monthly.message.includes('sur 30 jours') && monthly.message.includes('0,00'), `limite sur 30 jours : le suivant est refusé (« ${monthly.message} »)`);

  // Limite de recharge sur 30 jours.
  const deposited = store.activityOver(30).deposited;
  store.setLimit('deposit', deposited + 30_00);
  check(store.deposit(20_00).ok, 'limite de recharge : 20 € passent');
  const dep = store.deposit(20_00);
  check(dep.code === 'limit' && dep.message.includes('il te reste') && store.limitsStatus().deposit.left === 10_00, `limite de recharge : la suivante est refusée (« ${dep.message} »)`);
  check(store.deposit(10_00).ok && store.deposit(5_00).code === 'limit', 'limite de recharge : le solde de la limite passe, pas au-delà');
  const received = store.activityOver(30).received;
  store.sellCards([st().cards.find((c) => c.status === 'coffre').uid]);
  check(store.activityOver(30).received > received, 'activité : une revente est comptée en « reçu »');

  // Exclusion : comme une pause, plus longue, sans retour en arrière, reprise différée.
  check(!store.setExclusion(0).ok && !store.setExclusion(Number.NaN).ok && store.exclusionStatus().state === 'none', 'exclusion : durée nulle ou invalide refusée');
  const ex = store.setExclusion(30);
  check(ex.ok && store.exclusionStatus().state === 'active' && ex.until > Date.now() + 29 * 86_400_000, 'exclusion de 30 jours posée');
  check(store.buyPacks(cheap.slug, 1).code === 'pause' && store.deposit(5_00).code === 'pause' && store.updateGiveaway('brasier', { joined: true }).code === 'pause', 'exclusion : achats, recharges et participations suspendus');
  check(store.suspension()?.kind === 'exclusion' && store.suspension().state === 'active' && /exclusion/.test(store.buyPacks(cheap.slug, 1).message) && !/en pause/.test(store.buyPacks(cheap.slug, 1).message), 'exclusion : le refus dit « exclusion », pas « pause », et le site la voit (suspension)');
  store.setExclusion(1);
  check(st().limits.exclusion.until === ex.until, 'exclusion : une durée plus courte ne raccourcit rien');
  check(store.resumeAfterExclusion().ok === false, 'exclusion : pas de reprise tant qu’elle court');
  const keep = { limits: JSON.stringify(st().limits), spent: store.activityOver(30).spent, deposited: store.activityOver(30).deposited };
  store.resetDemo();
  check(JSON.stringify(st().limits) === keep.limits && store.activityOver(30).spent === keep.spent && store.activityOver(30).deposited === keep.deposited, 'réinitialiser la démo ne lève ni les limites, ni l’exclusion, ni l’activité');
  store.signup('Prudent');
  check(store.exclusionStatus().state === 'active' && store.deposit(5_00).code === 'pause', 'après réinitialisation : toujours exclu, aucune recharge');
  st().limits.exclusion.until = Date.now() - 1;
  check(store.exclusionStatus().state === 'ended' && store.deposit(5_00).code === 'pause', 'exclusion terminée : le compte reste suspendu tant que le joueur n’a pas demandé la reprise');
  check(store.suspension()?.state === 'ended' && /reprise/.test(store.deposit(5_00).message), 'exclusion terminée : le refus parle de la reprise à demander');
  const resume = store.resumeAfterExclusion();
  check(resume.ok && store.exclusionStatus().state === 'resuming' && resume.from > Date.now() + hours(RULES.limitRaiseDelayHours - 1) && store.deposit(5_00).code === 'pause', `exclusion : la reprise ne prend effet qu'après ${RULES.limitRaiseDelayHours} h`);
  st().limits.exclusion.resume = Date.now() - 1;
  check(store.exclusionStatus().state === 'none' && st().limits.exclusion === null, 'exclusion : la reprise devient effective à son échéance');
  st().limits.deposit = null;
  check(store.deposit(5_00).ok, 'après la reprise : les recharges repassent');

  // États altérés ou anciens : tout est validé au chargement, ce qui protège le joueur est conservé.
  const reload = async (data, raw) => {
    localStorage.setItem(STORAGE_KEY, raw ?? JSON.stringify(data));
    return (await import(`../js/store.js?limites=${Math.random().toString(36).slice(2)}`)).getState();
  };
  const today = dayKeyAgo(0);
  const forged = JSON.parse(JSON.stringify(st()));
  forged.limits = { daily: 'abc', weekly: -5, monthly: 1e999, deposit: 5_00, pauseUntil: 'x', pending: { daily: 'x', from: 1 }, pend: { weekly: { value: 'x', from: 1 }, deposit: { value: 1e9, from: 'y' }, inconnue: { value: 1, from: 1 } }, exclusion: { until: 'x', resume: 0 } };
  forged.activity = { days: { '2020-01-01': { spent: 5 }, 'pas-un-jour': { spent: 5 }, [today]: { spent: -4, deposited: 'x', received: 7.4 }, '2999-01-01': { spent: 1 } } };
  forged.day = { key: 'zz', spent: 'x' };
  const a = await reload(forged);
  check(a.limits.daily === null && a.limits.weekly === null && a.limits.monthly === null && a.limits.deposit === 5_00 && a.limits.pauseUntil === 0 && a.limits.pending === null && Object.keys(a.limits.pend).length === 0 && a.limits.exclusion === null, 'état altéré : chaque limite illisible retombe sur « aucune », celle qui est valable est gardée');
  check(Object.keys(a.activity.days).join() === today && a.activity.days[today].spent === 0 && a.activity.days[today].deposited === 0 && a.activity.days[today].received === 7 && a.day.spent === 0, 'état altéré : activité réduite aux jours valables et aux montants entiers positifs');
  const future = Date.now() + 40 * 86_400_000;
  const old = await reload({ v: 1, limits: { daily: 50_00, weekly: 80_00, monthly: 'x', deposit: null, pauseUntil: future, pend: { weekly: { value: 200_00, from: future } }, exclusion: { until: future, resume: 0 } }, activity: { days: { [today]: { spent: 12_00, deposited: 0, received: 0 } } }, day: { key: today, spent: 12_00 } });
  check(old.limits.daily === 50_00 && old.limits.weekly === 80_00 && old.limits.pauseUntil === future && old.limits.pend.weekly?.value === 200_00 && old.limits.exclusion?.until === future && old.activity.days[today].spent === 12_00 && old.day.spent === 12_00, 'ancien schéma : limites, pause, exclusion, relèvements en attente et activité survivent');
  const broken = await reload(null, JSON.stringify(forged).slice(0, 500));
  check(broken.balance === 0 && broken.limits.exclusion === null, 'JSON illisible, sans garde-fou à sauver : état neuf, sans erreur');
  // Stockage coupé en cours d'écriture : limites, exclusion et activité sont récupérées dans ce qui reste lisible.
  const guarded = JSON.parse(JSON.stringify(st()));
  guarded.limits.weekly = 40_00;
  guarded.limits.exclusion = { until: future, resume: 0 };
  guarded.activity.days[today] = { spent: 33_00, deposited: 0, received: 0 };
  guarded.day = { key: today, spent: 21_00 };
  const text = JSON.stringify(guarded);
  const cut = await reload(null, text.slice(0, text.length - 250));
  check(cut.balance === 0 && cut.limits.weekly === 40_00 && cut.limits.exclusion?.until === future && cut.activity.days[today]?.spent === 33_00 && cut.day.spent === 21_00, 'JSON tronqué : limites, exclusion, activité et dépense du jour récupérées, le reste repart de zéro');
  const trap = JSON.stringify({ ...guarded, tx: [{ label: '"limits":{"weekly":1}', type: 'achat', amount: -1, at: 1 }] });
  const tricky = await reload(null, trap.slice(0, trap.length - 250));
  check(tricky.limits.weekly === 40_00, 'JSON tronqué : un libellé qui imite un bloc « limits » ne dévie pas la récupération');
  // Un état enregistré avant le registre d'activité : l'activité est reconstruite une fois depuis les mouvements.
  const legacy = JSON.parse(JSON.stringify(forged));
  legacy.limits = { daily: null, pauseUntil: 0, pending: null };
  delete legacy.activity;
  legacy.day = { key: today, spent: 0 };
  legacy.tx = [{ id: 't1', type: 'achat', amount: -800, label: 'x', at: Date.now() }, { id: 't2', type: 'depot', amount: 2_000, label: 'x', at: Date.now() }, { id: 't3', type: 'rachat', amount: 600, label: 'x', at: Date.now() }, 7, null];
  const rebuilt = await reload(legacy);
  const day = rebuilt.activity.days[today];
  check(day?.spent === 800 && day.deposited === 2_000 && day.received === 600, 'état sans registre d’activité : reconstruit depuis les mouvements, entrées illisibles ignorées');
  localStorage.removeItem(STORAGE_KEY);
  store.resetDemo();
}
