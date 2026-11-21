// Wish balance (#82): a scripted player builds a town from an empty valley lot and answers every wish it is offered,
// fixing each one a while after taking it on. Pure and deterministic; `npm run balance:wishes` prints the table, and
// tests/wishes.test.ts checks that a doable wish is always on the list.
import { createNew, expandPrice, expandLeft } from '../src/terrain';
import { newState, step, serviceBudget, serviceCoverage, SERVICES, TREE_COST, type SimState } from '../src/sim';
import { facilityInfo, serviceSpot } from '../src/edits';
import { applyEdit, type Edit } from '../src/edits';
import { isUnlocked, MILESTONES } from '../src/progress';
import { TRANSIT } from '../src/transit';
import { WATER, type City, type Zone } from '../src/core';
import { PARK_OK, type Wish } from '../src/wishes';
import { cultureAt, NURSERY, libraryCoverage } from '../src/neighborhood';

type WishMonth = { month: number; pop: number; milestone: string; offered: number; accepted: number; declined: number; done: number; withdrawn: number; open: number; minDoable: number; kinds: string };
const REACT = 2, FIX = 15; // days before the player answers a new wish, and before it fixes one it took on

// Whether the player could act on the wish today (unlocked, affordable, the place reachable).
function doable(city: City, s: SimState, w: Wish) {
 switch (w.kind) {
  case 'park': case 'school': case 'nursery': case 'library': return s.money >= facilityInfo(w.kind).cost && facilitySpot(city, s, w, w.kind) !== null;
  case 'bus': return isUnlocked(s.milestone, 'bus') && s.money >= 2*TRANSIT.stopCost;
  case 'expand': return expandLeft(city, s.milestone) > 0 && s.money >= expandPrice(city);
  case 'smoke': return s.money >= 3*TREE_COST;
  default: return true;
 }
}

// The nearest free roadside spot whose hover preview reaches the home (the player reads the coverage preview). Looked up
// again at most every 10 days per wish, since the town changes slowly.
const spots = new Map<number, { day: number; p: { x: number; y: number } | null }>();
function facilitySpot(city: City, s: SimState, w: Wish, kind: 'park' | 'school' | 'nursery' | 'library') {
 const hit = spots.get(w.id);
 if (hit && s.day-hit.day < 10 && (!hit.p || serviceSpot(city, s, kind, hit.p).free)) return hit.p;
 const n = city.size, wx = w.at%n, wy = (w.at/n)|0;
 let p: { x: number; y: number } | null = null;
 for (let d = 1; d <= 14 && !p; d++) for (let y = wy-d; y <= wy+d && !p; y++) for (let x = wx-d; x <= wx+d && !p; x++)
  if (Math.max(Math.abs(x-wx), Math.abs(y-wy)) === d) {
   const sp = serviceSpot(city, { ...s, money: 1e9 }, kind, { x, y }), b = { x, y, w: 2, d: 2 };
   if (sp.ok && (kind === 'library' ? (libraryCoverage(city, serviceBudget(s, 'school'), b).get(w.at) ?? 0) >= .3 : kind === 'nursery' ? cultureAt(b, { x: wx, y: wy }, NURSERY.reach) >= .3 : serviceCoverage(city, kind, SERVICES[kind].radius, [b], false)[w.at] >= (kind === 'school' ? .6 : PARK_OK))) p = { x, y };
  }
 spots.set(w.id, { day: s.day, p });
 return p;
}
function town(ok: (e: Edit) => boolean) {
 const zone = (x0: number, y0: number, x1: number, y1: number, z: Zone) => ok({ t: 'zone', a: { x: x0, y: y0 }, b: { x: x1, y: y1 }, z });
 const road = (x0: number, y0: number, x1: number, y1: number) => ok({ t: 'road', a: { x: x0, y: y0 }, b: { x: x1, y: y1 } });
 ok({ t: 'service', kind: 'utility', p: { x: 100, y: 125 } });
 for (const x of [110, 120, 130, 140]) { road(x, 112, x, 126); road(x, 129, x, 143); }
 road(110, 112, 140, 112); road(110, 143, 140, 143);
 zone(111, 113, 139, 126, 1); zone(111, 129, 124, 142, 2); zone(126, 129, 139, 142, 3);
}
function grow(month: number, ok: (e: Edit) => boolean) {
 const road = (x0: number, y0: number, x1: number, y1: number) => ok({ t: 'road', a: { x: x0, y: y0 }, b: { x: x1, y: y1 } });
 const zone = (x0: number, y0: number, x1: number, y1: number, z: Zone) => ok({ t: 'zone', a: { x: x0, y: y0 }, b: { x: x1, y: y1 }, z });
 if (month === 3) { road(110, 100, 110, 111); road(120, 100, 120, 111); road(130, 100, 130, 111); road(110, 100, 130, 100); zone(111, 101, 129, 111, 1); }
 if (month === 5) { road(150, 112, 150, 126); road(140, 112, 150, 112); zone(141, 113, 149, 126, 1); }
 if (month === 7) { road(140, 100, 140, 111); road(130, 100, 150, 100); road(150, 100, 150, 111); zone(131, 101, 149, 111, 1); }
 if (month === 9) { road(150, 129, 150, 143); road(140, 143, 150, 143); zone(141, 129, 149, 142, 2); }
}

