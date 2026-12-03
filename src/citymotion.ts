// City-change presentation (#279): demolish sink, player-placed growth hooks, staggered road/zone reveal, and a
// multi-day season mix. Nothing here reads or writes simulation state or consumes sim.rng; order comes from a
// coordinate hash and the player's drag path. prefers-reduced-motion is applied by the caller, which skips starting these.
import { cloneBuilding, lPath, type Building, type City, type Kind, type Point } from './core';
import { clampCell, rect, type Edit } from './edits';
import type { Season } from './seasons';

export const DEMOLISH_MS = 300;
export const ROAD_REVEAL_MS = 300;
export const ZONE_REVEAL_MS = 180;
export const SEASON_DAYS = 3;

export type Departing = { building: Building; t0: number; landed: boolean };
export type RevealTile = { i: number; x: number; y: number; road: number; zone: number };
export type SeasonMix = { from: Season; to: Season; startDay: number };

export type CitySnap = { size: number; buildings: Map<number, Building>; roads: Uint8Array; zones: Uint8Array };

export function captureCity(city: City): CitySnap {
 const buildings = new Map<number, Building>();
 for (const [id, b] of city.buildings) buildings.set(id, cloneBuilding(b));
 return { size: city.size, buildings, roads: city.roads.slice(), zones: city.zones.slice() };
}

/** Stable 0..1 cell key; never uses sim.rng. */
export function cellHash(x: number, y: number) {
 let h = Math.imul(x + 1, 2654435761) ^ Math.imul(y + 1, 2246822519);
 h ^= h >>> 15; h = Math.imul(h, 2246822519) >>> 0; h ^= h >>> 13;
 return (h >>> 0) / 4294967296;
}

export function treeSeason(x: number, y: number, progress: number, from: Season, to: Season): Season {
 if (progress >= 1) return to;
 if (progress <= 0) return from;
 return cellHash(x, y) <= progress ? to : from;
}

/** Snow and ground advance along x+y, from the (0,0) corner toward the far side. */
export function frontOf(x: number, y: number, size: number) {
 return (x + y) / Math.max(1, 2 * (size - 1));
}

export function tileSeason(x: number, y: number, size: number, progress: number, from: Season, to: Season): Season {
 if (progress >= 1) return to;
 if (progress <= 0) return from;
 return frontOf(x, y, size) <= progress ? to : from;
}

export function seasonProgress(startDay: number, day: number, frac: number, snap: boolean, days = SEASON_DAYS) {
 if (snap) return 1;
 return Math.max(0, Math.min(1, (day + Math.max(0, Math.min(1, frac)) - startDay) / days));
}

/** Sink 0..1, fade 1..0, tree fall in radians. `land` is true on the first sample so the caller can puff dust once. */
export function demolishPose(elapsed: number, kind: Kind, reduced: boolean) {
 if (reduced || elapsed >= DEMOLISH_MS) return { sink: 1, alpha: 0, fall: 0, done: true, land: false };
 if (elapsed <= 0) return { sink: 0, alpha: 1, fall: 0, done: false, land: true };
 const t = Math.max(0, Math.min(1, elapsed / DEMOLISH_MS)), e = t * t * (3 - 2 * t);
 const fall = kind === 'tree' ? e * 1.15 : 0;
 return { sink: e, alpha: 1 - e, fall, done: false, land: false };
}

/** How many tiles of a stretch should already be visible. */
export function revealCount(n: number, elapsed: number, duration: number) {
 if (n <= 0) return 0;
 if (elapsed >= duration) return n;
 if (elapsed <= 0) return 0;
 return Math.min(n, Math.floor(elapsed / duration * n) + 1);
}

function changedTiles(before: CitySnap, city: City, e: Edit): RevealTile[] {
 const n = city.size, out: RevealTile[] = [];
 const push = (x: number, y: number) => {
  if (x < 0 || y < 0 || x >= n || y >= n) return;
  const i = y * n + x;
  if (before.roads[i] === city.roads[i] && before.zones[i] === city.zones[i]) return;
  out.push({ i, x, y, road: before.roads[i], zone: before.zones[i] });
 };
 if (e.t === 'road') {
  const [a, b] = [clampCell(city, e.a), clampCell(city, e.b)];
  for (const p of lPath(a, b)) push(p.x, p.y);
  return out;
 }
 if (e.t === 'zone' || e.t === 'clear') {
  const a = clampCell(city, e.a), b = clampCell(city, e.b), r = rect(a, b);
  const dx = Math.sign(b.x - a.x) || 1, dy = Math.sign(b.y - a.y) || 1;
  const x0 = dx > 0 ? r.x0 : r.x1, y0 = dy > 0 ? r.y0 : r.y1;
  if (Math.abs(b.x - a.x) >= Math.abs(b.y - a.y)) {
   for (let x = x0; x >= r.x0 && x <= r.x1; x += dx) for (let y = y0; y >= r.y0 && y <= r.y1; y += dy) push(x, y);
  } else {
   for (let y = y0; y >= r.y0 && y <= r.y1; y += dy) for (let x = x0; x >= r.x0 && x <= r.x1; x += dx) push(x, y);
  }
  return out;
 }
 for (let i = 0; i < n * n; i++) if (before.roads[i] !== city.roads[i] || before.zones[i] !== city.zones[i]) {
  out.push({ i, x: i % n, y: (i / n) | 0, road: before.roads[i], zone: before.zones[i] });
 }
 return out;
}

