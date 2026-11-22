import test from 'node:test';
import assert from 'node:assert/strict';
import { City } from '../src/core';
import { analyze, newState, ROAD_REACH } from '../src/sim';
import { planTransit, Seats, transitCover, transitModeCover, MODES } from '../src/transit';
import { computeTraffic, roadAccess, roadComponents } from '../src/traffic';
import { analysisBuffers } from '../src/simhost';
import { transitLayerData, transitLegendHtml, flowWidth, FLOW_TOP, TRANSIT_INK } from '../src/transitui';

function corridor() {
 const c = new City(128), n = c.size;
 for (let x = 0; x <= 80; x++) c.roads[20*n+x] = 1;
 const stops = [10, 40, 70].map(x => c.place('stop', x, 21)!.id);
 const lines = [{ id: 1, name: '贯通线', color: 0, stops, vehicles: 8 }];
 return { c, n, lines, plan: planTransit(c, lines) };
}

test('segment loads follow boarding/alighting stops, add reverse journeys and do not paint unused sections', () => {
 const { plan } = corridor(), l = plan.lines[0], seats = new Seats(plan);
 const a = seats.board(l.stopRoad[0], l.stopRoad[1], 100, Infinity)!;
 const b = seats.board(l.stopRoad[2], l.stopRoad[1], 40, Infinity)!;
 const c = seats.board(l.stopRoad[0], l.stopRoad[2], 10, Infinity)!;
 assert.ok(a.n > 0 && b.n > 0 && c.n > 0);
 const loads = seats.segments[0];
 for (let p = 0; p < loads.length; p++) assert.equal(loads[p], (p < l.at[1] ? a.n : b.n)+c.n);
 assert.equal(seats.riders[0], a.n+b.n+c.n);
 const first = new Seats(plan); first.board(l.stopRoad[0], l.stopRoad[1], 100, Infinity);
 assert.ok(first.segments[0].slice(l.at[1]).every(v => v === 0));
 const empty = new Seats(plan); assert.ok(empty.segments[0].every(v => v === 0));
});

test('a transfer loads only the actual legs of both selected lines', () => {
 const { c, n, lines } = corridor();
 for (let y = 20; y <= 60; y++) c.roads[y*n+40] = 1;
 const end = c.place('stop', 41, 60)!;
 const plan = planTransit(c, [{ ...lines[0], stops: lines[0].stops.slice(0, 2) }, { ...lines[0], id: 2, stops: [lines[0].stops[1], end.id] }]);
 const seats = new Seats(plan), a = plan.lines[0], b = plan.lines[1];
 const trip = seats.board(a.stopRoad[0], b.stopRoad[1], 100, Infinity)!;
 assert.ok(trip.n > 0); assert.equal(trip.next, 1);
 const rows = seats.segments;
 assert.ok(rows.every(row => row.length > 0 && row.every(v => v === trip.n)));
 assert.equal(rows[0].buffer, rows[1].buffer);
 assert.notEqual(rows[0].byteOffset, rows[1].byteOffset);
 const analysis = analyze(c, newState()); analysis.traffic.transit.segments = rows;
 const buffers = analysisBuffers(analysis), expected = rows.map(row => Array.from(row));
 assert.equal(buffers.filter(b => b === rows[0].buffer).length, 1);
 const wire = structuredClone(analysis, { transfer: buffers });
 assert.deepEqual(wire.traffic.transit.segments.map(row => Array.from(row)), expected);
});

test('intermediate traffic passes skip leg records without changing boardings', () => {
 const { plan } = corridor(), l = plan.lines[0], final = new Seats(plan), round = new Seats(plan, undefined, undefined, 'full', false);
 for (const [a, b] of [[0, 1], [2, 1], [0, 2]]) {
  assert.deepEqual(round.board(l.stopRoad[a], l.stopRoad[b], 50, Infinity), final.board(l.stopRoad[a], l.stopRoad[b], 50, Infinity));
  assert.equal(round.trip(l.stopRoad[a], l.stopRoad[b])!.legs, undefined);
 }
 assert.deepEqual(round.riders, final.riders); assert.deepEqual(round.left, final.left);
 assert.ok(round.segments[0].every(n => n === 0)); assert.ok(final.segments[0].some(n => n > 0));
});