// The player's fix for each kind of wish: the plain move the hint suggests, at the wish's place.
function fix(city: City, s: SimState, w: Wish, ok: (e: Edit) => boolean) {
 const n = city.size, wx = w.at%n, wy = (w.at/n)|0;
 const ring = (r: number, f: (x: number, y: number) => boolean) => { for (let d = 1; d <= r; d++) for (let y = wy-d; y <= wy+d; y++) for (let x = wx-d; x <= wx+d; x++) if (Math.max(Math.abs(x-wx), Math.abs(y-wy)) === d && f(x, y)) return true; return false; };
 switch (w.kind) {
  case 'farm': return ok({ t: 'zone', a: { x: 152, y: 129 }, b: { x: 158, y: 142 }, z: 8 }) || ok({ t: 'zone', a: { x: wx-6, y: wy+2 }, b: { x: wx, y: wy+6 }, z: 8 });
  case 'park': case 'school': case 'nursery': case 'library': { const p = facilitySpot(city, s, w, w.kind); return !!p && ok({ t: 'service', kind: w.kind, p }); }
  // #103 step 5: a strip of forestry by the workshops, on the same roads.
  case 'wood': return ok({ t: 'zone', a: { x: 152, y: 129 }, b: { x: 158, y: 142 }, z: 9 }) || ok({ t: 'zone', a: { x: 141, y: 129 }, b: { x: 149, y: 142 }, z: 9 }) || ok({ t: 'zone', a: { x: wx-6, y: wy+2 }, b: { x: wx, y: wy+6 }, z: 9 });
  case 'smoke': { let k = 0; ring(3, (x, y) => (ok({ t: 'tree', p: { x, y } }) && ++k >= 3)); return k > 0; }
  case 'expand': return ok({ t: 'expand', block: w.n });
  case 'jam': { // upgrade the congested run to 大道
   const h = city.roads[w.at-1] || city.roads[w.at+1];
   let a = w.at, b = w.at; const d = h ? 1 : n;
   while (city.roads[a-d] && Math.abs(a-w.at) < 12*d) a -= d;
   while (city.roads[b+d] && Math.abs(b-w.at) < 12*d) b += d;
   return ok({ t: 'road', a: { x: a%n, y: (a/n)|0 }, b: { x: b%n, y: (b/n)|0 }, level: 3 });
  }
  case 'bus': { // two stops along the avenue, one line
   const ids: number[] = [];
   for (const x of [112, 122, 132, 145]) { if (ids.length >= 2) break; if (ok({ t: 'stop', p: { x, y: 126 } })) { const b = city.at(x, 126); if (b) ids.push(b.id); } }
   return ids.length === 2 && ok({ t: 'line', line: { id: 0, name: '', color: 0, stops: ids } });
  }
  case 'shop': return [ok({ t: 'zone', a: { x: wx-6, y: wy+2 }, b: { x: wx+6, y: wy+5 }, z: 1 }), ok({ t: 'zone', a: { x: wx-6, y: wy-5 }, b: { x: wx+6, y: wy-2 }, z: 1 })].some(Boolean);
  case 'bridge': { // a road straight across the water, from the land on one side to the other
   let x0 = wx, x1 = wx;
   while (x0 > 0 && city.terrain[wy*n+x0-1] === WATER) x0--;
   while (x1 < n-1 && city.terrain[wy*n+x1+1] === WATER) x1++;
   return ok({ t: 'road', a: { x: x0-3, y: wy }, b: { x: x1+3, y: wy } });
  }
 }
}

export function playWishes(months = 12) {
 spots.clear();
 const city = createNew(256, { preset: 'valley', seed: 3 }), s = newState(7), rows: WishMonth[] = [];
 const ok = (e: Edit) => applyEdit(city, s, e).ok;
 town(ok);
 const seen = new Map<number, Wish>(), took = new Map<number, number>(), declined = new Set<number>(), done = new Set<number>(), fixed = new Set<number>();
 let zeroDays = 0, declinedJam = false;
 for (let m = 1; m <= months; m++) {
  grow(m, ok);
  const row: WishMonth = { month: m, pop: 0, milestone: '', offered: 0, accepted: 0, declined: 0, done: 0, withdrawn: 0, open: 0, minDoable: 99, kinds: '' };
  const kinds: string[] = [];
  for (let d = 0; d < 30; d++) {
   const before = new Set(s.wishes.map(w => w.id));
   const r = step(city, s);
   for (const w of r.wishes) { done.add(w.id); row.done++; }
   for (const id of before) if (!s.wishes.some(w => w.id === id) && !done.has(id) && !declined.has(id)) row.withdrawn++;
   for (const w of s.wishes) if (!seen.has(w.id)) { seen.set(w.id, w); row.offered++; kinds.push(w.kind); }
   for (const w of [...s.wishes]) {
    if (!w.accepted && s.day-w.day >= REACT) {
     // The player turns down the first traffic wish, to show a decline in the table; everything else is taken on.
     if (w.kind === 'jam' && !declinedJam) { declinedJam = true; declined.add(w.id); row.declined++; ok({ t: 'declineWish', id: w.id }); continue; }
     if (ok({ t: 'acceptWish', id: w.id })) { took.set(w.id, s.day); row.accepted++; }
    } else if (w.accepted && !fixed.has(w.id) && s.day-(took.get(w.id) ?? s.day) >= FIX && (s.day-took.get(w.id)!-FIX) % 10 === 0 && doable(city, s, w) && fix(city, s, w, ok)) fixed.add(w.id);
   }
   const k = s.wishes.filter(w => doable(city, s, w)).length;
   row.minDoable = Math.min(row.minDoable, k);
   if (!k) zeroDays++;
  }
  Object.assign(row, { pop: s.pop, milestone: MILESTONES[s.milestone].name, open: s.wishes.length, kinds: kinds.join(' ') || '—' });
  rows.push(row);
 }
 return { rows, zeroDays, city, sim: s };
}
