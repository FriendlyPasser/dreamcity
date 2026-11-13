import { test } from 'node:test';
import assert from 'node:assert/strict';
import { City, createDemo } from '../src/core';
import { analyze, newState, step } from '../src/sim';
import { formatBuildingCard, inspectBuilding } from '../src/inspect';
import { SAVE_VERSION, migrate, readSave, toStored } from '../src/savefile';
import { NEED_KINDS, peopleReport, worstNeed } from '../src/people';

const stripRoad = (c: City, x0: number, y: number, x1: number) => {
 for (let x = x0; x <= x1; x++) c.roads[y * c.size + x] = 1;
};

test('needs breakdown: identifies living when unpowered and goods when cut off from supply', () => {
 // Unpowered home -> living is 0 and worstNeed is 'living'.
 const c1 = new City(32);
 c1.open.fill(1);
 stripRoad(c1, 0, 16, 31);
 const h1 = c1.place('home', 10, 14, 0, 0)!;
 h1.occ = 1;
 const s1 = newState(1);
 const a1 = analyze(c1, s1, false);
 const r1 = inspectBuilding(c1, s1, a1, h1);
 assert.ok(r1.needs);
 assert.equal(r1.needs.living, 0);
 assert.equal(r1.worstNeed, 'living');
 assert.equal(r1.why[0], 'noPower');

 // Powered home with shop on an isolated road (cut off from map edge) -> goods is 0 and worstNeed is 'goods'.
 const c2 = new City(32);
 c2.open.fill(1);
 stripRoad(c2, 6, 16, 20);
 c2.place('utility', 8, 14, 0, 0);
 const shop = c2.place('shop', 12, 14, 0, 0)!;
 shop.occ = 1;
 const h2 = c2.place('home', 16, 14, 0, 0)!;
 h2.occ = 1;
 const a2 = analyze(c2, s1, false);
 const r2 = inspectBuilding(c2, s1, a2, h2);
 assert.equal(r2.worstNeed, 'goods');
 assert.equal(r2.why[0], 'noFood');
});

test('building card: residential shows 5 need cells before voice; non-residential omits needs bar', () => {
 const c = createDemo();
 const s = newState(1);
 const a = analyze(c, s, false);
 const home = [...c.buildings.values()].find(b => b.kind === 'home' || b.kind === 'tower')!;
 const shop = [...c.buildings.values()].find(b => b.kind === 'shop')!;

 const rHome = inspectBuilding(c, s, a, home);
 const htmlHome = formatBuildingCard(rHome);
 assert.ok(htmlHome.includes('class="needs-bar"'));
 assert.equal((htmlHome.match(/class="need-cell /g) ?? []).length, 5);
 assert.ok(htmlHome.indexOf('class="needs-bar"') < htmlHome.indexOf('<p class="voice">'));

 const rShop = inspectBuilding(c, s, a, shop);
 assert.equal(rShop.needs, undefined);
 assert.equal(formatBuildingCard(rShop).includes('needs-bar'), false);
});

test('popFlow: tracks monthly inflows/outflows by worst need and resets on new month', () => {
 const c = createDemo();
 const s = newState(1);
 for (let d = 0; d < 5; d++) step(c, s);
 assert.ok(s.popFlow.movedIn >= 0);

 // Cut utility plants so homes lose residents for 'living' reason.
 for (const b of [...c.buildings.values()]) if (b.kind === 'utility' || b.kind === 'powerplant') c.remove(b.id);
 while (s.day < 30) step(c, s);
 assert.equal(s.day, 30);
 const m1Out = s.popFlow.movedOut;
 assert.ok(m1Out > 0, `expected outflows after cutting utilities, got ${m1Out}`);
 assert.ok(s.popFlow.reasons.living > 0, 'outflows should attribute to living when utilities are gone');

 const rep = peopleReport(c, s, analyze(c, s, false));
 assert.equal(rep.movedOut, Math.round(m1Out));
 assert.equal(rep.reasons[0].kind, 'living');
 const w = rep.needs.find(n => n.kind === 'living')!;
 assert.ok(w.worst, 'peopleReport should surface worst living district');

 // Stepping day 31 resets month 1 popFlow counters before day 31 accumulates.
 step(c, s);
 assert.equal(s.day, 31);
 assert.ok(s.popFlow.movedOut < m1Out, 'month 2 popFlow should reset from month 1 total');
});

test('save v26 without popFlow migrates cleanly and rejects invalid popFlow', () => {
 assert.ok(SAVE_VERSION >= 27);
 const c = createDemo(), s = newState(4);
 const stored = toStored({ city: c.serialize(), sim: s, savedAt: 1 });
 const { popFlow: _drop, ...sim26 } = stored.sim as Record<string, unknown>;
 const v26 = { ...stored, version: 26, sim: sim26 };
 const migrated = migrate(v26, SAVE_VERSION) as { version: number; sim: typeof s };
 assert.equal(migrated.version, SAVE_VERSION);
 assert.equal(migrated.sim.popFlow.movedIn, 0);
 assert.equal(migrated.sim.popFlow.movedOut, 0);
 for (const k of NEED_KINDS) assert.equal(migrated.sim.popFlow.reasons[k], 0);

 const checked = readSave(v26);
 assert.equal(checked.sim.popFlow.movedOut, 0);

 const bad = toStored({ city: c.serialize(), sim: { ...s, popFlow: { ...s.popFlow, movedOut: -5 } }, savedAt: 1 });
 assert.throws(() => readSave(bad));
 assert.equal(typeof worstNeed, 'function');
});