test('published visitor loads use the final allocation only and survive transfer', () => {
 const { c, plan, lines } = corridor(), l = plan.lines[0];
 const t = computeTraffic(c, roadAccess(c, ROAD_REACH), () => 0, 3, undefined, roadComponents(c), plan, undefined, [{ from: l.stopRoad[0], to: l.stopRoad[2], n: 100 }]);
 assert.ok(t.transit.riders > 0); assert.equal(t.transit.residentRiders, 0);
 assert.ok(t.transit.segments[0].every(v => v === t.transit.riders));
 const a = analyze(c, { ...newState(), lines }); a.traffic = t;
 const expected = Array.from(t.transit.segments[0]), wire = structuredClone(a, { transfer: analysisBuffers(a) });
 assert.deepEqual(Array.from(wire.traffic.transit.segments[0]), expected);
 assert.equal(t.transit.segments[0].byteLength, 0);
});

test('mode catchments preserve aggregate coverage and show metro beyond bus/tram walking reach', () => {
 const { c, n, lines } = corridor();
 const tr = [10, 70].map(x => c.place('tramstop', x+1, 21)!.id), met = [10, 70].map(x => c.place('metrostation', x, 18)!.id);
 const tracks = Array.from({ length: 81 }, (_, x) => 20*n+x), tunnels = Array.from({ length: 62 }, (_, x) => 18*n+x+10);
 const plan = planTransit(c, [{ ...lines[0], stops: [lines[0].stops[0], lines[0].stops[2]] }, { ...lines[0], id: 2, mode: 'tram', stops: tr }, { ...lines[0], id: 3, mode: 'metro', stops: met }], 1, [], tracks, tunnels);
 assert.ok(plan.lines.every(l => l.ok)); c.zones[21*n+3] = 1;
 const by = transitModeCover(c, plan, ROAD_REACH), all = transitCover(c, plan, ROAD_REACH);
 assert.ok(by.metro![20*n+3] > 0); assert.equal(by.bus![20*n+3], 0); assert.equal(by.tram![20*n+3], 0);
 assert.ok(by.metro![21*n+3] > 0, 'road catchment extends to the nearby lot');
 for (let i = 0; i < all.length; i++) assert.equal(Math.max(...Object.values(by).map(row => row[i])), all[i]);
 const ferry = { ...plan, lines: [{ ...plan.lines[0], kind: 'ferry' as const, mode: MODES.ferry }] };
 assert.ok(transitModeCover(c, ferry, ROAD_REACH).ferry![plan.lines[0].stopRoad[0]] > 0);
 const empty = { ...plan, lines: [] }; assert.deepEqual(transitModeCover(c, empty, ROAD_REACH), {});
 assert.deepEqual(transitModeCover(c, { ...plan, lines: plan.lines.map(l => ({ ...l, ok: false })) }, ROAD_REACH), {});
});

test('layer geometry uses each edge load and keeps overlapping lines; legend matches the absolute scale', () => {
 const { c, plan } = corridor(), paths = plan.lines[0].path;
 const loads = new Uint32Array(paths.length-1); loads[0] = 100; loads[1] = FLOW_TOP;
 const data = transitLayerData(c, { ...plan, lines: [plan.lines[0], { ...plan.lines[0], id: 2, kind: 'tram', mode: MODES.tram }] }, [loads, loads], ROAD_REACH);
 assert.equal(data.edges.get(paths[0])!.length, 2);
 assert.equal(data.edges.get(paths[0])![0].width, flowWidth(100));
 assert.equal(data.edges.get(paths[1])![0].width, flowWidth(FLOW_TOP));
 assert.ok(flowWidth(0) < flowWidth(100) && flowWidth(100) < flowWidth(FLOW_TOP));
 assert.equal(flowWidth(FLOW_TOP*10), flowWidth(FLOW_TOP));
 assert.equal(data.edges.get(paths[0])![1].color, TRANSIT_INK.tram);
 assert.equal(data.stops.get(plan.lines[0].stopRoad[0])!.length, 2);
 const legend = transitLegendHtml(); for (const name of ['公交', '电车', '地铁', '渡轮', '7 格', '200+', '人次/日']) assert.ok(legend.includes(name));
 assert.equal(transitLayerData(c, { ...plan, lines: [] }, [], ROAD_REACH).edges.size, 0);
});
