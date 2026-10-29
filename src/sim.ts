// Pure, deterministic city simulation. No rendering or DOM; all randomness comes from state.rng so saves replay identically.
import { City, ZONE_OF, type Building, type Kind, type Zone } from './core';
export type Demand = { r: number; c: number; i: number };
export type SimState = { day: number; money: number; rng: number; demand: Demand; pop: number; jobs: number; lastIncome: number; lastUpkeep: number };
export const ROAD_COST = 20, TREE_COST = 30, START_MONEY = 20000, ROAD_REACH = 3;
export const MAX_FLOORS: Record<Zone, number> = { 0: 0, 1: 5, 2: 3, 3: 2 };
export const newState = (seed = 1): SimState => ({ day: 0, money: START_MONEY, rng: seed|0, demand: { r: .5, c: .2, i: .3 }, pop: 0, jobs: 0, lastIncome: 0, lastUpkeep: 0 });
export function rand(s: SimState) { s.rng = Math.imul(1664525, s.rng)+1013904223|0; return (s.rng>>>0)/4294967296; }
const clamp = (v: number) => Math.max(-1, Math.min(1, v));
export function capacity(b: Pick<Building,'w'|'d'|'floors'|'kind'>) {
 const area = b.w*b.d, z = ZONE_OF[b.kind];
 return z===1 ? area*b.floors*4 : z===2 ? area*b.floors*3 : z===3 ? area*(b.floors+1)*5 : 0;
}
export function census(city: City) {
 let pop = 0, cJobs = 0, iJobs = 0, trees = 0;
 for (const b of city.buildings.values()) { const z = ZONE_OF[b.kind], n = capacity(b); if (z===1) pop += n; else if (z===2) cJobs += n; else if (z===3) iJobs += n; else trees++; }
 let roads = 0; for (const r of city.roads) roads += r;
 return { pop, cJobs, iJobs, trees, roads };
}
// Residents want jobs; shops want shoppers; workshops want workers.
export function computeDemand(c: { pop: number; cJobs: number; iJobs: number }): Demand {
 const workers = c.pop*.55, jobs = c.cJobs+c.iJobs;
 return {
  r: clamp(.35+(jobs-workers)/Math.max(40, workers)*.8),
  c: clamp(.15+(c.pop*.18-c.cJobs)/Math.max(30, c.pop*.18)*.9),
  i: clamp(.25+(workers*.5-c.iJobs)/Math.max(30, workers*.5)*.9),
 };
}
export const demandOf = (d: Demand, z: Zone) => z===1 ? d.r : z===2 ? d.c : z===3 ? d.i : 0;
// Grid distance to the nearest road, capped at ROAD_REACH+1.
export function roadDistance(city: City) {
 const n = city.size, dist = new Uint8Array(n*n).fill(ROAD_REACH+1), q: number[] = [];
 for (let i = 0; i < n*n; i++) if (city.roads[i]) { dist[i] = 0; q.push(i); }
 for (let h = 0; h < q.length; h++) {
  const i = q[h], x = i%n, y = (i/n)|0, d = dist[i]+1; if (d > ROAD_REACH) continue;
  for (const j of [x>0?i-1:-1, x<n-1?i+1:-1, y>0?i-n:-1, y<n-1?i+n:-1]) if (j>=0 && dist[j]>d) { dist[j] = d; q.push(j); }
 }
 return dist;
}
// Land value 0..1: trees and shops raise it, workshops lower it, street frontage helps.
export function landValue(city: City, dist = roadDistance(city)) {
 const n = city.size, lv = new Float32Array(n*n).fill(.35);
 const stamp = (b: Building, r: number, v: number) => {
  for (let y = Math.max(0, b.y-r); y < Math.min(n, b.y+b.d+r); y++) for (let x = Math.max(0, b.x-r); x < Math.min(n, b.x+b.w+r); x++) lv[y*n+x] += v;
 };
 for (const b of city.buildings.values()) { const z = ZONE_OF[b.kind]; if (z===0) stamp(b, 3, .07); else if (z===2) stamp(b, 4, .025*b.floors); else if (z===3) stamp(b, 5, -.1); }
 for (let i = 0; i < n*n; i++) { if (dist[i]===1) lv[i] += .05; lv[i] = Math.max(0, Math.min(1, lv[i])); }
 return lv;
}
// Slim lots stay low so streets keep a human scale.
export const maxFloors = (b: Pick<Building,'w'|'d'|'kind'>) => Math.min(MAX_FLOORS[ZONE_OF[b.kind]], b.w*b.d===1 ? 3 : b.w*b.d===2 ? 4 : 5);
const GROW_KIND: Record<1|2|3, Kind> = { 1: 'home', 2: 'shop', 3: 'factory' };
const FOOTPRINTS = [[2,2],[2,1],[1,2],[1,1]] as const;
function lotFits(city: City, dist: Uint8Array, z: Zone, x: number, y: number, w: number, d: number) {
 if (!city.canPlace(x, y, w, d)) return false;
 for (let j = y; j < y+d; j++) for (let i = x; i < x+w; i++) { const k = j*city.size+i; if (city.zones[k]!==z || dist[k]>ROAD_REACH) return false; }
 return true;
}
export type StepResult = { grown: Building[]; upgraded: Building[]; removed: Building[]; monthEnd: boolean };
// One simulated day.
export function step(city: City, s: SimState): StepResult {
 const res: StepResult = { grown: [], upgraded: [], removed: [], monthEnd: false };
 const dist = roadDistance(city), lv = landValue(city, dist);
 // Growth: sample empty, zoned lots within reach of a road.
 const lots: number[][] = [[], [], [], []];
 for (let i = 0; i < city.size*city.size; i++) { const z = city.zones[i]; if (z && !city.cells[i] && !city.roads[i] && dist[i]<=ROAD_REACH) lots[z].push(i); }
 for (const z of [1, 2, 3] as const) {
  const dem = demandOf(s.demand, z); if (dem <= .05 || !lots[z].length) continue;
  for (let a = 0, tries = Math.ceil(dem*3); a < tries; a++) {
   const i = lots[z][Math.floor(rand(s)*lots[z].length)], x = i%city.size, y = (i/city.size)|0;
   if (rand(s) > dem*(.45+lv[i])) continue;
   // Bigger lots first most of the time; a lone tile sometimes becomes a small garden.
   const start = rand(s) < .55 ? 0 : Math.floor(rand(s)*FOOTPRINTS.length);
   for (let f = 0; f < FOOTPRINTS.length; f++) {
    const [w, d] = FOOTPRINTS[(start+f)%FOOTPRINTS.length];
    if (!lotFits(city, dist, z, x, y, w, d)) continue;
    const garden = w*d===1 && z!==3 && rand(s) < .3;
    const floors = z===1 ? 1+Math.floor(rand(s)*2) : 1;
    const b = garden ? city.place('tree', x, y, rand(s) < .4 ? 1 : 3, Math.floor(rand(s)*3))
     : city.place(GROW_KIND[z], x, y, Math.floor(rand(s)*5), Math.floor(rand(s)*3), { w, d, floors });
    if (b) res.grown.push(b);
    break;
   }
  }
 }
 // Upgrades on valuable land with demand; decline when demand collapses.
 const list = [...city.buildings.values()].filter(b => b.kind!=='tree');
 for (let k = 0; k < Math.min(2, list.length); k++) {
  const b = list[Math.floor(rand(s)*list.length)], z = ZONE_OF[b.kind], dem = demandOf(s.demand, z), v = lv[b.y*city.size+b.x];
  if (dem > .1 && b.floors < maxFloors(b) && v > .38+b.floors*.08 && rand(s) < .2) {
   b.floors++; if (z===1 && b.floors>=4 && b.w*b.d>=2) b.kind = 'tower'; res.upgraded.push(b);
  } else if (dem < -.6 && rand(s) < .04) { city.remove(b.id); res.removed.push(b); }
 }
 const c = census(city); s.demand = computeDemand(c); s.pop = c.pop; s.jobs = c.cJobs+c.iJobs;
 s.day++;
 if (s.day%30===0) {
  res.monthEnd = true;
  s.lastIncome = Math.round(c.pop*1.2+(c.cJobs+c.iJobs)*.9);
  s.lastUpkeep = Math.round(c.roads*.5+c.trees*.2);
  s.money += s.lastIncome-s.lastUpkeep;
 }
 return res;
}
export function dateLabel(day: number) { return `第 ${Math.floor(day/360)+1} 年 ${Math.floor(day%360/30)+1} 月 ${day%30+1} 日`; }
