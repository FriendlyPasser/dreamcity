import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { IDBFactory } from 'fake-indexeddb';
import { City, createDemo, LEGACY_SIZE, MAP_SIZE, type CityData } from '../src/core';
import { packCommute, unpackCommute } from '../src/commutesave';
import { analyze, newState, step, upgradeState, serializeSimulationCity, type SimState } from '../src/sim';
import type { CommutePricing } from '../src/traffic';
import { SimHost, type DumpReply } from '../src/simhost';
import { SaveStore, SaveError, saveErrorText, MANUAL_SLOT, AUTO_SLOT, SAFETY_SLOT } from '../src/save';
import { readSave, encodeSaveFile, decodeSaveFile, migrate, toStored, loadCity, SAVE_VERSION, SAVE_FORMAT, SaveContentError, type SaveGame } from '../src/savefile';
import { SaveManager } from '../src/saving';

// A played demo city: some days stepped so occupancy, money and rng have moved.
function played(days = 45): SaveGame {
 const c = createDemo(), s = newState(7);
 for (let i = 0; i < days; i++) step(c, s);
 return { city: c.serialize(), sim: s, savedAt: 1_760_000_000_000 };
}
function beforeIncidents(game: SaveGame): SaveGame {
 const { recentIncidents, monthIncidents, totalIncidents } = newState();
 const monthStats = game.sim.monthStats && { ...game.sim.monthStats, incidents: monthIncidents };
 return { ...game, sim: { ...game.sim, recentIncidents, monthIncidents, totalIncidents, monthStats } };
}
const run = (g: SaveGame, days: number) => { const c = City.from(g.city, MAP_SIZE), s = structuredClone(g.sim); for (let i = 0; i < days; i++) step(c, s); return { city: c.serialize(), sim: s }; };
const rejects = (f: () => unknown, kind: 'corrupt' | 'version', re: RegExp) =>
 assert.throws(f, (e: unknown) => e instanceof SaveContentError && e.kind === kind && re.test(e.detail), String(re));

test('v53 imports with no district names; overrides survive export, import and smaller map centering', () => {
 const g = { city: new City(LEGACY_SIZE).serialize(), sim: newState(), savedAt: 1 };
 const { districtNames, ...legacySim } = g.sim;
 assert.deepEqual(readSave({ ...toStored(g), version: 53, sim: legacySim }).sim.districtNames, districtNames);
 const names = [{ block: 0, name: '月见🌸' }, { block: 15, name: 'North Gate' }];
 g.sim.districtNames = names;
 const back = decodeSaveFile(encodeSaveFile(g));
 assert.deepEqual(back.sim.districtNames, names);
 const { city, districtNames: centered } = loadCity(back, MAP_SIZE);
 assert.deepEqual(centered, [{ ...names[0], block: city.blockOf(64, 64) }, { ...names[1], block: city.blockOf(160, 160) }]);
 for (const invalid of [null, [null], [{ block: -1, name: 'A' }], [{ block: 16, name: 'A' }], [{ block: 1, name: '🌸'.repeat(17) }], [{ block: 1, name: ' A' }], [names[0], names[0]]]) {
  rejects(() => readSave({ ...toStored(g), sim: { ...g.sim, districtNames: invalid } }), 'corrupt', /街区名称数据无效/);
 }
});

test('export → import gives back the same city and state, and both replay the same future', () => {
 const g = played(), text = encodeSaveFile(g), back = decodeSaveFile(text);
 assert.equal(typeof text, 'string'); assert.match(text, /"\$bytes":/, 'typed arrays are base64, not number lists');
 const monthStatsSize = JSON.stringify(g.sim.monthStats).length;
 assert.ok(monthStatsSize < 20_000, `compact monthly statistics (${monthStatsSize} chars)`);
 assert.ok(text.length - monthStatsSize < 470_000, `compact file including the longer queue of in-flight truckloads (${text.length} chars total)`);
 assert.ok(back.city.roads instanceof Uint8Array && back.city.zones instanceof Uint8Array);
 assert.deepEqual(back.city, { ...g.city, version: 1 });
 assert.deepEqual(back.sim, g.sim); assert.equal(back.savedAt, g.savedAt);
 const a = run(g, 40), b = run(back, 40);
 assert.deepEqual(b, a, 'deterministic replay after import');
 assert.ok(a.sim.day === g.sim.day + 40);
});

