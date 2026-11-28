import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Container } from 'pixi.js';
import { City } from '../src/core';
import { newState } from '../src/sim';
import { GroundChunks } from '../src/ground';
import { polesOf } from '../src/poles';
import { doorstepProp, type Look } from '../src/art';
import type { Season } from '../src/seasons';

// A straight east–west street at y=20 from x=2 to x=40, crossed by a north–south street at x=21.
function streets(level: number, cross = 1) {
 const city = new City(64);
 for (let x = 2; x <= 40; x++) city.roads[20*64+x] = level;
 for (let y = 10; y <= 30; y++) city.roads[y*64+21] = cross;
 return city;
}

test('poles stand along ordinary streets and their wires span the crossing (#275)', () => {
 const poles = polesOf(streets(1)), row = poles.filter(p => Math.floor(p.y) === 20).sort((a, b) => a.x-b.x);
 assert.ok(row.length >= 10, `${row.length} poles on the street`);
 for (let i = 1; i < row.length; i++) assert.ok(row[i].x-row[i-1].x <= 6);
 const before = row.filter(p => p.x < 21).at(-1)!;
 assert.ok(before.to && before.to.x > 22, 'the wire reaches the pole past the crossing');
 assert.ok(poles.some(p => p.transformer));
 assert.ok(polesOf(streets(2)).length > 0, 'lanes (小路) get poles too');
});

test('avenues and pedestrian streets have no poles', () => {
 for (const level of [3, 4]) assert.equal(polesOf(streets(level, level)).length, 0, `level ${level}`);
});

test('doorsteps mix vending machines, bikes, pots and notice boards, and not every house has one', () => {
 const looks: Look[] = [];
 for (let color = 0; color < 6; color++) for (let variant = 0; variant < 3; variant++) for (const floors of [1, 2, 3]) looks.push({ kind: 'home', w: 1, d: 1, floors, color, variant });
 const props = looks.map(doorstepProp), kinds = new Set(props.filter(Boolean));
 assert.equal(kinds.size, 4);
 const none = props.filter(p => !p).length/props.length;
 assert.ok(none > .15 && none < .6, `share without a prop ${none}`);
});

test('empty zoned lots show their outline only while a zone tool is selected', () => {
 const state = { city: new City(64), sim: newState(1), analysis: null, season: 'spring' as Season, grid: false, zoning: false, layer: 'none' as const, coveragePreview: null, camera: { zoom: 1 } };
 for (let y = 30; y < 34; y++) for (let x = 30; x < 34; x++) state.city.zones[y*64+x] = 1;
 const layers = [new Container(), new Container(), new Container()] as const;
 const ground = GroundChunks(...layers, () => state, () => ({ x0: 0, y0: 0, x1: 63, y1: 63 }), { render() {} });
 const strokes = () => { do ground.paintGround(); while (ground.pending); let n = 0; for (const c of layers[0].children) if ('context' in c && c.visible) n += (c as { context: { instructions: { action: string }[] } }).context.instructions.filter(i => i.action === 'stroke').length; return n; };
 ground.resetChunks();
 const idle = strokes();
 state.zoning = true;
 const zoning = strokes();
 assert.ok(zoning >= idle+16, `idle ${idle}, zoning ${zoning}`);
});
