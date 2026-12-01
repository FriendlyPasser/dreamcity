// Deterministic performance scenarios and Node-side measurements (#29).
// Browser FPS still comes from the in-game debug panel (`dreamcity.frames`); this module covers Worker-side cost,
// snapshot publish, vehicle pathfinding and ArtCache churn without opening a window.
import { zh } from './i18n';
import { createDemo, City, ZONE_OF, isService, housesPeople, MAP_SIZE, type Kind } from './core';
import { newState, step, analyze, analyzeTimed, clearAnalysisCache, type SimState, type Analysis, type AnalyzeBreakdown } from './sim';
import { SimHost, BuildingMirror } from './simhost';
import { findPath } from './traffic';
import { artKey, isSeamlessPlot, plotMaskOf } from './art';
import type { Season } from './seasons';
import { stopSpot, planLine, LINE_COLORS } from './transit';
import { createBareCity } from './terrain';
import { transitDistrict } from './balance';

export type Stats = { n: number; mean: number; p50: number; p95: number; p99: number; max: number };
export type ScenarioName = 'demo' | 'stress' | 'mixed' | 'bus' | 'real' | 'multimodal';
export type Scenario = { name: ScenarioName; city: City; sim: SimState; label: string; fixed?: boolean };

export function statsOf(samples: number[]): Stats {
  if (!samples.length) return { n: 0, mean: 0, p50: 0, p95: 0, p99: 0, max: 0 };
  const a = samples.slice().sort((x, y) => x - y), n = a.length, sum = a.reduce((t, v) => t + v, 0);
  const at = (p: number) => a[Math.min(n - 1, Math.floor(n * p / 100))];
  const r = (v: number) => Math.round(v * 100) / 100;
  return { n, mean: r(sum / n), p50: r(at(50)), p95: r(at(95)), p99: r(at(99)), max: r(a[n - 1]) };
}

/** Same footprint as the demo district, but housing mixes low / medium / high / mixed-use and jobs sit on the east. */
export function createMixed(size = 256): City {
  // Start from the working demo road + civic layout, then rebuild private lots with a density mix.
  const city = createDemo(false, size), n = size, o = (size - 128) >> 1;
  let s = 99; const rand = () => { s = Math.imul(1664525, s) + 1013904223 | 0; return (s >>> 0) / 4294967296; };
  const drop: number[] = [], civic = new Set<string>();
  for (const b of city.buildings.values()) {
    // One of each public service, the demo's first ring; its second ring (#80) would crowd out the density mix.
    if (isService(b.kind)) { if (civic.has(b.kind)) drop.push(b.id); civic.add(b.kind); }
    if (b.kind === 'tree' || b.kind === 'home' || b.kind === 'tower' || b.kind === 'shop' || b.kind === 'factory' || b.kind === 'cottage' || b.kind === 'highrise' || b.kind === 'mixed' || b.kind === 'lab' || b.kind === 'farm') drop.push(b.id);
  }
  for (const id of drop) city.remove(id);
  for (let i = 0; i < n * n; i++) if (city.zones[i]) city.zones[i] = 0;
  const lo = 54 + o, hi = 74 + o, x1 = 91 + o;
  for (let y = lo; y < hi - 1; y += 2) for (let x = lo; x < x1 - 1; x += 2) {
    if (city.roads[y * n + x] || city.cells[y * n + x] || rand() < .12) continue;
    const lx = x - o;
    const kind: Kind = lx < 66
      ? (rand() < .28 ? 'cottage' : rand() < .55 ? 'home' : rand() < .78 ? 'highrise' : 'mixed')
      : lx < 78 ? 'shop' : 'factory';
    const b = city.place(kind, x, y, Math.floor(rand() * 5), Math.floor(rand() * 3));
    if (b) {
      for (let j = y; j < y + b.d; j++) for (let i = x; i < x + b.w; i++) city.zones[j * n + i] = ZONE_OF[kind];
      if (ZONE_OF[kind] === 1 || ZONE_OF[kind] === 4 || ZONE_OF[kind] === 5 || ZONE_OF[kind] === 6) b.occ = .75 + rand() * .2;
    }
  }
  for (let y = lo; y < hi; y++) for (let x = lo; x < x1; x++) if (rand() < .28) city.place('tree', x, y, rand() < .35 ? 1 : 3);
  return city;
}