test('version 1 saves migrate: old 128 map is centred, missing later fields get defaults, density / mixed buildings survive', () => {
 // A pre-M5 save: no size (128×128), sim without taxes, ledger or milestone, saved before the container existed.
 const c = new City(LEGACY_SIZE);
 for (let x = 10; x < 30; x++) c.roads[20*LEGACY_SIZE+x] = 1;
 c.place('cottage', 10, 18); c.place('highrise', 12, 18, 0, 0, { w: 2, d: 2, floors: 6 }); c.place('mixed', 14, 18); c.place('home', 16, 18);
 c.zones[18*LEGACY_SIZE+10] = 4; c.zones[18*LEGACY_SIZE+12] = 5; c.zones[18*LEGACY_SIZE+14] = 6;
 const data = c.serialize() as Partial<CityData>; delete data.size;
 const oldSim = { day: 75, money: 1234, rng: 9, demand: { r: .1, c: .2, i: .3 }, pop: 160, jobs: 3, lastIncome: 5, lastUpkeep: 6, budget: 1, happiness: .6, commute: 12 };
 const raw = { city: data, sim: oldSim, savedAt: 42 };
 assert.equal(migrate(raw).version, SAVE_VERSION); assert.equal(migrate(raw).format, SAVE_FORMAT);
 const g = readSave(raw), city = City.from(g.city, MAP_SIZE), o = (MAP_SIZE-LEGACY_SIZE)/2;
 assert.equal(city.size, MAP_SIZE);
 assert.equal(city.roads[(20+o)*MAP_SIZE+10+o], 1);
 assert.deepEqual([...city.buildings.values()].map(b => [b.kind, b.x-o, b.y-o, b.floors]), [['cottage', 10, 18, 1], ['highrise', 12, 18, 6], ['mixed', 14, 18, 2], ['home', 16, 18, 2]]);
 assert.equal(city.zones[(18+o)*MAP_SIZE+14+o], 6);
 assert.deepEqual(g.sim.taxes, newState().taxes); assert.equal(g.sim.milestone, 2, 'milestone from population');
 assert.equal(g.sim.money, 1234);
 // A JSON-ish legacy object with plain arrays still loads.
 const plain = { city: { ...c.serialize(), roads: [...c.roads], zones: [...c.zones] }, sim: oldSim, savedAt: 1 };
 assert.equal(readSave(plain).city.roads[20*LEGACY_SIZE+10], 1);
});

test('v50 milestone saves migrate unchanged to v51 and endgame milestones round-trip', () => {
 const g: SaveGame = { city: new City(32).serialize(), sim: { ...newState(), milestone: 8, pop: 8000 }, savedAt: 1 };
 const v50 = { ...toStored(g), version: 50 };
 assert.deepEqual(migrate(v50, 51), { ...v50, version: 51 });
 assert.deepEqual(readSave(v50).sim, g.sim);
 g.sim.milestone = 10; g.sim.pop = 28000;
 const text = encodeSaveFile(g);
 assert.equal(JSON.parse(text).version, SAVE_VERSION);
 assert.deepEqual(decodeSaveFile(text).sim, g.sim);
});

test('v57 saves migrate to v58 without changing city or simulation data', () => {
 const game = beforeIncidents(played()), current = toStored({ ...game, sim: { ...game.sim, rawFreight: newState().rawFreight } });
 const { rawFreight: _freight, ...sim } = current.sim, previous = { ...current, version: 57, sim };
 assert.deepEqual(migrate(previous, 58), { ...previous, version: 58 });
 assert.deepEqual(readSave(previous), readSave(current));
});

