/** Dump resident-weighted happiness components after a 7200-day plain-1 autoplay.
 *  Manual diagnosis only. Not part of `npm test`. Does not change autobuild. */
import { autoplay, freshCity } from './autoplay';
import { analyze } from '../src/sim';
import { housesPeople, ZONE_OF, occOf, uses } from '../src/core';
import { NEED_WEIGHTS_BY_AGE, readAge } from '../src/age';
import { wealthTierOf } from '../src/wealth';
import { healthBonus, healthOf } from '../src/health';
import { LIBRARY } from '../src/neighborhood';
import { trashRatio, GARBAGE, WASTE } from '../src/garbage';

const chW = NEED_WEIGHTS_BY_AGE.child, adW = NEED_WEIGHTS_BY_AGE.adult, srW = NEED_WEIGHTS_BY_AGE.senior;
const commutePenalty = (minutes: number) => Number.isFinite(minutes) ? Math.min(.24, Math.max(0, minutes - 14) * .005) : 0;
const commutePressure = (pop: number) => Math.max(0, Math.min(1, (pop - 1500) / 1500));

function add(acc: Record<string, number>, key: string, w: number, v: number) {
 acc[key] = (acc[key] ?? 0) + w * v;
 acc[key + '_w'] = (acc[key + '_w'] ?? 0) + w;
}

function mean(acc: Record<string, number>, key: string) {
 const w = acc[key + '_w'] ?? 0;
 return w ? acc[key] / w : 0;
}

function bucket(v: number) {
 if (v <= 0) return '0';
 if (v < .2) return '0-0.2';
 if (v < .5) return '0.2-0.5';
 if (v < .8) return '0.5-0.8';
 return '0.8-1';
}

const { city, sim } = freshCity('plain', 1);
autoplay(city, sim, 'plain', 7200, 'standard', 1);
const a = analyze(city, sim);
const n = city.size;
const pressure = commutePressure(sim.pop);
const acc: Record<string, number> = {};
const coverKeys = ['police', 'fire', 'clinic', 'school', 'park'] as const;
const hist: Record<string, Record<string, number>> = {};
for (const k of [...coverKeys, 'cheer_term', 'zone', 'wealth', 'age']) hist[k] = {};

let pop = 0;
for (const b of city.buildings.values()) {
 if (!housesPeople(ZONE_OF[b.kind])) continue;
 const w = uses(b).r * occOf(b);
 if (w <= 0) continue;
 pop += w;
 const i = b.y * n + b.x;
 const [c, ad, sr] = readAge(b);
 const wLiv = c * chW.living + ad * adW.living + sr * srW.living;
 const wGds = c * chW.goods + ad * adW.goods + sr * srW.goods;
 const wWrk = c * chW.work + ad * adW.work + sr * srW.work;
 const wSaf = c * chW.safety + ad * adW.safety + sr * srW.safety;
 const wJoy = c * chW.joy + ad * adW.joy + sr * srW.joy;
 const tier = wealthTierOf(b);
 const z = ZONE_OF[b.kind];
 const pol = a.pollution[i] ?? 0;
 const minutes = a.traffic.commute.get(b.id) ?? 0;
 const emp = a.traffic.employment.homes.get(b.id);
 const empShare = emp && emp.workers > 0 ? Math.max(0, Math.min(1, (emp.workers - emp.jobless) / emp.workers)) : 1;
 const commuteDrag = commutePenalty(minutes) * empShare * pressure;
 const smogDrag = pol > .35 ? (pol - .35) * (.65 + .25 * sr) : 0;
 const drag = commuteDrag + smogDrag;
 const bonus = healthBonus(b) + LIBRARY.bonus * (a.library.get(i) ?? 0);
 const liv = a.needs.living[i], gds = a.needs.goods[i], wrk = a.needs.work[i], saf = a.needs.safety[i], joy = a.needs.joy[i];
 const happy = a.happiness[i];
 const nonGoods = wLiv * liv + wWrk * wrk + wSaf * saf + wJoy * joy;
 const pred = 0.25 * gds + 1.74 * nonGoods - 0.475 - drag + bonus;

 add(acc, 'liv', w, liv); add(acc, 'gds', w, gds); add(acc, 'wrk', w, wrk);
 add(acc, 'saf', w, saf); add(acc, 'joy', w, joy); add(acc, 'happy', w, happy);
 add(acc, 'pred', w, pred); add(acc, 'drag', w, drag); add(acc, 'cDrag', w, commuteDrag);
 add(acc, 'sDrag', w, smogDrag); add(acc, 'bonus', w, bonus); add(acc, 'healthB', w, healthBonus(b));
 add(acc, 'libB', w, LIBRARY.bonus * (a.library.get(i) ?? 0));
 add(acc, 'health', w, healthOf(b)); add(acc, 'lib', w, a.library.get(i) ?? 0);
 add(acc, 'pol', w, pol); add(acc, 'minutes', w, Number.isFinite(minutes) ? minutes : 40);
 add(acc, 'trash', w, trashRatio(b)); add(acc, 'trashPen', w, GARBAGE.happyPenalty * trashRatio(b));
 add(acc, 'wLiv', w, wLiv); add(acc, 'wGds', w, wGds); add(acc, 'wWrk', w, wWrk);
 add(acc, 'wSaf', w, wSaf); add(acc, 'wJoy', w, wJoy);
 add(acc, 'child', w, c); add(acc, 'adult', w, ad); add(acc, 'senior', w, sr);
 add(acc, 'nonGoods', w, nonGoods);
 for (const k of coverKeys) {
  const v = a.coverage[k][i] ?? 0;
  add(acc, k, w, v);
  const bk = bucket(v);
  hist[k][bk] = (hist[k][bk] ?? 0) + w;
 }
 // Invert mid-wealth joy (parkBonus=greenBonus=0) to get cheer term. Rich homes have extra park/green; flag them separately.
 const cheerTerm = joy - (0.20 + 0.22 * (a.coverage.park[i] ?? 0) + 0.45 * (a.coverage.school[i] ?? 0));
 add(acc, 'cheerTerm', w, cheerTerm);
 hist.wealth[tier] = (hist.wealth[tier] ?? 0) + w;
 hist.zone[String(z)] = (hist.zone[String(z)] ?? 0) + w;
}