type Reveal = { tiles: RevealTile[]; t0: number; duration: number; shown: number };

export class CityMotion {
 departing = new Map<number, Departing>();
 private reveals: Reveal[] = [];
 private hidden = new Map<number, RevealTile>();
 mix: SeasonMix | null = null;
 private progress = 1;
 /** When set, seek() holds the mix until pause, photo, reduced motion, or finish. */
 private pinned = false;
 size = 0;
 get mixing() { return !!this.mix && this.progress < 1; }
 get busy() { return this.departing.size + this.reveals.length > 0 || this.mixing; }
 private reindex() {
  this.hidden.clear();
  for (const r of this.reveals) for (let k = r.shown; k < r.tiles.length; k++) this.hidden.set(r.tiles[k].i, r.tiles[k]);
 }

 note(before: CitySnap, city: City, e: Edit, now: number, reduced: boolean, born: Map<number, number>) {
  this.size = city.size;
  if (reduced) { this.departing.clear(); this.reveals = []; this.hidden.clear(); return; }
  for (const [id, b] of city.buildings) {
   this.departing.delete(id);
   if (!before.buildings.has(id) && b.kind !== 'tree') born.set(id, now);
  }
  for (const [id, b] of before.buildings) if (!city.buildings.has(id) && !this.departing.has(id)) {
   this.departing.set(id, { building: b, t0: now, landed: false });
  }
  const tiles = changedTiles(before, city, e);
  if (tiles.length) this.reveals.push({ tiles, t0: now, duration: e.t === 'zone' ? ZONE_REVEAL_MS : ROAD_REVEAL_MS, shown: 0 });
  this.reindex();
 }

 /** Returns tiles whose displayed road/zone just flipped, so ground can dirty just those chunks. */
 frame(now: number, reduced: boolean): { gone: number[]; flipped: RevealTile[]; landed: Building[] } {
  const gone: number[] = [], landed: Building[] = [], flipped: RevealTile[] = [];
  if (reduced) {
   for (const id of this.departing.keys()) gone.push(id);
   this.departing.clear(); this.reveals = []; this.hidden.clear(); this.progress = this.mix ? 1 : this.progress;
   if (this.progress >= 1) { this.mix = null; this.pinned = false; }
   return { gone, flipped, landed };
  }
  for (const [id, d] of this.departing) {
   const pose = demolishPose(now - d.t0, d.building.kind, false);
   if (pose.land || !d.landed) { d.landed = true; landed.push(d.building); }
   if (pose.done) { this.departing.delete(id); gone.push(id); }
  }
  this.reveals = this.reveals.filter(r => {
   const n = revealCount(r.tiles.length, now - r.t0, r.duration);
   if (n > r.shown) { flipped.push(...r.tiles.slice(r.shown, n)); r.shown = n; }
   return r.shown < r.tiles.length;
  });
  if (flipped.length) this.reindex();
  return { gone, flipped, landed };
 }

 beginSeason(from: Season, to: Season, startDay: number, snap: boolean) {
  if (from === to) { this.mix = null; this.progress = 1; return; }
  if (snap) { this.mix = null; this.progress = 1; this.pinned = false; return; }
  this.mix = { from, to, startDay }; this.progress = 0; this.pinned = false;
 }

 advanceSeason(day: number, frac: number, snap: boolean) {
  if (!this.mix) return 1;
  if (snap) { this.pinned = false; this.progress = 1; this.mix = null; return 1; }
  if (this.pinned) return this.progress;
  this.progress = seasonProgress(this.mix.startDay, day, frac, false);
  if (this.progress >= 1) this.mix = null;
  return this.progress;
 }

 seek(p: number) {
  if (!this.mix) return 1;
  this.progress = Math.max(0, Math.min(1, p));
  if (this.progress >= 1) { this.mix = null; this.pinned = false; }
  else this.pinned = true;
  return this.progress;
 }
 finish() {
  const to=this.mix?.to;
  this.departing.clear(); this.reveals = []; this.hidden.clear(); this.mix = null; this.progress = 1; this.pinned = false;
  return to;
 }

 buildingSeason(b: { x: number; y: number; kind: Kind }, fallback: Season): Season {
  if (!this.mix) return fallback;
  if (b.kind === 'tree') return treeSeason(b.x, b.y, this.progress, this.mix.from, this.mix.to);
  return tileSeason(b.x, b.y, this.size, this.progress, this.mix.from, this.mix.to);
 }

 tileSeasonAt(x: number, y: number, fallback: Season): Season {
  if (!this.mix) return fallback;
  return tileSeason(x, y, this.size, this.progress, this.mix.from, this.mix.to);
 }

 roadAt(city: City, i: number) { return this.hidden.get(i)?.road ?? city.roads[i]; }
 zoneAt(city: City, i: number) { return this.hidden.get(i)?.zone ?? city.zones[i]; }

 snapshot() {
  return {
   departing: this.departing.size,
   revealing: this.reveals.reduce((n, r) => n + r.tiles.length - r.shown, 0),
   season: this.mix ? { from: this.mix.from, to: this.mix.to, progress: this.progress } : null,
  };
 }
}