test('damaged content is refused with a reason; a newer version is told apart', () => {
 const g = played(5), ok = () => structuredClone(toStored(g)) as any;
 let r = ok(); r.city.roads = r.city.roads.subarray(0, 100); rejects(() => readSave(r), 'corrupt', /道路数据长度/);
 r = ok(); r.city.zones[7] = 10; rejects(() => readSave(r), 'corrupt', /分区数据/);
 r = ok(); r.city.buildings.push({ ...r.city.buildings[0] }); rejects(() => readSave(r), 'corrupt', /重复/);
 r = ok(); r.city.buildings[0].x = MAP_SIZE-1; rejects(() => readSave(r), 'corrupt', /超出地图/);
 r = ok(); const [a, b] = r.city.buildings; b.x = a.x; b.y = a.y; rejects(() => readSave(r), 'corrupt', /重叠/);
 r = ok(); r.city.buildings[0].kind = 'castle'; rejects(() => readSave(r), 'corrupt', /未知/);
 r = ok(); r.city.buildings[0].occ = NaN; rejects(() => readSave(r), 'corrupt', /入住率/);
 r = ok(); r.city.size = 300; rejects(() => readSave(r), 'corrupt', /长度/);
 r = ok(); r.sim.money = Infinity; rejects(() => readSave(r), 'corrupt', /money/);
 r = ok(); r.sim.milestone = 99; rejects(() => readSave(r), 'corrupt', /milestone/);
 r = ok(); r.sim.taxes = 'high'; rejects(() => readSave(r), 'corrupt', /taxes/);
 rejects(() => readSave(null), 'corrupt', /不是存档/);
 rejects(() => readSave({ format: 'other' }), 'corrupt', /不是梦城/);
 r = ok(); r.version = SAVE_VERSION + 1; rejects(() => readSave(r), 'version', new RegExp(`版本 ${SAVE_VERSION+1}`));
 // Files: cut short, or a broken base64 field.
 const text = encodeSaveFile(g);
 rejects(() => decodeSaveFile(text.slice(0, text.length/2)), 'corrupt', /JSON/);
 rejects(() => decodeSaveFile(text.replace(/"\$bytes":"[^"]{10}/, '"$bytes":"%%%%%%%%%%')), 'corrupt', /编码/);
 // A stale next id is derived data: repaired, not rejected.
 r = ok(); r.city.nextId = 1; assert.equal(readSave(r).city.nextId, Math.max(...g.city.buildings.map(b => b.id))+1);
 // The three kinds of failure read differently.
 const texts = [new SaveError('quota', 'x'), new SaveContentError('corrupt', '道路数据缺失'), new SaveContentError('version', '存档版本 9')].map(saveErrorText);
 assert.equal(texts[0], '本地存储空间不足');
 assert.match(texts[1], /^存档内容已损坏（道路数据缺失）$/);
 assert.match(texts[2], /更新版本.*请更新游戏/);
});

test('slots: a damaged slot reports corrupt, a newer one reports version, and neither is loadable', async () => {
 const idb = new IDBFactory(), s = new SaveStore(() => idb), g = played(3);
 await s.put(MANUAL_SLOT, g);
 // Write raw objects behind the store's back, like a damaged disk or a newer game would.
 const raw = (slot: string, v: unknown) => new Promise<void>((res, rej) => { const o = idb.open('dreamcity', 1); o.onsuccess = () => { const t = o.result.transaction('saves', 'readwrite'); t.objectStore('saves').put(v, slot); t.oncomplete = () => { o.result.close(); res(); }; t.onerror = () => rej(t.error); }; });
 await raw(AUTO_SLOT, { ...toStored(g), city: { ...g.city, roads: new Uint8Array(3) } });
 await raw(SAFETY_SLOT, { ...toStored(g), version: 99 });
 await assert.rejects(s.get(AUTO_SLOT), (e: unknown) => e instanceof SaveError && e.kind === 'corrupt');
 await assert.rejects(s.get(SAFETY_SLOT), (e: unknown) => e instanceof SaveError && e.kind === 'version');
 assert.equal((await s.get(MANUAL_SLOT))!.sim.day, 3, 'a bad slot does not affect the others');
 assert.match(saveErrorText(await s.get(AUTO_SLOT).catch(e => e)), /存档内容已损坏/);
 assert.match(saveErrorText(await s.get(SAFETY_SLOT).catch(e => e)), /存档来自更新版本/);
});