const m = (k: string) => +mean(acc, k).toFixed(4);
const wSaf = m('wSaf'), wJoy = m('wJoy'), wLiv = m('wLiv'), wWrk = m('wWrk');
const s = m('saf'), j = m('joy'), g = m('gds'), liv = m('liv'), wrk = m('wrk');
const need = 0.55 - m('happy');
// ΔH = 1.74 * (wSaf*Δs + wJoy*Δj)  if goods/living/work/drag/bonus held
const equal = need / (1.74 * (wSaf + wJoy));
const onlyS = need / (1.74 * wSaf);
const onlyJ = need / (1.74 * wJoy);
const P = m('police'), F = m('fire'), C = m('clinic'), S = m('school'), Pk = m('park');
// s = 0.15 + 0.35P + 0.25F + 0.25C
const sFromCover = 0.15 + 0.35 * P + 0.25 * F + 0.25 * C;
const targetS = s + equal;
const targetJ = j + equal;
// If P,F,C move equally: 0.85 * Δμ = Δs
const dMu = (targetS - sFromCover) / 0.85;
const jFromCoverMid = 0.20 + 0.22 * Pk + 0.45 * S + Math.max(0, m('cheerTerm'));
// To hit targetJ with cheer=0: 0.20 + 0.22*park + 0.45*school = targetJ
// To hit with school only (park held): Δschool = (targetJ - jFromCoverMid) / 0.45
const dSchool = (targetJ - j) / 0.45;
const dPark = (targetJ - j) / 0.22;
const cheerNeed = (targetJ - j) / 2; // cheer_term = min(0.20, 2*cheer), so Δcheer = Δj/2 if under cap

const fmtHist = (k: string) => Object.entries(hist[k]).map(([b, v]) => `${b}:${(100 * v / pop).toFixed(1)}%`).join(' ');

const out = {
 sim: { pop: sim.pop, money: Math.round(sim.money), happiness: +sim.happiness.toFixed(4), commute: +sim.commute.toFixed(2), upkeep: Math.round(sim.lastUpkeep), income: Math.round(sim.lastIncome), surplus: Math.round(sim.lastIncome - sim.lastUpkeep) },
 residentPop: +pop.toFixed(1),
 needs: { liv, gds: g, wrk, saf: s, joy: j, happy: m('happy'), pred: m('pred') },
 weights: { wLiv, wGds: m('wGds'), wWrk, wSaf, wJoy, child: m('child'), adult: m('adult'), senior: m('senior') },
 drag: { total: m('drag'), commute: m('cDrag'), smog: m('sDrag'), minutes: m('minutes') },
 bonus: { total: m('bonus'), health: m('healthB'), library: m('libB'), healthLevel: m('health'), libraryCover: m('lib'), pollution: m('pol') },
 coverMean: { police: P, fire: F, clinic: C, school: S, park: Pk, cheerTerm: m('cheerTerm'), sFromCover: +sFromCover.toFixed(4), jFromCoverMid: +jFromCoverMid.toFixed(4) },
 hist: Object.fromEntries(coverKeys.map(k => [k, fmtHist(k)])),
 wealth: hist.wealth,
 zone: hist.zone,
 gap: {
  dH: +need.toFixed(4),
  equalDsDj: +equal.toFixed(4),
  onlySafety: +onlyS.toFixed(4),
  onlyJoy: +onlyJ.toFixed(4),
  targetS: +targetS.toFixed(4),
  targetJ: +targetJ.toFixed(4),
  coverMeanIfEqual: { now: { P, F, C }, need: { P: +(P + dMu).toFixed(4), F: +(F + dMu).toFixed(4), C: +(C + dMu).toFixed(4) }, dMu: +dMu.toFixed(4) },
  schoolOnly: { now: S, need: +(S + dSchool).toFixed(4), dSchool: +dSchool.toFixed(4) },
  parkOnly: { now: Pk, need: +(Pk + dPark).toFixed(4), dPark: +dPark.toFixed(4) },
  cheerOnly: { nowTerm: m('cheerTerm'), needCheer: +cheerNeed.toFixed(4), cap: 0.10 },
 },
};
const waste = [...city.buildings.values()].filter(b => ['garbage','landfill','incinerator','recycler'].includes(b.kind)).map(b => ({
 kind: b.kind, x: b.x, y: b.y, fill: b.fill ?? 0, store: b.store ?? 0, trash: b.trash ?? 0
}));
const trashMean = mean(acc, 'trash'), penMean = mean(acc, 'trashPen');
console.log(JSON.stringify({ ...out, trash: { meanRatio: +trashMean.toFixed(4), meanPenalty: +penMean.toFixed(4), capPenalty: GARBAGE.happyPenalty }, waste, sorting: sim.sorting ?? false }, null, 2));
