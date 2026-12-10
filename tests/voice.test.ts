// #81: the building card opens with a sentence from the people there, mapped from its first reason; the numbers stay below.
import test from 'node:test';
import assert from 'node:assert/strict';
import { City, ZONE_OF, type Building, type Kind } from '../src/core';
import { analyze, newState, openDemo, seedRawSupplies, step, type Analysis, type SimState } from '../src/sim';
import { inspectBuilding, formatBuildingCard, type BuildingReport, type Why } from '../src/inspect';
import { cityNames } from '../src/names';
import { voiceLine, voiceOf, GOOD, SAYS, DOWNSTAIRS, type Voice } from '../src/voice';

const N = 64;
const road = (c: City, x0: number, y0: number, x1: number, y1: number) => { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) c.roads[y*N+x] = 1; };
const put = (c: City, kind: Kind, x: number, y: number, floors = 2) => { const b = c.place(kind, x, y, 0, 0, { w: 2, d: 2, floors }); assert.ok(b, `${kind} at ${x},${y}`); return b!; };
const linesOf = (why: Why | undefined, v: Voice) => { const s = why ? SAYS[why] : GOOD[v]; return Array.isArray(s) ? s : s[v] ?? []; };
const card = (c: City, s: SimState, a: Analysis, b: Building, names = cityNames(c, s.streets)) => { const r = inspectBuilding(c, s, a, b, names); return { r, html: formatBuildingCard(r), line: voiceLine(r) }; };

// What each sentence claims, checked against the card's own numbers (#81 acceptance: the sentence never contradicts them).
const CLAIM: Partial<Record<Why, (r: BuildingReport) => boolean>> = {
 noPower: r => r.coverage.utility <= 0, lowPower: r => r.coverage.utility > 0 && r.coverage.utility < 1,
 police: r => r.coverage.police < .2, fire: r => r.coverage.fire < .2, safety: r => r.coverage.police < .2 && r.coverage.fire < .2,
 school: r => r.coverage.school < .2, clinic: r => r.coverage.clinic < .2, care: r => r.coverage.school < .2 && r.coverage.clinic < .2,
 park: r => r.coverage.park < .15, smog: r => r.pollution > .35, smogShop: r => r.pollution > .4, noise: r => r.noise > .4,
 commute: r => r.commute !== null && r.commute > 25, noFood: r => !!r.food && r.food.share < .95, noStock: r => !!r.food && r.food.share < .95,
 noCrops: r => !!r.food && r.food.share < .95, noJob: r => !!r.employment?.jobless, stranded: r => !!r.employment?.jobless || r.commute === Infinity,
 quiet: r => r.landValue < .35, farmWorkers: r => r.filled !== null && r.filled < r.jobs, movingIn: r => r.occ < .35, vacant: r => r.occ < .35,
};
function checkCity(c: City, s: SimState, a: Analysis) {
 let n = 0; const names = cityNames(c, s.streets);
 for (const b of c.buildings.values()) {
  const { r, html, line } = card(c, s, a, b, names), v = voiceOf(r.zone, r.why[0]);
  if (!v) { assert.equal(line, null, `${b.kind} has no voice`); continue; }
  assert.ok(line && (linesOf(r.why[0], v).includes(line) || v === 'mixed' && r.shop && (line === DOWNSTAIRS[r.shop] || line === DOWNSTAIRS[r.shop].replace(`楼下是${r.shop}`, `楼下是${r.shopName}`))), `${b.kind} #${b.id}: "${line}" for ${r.why[0] ?? 'good'}`);
  const claim = r.why[0] && CLAIM[r.why[0]];
  if (claim) assert.ok(claim(r), `${b.kind} #${b.id} says ${r.why[0]} but the numbers disagree`);
  assert.ok(html.indexOf(line) < html.indexOf('<div class="stat">'), 'the sentence comes before the numbers');
  n++;
 }
 return n;
}