test('a state that would not load back is never written: the city keeps its last good save', async () => {
 const idb = new IDBFactory(), s = new SaveStore(() => idb), good = played(2);
 await s.putCity('a', good);
 const broken = structuredClone(played(9)) as SaveGame; (broken.sim as SimState).money = NaN;
 const m = new SaveManager(s, async () => ({ gen: 1, city: 'a', game: broken }), () => 1);
 const r = await m.save('switch');
 assert.equal(r.ok, false); assert.match(r.ok ? '' : 'reason' in r ? r.reason : '', /存档内容已损坏.*money/);
 assert.equal((await s.getCity('a'))!.sim.day, 2);
 // And upgradeState still gives every field a value, so what we write always reads back.
 const ok = new SaveManager(s, async () => ({ gen: 1, city: 'a', game: { ...good, sim: upgradeState({ ...good.sim }) } }), () => 1);
 assert.equal((await ok.save('auto')).ok, true);
});

test('legacy pending and accepted resident wishes are discarded without paying or reclaiming rewards', () => {
 const base = { city: new City(32).serialize(), sim: newState(7), savedAt: 42 };
 base.sim.money = 12345; base.sim.milestone = 2; base.sim.moodBoost = .05;
 base.sim.bookMore.rewards = 800;
 for (const wishes of [[], [
  { id: 1, kind: 'farm', at: 0, ref: 0, n: 0, day: 0, accepted: false },
  { id: 2, kind: 'bus', at: 1, ref: 0, n: 0, day: 0, accepted: true },
 ], [{ kind: 'retired-or-invalid' }]]) {
  const legacy = { ...toStored(base), version: 44, sim: { ...base.sim, wishes, wishSeq: 3, wishRng: 17, wishNext: 10, wishDeclined: [{ key: 'farm:0', day: 0 }], wishOnce: ['farm'] } };
  const loaded = readSave(structuredClone(legacy));
  assert.deepEqual(loaded.sim, base.sim, 'migration changes no economic or progression state');
  const city = City.from(loaded.city, 32), control = City.from(base.city, 32), expected = structuredClone(base.sim);
  for (let day = 0; day < 5; day++) { step(city, loaded.sim); step(control, expected); }
  assert.deepEqual(loaded.sim, expected);
  const text = encodeSaveFile({ ...loaded, city: city.serialize() });
  assert.doesNotMatch(text, /wish/i);
  assert.deepEqual(decodeSaveFile(text).sim, expected);
 }
});

test('save 58 → 59: neighbourhood stories and shop plaques are dropped, everything else loads', () => {
 const g = beforeIncidents(played()), raw = toStored(g), shop = raw.city.buildings.find(b => b.kind === 'shop')!;
 const old = structuredClone(raw) as unknown as { version: number; city: { buildings: Record<string, unknown>[] }; sim: Record<string, unknown> };
 old.version = 58;
 delete old.sim.rawFreight;
 old.sim.storyRng = 123;
 old.sim.stories = [{ building: shop.id, started: 1, act: 1, days: 0, wait: 120, pending: false, choice: 0 }];
 old.sim.storyEndings = [{ building: shop.id, day: 2, outcome: 'kept', title: '街角常明' }];
 old.city.buildings.find(b => b.id === shop.id)!.keepsake = { title: '街角常明', year: 1 };
 const back = readSave(old);
 for (const k of ['storyRng', 'stories', 'storyEndings']) assert.equal(k in back.sim, false, k);
 assert.ok(back.city.buildings.every(b => !('keepsake' in b)));
 assert.deepEqual(toStored(back), { ...raw, version: SAVE_VERSION, sim: { ...raw.sim, rawFreight: newState().rawFreight } });
});

// Saves before 67 also park every fleet (#369): compare with the current save after that step alone.
const parked = (raw: ReturnType<typeof toStored>) => toStored(readSave({ ...structuredClone(raw), version: 66 }));
test('save 62 → 63: a pending city event and its traces are dropped, everything else loads', () => {
 const g = beforeIncidents(played()), raw = toStored(g);
 const old = structuredClone(raw) as unknown as { version: number; sim: Record<string, unknown> };
 old.version = 62;
 const events = { pendingEvent: 'market', eventDay: 30, eventRng: 123, eventAt: 5, eventOnce: ['first_bus'], eventLast: 'market', traces: [{ kind: 'stalls', at: 5, until: 50 }] };
 Object.assign(old.sim, events);
 const back = readSave(old);
 for (const k of Object.keys(events)) assert.equal(k in back.sim, false, k);
 assert.deepEqual(toStored(back), parked(raw));
});

