import type { CommutePricing, HomeJobs, JobGap, Traffic, Trip } from './traffic';
import type { TransitTrip } from './transit';
import { FARE, type Funding } from './funding';
import { JOB_BUCKETS } from './publicwork';

export type CommuteSite = [id: number, zone: number, x: number, y: number, w: number, d: number, floors: number];
export type SavedCommute = {
 day: number; transitKey: string; fare: Funding['fare']; canImport: boolean;
 sites: CommuteSite[]; visitors: Trip[]; base: Float32Array; traffic: Traffic; pricing?: CommutePricing;
 roadTraffic?: { base: Float32Array; flow: Float32Array };
};

const MAX_INT = 0x7fffffff;
const MAX_PATH_RUN = 32;
const pathTileBudget = (size: number) => Math.min(32*size*size, 2**22);
const pathCountLimit = (size: number) => Math.min(4*size*size, 2**17);
const fares = Object.keys(FARE) as Funding['fare'][];
const gaps: (JobGap | null)[] = [null, 'noRoad', 'noRoute', 'noJob'];
const fail = (): never => { throw new RangeError('Invalid saved commute'); };

export function fitsCommutePaths(size: number, paths: number, tiles: number) {
 return paths <= pathCountLimit(size) && tiles <= pathTileBudget(size);
}

class Writer {
 private bytes = new Uint8Array(1024);
 private view = new DataView(this.bytes.buffer);
 private at = 0;
 private grow(n: number) {
  if (this.at+n <= this.bytes.length) return;
  const bytes = new Uint8Array(Math.max(this.bytes.length*2, this.at+n));
  bytes.set(this.bytes); this.bytes = bytes; this.view = new DataView(bytes.buffer);
 }
 int(v: number) {
  this.grow(5);
  while (v >= 128) { this.bytes[this.at++] = (v & 127)|128; v = Math.floor(v/128); }
  this.bytes[this.at++] = v;
 }
 float(v: number) { this.grow(4); this.view.setFloat32(this.at, v, true); this.at += 4; }
 double(v: number) { this.grow(8); this.view.setFloat64(this.at, v, true); this.at += 8; }
 text(v: string) {
  const bytes = new TextEncoder().encode(v);
  this.int(bytes.length); this.grow(bytes.length); this.bytes.set(bytes, this.at); this.at += bytes.length;
 }
 vector(v: Float32Array) {
  let count = 0;
  for (const x of v) if (x) count++;
  const dense = count*6 >= v.length*4;
  this.int(dense ? 0 : count+1);
  if (dense) for (const x of v) this.float(x);
  else {
   let prev = -1;
   for (let i = 0; i < v.length; i++) if (v[i]) { this.int(i-prev); this.float(v[i]); prev = i; }
  }
 }
 result() { return this.bytes.slice(0, this.at); }
}

class Reader {
 private view: DataView;
 private at = 0;
 constructor(private bytes: Uint8Array) { this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength); }
 int(max = MAX_INT) {
  let value = 0;
  for (let k = 0; k < 5; k++) {
   const b = this.view.getUint8(this.at++);
   value += (b & 127)*2**(7*k);
   if (b < 128) return value <= max ? value : fail();
  }
  return fail();
 }
 float() {
  const v = this.view.getFloat32(this.at, true); this.at += 4;
  return Number.isFinite(v) && v >= 0 ? v : fail();
 }
 double() {
  const v = this.view.getFloat64(this.at, true); this.at += 8;
  return Number.isFinite(v) && v >= 0 ? v : fail();
 }
 text() {
  const n = this.int(this.bytes.length-this.at);
  if (this.at+n > this.bytes.length) return fail();
  const v = new TextDecoder('utf-8', { fatal: true }).decode(this.bytes.subarray(this.at, this.at+n));
  this.at += n; return v;
 }
 list<T>(max: number, read: () => T): T[] {
  const length = this.int(Math.min(max, this.bytes.length-this.at)), out: T[] = [];
  for (let i = 0; i < length; i++) out.push(read());
  return out;
 }
 vector(size: number) {
  const count = this.int(size+1), out = new Float32Array(size);
  if (!count) for (let i = 0; i < size; i++) out[i] = this.float();
  else {
   let i = -1;
   for (let k = 1; k < count; k++) {
    const d = this.int(size-1-i);
    if (!d) return fail();
    i += d; out[i] = this.float();
   }
  }
  return out;
 }
 more() { return this.at < this.bytes.length; }
 done() { if (this.at !== this.bytes.length) fail(); }
}