test('every reason and every kind of building has at least three lines, in the #81 tone', () => {
 const all: string[] = [];
 const reach: [Why, Voice[]][] = [
  ...(['noFood', 'cutoff', 'noMigrants', 'safety', 'police', 'fire', 'care', 'school', 'clinic', 'overload', 'park', 'noise', 'stranded', 'noJob', 'commute', 'gloomy', 'movingIn', 'noDaily', 'noAppl', 'poor'] as Why[]).map(w => [w, ['home']] as [Why, Voice[]]),
  ['noStock', ['shop']], ['noCrops', ['mill']], ['noWood', ['mill']], ['noParts', ['mill']], ['surplus', ['farm', 'forest']], ['smogShop', ['shop']], ['taxShop', ['shop']], ['loss', ['shop', 'mill', 'farm', 'forest']],
  ['noPower', ['home', 'shop', 'mill', 'farm', 'forest']], ['lowPower', ['home', 'shop', 'mill', 'farm', 'forest']],
  ['smog', ['home', 'mill', 'farm', 'forest']], ['tax', ['home', 'mill', 'farm', 'forest']], ['quiet', ['shop', 'mill', 'forest']], ['farmWorkers', ['farm']], ['vacant', ['shop', 'mill', 'farm', 'forest']],
 ];
 assert.deepEqual(new Set(reach.map(([w]) => w)), new Set(Object.keys(SAYS)), 'every tag is listed');
 for (const [w, vs] of reach) for (const v of vs) { const l = linesOf(w, v); assert.ok(l.length >= 3, `${w}/${v}`); all.push(...l); }
 for (const v of Object.keys(GOOD) as Voice[]) { assert.ok(GOOD[v].length >= 3, v); all.push(...GOOD[v]); }
 all.push(...Object.values(DOWNSTAIRS));
 for (const l of new Set(all)) {
  assert.match(l, /^[^!！?？a-zA-Z0-9]+。$/, `"${l}": Chinese only, ends quietly`);
  assert.ok(l.length <= 34, `"${l}" is short`);
 }
});

test('details omit diagnostic tips and placeholders without changing the remaining content', () => {
 const c = new City(N), s = newState(2), b = put(c, 'lab', 10, 10);
 b.occ = .5;
 const a = analyze(c, s), idx = b.y*N+b.x;
 a.coverage.utility[idx] = 1;
 a.landValue[idx] = .1;
 a.pollution[idx] = .8;
 a.econ.firms.set(b.id, { turnover: 10, stock: 0, wages: 30, tax: 0, profit: -20, margin: -20, imported: 0 });
 const r = inspectBuilding(c, s, a, b, undefined, { days: 1, turnover: 10, profit: -20, raw: [0, 0, 0] });
 for (const w of ['loss', 'quiet', 'smog'] as Why[]) assert.ok(r.why.includes(w));
 const html = formatBuildingCard(r);
 assert.match(formatBuildingCard({ ...r, why: ['quiet'] }), /地价偏低<\/span><b>10%<\/b>/);
 for (const text of ['上月营业额', '上月利润', '−¥20', '入住率', '地价', '污染', '工业税']) assert.ok(html.includes(text), text);
 assert.equal(voiceLine(r), null);
 assert.doesNotMatch(html, /class="voice"/);
 assert.ok(html.indexOf('<div class="stat"><span>工业税</span><b>9%</b></div>') > html.indexOf('<details class="card-more"'));
 for (const report of [r, { ...r, why: [] }, inspectBuilding(c, s, null, b)]) {
  assert.doesNotMatch(formatBuildingCard(report), /<ul|<li|空置或不生长|状态尚可|ok-line|最近在亏本|周边吸引力不足|污染偏高，科技企业不愿入驻/);
 }
});

test('a home without utilities opens with a sentence about it; the sentence is fixed per building', () => {
 // The street reaches the map edge and has a shop, so food (listed first when short) is not the problem here.
 const c = new City(N); road(c, 0, 12, 29, 12);
 const b = put(c, 'home', 10, 10); b.occ = .2; put(c, 'shop', 14, 13, 1).occ = 1;
 const s = newState(2), a = analyze(c, s), { r, html, line } = card(c, s, a, b);
 assert.equal(r.why[0], 'noPower');
 assert.equal(line, linesOf('noPower', 'home')[b.id % 3]);
 assert.equal(voiceLine(inspectBuilding(c, s, analyze(c, s), b)), line, 'reopening says the same thing');
 // The numbers are all still there, below it, and there is no diagnostic list.
 for (const t of ['入住率', '服务覆盖', '水电', '满意度', '地价', '污染 / 噪音']) assert.ok(html.indexOf(t) > html.indexOf(line!), t);
 assert.doesNotMatch(html, /class="reasons"|空置或不生长|状态尚可/);
});

