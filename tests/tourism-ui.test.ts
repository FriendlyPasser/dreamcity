import test from 'node:test';
import assert from 'node:assert/strict';
import { Graphics } from 'pixi.js';
import { City, WATER } from '../src/core';
import { newState } from '../src/sim';
import { serviceCostTag, inspectBuilding, formatBuildingCard, passengerHint } from '../src/inspect';
import { drawBuilding, artKey, STATION_RAIL } from '../src/art';
import { Vehicles, trainVisit } from '../src/vehicles';
import { planTransit, FERRY_COLORS } from '../src/transit';
import { touristVoice, touristShopVoice, voiceLine, TOURIST_VOICE_THRESHOLD } from '../src/voice';
import { readFileSync } from 'node:fs';

test('passenger tool tags explain edge, water and road refusals; unlocks and free build use the real rules', () => {
 const c = new City(64), s = newState(); s.milestone = 8; s.money = 1e6;
 for (let x = 0; x < 64; x++) c.roads[20*64+x] = 1;
 assert.match(serviceCostTag(c, s, 'station', { x: 3, y: 17 }).text, /地图边缘/);
 assert.match(serviceCostTag(c, s, 'pier', { x: 10, y: 18 }).text, /没有河/);
 assert.match(serviceCostTag(c, s, 'station', { x: 0, y: 17 }).text, /12,000/);
 assert.match(serviceCostTag(c, { ...s, milestone: 0 }, 'station', { x: 0, y: 17 }).text, /1000.*解锁/);
 const free = serviceCostTag(c, { ...s, milestone: 0, money: 0, free: 1 }, 'station', { x: 0, y: 17 });
 assert.equal(free.bad, false); assert.match(free.text, /免费/);
 assert.match(passengerHint('pier'), /2×2.*临水.*300/);
});
test('passenger cards show arrivals, migration capacity and ferry line names, including disconnected and quiet sites', () => {
 const c = new City(64), s = newState(); s.tourists = 200;
 for (let x = 0; x < 64; x++) c.roads[20*64+x] = 1;
 const station = c.place('station', 0, 17)!, pier = c.place('pier', 30, 21)!;
 s.lines = [{ id: 1, name: '河风号', mode: 'ferry', stops: [pier.id], color: FERRY_COLORS[0] }];
 const card = formatBuildingCard(inspectBuilding(c, s, null, station));
 assert.match(card, /游客 \/ 天/); assert.match(card, /新增迁入容量.*240 人\/天/); assert.match(card, /车窗外/);
 assert.match(formatBuildingCard(inspectBuilding(c, s, null, pier)), /渡轮线路.*河风号/);
 c.roads.fill(0); s.tourists = 0;
 const empty = formatBuildingCard(inspectBuilding(c, s, null, station));
 assert.match(empty, /约 0 人/); assert.match(empty, /0 人\/天/); assert.doesNotMatch(empty, /车窗外/);
});
test('tourism voices have a threshold, shop copy and deterministic selection without replacing an urgent complaint', () => {
 assert.equal(touristVoice(0), null); assert.equal(touristVoice(TOURIST_VOICE_THRESHOLD), null);
 assert.match(touristVoice(51)!, /河面/); assert.match(touristShopVoice(51)!, /面包/);
 const r = { id: 1, zone: 2, why: [], tourists: 51 };
 assert.equal(voiceLine(r), touristShopVoice(51)); assert.equal(voiceLine(r), voiceLine(r));
 assert.doesNotMatch(voiceLine({ ...r, why: ['noStock'] })!, /车票/);
});
test('passenger art has seasonal textures, edge-aligned tracks and lit terminal windows', () => {
 for (const kind of ['station', 'pier'] as const) for (const railAxis of ['x', 'y'] as const) for (const season of ['summer', 'winter'] as const) {
  const b = { kind, railAxis, w: kind === 'station' ? 3 : 2, d: kind === 'station' ? 3 : 2, floors: 1, color: 0, variant: 0 };
  const art = drawBuilding(b, season);
  assert.ok(art.g.context.instructions.length > 10); assert.ok(art.glow.context.instructions.length > 0);
  assert.notEqual(artKey(b, 'summer'), artKey(b, 'winter'));
  if (kind === 'station') assert.notEqual(artKey(b, season), artKey({ ...b, railAxis: railAxis === 'x' ? 'y' : 'x' }, season));
  art.g.destroy(); art.glow.destroy(); for (const flag of art.flags) flag.destroy();
 }
});
test('ferry boats run over water, pause and move; trains visit edge stations periodically; clear removes both', () => {
 const c = new City(64), g = new Graphics(), rail = new Graphics(), v = new Vehicles(g, rail);
 for (let y = 10; y <= 40; y++) for (let x = 20; x < 40; x++) c.terrain[y*64+x] = WATER;
 c.roads[10*64+18] = 1; c.roads[10*64+40] = 1;
 const a = c.place('pier', 18, 11)!, b = c.place('pier', 40, 11)!;
 const plan = planTransit(c, [{ id: 1, name: '渡轮', color: FERRY_COLORS[0], mode: 'ferry', vehicles: 1, stops: [a.id, b.id] }]);
 assert.ok(plan.lines[0].ok);
 v.update(c, null, 0, 1, [], plan); assert.equal(v.ferries, 1); assert.equal(v.buses, 0); assert.equal(v.trains, 0);
 const before = g.getLocalBounds().x;
 v.update(c, null, 1, 0, [], plan); assert.equal(g.getLocalBounds().x, before);
 v.update(c, null, 2, 1, [], plan); v.update(c, null, 2, 1, [], plan);
 assert.notEqual(g.getLocalBounds().x, before);
 c.place('station', 0, 20); v.update(c, null, 0, 1, [], plan);
 assert.equal(v.trains, 1); assert.ok(rail.context.instructions.length > 0);
 v.update(c, null, 6, 1, [], plan); assert.equal(v.trains, 0);
 c.terrain.fill(0); v.update(c, null, 0, 0, [], plan); assert.equal(v.ferries, 0);
 v.clear(); assert.equal(v.trains, 0); assert.equal(v.ferries, 0);
 g.destroy(); rail.destroy();
});
test('each edge station keeps both train cars on its rails throughout arrivals and departures', () => {
 for (const [x, y] of [[0, 20], [61, 20], [20, 0], [20, 61]]) {
  const b = { id: 1, x, y, w: 3, d: 3 };
  for (let time = 0; time < 26; time += .25) {
   const v = trainVisit(b, 64, time);
   if (!v) continue;
   const along = v.alongX ? v.x-x : v.y-y, across = v.alongX ? v.y-y : v.x-x;
   assert.ok(along-.93 >= 0 && along+.93 <= 3);
   assert.ok(Math.abs(across-STATION_RAIL) < 1e-9);
  }
  assert.equal(trainVisit(b, 64, 16), null);
  assert.notDeepEqual(trainVisit(b, 64, 0), trainVisit(b, 64, 3));
 }
});
test('tourist HUD and finance row are visible chrome, with no labels below 11px', () => {
 const shell = readFileSync('src/shell.ts', 'utf8'), hud = readFileSync('src/hud.ts', 'utf8'), css = readFileSync('src/style.css', 'utf8');
 assert.match(shell, /id="tourists"/); assert.match(shell, /PASSENGER_SITES/); assert.match(hud, /游客 \$\{sim\.tourists\}`/); assert.match(hud, /sim\.jobs\.toLocaleString\(LOCALE\)/); assert.match(hud, /<span>\$\{zh`游客消费`\}<\/span>/);
 assert.match(hud, /<em class="ledger-h">第一个月结束后显示账目<\/em>/);
 for (const m of css.matchAll(/font-size:\s*(\d+)px/g)) assert.ok(Number(m[1]) >= 11);
});
