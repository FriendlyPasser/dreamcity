import test from 'node:test';
import assert from 'node:assert/strict';
import { Graphics } from 'pixi.js';
import { City } from '../src/core';
import { analyze, newState } from '../src/sim';
import { UndergroundView, metroHint, metroStationCostTag, tunnelCostTag } from '../src/metroui';
import { MODES, METRO_COLORS, planTransit, type BusLine } from '../src/transit';
import { draftLine, draftPlan, draftText, lineListHtml, routeColors } from '../src/transitui';
import { inspectBuilding, formatBuildingCard } from '../src/inspect';
import { drawBuilding, artKey } from '../src/art';
import { Vehicles } from '../src/vehicles';
import { paintUnderground } from '../src/ground';
import { mountShell } from '../src/shell';

function fixture() {
 const c = new City(64), s = { ...newState(), milestone: 5, money: 50000 };
 for (let x = 3; x <= 40; x++) c.roads[10*64+x] = 1;
 const a = c.place('metrostation', 5, 11)!, b = c.place('metrostation', 35, 11)!;
 s.tunnels = Array.from({ length: 31 }, (_, x) => 11*64+x+5);
 const line: BusLine = { id: 1, name: '地铁 1 号线', color: METRO_COLORS[0], mode: 'metro', vehicles: 1, stops: [a.id, b.id] };
 s.lines = [line]; s.nextLine = 2;
 return { c, s, a, b, line, plan: planTransit(c, s.lines, 1, [], [], s.tunnels) };
}
test('underground view restores the previous view after metro tools and honours a manual toggle', () => {
 const v = new UndergroundView(); assert.equal(v.on, false);
 v.tool(true); assert.equal(v.on, true); v.tool(true); v.tool(false); assert.equal(v.on, false);
 v.toggle(); v.tool(true); v.tool(false); assert.equal(v.on, true);
 v.tool(true); v.toggle(); v.tool(false); assert.equal(v.on, false);
});
test('metro previews explain locked, closed, occupied, road, tunnel and money refusals; free build is free', () => {
 const c = new City(64), s = { ...newState(), milestone: 5, money: 50000 }, p = { x: 5, y: 5 };
 assert.match(metroStationCostTag(c, s, p).text, /临街/);
 c.roads[4*64+5] = 1; assert.match(metroStationCostTag(c, s, p).text, /隧道/);
 s.tunnels = [5*64+5]; assert.equal(metroStationCostTag(c, s, p).bad, false);
 s.money = 0; assert.match(metroStationCostTag(c, s, p).text, /资金不够/);
 assert.equal(metroStationCostTag(c, { ...s, free: 1, milestone: 0 }, p).bad, false);
 assert.match(metroStationCostTag(c, { ...s, milestone: 0 }, p).text, /2000/);
 c.place('tree', 6, 6); assert.match(metroStationCostTag(c, s, p).text, /2×2/);
 const a = { x: 31, y: 4 }, b = { x: 33, y: 4 };
 assert.match(tunnelCostTag(c, s, a, b).text, /750.*资金不够/);
 c.open[1] = 0; assert.match(tunnelCostTag(c, s, a, b).text, /还没开放/);
 c.open[1] = 1; s.money = 1000; assert.equal(tunnelCostTag(c, s, a, b).bad, false);
 s.tunnels = [4*64+31, 4*64+32, 4*64+33]; assert.match(tunnelCostTag(c, s, a, b).text, /拆掉 3 格/);
 assert.match(tunnelCostTag(c, { ...s, milestone: 0 }, a, b).text, /2000/);
 assert.match(metroHint('tunnel', s)!, /河流/); assert.equal(metroHint('line', s), null);
});
test('metro drafts, line list, route colours and inspect cards name the station and its riders', () => {
 const { c, s, a, b, plan } = fixture(), draft = { id: 0, stops: [a.id, b.id], mode: 'metro' as const };
 assert.equal(draftLine(draft, [], 1).mode, 'metro');
 const p = draftPlan(c, draft, [], 1, 1, [], s.tunnels);
 assert.equal(p.ok, true); assert.match(draftText(draft, p), /新地铁线路/);
 assert.match(draftText({ ...draft, stops: [a.id] }, null), /地铁站/);
 assert.match(lineListHtml(s.lines, plan, [23]), /line-mode metro">地铁/);
 assert.equal(routeColors(plan, c.size*c.size)[s.tunnels[15]], METRO_COLORS[0]);
 const analysis = analyze(c, s); analysis.transit.riders[0] = 23;
 const card = formatBuildingCard(inspectBuilding(c, s, analysis, a));
 assert.match(card, /地铁站/); assert.match(card, /地铁 1 号线/); assert.match(card, /今日 23/);
 assert.match(formatBuildingCard(inspectBuilding(c, s, null, b)), /地铁/);
});
test('metro station has a seasonal entrance and lit glass and sign', () => {
 const b = { kind: 'metrostation' as const, w: 2, d: 2, floors: 0, color: 0, variant: 0 };
 assert.notEqual(artKey(b, 'summer'), artKey(b, 'winter'));
 for (const season of ['spring', 'summer', 'autumn', 'winter'] as const) {
  const art = drawBuilding(b, season);
  assert.ok(art.g.context.instructions.length > 20); assert.ok(art.glow.context.instructions.length > 0);
  art.g.destroy(); art.glow.destroy(); art.flags.forEach(f => f.destroy());
 }
});
test('metro trains move and dwell off-road; three cars only draw underground and are removed with their tunnels', () => {
 const { c, s, plan } = fixture(), surface = new Graphics(), metro = new Graphics(), v = new Vehicles(surface, undefined, metro);
 v.update(c, null, 0, 1, [], plan); assert.equal(v.metros, 1); assert.equal(v.buses, 0);
 assert.equal(surface.context.instructions.length, 0); assert.equal(metro.visible, false);
 v.underground = true; v.update(c, null, 0, 0, [], plan);
 assert.equal(metro.visible, true); assert.ok(metro.context.instructions.length >= 18);
 const before = metro.getLocalBounds().x, width = metro.getLocalBounds().width;
 v.update(c, null, .5, 1, [], plan); assert.equal(metro.getLocalBounds().x, before, 'initial station dwell');
 v.update(c, null, 1, 1, [], plan); v.update(c, null, 2, 1, [], plan);
 assert.notEqual(metro.getLocalBounds().x, before);
 assert.ok(Math.abs(metro.getLocalBounds().width-width) < .1, 'three cars stay separated at the terminus as well as between stations');
 const moved = metro.getLocalBounds().x; v.update(c, null, 1, 0, [], plan); assert.equal(metro.getLocalBounds().x, moved, 'pause');
 v.underground = false; v.update(c, null, 0, 0, [], plan); assert.equal(metro.context.instructions.length, 0);
 v.update(c, null, 0, 0, [], { ...plan, tunnels: [] }); assert.equal(v.metros, 0);
 v.clear(); surface.destroy(); metro.destroy(); assert.equal(MODES.metro.capacity, 320);
});
test('underground ground layer hides completely when off and draws tubes, routes and station footprints when on', () => {
 const { c, s } = fixture(), g = new Graphics(), bounds = { x0: 0, x1: 50, y0: 0, y1: 30 };
 paintUnderground(g, c, s, analyze(c, s), bounds, true); assert.equal(g.visible, true); assert.ok(g.context.instructions.length > 100);
 paintUnderground(g, c, s, null, bounds, false); assert.equal(g.visible, false); assert.equal(g.context.instructions.length, 0);
 paintUnderground(g, new City(32), newState(), null, bounds, true); assert.ok(g.context.instructions.length > 0);
 g.destroy();
});
test('transit shell exposes the metro tools and an accessible underground toggle', () => {
 const root = { innerHTML: '' }; mountShell(root as HTMLElement); const html = root.innerHTML;
 assert.match(html, /data-transit="metrostation"/); assert.match(html, /data-transit="tunnel"/);
 assert.match(html, /id="underground"[^>]+aria-pressed="false"/); assert.match(html, /地下视图/);
});