test('cut off from the map edge: homes, shops and workshops each say what they lack, in their own voice', () => {
 const c = new City(N); road(c, 2, 20, 60, 20);
 const homes = [put(c, 'home', 4, 18), put(c, 'home', 6, 18), put(c, 'home', 8, 18)];
 const shop = put(c, 'shop', 4, 21, 1), mill = put(c, 'factory', 20, 21, 1);
 put(c, 'utility', 30, 21);
 const s = newState(1), a = analyze(c, s);
 for (const h of homes) assert.equal(card(c, s, a, h).r.why[0], 'noFood');
 const said = homes.map(h => card(c, s, a, h).line);
 assert.equal(new Set(said).size, 3, 'neighbours with the same problem say it differently');
 for (const l of said) assert.ok(linesOf('noFood', 'home').includes(l!));
 assert.ok(linesOf('noStock', 'shop').includes(card(c, s, a, shop).line!));
 assert.ok(linesOf('noCrops', 'mill').includes(card(c, s, a, mill).line!));
 assert.ok(checkCity(c, s, a) >= 5);
});

test('the demo district: good days in every voice, and every sentence agrees with its card', () => {
 const c = openDemo(), s = newState(7);
 s.budgets.utility = 2;
 for (const b of c.buildings.values()) if (b.kind === 'factory') b.occ = .6;
 seedRawSupplies(c, s);
 let a = analyze(c, s);
 for (let d = 0; d < 30; d++) a = step(c, s).analysis;
 assert.ok(checkCity(c, s, a) > 50);
 const good = new Set<Voice>();
 for (const b of c.buildings.values()) { const { r } = card(c, s, a, b); if (!r.why.length && ZONE_OF[b.kind] > 0) good.add(voiceOf(r.zone)!); }
 for (const v of ['home', 'shop', 'farm'] as Voice[]) assert.ok(good.has(v), `a ${v} on a good day`);
 // Its workshops sit where land is cheap. A supply or profit problem can take priority.
 const mill = [...c.buildings.values()].find(b => b.kind === 'factory')!;
 assert.ok(card(c, s, a, mill).r.why.includes('quiet'));
 // A thriving home keeps its voice without a summary placeholder.
 const home = [...c.buildings.values()].find(b => b.kind === 'home' && !card(c, s, a, b).r.why.length)!;
 const { html, line } = card(c, s, a, home);
 assert.ok(GOOD.home.includes(line!)); assert.doesNotMatch(html, /状态尚可|ok-line/);
});

test('tech parks have no sentence in any state; workshops keep their shared lines', () => {
 const c = new City(N), b = put(c, 'lab', 10, 18), s = newState(1);
 const r = inspectBuilding(c, s, analyze(c, s), b);
 for (const why of [[], ...Object.keys(SAYS).map(w => [w as Why])]) {
  const report = { ...r, why };
  assert.equal(voiceOf(report.zone, why[0]), null);
  assert.equal(voiceLine(report), null);
  const html = formatBuildingCard(report);
  assert.doesNotMatch(html, /class="voice"/);
  if (why.length) assert.match(html, /^<div class="panel-title">科技厂房<small>2 层<\/small><\/div><div class="top-problem"/);
  else assert.match(html, /^<div class="panel-title">科技厂房<small>2 层<\/small><\/div><details class="card-more">/);
 }
 assert.equal(voiceOf(3, 'quiet'), 'mill');
 assert.ok(linesOf('quiet', 'mill').includes(voiceLine({ id: 2, zone: 3, why: ['quiet'] })!));
});

test('unzoned buildings have no sentence', () => {
 const c = new City(N); road(c, 2, 20, 60, 20);
 const park = put(c, 'park', 10, 18), s = newState(1), a = analyze(c, s);
 assert.equal(card(c, s, a, park).line, null);
 assert.ok(!card(c, s, a, park).html.includes('class="voice"'));
});