/** Realistic river-valley town (~8,000 pop across 22 open blocks) with bridges, road tiers, services, supply chains & bus lines. */
export function createReal(size = MAP_SIZE): City {
  const city = createBareCity(size, { preset: 'valley', seed: 19 }), n = size;
  let s = 77; const rand = () => { s = Math.imul(1664525, s) + 1013904223 | 0; return (s >>> 0) / 4294967296; };
  // 22 open blocks spanning both sides of the central river (x = 32..223, y = 64..191).
  city.open.fill(0);
  for (let by = 2; by <= 5; by++) for (let bx = 1; bx <= 6; bx++) {
    if (by === 2 && (bx === 1 || bx === 6)) continue;
    city.open[by * city.blocks + bx] = 1;
  }
  const canWalk = (x: number, y: number) => city.isOpen(x, y);
  // East-west arterials (bridging the river) + north-south avenues/streets inside open blocks.
  for (let x = 34; x < n; x++) {
    for (const y of [127, 128]) city.roads[y * n + x] = 3;
    if (x <= 220) for (const y of [80, 96, 112, 144, 160, 176]) city.roads[y * n + x] = y === 96 || y === 160 ? 1 : 2;
  }
  for (const x of [44, 60, 76, 92, 108, 120, 136, 152, 168, 184, 200, 216]) {
    const lv = x === 92 || x === 168 ? 3 : 1;
    for (let y = 66; y < 190; y++) if (canWalk(x, y)) city.roads[y * n + x] = lv;
  }
  // Civic services placed on road-front dry lots across both river banks.
  const svcSpots: [Kind, number, number][] = [
    ['powerplant', 50, 146], ['utility', 190, 114], ['utility', 98, 146],
    ['police', 78, 114], ['police', 154, 114], ['police', 100, 162],
    ['fire', 82, 146], ['fire', 170, 146],
    ['school', 62, 114], ['school', 138, 114], ['school', 170, 98],
    ['clinic', 62, 146], ['clinic', 138, 146], ['clinic', 186, 146],
    ['park', 78, 98], ['park', 154, 98], ['park', 106, 162], ['park', 174, 162],
  ];
  for (const [k, px, py] of svcSpots) {
    if (canWalk(px, py) && city.canPlace(px, py, 2, 2)) city.place(k, px, py, 0);
  }
  // Fill open blocks with an ~8,000-pop river-valley town: farms & forests west, shops/labs/workshops east, mixed housing + trees in core.
  for (let y = 66; y < 188; y += 2) for (let x = 36; x < 214; x += 2) {
    if (!canWalk(x, y) || !canWalk(x + 1, y + 1)) continue;
    const onWater = city.water(x, y) || city.water(x + 1, y) || city.water(x, y + 1) || city.water(x + 1, y + 1);
    if (onWater) continue;
    const inCore = x >= 88 && x <= 166 && y >= 92 && y <= 162;
    if (rand() < (inCore ? .42 : .68)) {
      if (rand() < .35) city.place('tree', x, y, rand() < .35 ? 1 : 3);
      continue;
    }
    let kind: Kind;
    if (x < 74) kind = y < 126 ? 'farm' : 'forest';
    else if (x >= 172) kind = y < 128 ? 'lab' : 'factory';
    else if (y >= 114 && y <= 142 && rand() < .36) kind = 'shop';
    else kind = rand() < .38 ? 'cottage' : rand() < .78 ? 'home' : rand() < .9 ? 'mixed' : 'tower';
    const b = city.place(kind, x, y, Math.floor(rand() * 5), Math.floor(rand() * 3));
    if (b) {
      if (kind === 'tower') b.floors = 3 + Math.floor(rand() * 3);
      else if (kind === 'home') b.floors = 2 + Math.floor(rand() * 2);
      for (let j = y; j < y + b.d; j++) for (let i = x; i < x + b.w; i++) city.zones[j * n + i] = ZONE_OF[kind];
      b.occ = housesPeople(ZONE_OF[kind]) ? (.82 + rand() * .15) : .85;
    }
  }
  return city;
}