export function packCommute(saved: SavedCommute, size: number): Uint8Array {
 const w = new Writer(), { traffic: t, pricing, sites, visitors } = saved, e = t.employment;
 const ints = (...v: number[]) => { for (const n of v) w.int(n); };
 const trips = (list: Trip[]) => { w.int(list.length); for (const v of list) ints(v.from, v.to, v.n); };
 ints(saved.day, fares.indexOf(saved.fare), Number(saved.canImport));
 w.text(saved.transitKey);
 w.int(sites.length);
 for (const s of sites) ints(...s);
 w.int(visitors.length);
 for (const v of visitors) { ints(v.from, v.to); w.double(v.n); }
 for (const v of [saved.base, t.flow, t.cost]) w.vector(v);
 ints(t.commuters, t.stranded, e.workers, e.jobs, e.employed, e.internal, e.noJob, e.noRoute, e.noRoad);
 w.double(t.avgCommute);
 w.int(e.homes.size);
 for (const [id, h] of e.homes) {
  const mask = h.by.reduce((bits, n, i) => n ? bits | (1<<i) : bits, 0);
  ints(id, h.workers, h.internal, h.commuting, gaps.indexOf(h.gap), h.jobless, h.bus, mask);
  for (let i = 0; i < h.by.length; i++) if (mask & (1<<i)) w.int(h.by[i]);
  if (h.commuting || h.internal) w.double(h.minutes);
  w.double(h.transitFare ?? 0);
 }
 w.int(e.filled.size);
 for (const [id, n] of e.filled) ints(id, n);
 trips(t.walks);
 trips(t.trips);
 for (const trip of t.trips) { w.int(Number(trip.minutes !== undefined)); if (trip.minutes !== undefined) w.double(trip.minutes); }
 const tr = t.transit;
 ints(tr.riders, tr.busRiders, tr.residentRiders, tr.transfers, tr.lines.length, ...tr.lines, tr.segments.length);
 for (const seg of tr.segments) { w.int(seg.length); for (const n of seg) w.int(n); }
 w.int(Number(!!pricing));
 if (pricing) {
  w.vector(pricing.flow);
  w.int(Number(!!pricing.rideCost));
  if (pricing.rideCost) w.vector(pricing.rideCost);
  w.int(pricing.paths.length);
  for (const [id, n, trip, tiles] of pricing.paths) {
   ints(id, n, trip+1, tiles.length);
   w.int(tiles[0]);
   const steps = [-size, -1, 1, size];
   for (let i = 1; i < tiles.length;) {
    const direction = steps.indexOf(tiles[i]-tiles[i-1]);
    if (direction < 0) { ints(0, tiles[i++]); continue; }
    let run = 1;
    while (run < MAX_PATH_RUN && i+run < tiles.length && tiles[i+run]-tiles[i+run-1] === steps[direction]) run++;
    w.int(1+4*(run-1)+direction);
    i += run;
   }
  }
  w.int(pricing.rides.length);
  for (const [id, n, trip] of pricing.rides) { ints(id, n, trip.line, trip.next+1, ...trip.legs!.map(i => i+1)); w.double(trip.minutes); }
 }
 if (saved.roadTraffic) {
  w.int(1);
  w.vector(saved.roadTraffic.base);
  w.vector(saved.roadTraffic.flow);
 }
 return w.result();
}

