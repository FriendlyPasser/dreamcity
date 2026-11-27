import test from 'node:test';
import assert from 'node:assert/strict';
import { BLOCK, City } from '../src/core';
import { newState, analyze } from '../src/sim';
import { applyEdit } from '../src/edits';
import { autoStep } from '../src/autobuild';
import { createBareCity } from '../src/terrain';
import { SOFT_EVENTS } from '../src/events';
import { levelFor } from '../src/progress';

const edit = (r: ReturnType<typeof autoStep>) => { assert.ok('edit' in r, JSON.stringify(r)); return r.edit; };

test('buys the next block once the open land is used up and a claim is free', () => {
 const city = createBareCity(), sim = newState(1); sim.money = 20000; sim.demand = { r: 1, c: .2, i: 0 }; sim.milestone = 1;
 city.place('utility', 132, 125, 1);
 for (let i = 0; i < city.zones.length; i++) if (city.isOpen(i%256, (i/256)|0) && !city.roads[i] && !city.cells[i]) city.zones[i] = 2;
 const e = edit(autoStep(city, sim));
 assert.equal(e.t, 'expand');
 assert.ok(e.t === 'expand' && applyEdit(city, sim, e).ok);
 const x0 = (e.block%city.blocks)*BLOCK, y0 = ((e.block/city.blocks)|0)*BLOCK;
 const inBlock = (p: { x: number; y: number }) => p.x >= x0 && p.x < x0+BLOCK && p.y >= y0 && p.y < y0+BLOCK;
 const next = edit(autoStep(city, sim));
 assert.ok((next.t === 'road' || next.t === 'zone') && (inBlock(next.a) || inBlock(next.b)), `develops the new block: ${JSON.stringify(next)}`);
});

test('bridges the river to dry land on the far bank when the near bank is full', () => {
 const city = new City(32), sim = newState(1); sim.money = 20000; sim.demand = { r: 1, c: .2, i: 0 };
 for (let y = 0; y < 32; y++) for (let x = 12; x < 18; x++) city.terrain[y*32+x] = 1;
 for (let x = 0; x < 12; x++) city.roads[16*32+x] = 1;
 city.place('utility', 0, 14, 1);
 for (let y = 0; y < 32; y++) for (let x = 0; x < 12; x++) if (!city.roads[y*32+x] && !city.cells[y*32+x]) city.zones[y*32+x] = 2;
 const e = edit(autoStep(city, sim));
 assert.equal(e.t, 'road');
 const r = applyEdit(city, sim, e);
 assert.ok(r.ok); assert.match(r.msg ?? '', /桥/);
 assert.ok(city.road(18, 16), 'the road lands on the far bank');
});

test('answers a waiting city event and a street story without the player', () => {
 const city = new City(16), sim = newState(1); sim.demand = { r: 0, c: 0, i: 0 };
 sim.pendingEvent = SOFT_EVENTS[0].id;
 const e = edit(autoStep(city, sim));
 assert.equal(e.t, 'event');
 assert.ok(applyEdit(city, sim, e).ok);
 assert.equal(sim.pendingEvent, null);
 sim.stories = [{ building: 7, started: 3, act: 1, days: 0, wait: 0, pending: true, choice: null }];
 assert.deepEqual(edit(autoStep(city, sim)), { t: 'storyChoice', building: 7, started: 3, act: 1, choice: sim.day%2 });
});

test('builds a police station by homes outside police reach once it is unlocked and last month surplus keeps it', () => {
 const city = new City(32), sim = newState(1); sim.money = 20000; sim.demand = { r: 0, c: 0, i: 0 };
 sim.day = 61; sim.lastIncome = 1000; sim.lastUpkeep = 950;
 for (let x = 0; x < 32; x++) city.roads[16*32+x] = 1;
 city.place('utility', 0, 17, 1);
 for (let x = 4; x < 20; x += 2) { city.zones[15*32+x] = 1; city.zones[15*32+x+1] = 1; city.place('home', x, 14, 1)!.occ = 1; }
 sim.milestone = 0;
 const police = (r: ReturnType<typeof autoStep>) => 'edit' in r && r.edit.t === 'service' && r.edit.kind === 'police';
 assert.ok(!police(autoStep(city, sim)), 'police is locked before 小村');
 sim.milestone = levelFor(50);
 assert.ok(!police(autoStep(city, sim)), 'a ¥50 surplus cannot keep a ¥100 station');
 sim.lastUpkeep = 600;
 const e = edit(autoStep(city, sim));
 assert.ok(e.t === 'service' && e.kind === 'police', JSON.stringify(e));
 assert.ok(applyEdit(city, sim, e).ok);
 const a = analyze(city, sim);
 assert.ok(a.coverage.police[14*32+10] > 0, 'homes are now covered');
 assert.notDeepEqual(edit(autoStep(city, sim)), e, 'it does not build a second one next door');
});

test('borrows for the water plant only when last month surplus carries the repayment', () => {
 const city = new City(16), sim = newState(1); sim.money = 1000; sim.demand = { r: 1, c: 0, i: 0 };
 for (let x = 0; x < 8; x++) city.roads[8*16+x] = 1;
 city.zones[7*16+2] = 1;
 sim.day = 1; sim.lastIncome = 800; sim.lastUpkeep = 500;
 const broke = autoStep(city, sim);
 assert.ok('pause' in broke && broke.pause === '资金不足', 'a ¥300 surplus cannot repay ¥442 a month');
 sim.lastUpkeep = 300;
 const e = edit(autoStep(city, sim));
 assert.deepEqual(e, { t: 'borrow', tier: 'small' });
 assert.ok(applyEdit(city, sim, e).ok);
 const plant = edit(autoStep(city, sim));
 assert.ok(plant.t === 'service' && plant.kind === 'utility');
});

test('rezones empty lots nobody wants for a zone that is wanted when no free land is left', () => {
 const city = new City(16), sim = newState(1); sim.money = 10000; sim.demand = { r: -.2, c: 0, i: .6 };
 for (let x = 0; x < 16; x++) city.roads[8*16+x] = 1;
 city.place('utility', 0, 6, 1);
 for (let i = 0; i < 256; i++) if (!city.roads[i] && !city.cells[i]) city.zones[i] = 1;
 const e = edit(autoStep(city, sim));
 if (e.t !== 'zone') return assert.fail(JSON.stringify(e));
 assert.ok(e.z !== 1 && e.z !== 4 && e.z !== 5, `zone ${e.z} is not another kind of home`);
 const { a: from, b: to } = e;
 for (let ty: number = from.y; ty <= to.y; ty++) for (let tx: number = from.x; tx <= to.x; tx++) assert.equal(city.zones[ty*16+tx], 1, 'it takes lots that were zoned for homes');
 assert.ok(applyEdit(city, sim, e).ok);
 sim.demand = { r: .6, c: 0, i: -.2 };
 const r = autoStep(city, sim);
 assert.ok(!('edit' in r && r.edit.t === 'zone' && r.edit.z === 1 && city.zones[r.edit.a.y*16+r.edit.a.x] === 1), 'homes in demand keep their own lots');
});
