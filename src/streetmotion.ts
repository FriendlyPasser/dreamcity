import { neighbours, type Trip } from './traffic';
import { roadConnected, type City } from './core';
import { motorRoad } from './roads';

export const COMMUTE_CURVE = { morning: 1, evening: 1, day: .55, night: .08 } as const;
export function commutePeriod(time: number) {
 const hour = ((time*24%24)+24)%24;
 return hour >= 7 && hour < 9 ? 'morning' : hour >= 17 && hour < 19 ? 'evening' : hour >= 6 && hour < 22 ? 'day' : 'night';
}

export function roadDepartureAttempts(period: ReturnType<typeof commutePeriod>, kind: 'commute' | 'visitor', walker: boolean, deficit: number, remaining: number) {
 const rush = period === 'morning' || period === 'evening';
 return Math.max(0, Math.min(deficit, walker ? 1 : remaining, walker ? 1 : rush && kind === 'commute' ? 6 : 3));
}

export function tripEndAlpha(position: number, end: number, roundTrip: boolean, returning: boolean) {
 return Math.min(1, roundTrip && returning ? Infinity : position*2, roundTrip && !returning ? Infinity : (end-position)*2);
}

export function streetRandom(seed: number) {
 return () => { seed = Math.imul(1664525, seed)+1013904223|0; return (seed>>>0)/4294967296; };
}

export function tripPool<T extends Trip>(trips: readonly T[]) {
 const valid = trips.filter(t => t.n > 0);
 let total = 0;
 const weights = valid.map(t => total += t.n);
 return { total, pick(r: number) {
  let lo = 0, hi = weights.length-1;
  while (lo < hi) { const m = (lo+hi)>>1; if (weights[m] <= r*total) lo = m+1; else hi = m; }
  return valid[lo];
 } };
}

export type TripPool = ReturnType<typeof tripPool>;
export function streetTarget(pool: TripPool, time: number, limit: number, kind: 'commute' | 'visitor', peoplePerMover = 7) {
 const period = commutePeriod(time), weight = kind === 'commute' ? COMMUTE_CURVE[period] : period === 'night' ? .12 : 1;
 return Math.min(limit, kind === 'visitor' && pool.total > 0 ? Math.max(1, Math.round(pool.total/peoplePerMover*weight)) : Math.round(pool.total/peoplePerMover*weight));
}
export function sampleStreetTrips(pool: TripPool, time: number, limit: number, kind: 'commute' | 'visitor', seed = 1, peoplePerMover = 7) {
 const count = streetTarget(pool, time, limit, kind, peoplePerMover);
 const random = streetRandom(seed);
 return Array.from({ length: count }, () => pickStreetTrip(pool, commutePeriod(time), kind, random));
}

export function pickStreetTrip(pool: TripPool, period: ReturnType<typeof commutePeriod>, kind: 'commute' | 'visitor', random: () => number) {
 const trip = pool.pick(random()), mixed = random() < .5;
 const back = kind === 'commute' && (period === 'evening' || (period !== 'morning' && mixed));
 return { from: back ? trip.to : trip.from, to: back ? trip.from : trip.to, back, kind };
}

export function stopDemand(segments: Uint32Array, at: number) {
 const before = segments[at-1] ?? 0, after = segments[at] ?? 0;
 return Math.abs(after-before);
}

type RoadMover = { path: number[]; pos: number };
function lane(path: number[], pos: number, n: number) {
 const k = Math.floor(pos), tile = path[k], d = (path[k+1] ?? tile+(tile-path[k-1]))-tile;
 const dir = d === 1 ? 0 : d === -1 ? 1 : d === n ? 2 : 3;
 return tile*8+dir*2+(pos-k < .5 ? 0 : 1);
}

export class StreetQueue {
 private slots = new Map<number, RoadMover>();
 private crossings = new Map<number, number>();
 private junctions = new Map<number, boolean>();
 constructor(private city: City) {}
 private crossing(slot: number) {
  const tile = Math.floor(slot/8);
  let value = this.junctions.get(tile);
  if (value === undefined) {
   value = neighbours(tile, this.city.size).filter(j => j >= 0 && motorRoad(this.city.roads[j]) && roadConnected(this.city, tile, j)).length > 2;
   this.junctions.set(tile, value);
  }
  return value ? tile : -1;
 }
 private hold(slot: number, m: RoadMover) {
  this.slots.set(slot, m);
  const tile = this.crossing(slot);
  if (tile >= 0) this.crossings.set(tile, (this.crossings.get(tile) ?? 0)|(1<<(slot%8)));
 }
 private release(slot: number, m: RoadMover) {
  if (this.slots.get(slot) !== m) return;
  this.slots.delete(slot);
  const tile = this.crossing(slot);
  if (tile >= 0) this.crossings.set(tile, (this.crossings.get(tile) ?? 0)&~(1<<(slot%8)));
 }
 private free(slot: number, m: RoadMover, from = -1) {
  const other = this.slots.get(slot);
  if (other && other !== m) return false;
  const tile = this.crossing(slot), active = this.crossings.get(tile) ?? 0;
  if (!(active & ~(3 << (slot%8 & ~1)))) return true;
  const own = this.slots.get(from) === m && this.crossing(from) === tile ? 1<<(from%8) : 0;
  return !(active & ~own & ~(3 << (slot%8 & ~1)));
 }
 seed(m: RoadMover) { this.hold(lane(m.path,m.pos,this.city.size),m); }
 enter(m: RoadMover) {
  const slot = lane(m.path,m.pos,this.city.size);
  if (!this.free(slot,m)) return false;
  this.hold(slot,m); return true;
 }
 leave(m: RoadMover) { this.release(lane(m.path,m.pos,this.city.size),m); }
 advance(m: RoadMover, target: number) {
  const n = this.city.size, end = Math.min(target,m.path.length-1);
  let p = (Math.floor(m.pos*2)+1)/2;
  if (p > end) { m.pos = end; return true; }
  let from = lane(m.path,m.pos,n);
  for (; p <= end; p += .5) {
   const to = lane(m.path,p,n);
   if (!this.free(to,m,from)) {
    m.pos = Math.max(m.pos,p-.001);
    return false;
   }
   this.release(from,m); this.hold(to,m); from = to; m.pos = p;
  }
  m.pos = end; return true;
 }
 reverse(m: RoadMover) {
  const path = [...m.path].reverse(), n = this.city.size, from = lane(m.path,m.pos,n), to = lane(path,0,n);
  if (!this.free(to,m,from)) return false;
  this.release(from,m); m.path = path; m.pos = 0; this.hold(to,m);
  return true;
 }
}