export function unpackCommute(bytes: Uint8Array, size: number): SavedCommute {
 const r = new Reader(bytes), N = size*size, tile = () => r.int(N-1);
 const trips = () => r.list(32*N, () => ({ from: tile(), to: tile(), n: r.int() }));
 const day = r.int(1e9), fare = fares[r.int(fares.length-1)], canImport = !!r.int(1), transitKey = r.text();
 const sites = r.list<CommuteSite>(N, () => [r.int(), r.int(JOB_BUCKETS-1), r.int(size-1), r.int(size-1), r.int(4), r.int(4), r.int(40)]);
 const visitors = r.list(32*N, () => ({ from: tile(), to: tile(), n: r.double() }));
 const base = r.vector(N), flow = r.vector(N), cost = r.vector(N);
 const commuters = r.int(), stranded = r.int(), workers = r.int(), jobs = r.int(), employed = r.int(), internal = r.int();
 const noJob = r.int(), noRoute = r.int(), noRoad = r.int(), avgCommute = r.double(), commute = new Map<number, number>();
 const homes = new Map(r.list<[number, HomeJobs]>(N, () => {
  const id = r.int(), workers = r.int(), internal = r.int(), commuting = r.int(), gap = gaps[r.int(gaps.length-1)];
  const jobless = r.int(), bus = r.int(), mask = r.int((1<<JOB_BUCKETS)-1);
  const by = Array.from({ length: JOB_BUCKETS }, (_, i) => mask & (1<<i) ? r.int() : 0);
  const minutes = internal || commuting ? r.double() : Infinity, transitFare = r.double();
  commute.set(id, minutes);
  return [id, { workers, internal, commuting, minutes, gap, jobless, bus, by, transitFare }];
 }));
 const filled = new Map(r.list<[number, number]>(N+12, () => [r.int(0xffffffff), r.int()]));
 const walks = trips(), carTrips: Traffic['trips'] = trips();
 for (const trip of carTrips) if (r.int(1)) trip.minutes = r.double();
 const riders = r.int(), busRiders = r.int(), residentRiders = r.int(), transfers = r.int();
 const lines = r.list(N, () => r.int()), segments = r.list(lines.length, () => Uint32Array.from(r.list(8*N, () => r.int())));
 if (segments.length !== lines.length) fail();
 const traffic: Traffic = { flow, cost, commute, trips: carTrips, walks, avgCommute, commuters, stranded,
  employment: { workers, jobs, employed, internal, noJob, noRoute, noRoad, homes, filled },
  transit: { riders, busRiders, residentRiders, transfers, lines, segments },
 };
 let pricing: CommutePricing | undefined;
 if (r.int(1)) {
  const flow = r.vector(N), rideCost = r.int(1) ? r.vector(N) : undefined;
  const home = () => { const id = r.int(); return homes.has(id) ? id : fail(); };
  let remainingTiles = pathTileBudget(size);
  const steps = [-size, -1, 1, size];
  const paths = r.list<CommutePricing['paths'][number]>(pathCountLimit(size), () => {
   const id = home(), n = r.int(), trip = r.int(carTrips.length)-1;
   const length = r.int(Math.min(N, remainingTiles));
   if (!length) return fail();
   remainingTiles -= length;
   const tiles = [tile()];
   while (tiles.length < length) {
    const code = r.int(4*Math.min(MAX_PATH_RUN, length-tiles.length))-1;
    if (code < 0) { tiles.push(tile()); continue; }
    const step = steps[code%4], count = 1+Math.floor(code/4);
    const start = tiles[tiles.length-1], end = start+step*count;
    if (end < 0 || end >= N || (Math.abs(step) === 1 && Math.floor(start/size) !== Math.floor(end/size))) return fail();
    for (let next = start+step; next !== end+step; next += step) tiles.push(next);
   }
   return [id, n, trip, tiles];
  });
  const rides = r.list<CommutePricing['rides'][number]>(32*N, () => {
   const id = home(), n = r.int(), line = r.int(lines.length-1), next = r.int(lines.length)-1;
   const legs: TransitTrip['legs'] = [r.int(N)-1, r.int(N)-1, r.int(N)-1, r.int(N)-1];
   return [id, n, { line, next, legs, minutes: r.double() }];
  });
  pricing = { flow, rideCost, paths, rides };
 }
 let roadTraffic: SavedCommute['roadTraffic'];
 if (r.more()) {
  if (!pricing || r.int(1) !== 1) return fail();
  roadTraffic = { base: r.vector(N), flow: r.vector(N) };
 }
 r.done();
 return { day, transitKey, fare, canImport, sites, visitors, base, traffic, pricing, roadTraffic };
}