test('save 63 → 64: the tutorial step is dropped, everything else loads', () => {
 const g = beforeIncidents(played()), raw = toStored(g);
 const old = structuredClone(raw) as unknown as { version: number; sim: Record<string, unknown> };
 old.version = 63; old.sim.tutorial = 2;
 const back = readSave(old);
 assert.equal('tutorial' in back.sim, false);
 assert.deepEqual(toStored(back), parked(raw));
});

test('v60 drops commute caches with too many decoded path tiles or invalid tile indices', () => {
 const city = new City(8), sim = newState(7), size = city.size, N = size*size;
 const home = city.place('cottage', 2, 2, 0, 0, { w: 1, d: 1, floors: 1 })!;
 city.roads.fill(1, 3*size, 4*size);
 sim.day = 1;
 const { traffic } = analyze(city, sim), base = new Float32Array(N);
 assert.ok(traffic.employment.homes.has(home.id));
 const tiles = Array.from({ length: N }, (_, i) => Math.floor(i/size)*size+(Math.floor(i/size)%2 ? size-1-i%size : i%size));
 const path: CommutePricing['paths'][number] = [home.id, 1, -1, tiles];
 const cache = (paths: CommutePricing['paths']) => packCommute({
  day: 0, transitKey: `${sim.budget}||||`, fare: sim.funding.fare, canImport: true,
  sites: [], visitors: [], base, traffic, pricing: { flow: base, paths, rides: [] },
 }, size);
 const atLimit = Array.from({ length: 32 }, () => path);
 assert.equal(unpackCommute(cache(atLimit), size).pricing!.paths.length, 32);
 const hostFrom = (data: CityData) => {
  const g = decodeSaveFile(encodeSaveFile({ city: data, sim, savedAt: 1 }));
  const host = new SimHost(() => {});
  host.handle({ type: 'load', seq: 1, city: g.city, sim: g.sim });
  assert.deepEqual(host.city.serialize().commute, data.commute);
  host.tick(0);
  return host;
 };
 const data = city.serialize(), control = hostFrom(data);
 const fresh = control.advance().analysis;
 for (const paths of [[...atLimit, path], [[home.id, 1, -1, [N-1, N]]], [[home.id, 1, -1, [size-1, size]]]] satisfies CommutePricing['paths'][]) {
  const bytes = cache(paths);
  assert.throws(() => unpackCommute(bytes, size), /Invalid saved commute/);
  const restored = hostFrom({ ...data, commute: bytes });
  assert.equal(serializeSimulationCity(restored.city, restored.sim).commute, undefined);
  const next = restored.advance().analysis;
  assert.deepEqual(next.traffic, fresh.traffic);
  assert.deepEqual(restored.sim, control.sim);
 }
});

test('reloading after hiring bus drivers preserves yesterday’s traffic environment', () => {
 const city = new City(64), sim = newState(7), y = 30;
 city.roads.fill(3, y*64, (y+1)*64);
 const west = city.place('stop', 5, y+1)!, east = city.place('stop', 40, y+1)!;
 city.place('home', 10, y+1, 0, 0, { w: 2, d: 2, floors: 4 });
 sim.lines = [{ id: 1, name: '', color: 0, stops: [west.id, east.id], vehicles: 4 }];
 sim.nextLine = 2;
 sim.lanes = Array.from({ length: 36 }, (_, i) => y*64+5+i);
 const first = step(city, sim, true, 'dense').analysis;
 assert.equal(first.transit.plan.lines[0].buses, 2);
 const saved = serializeSimulationCity(city, sim);
 assert.ok(saved.commute);
 const loaded = decodeSaveFile(encodeSaveFile({ city: saved, sim, savedAt: 1 }));
 const live = step(city, sim, true, 'dense').analysis;
 const back = step(City.from(loaded.city), loaded.sim, true, 'dense').analysis;
 assert.equal(live.transit.plan.lines[0].buses, 4);
 assert.ok(live.trafficEnvironment.some(Boolean));
 assert.deepEqual(back.trafficEnvironment, live.trafficEnvironment);
 assert.deepEqual(back.pollution, live.pollution);
 assert.deepEqual(back.noise, live.noise);
 assert.deepEqual(loaded.sim, sim);
});