export function loadScenario(name: ScenarioName): Scenario {
  if (name === 'multimodal') {
    const { city, sim } = transitDistrict(5000, 'metro');
    return { name, city, sim, fixed: true, label: zh('多方式换乘（固定 5000 人快照 · 公交接驳 + 电车主干 + 地铁）') };
  }
  if (name === 'demo') {
    const city = createDemo(false), sim = newState(7);
    for (let d = 0; d < 30; d++) step(city, sim);
    return { name, city, sim, label: zh('示例街区（银杏街区 + 30 天）') };
  }
  if (name === 'stress') {
    const city = createDemo(true), sim = newState(7);
    return { name, city, sim, label: zh('密集测试城 createDemo(true)') };
  }
  if (name === 'bus') {
    const city = createDemo(true), sim = { ...newState(7), milestone: 2 };
    addBusLines(city, sim, 4);
    return { name, city, sim, label: zh`密集测试城 + ${sim.lines.length} 条公交线（#57）` };
  }
  if (name === 'real') {
    const city = createReal(), sim = { ...newState(19), milestone: 3, money: 50000 };
    addBusLines(city, sim, 4);
    for (let d = 0; d < 15; d++) step(city, sim);
    return { name, city, sim, label: zh`河谷真实中型城（22 地块 · ${sim.lines.length} 条公交线）` };
  }
  const city = createMixed(), sim = newState(11);
  for (let d = 0; d < 10; d++) step(city, sim);
  return { name, city, sim, label: zh('同规模混合密度城（低/中/高/商住 + 工商）') };
}

export type SimMeasure = {
  name: ScenarioName; buildings: number; pop: number; jobs: number;
  step: Stats; analyze: Stats; advance: Stats; publish: Stats; merge: Stats;
  stepDays: { ordinary: Stats; reused: Stats; recompute: Stats; monthEnd: Stats };
  snap: { buildings: number; roadBytes: number; zoneBytes: number; analysisBytes: number; transfer: number };
};