test('v60 reroutes oversized commute assignments in both uninterrupted and reloaded cities', () => {
 const city = new City(128), sim = newState(7), n = city.size;
 for (let k = 0; k < 24; k++) {
  const y = 2+3*k;
  city.roads.fill(1, y*n+1, y*n+127);
  if (k < 23) {
   const x = k%2 ? 1 : 126;
   city.roads[(y+1)*n+x] = city.roads[(y+2)*n+x] = 1;
  }
  if (k < 18) for (const row of [y-1, y+1]) for (let x = 4; x < 124; x++) {
   city.place('cottage', x, row, 0, 0, { w: 1, d: 1, floors: 1 });
  }
 }
 city.place('factory', 124, 73, 0, 0, { w: 4, d: 4, floors: 10 });
 city.place('factory', 4, 72, 0, 0, { w: 4, d: 4, floors: 10 });
 const first = step(city, sim).analysis;
 assert.ok(first.traffic.commuters > 0);
 const saved = serializeSimulationCity(city, sim);
 assert.equal(saved.commute, undefined);
 const loaded = decodeSaveFile(encodeSaveFile({ city: saved, sim, savedAt: 1 }));
 const resumed = City.from(loaded.city), control = City.from(saved), controlSim = structuredClone(sim);
 for (let day = 0; day < 2; day++) {
  const live = step(city, sim).analysis, back = step(resumed, loaded.sim).analysis;
  assert.notEqual(live.traffic.employment.filled, first.traffic.employment.filled);
  if (day === 0) {
   assert.ok(live.trafficEnvironment.some(Boolean));
   assert.ok(!back.trafficEnvironment.some(Boolean), 'a save without commute data starts with no prior traffic');
  }
  const fresh = step(control, controlSim).analysis;
  assert.deepEqual(back.traffic, fresh.traffic);
  assert.deepEqual(back.econ, fresh.econ);
  assert.deepEqual(loaded.sim, controlSim);
 }
});

test('dense commute saves rebuild shopping and freight flow instead of persisting the traffic base', () => {
 const city = new City(128), sim = newState(7), road = 100*city.size;
 for (let row = 2; row < 86; row += 2) for (let x = 10; x < 110; x++) {
  city.roads[(row+1)*city.size+x] = 1;
  city.place('cottage', x, row, 0, 0, { w: 1, d: 1, floors: 1 });
 }
 city.roads.fill(1, road, road+city.size);
 city.place('home', 8, 101);
 city.place('shop', 18, 101);
 const first = step(city, sim).analysis;
 assert.ok(first.shopping.trips.some(t => !t.walk && t.n > 0));
 assert.ok(first.freight.flow.some(Boolean));
 const data = serializeSimulationCity(city, sim);
 assert.ok(data.commute?.length);
 const commute = unpackCommute(data.commute, city.size);
 assert.ok(!commute.base.some(Boolean));
 assert.deepEqual(commute.traffic.flow, commute.pricing!.flow);
 const saved = decodeSaveFile(encodeSaveFile({ city: data, sim, savedAt: 1 }));
 const resumed = City.from(saved.city);
 for (let day = 0; day < 2; day++) {
  const live = step(city, sim).analysis;
  const loaded = step(resumed, saved.sim).analysis;
  assert.equal(live.traffic.employment.filled, first.traffic.employment.filled);
  assert.deepEqual(loaded.traffic, live.traffic);
  assert.deepEqual(loaded.shopping, live.shopping);
  assert.deepEqual(saved.sim, sim);
 }
});