/** Warm then sample day-step, standalone analyze, and SimHost.advance (step + publish + mirror merge). */
export function measureSim(name: ScenarioName, warm = 10, samples = 40, useCache = true): SimMeasure {
  const scenario = loadScenario(name);
  let { city, sim } = scenario;
  const saved = scenario.fixed ? { city: city.serialize(), sim: structuredClone(sim) } : null;
  const reset = () => {
    if (!saved) return;
    city = City.from(saved.city); sim = structuredClone(saved.sim);
    analyze(city, sim, useCache);
  };
  let previousAssignment: ReturnType<typeof step>['analysis']['traffic']['employment']['filled'] | undefined;
  for (let i = 0; i < warm; i++) { reset(); previousAssignment = step(city, sim, useCache).analysis.traffic.employment.filled; }
  const stepMs: number[] = [], analyzeMs: number[] = [], advanceMs: number[] = [], publishMs: number[] = [], mergeMs: number[] = [];
  const ordinary: number[] = [], reused: number[] = [], recompute: number[] = [], monthEnd: number[] = [];
  let snap = { buildings: 0, roadBytes: 0, zoneBytes: 0, analysisBytes: 0, transfer: 0 };
  const mirror = new BuildingMirror();
  let lastMerge = 0;
  // Like the worker's postMessage: the snapshot is structured-cloned (buildings, sim, events) and its buffers transferred,
  // inside host.advance, so advance times include what a day costs to send (#59).
  const host = new SimHost((s, transfer) => {
    let analysisBytes = 0;
    const numeric = s.buildings.numeric, changedBuildings = s.buildings.set.length+((numeric?.length ?? 0)/8);
    for (const buf of transfer.slice(3)) if (buf !== numeric?.buffer) analysisBytes += buf.byteLength;
    const roadBytes = s.roads.byteLength, zoneBytes = s.zones.byteLength;
    const m0 = performance.now();
    mirror.apply(s.buildings); mirror.list(s.buildings);
    lastMerge = performance.now() - m0;
    structuredClone(s, { transfer });
    // Keep the numbers of a day snapshot (with its analysis), not of the rename snapshots in between.
    if (transfer.length > 3 || !snap.transfer) snap = { buildings: changedBuildings, roadBytes, zoneBytes, analysisBytes, transfer: transfer.length };
  }, () => performance.now());
  host.handle({ type: 'load', seq: 1, city: city.serialize(), sim: structuredClone(sim) });
  host.tick(0);
  for (let i = 0; i < samples; i++) {
    reset();
    if (saved) { host.handle({ type: 'load', seq: 1, city: saved.city, sim: structuredClone(saved.sim) }); host.tick(0); }
    let t0 = performance.now(); const day = step(city, sim, useCache), elapsed = performance.now() - t0; stepMs.push(elapsed);
    const assignment = day.analysis.traffic.employment.filled;
    if (day.monthEnd) monthEnd.push(elapsed);
    else {
      ordinary.push(elapsed);
      (assignment === previousAssignment ? reused : recompute).push(elapsed);
    }
    previousAssignment = assignment;
    t0 = performance.now(); analyze(city, sim, useCache); analyzeMs.push(performance.now() - t0);
    t0 = performance.now(); host.advance(); advanceMs.push(performance.now() - t0);
    mergeMs.push(lastMerge);
    // A rename does not touch the analysis, so the host publishes a snapshot right away: this is the cost of sending one.
    t0 = performance.now(); host.handle({ type: 'edit', seq: 2 + i, edit: { t: 'rename', name: zh`城${i}` } }); publishMs.push(performance.now() - t0);
  }
  return { name, buildings: city.buildings.size, pop: sim.pop, jobs: sim.jobs, step: statsOf(stepMs), analyze: statsOf(analyzeMs), advance: statsOf(advanceMs), publish: statsOf(publishMs), merge: statsOf(mergeMs),
    stepDays: { ordinary: statsOf(ordinary), reused: statsOf(reused), recompute: statsOf(recompute), monthEnd: statsOf(monthEnd) }, snap };
}

export type BreakdownMeasure = { name: ScenarioName; useCache: boolean; roads: Stats; services: Stats; utility: Stats; stamps: Stats; transit: Stats; shore: Stats; chains1: Stats; traffic: Stats; chains2: Stats; total: Stats };
export function measureBreakdown(name: ScenarioName, useCache = true, warm = 10, samples = 40): BreakdownMeasure {
  const { city, sim } = loadScenario(name);
  clearAnalysisCache(city);
  for (let i = 0; i < warm; i++) step(city, sim, useCache);
  const b: Record<keyof AnalyzeBreakdown, number[]> = { roads: [], services: [], utility: [], stamps: [], transit: [], shore: [], chains1: [], traffic: [], chains2: [], total: [] };
  for (let i = 0; i < samples; i++) {
    const { timing } = analyzeTimed(city, sim, useCache);
    for (const k of Object.keys(b) as (keyof AnalyzeBreakdown)[]) b[k].push(timing[k]);
    step(city, sim, useCache);
  }
  return { name, useCache, roads: statsOf(b.roads), services: statsOf(b.services), utility: statsOf(b.utility), stamps: statsOf(b.stamps), transit: statsOf(b.transit), shore: statsOf(b.shore), chains1: statsOf(b.chains1), traffic: statsOf(b.traffic), chains2: statsOf(b.chains2), total: statsOf(b.total) };
}