for (const changedFreight of [false, true]) {
 test(`the save resumes dense commute reuse with ${changedFreight ? 'changed' : 'unchanged'} freight`, () => {
  const city = new City(128), sim = newState(7), y = 100;
  for (let row = 2; row < 86; row += 2) for (let x = 10; x < 110; x++) {
   city.roads[(row+1)*city.size+x] = 1;
   city.place('cottage', x, row, 0, 0, { w: 1, d: 1, floors: 1 });
  }
  for (let x = changedFreight ? 0 : 10; x <= 70; x++) city.roads[y*city.size+x] = 1;
  const home = city.place('home', 10, y-2)!, factory = city.place('factory', 65, y+1, 0, 0,
   changedFreight ? { w: 3, d: 3, floors: 4 } : undefined)!;
  if (changedFreight) factory.occ = .05;
  let dump: DumpReply | undefined;
  const host = new SimHost(() => {}, undefined, m => { if (m.type === 'dump') dump = m; });
  host.handle({ type: 'load', seq: 1, city: city.serialize(), sim });
  const first = host.advance().analysis;
  host.city.buildings.get(factory.id)!.occ = changedFreight ? 1 : .5;
  host.handle({ type: 'dump', id: 1 });
  assert.ok(dump?.city.commute?.length);
  const g = { city: dump.city, sim: dump.sim, savedAt: 1 }, saved = decodeSaveFile(encodeSaveFile(g));
  const older = readSave({ ...toStored(g), version: 59 });
  assert.equal(older.city.commute, undefined);
  const resumed = new SimHost(() => {});
  resumed.handle({ type: 'load', seq: 1, city: saved.city, sim: saved.sim });
  resumed.tick(0);
  const fingerprint = (h: SimHost) => createHash('sha256').update(JSON.stringify([
   h.sim.pop, h.sim.jobs, h.sim.money, h.sim.rng, h.sim.commute, h.sim.happiness, h.sim.econ, h.sim.ledger,
  ])).digest('hex');
  let afterReprice: SimHost | undefined;
  for (let i = 0; i < 5; i++) {
   const live = host.advance().analysis, loaded = resumed.advance().analysis;
   if (i < 2) assert.equal(live.traffic.employment.filled, first.traffic.employment.filled);
   if (i === 0) {
    const tile = y*city.size+1;
    assert.equal(live.freight.flow[tile] !== first.freight.flow[tile], changedFreight);
    if (changedFreight) {
     assert.notEqual(live.traffic.flow[tile], first.traffic.flow[tile]);
     const reused = serializeSimulationCity(host.city, host.sim);
     assert.equal(unpackCommute(reused.commute!, city.size).day, host.sim.day-2);
     const savedAfterReprice = decodeSaveFile(encodeSaveFile({ city: reused, sim: host.sim, savedAt: 2 }));
     afterReprice = new SimHost(() => {});
     afterReprice.handle({ type: 'load', seq: 1, city: savedAfterReprice.city, sim: savedAfterReprice.sim });
     afterReprice.tick(0);
    }
   } else if (i === 1 && afterReprice) {
    const next = afterReprice.advance().analysis;
    assert.deepEqual(next.pollution, live.pollution);
    assert.deepEqual(next.noise, live.noise);
    assert.deepEqual(next.trafficEnvironment, live.trafficEnvironment);
    assert.deepEqual(afterReprice.sim, host.sim);
   }
   assert.deepEqual(loaded.traffic.employment, live.traffic.employment);
   assert.deepEqual(loaded.traffic.commute, live.traffic.commute);
   assert.deepEqual(loaded.trafficEnvironment, live.trafficEnvironment);
   assert.equal(loaded.econ.homes.get(home.id)!.wages, live.econ.homes.get(home.id)!.wages);
   assert.equal(loaded.econ.homes.get(home.id)!.tax, live.econ.homes.get(home.id)!.tax);
   assert.deepEqual(loaded.econ, live.econ);
   assert.equal(fingerprint(resumed), fingerprint(host));
   assert.deepEqual(resumed.sim, host.sim);
   assert.deepEqual(serializeSimulationCity(resumed.city, resumed.sim), serializeSimulationCity(host.city, host.sim));
  }
 });
}