export type PathMeasure = { trips: number; uncached: Stats; cached: Stats; hits: number };
/** Time findPath over the scenario's commute trips, then again through a Map cache (same keys). */
export function measurePaths(name: ScenarioName, samples = 200): PathMeasure {
  const { city, sim } = loadScenario(name);
  let last: { analysis: Analysis } | null = null;
  for (let i = 0; i < 5; i++) last = step(city, sim);
  const trips = last!.analysis.traffic.trips;
  if (!trips.length) return { trips: 0, uncached: statsOf([]), cached: statsOf([]), hits: 0 };
  const cost = last!.analysis.traffic.cost;
  const uncached: number[] = [], cached: number[] = [];
  const cache = new Map<number, number[] | null>();
  let hits = 0;
  for (let i = 0; i < samples; i++) {
    const t = trips[i % Math.min(trips.length, 24)], key = t.from * city.size * city.size + t.to;
    let t0 = performance.now();
    findPath(city, cost, t.from, t.to);
    uncached.push(performance.now() - t0);
    t0 = performance.now();
    if (cache.has(key)) { hits++; cache.get(key); }
    else cache.set(key, findPath(city, cost, t.from, t.to));
    cached.push(performance.now() - t0);
  }
  return { trips: trips.length, uncached: statsOf(uncached), cached: statsOf(cached), hits };
}

/** Bake every building for four seasons into a fresh ArtCache (needs a Pixi app — optional; Node uses a stub counter). */
export function measureTextureKeys(name: ScenarioName): { buildings: number; keysPerSeason: number[]; uniqueKeys: number } {
  const { city } = loadScenario(name);
  const seasons: Season[] = ['spring', 'summer', 'autumn', 'winter'];
  const all = new Set<string>();
  const keysPerSeason: number[] = [];
  for (const season of seasons) {
    const keys = new Set<string>();
    for (const b of city.buildings.values()) { const k = artKey(isSeamlessPlot(b.kind) ? { ...b, plotMask: plotMaskOf(city, b) } : b, season); keys.add(k); all.add(k); }
    keysPerSeason.push(keys.size);
  }
  return { buildings: city.buildings.size, keysPerSeason, uniqueKeys: all.size };
}

/** Simulate repeated city swaps: without clear, texture count would keep rising; with clear it resets. */
export function measureCacheChurn(swaps = 6): { withoutClear: number[]; withClear: number[] } {
  // Count keys that would be retained — no Pixi needed.
  const withoutClear: number[] = [];
  const withClear: number[] = [];
  const retained = new Set<string>();
  for (let i = 0; i < swaps; i++) {
    const city = i % 2 === 0 ? createDemo(false) : createDemo(true);
    const season: Season = (['spring', 'summer', 'autumn', 'winter'] as Season[])[i % 4];
    for (const b of city.buildings.values()) retained.add(artKey(isSeamlessPlot(b.kind) ? { ...b, plotMask: plotMaskOf(city, b) } : b, season));
    withoutClear.push(retained.size);
    const fresh = new Set<string>();
    for (const b of city.buildings.values()) fresh.add(artKey(isSeamlessPlot(b.kind) ? { ...b, plotMask: plotMaskOf(city, b) } : b, season));
    withClear.push(fresh.size);
  }
  return { withoutClear, withClear };
}


// Bus lines across the dense city for perf (#57): `count` east-west lines in horizontal bands, a stop every ~10 tiles.
export function addBusLines(city: City, sim: SimState, count: number) {
  const n = city.size, spots: { x: number; y: number }[] = [];
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (stopSpot(city, { x, y }).ok) spots.push({ x, y });
  if (!spots.length) return;
  const y0 = Math.min(...spots.map(p => p.y)), y1 = Math.max(...spots.map(p => p.y)), band = (y1-y0+1)/count;
  for (let k = 0; k < count; k++) {
    const mid = y0+band*(k+.5), stops: number[] = []; let lastX = -99;
    for (const p of spots.filter(p => Math.abs(p.y-mid) < band/4).sort((a, b) => a.x-b.x)) {
      if (p.x-lastX < 10 || !stopSpot(city, p).ok) continue;
      const b = city.place('stop', p.x, p.y, 2); if (!b) continue;
      stops.push(b.id); lastX = p.x; if (stops.length >= 8) break;
    }
    const line = { id: sim.nextLine, name: zh`${sim.nextLine} 路`, color: LINE_COLORS[k%LINE_COLORS.length], stops };
    if (planLine(city, line, sim.budget).ok) { sim.lines = [...sim.lines, line]; sim.nextLine++; }
  }
}
