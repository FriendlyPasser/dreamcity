// Resident wishes (#82, part one). At most three small wishes at a time, read from the city as it stands and pointing at a
// concrete place. Pure and deterministic: candidates come from the day's analysis, and the only randomness is the wishes'
// own stream (sim.wishRng), so the simulation's rng never moves. Accepting or declining is a player edit (edits.ts); an
// accepted wish that comes true gives a small reward, the only way wishes touch the simulation (WISH.effects turns it off).
import { BLOCK, WATER, ZONE_OF, housesPeople, residentsOf, specs, yuan, type Building, type City } from './core';
import { loadOf, roadComponents } from './traffic';
import { sideTouches } from './freight';
import { canUse } from './progress';
import { bought, canExpand, expandLeft } from './terrain';
import { hasShop } from './shops';
import { cityNames, cn, streetAt, type CityNames } from './names';
import { MOOD_BOOST_MAX } from './goals';
import { serviceBudget, ROAD_REACH, type Analysis, type SimState } from './sim';
import { importShare } from './goods';
import { CHILD_DISTRICT_SHARE, ELDER_DISTRICT_SHARE, DISTRICT_GROUP_MIN, districtAges, districtKey } from './life';
import { nextFestival } from './festivals';
import { GARBAGE, trashRatio } from './garbage';
import { serviceCoverage } from './sim';
import { LIBRARY, cultureAt, cultureOpen, nurseryCoverage, shrineCoverage } from './neighborhood';
import { isPassenger } from './tourism';

export type WishKind = 'farm' | 'bridge' | 'bus' | 'expand' | 'park' | 'shop' | 'jam' | 'smoke' | 'wood' | 'elder' | 'shrine' | 'school' | 'nursery' | 'library' | 'garbage' | 'tourist';
// at: the tile to look at; ref: the building the wish is about (0 when it is about a place); n: a number remembered when
// the wish was made (trees nearby for 'smoke'); day: the day it was made.
export type Wish = { id: number; kind: WishKind; at: number; ref: number; n: number; day: number; accepted: boolean };
export type FulfilledWish = Wish & { thanks: string };
export type WishDecline = { key: string; day: number };
export const WISH_KINDS: WishKind[] = ['farm', 'bridge', 'bus', 'expand', 'park', 'shop', 'jam', 'smoke', 'wood', 'elder', 'shrine', 'school', 'nursery', 'library', 'garbage', 'tourist'];
// Systems a new player has not tried yet come up once, as a wish, before anything else (onboarding).
export const ONBOARDING: WishKind[] = ['farm', 'bridge', 'bus', 'expand'];
export const MAX_WISHES = 3, WISH_GAP = 10, DECLINE_GAP = 20, DECLINE_COOLDOWN = 90;
// Test switch: with effects off a wish still comes and goes, but a fulfilled one gives nothing.
export const WISH = { effects: true };
export const REWARD: Record<WishKind, { money?: number; mood?: number }> = {
 garbage: { mood: .02 },
 farm: { money: 500 }, bridge: { money: 1000 }, bus: { money: 800 }, expand: { money: 800 },
 park: { mood: .03 }, shop: { money: 600 }, jam: { mood: .02 }, smoke: { mood: .03 }, wood: { money: 800 },
 elder: { mood: .03 },
 shrine: { mood: .025 }, school: { mood: .025 }, nursery: { mood: .025 }, library: { mood: .02 },
 tourist: { mood: .02 },
};
// Thresholds, each the plain reading of a number the card / analysis already shows.
export const PARK_LOW = .15, PARK_OK = .3, SHOP_REACH = 8, SHOP_FEW = 40, SHOP_OK = 60, SHOP_MORE = 30, JAM = 1.2, JAM_OK = .9;
export const SMOKE = .3, SMOKE_OK = .15, SMOKE_REACH = 8, TREE_REACH = 3, TREES_MORE = 3;
// wood (#103 step 5): a home whose network's shops sell daily goods mostly from outside (over WOOD_ASK); done at WOOD_OK or less.
export const WOOD_ASK = .6, WOOD_OK = .4;
export const ELDER_CLINIC_LOW = .2, ELDER_STOP_REACH = 4;
export const TOURIST_FEW = 20, TOURIST_OK = 60;
export const GARBAGE_WISH_HOMES = 8, GARBAGE_WISH_PROBES = 16;

const wishRand = (s: SimState) => { s.wishRng = Math.imul(1664525, s.wishRng)+1013904223|0; return (s.wishRng>>>0)/4294967296; };
export const wishKey = (w: Pick<Wish, 'kind' | 'at' | 'ref'>) => `${w.kind}:${w.ref || w.at}`;

// Count road tiles on water for the bridge wish, without any presentation state.
const bridgeCount = (city: City) => {
 let n = 0;
 for (let i = 0; i < city.terrain.length; i++) if (city.terrain[i] === WATER && city.roads[i]) n++;
 return n;
};

type Ctx = { city: City; s: SimState; a: Analysis; n: number; res?: { m: number; sum: Float64Array } };
type Found = { at: number; ref?: number; n?: number };
type Status = 'open' | 'done' | 'gone';
const tileOf = (n: number, b: Building) => b.y*n+b.x;
const lived = (b: Building) => housesPeople(ZONE_OF[b.kind]) && (b.occ ?? 1) > .5;
const sorted = <T>(l: T[], by: (v: T) => number) => l.map(v => [by(v), v] as const).sort((p, q) => p[0]-q[0]).map(p => p[1]);
function near(c: Ctx, b: Building, reach: number, test: (o: Building) => boolean) {
 let k = 0;
 const cx = b.x+b.w/2, cy = b.y+b.d/2;
 for (const o of c.city.buildings.values()) if (o.id !== b.id && Math.abs(o.x+o.w/2-cx) <= reach+o.w/2 && Math.abs(o.y+o.d/2-cy) <= reach+o.d/2 && test(o)) k++;
 return k;
}
// Residents whose home's centre is within SHOP_REACH of b's centre (each axis). Centres sit on a half-tile grid, so they are
// summed on a doubled grid; a prefix-sum table makes each shop's count one lookup instead of a pass over every building.
function residentGrid(c: Ctx) {
 if (c.res) return c.res;
 const m = 2*c.n+2, sum = new Float64Array((m+1)*(m+1));
 for (const o of c.city.buildings.values()) if (housesPeople(ZONE_OF[o.kind])) sum[(2*o.y+o.d+1)*(m+1)+2*o.x+o.w+1] += residentsOf(o);
 for (let y = 1; y <= m; y++) for (let x = 1; x <= m; x++) sum[y*(m+1)+x] += sum[(y-1)*(m+1)+x]+sum[y*(m+1)+x-1]-sum[(y-1)*(m+1)+x-1];
 return c.res = { m, sum };
}
const residentsNear = (c: Ctx, b: Building) => {
 const { m, sum } = residentGrid(c), R = 2*SHOP_REACH, cx = 2*b.x+b.w, cy = 2*b.y+b.d;
 const x0 = Math.max(0, cx-R), y0 = Math.max(0, cy-R), x1 = Math.min(m-1, cx+R), y1 = Math.min(m-1, cy+R);
 const at = (x: number, y: number) => sum[y*(m+1)+x];
 return Math.round(at(x1+1, y1+1)-at(x0, y1+1)-at(x1+1, y0)+at(x0, y0));
};
const treesNear = (c: Ctx, b: Building) => near(c, b, TREE_REACH, o => o.kind === 'tree');
const hasFarm = (c: Ctx) => { for (const b of c.city.buildings.values()) if (b.kind === 'farm') return true; return c.city.zones.includes(8); };
const anyRoad = (c: Ctx) => c.city.roads.some(v => v > 0);
const hasLine = (s: SimState) => s.lines.some(l => l.stops.length >= 2);
const hasPassenger = (c: Ctx) => [...c.city.buildings.values()].some(b => isPassenger(b.kind));
// The share of a home's network's daily goods brought from outside (#103 step 5); null when it is not in the chain.
const dailyImport = (c: Ctx, id: number) => { const d = c.a.daily, gi = d?.group.get(id); if (!d || gi === undefined || !(d.role.get(id)?.need)) return null; const g = d.groups[gi]; return g.sold >= 1 ? importShare(g) : null; };
const home = (c: Ctx, w: Wish) => { const b = c.city.buildings.get(w.ref); return b && housesPeople(ZONE_OF[b.kind]) ? b : null; };
const elderServed = (c: Ctx, b: Building) => c.a.coverage.clinic[tileOf(c.n, b)] >= ELDER_CLINIC_LOW || near(c, b, ELDER_STOP_REACH, o => o.kind === 'stop' || o.kind === 'tramstop') > 0;
function hasLibrarySite(c: Ctx, b: Building) {
 const budget = serviceBudget(c.s, 'school'), strength = Math.min(1, budget);
 if (strength < .3) return false;
 const reach = LIBRARY.reach*Math.sqrt(budget), radius = Math.ceil(reach), { w, d } = specs.library;
 for (let y = Math.max(0, b.y-radius-d+1); y <= Math.min(c.n-d, b.y+radius); y++) {
  for (let x = Math.max(0, b.x-radius-w+1); x <= Math.min(c.n-w, b.x+radius); x++) {
   const p = { x, y, w, d };
   if (strength*cultureAt(p, b, reach) >= .3 && c.city.canPlace(x, y, w, d) && c.city.openRect(x, y, x+w-1, y+d-1) && cultureOpen(c.city, p)) return true;
  }
 }
 return false;
}

/** Consecutive visits take consecutive blocks: a fixed lot set is exhausted in ceil(lots/quota) visits. */
export function garbageWishProbeLots(day: number, homeCount: number, homeIndex: number, lotCount: number): number[] {
 if(!homeCount||!lotCount)return [];
 const count=Math.min(GARBAGE_WISH_HOMES,homeCount),quota=Math.floor(GARBAGE_WISH_PROBES/count);
 const first=day*count,slot=(homeIndex-first%homeCount+homeCount)%homeCount;
 if(slot>=count)return [];
 const visit=Math.floor((first+slot)/homeCount);
 return Array.from({length:Math.min(quota,lotCount)},(_,i)=>(visit*quota+i)%lotCount);
}

const SPEC: Record<WishKind, { find: (c: Ctx) => Found[]; status: (c: Ctx, w: Wish) => Status }> = {
 tourist: {
  find: c => {
   if (!canUse(c.s, 'station') || c.a.tourists >= TOURIST_FEW || hasPassenger(c)) return [];
   const addr = cityNames(c.city, c.s.streets).addr;
   return [...c.city.buildings.values()].filter(b => hasShop(b.kind) && (b.occ ?? 1) > 0 && addr.has(b.id)).sort((a, b) => a.id-b.id).map(b => ({ at: tileOf(c.n, b), ref: b.id }));
  },
  status: (c, w) => {
   const b = c.city.buildings.get(w.ref);
   return !b || !hasShop(b.kind) ? 'gone' : hasPassenger(c) || c.a.tourists >= TOURIST_OK ? 'done' : 'open';
  },
 },
 garbage: {
  find: c => {
   if(!canUse(c.s,'garbage')||[...c.city.buildings.values()].some(b=>b.kind==='garbage'))return [];
   const radius=Math.round(GARBAGE.radius*Math.sqrt(serviceBudget(c.s,'garbage')));
   const homes=[...c.city.buildings.values()].filter(b=>lived(b)&&trashRatio(b)>.25).sort((a,b)=>a.id-b.id);
   if(!homes.length)return [];
   const count=Math.min(GARBAGE_WISH_HOMES,homes.length),first=c.s.day*count%homes.length,comp=roadComponents(c.city);
   return Array.from({length:count},(_,i)=>homes[(first+i)%homes.length]).filter((b,slot)=>{
    const networks=new Set<number>();
    for(let y=Math.max(0,b.y-ROAD_REACH);y<=Math.min(c.n-1,b.y+ROAD_REACH);y++)for(let x=Math.max(0,b.x-ROAD_REACH);x<=Math.min(c.n-1,b.x+ROAD_REACH);x++){
     if(Math.abs(x-b.x)+Math.abs(y-b.y)<=ROAD_REACH&&comp[y*c.n+x]>=0)networks.add(comp[y*c.n+x]);
    }
    if(!networks.size)return false;
    const x0=Math.max(0,b.x-radius),y0=Math.max(0,b.y-radius),width=Math.min(c.n-2,b.x+radius)-x0+1;
    const sites=width*(Math.min(c.n-2,b.y+radius)-y0+1),lots:{x:number;y:number;w:number;d:number}[]=[];
    for(let i=0;i<sites;i++){
     const x=x0+i%width,y=y0+Math.floor(i/width);
     if(!c.city.canPlace(x,y,2,2)||!c.city.openRect(x,y,x+1,y+1)||!sideTouches(x,y,2,2,(rx,ry)=>rx>=0&&ry>=0&&rx<c.n&&ry<c.n&&networks.has(comp[ry*c.n+rx])&&Math.abs(rx-b.x)+Math.abs(ry-b.y)<=radius+ROAD_REACH))continue;
     lots.push({x,y,w:2,d:2});
    }
    return garbageWishProbeLots(c.s.day,homes.length,(first+slot)%homes.length,lots.length)
     .some(i=>serviceCoverage(c.city,'garbage',radius,[lots[i]],false)[tileOf(c.n,b)]>0);
   }).map(b=>({at:tileOf(c.n,b),ref:b.id}));
  },
  status: (c,w)=>{const b=home(c,w);return !b?'gone':c.a.coverage.garbage[tileOf(c.n,b)]>0?'done':'open';},
 },
 school: {
  find: c => !canUse(c.s, 'school') ? [] : [...c.city.buildings.values()].filter(b => lived(b) && c.a.coverage.school[tileOf(c.n, b)] < .15).sort((a, b) => a.id-b.id).map(b => ({ at: tileOf(c.n, b), ref: b.id })),
  status: (c, w) => { const b = home(c, w); return !b ? 'gone' : c.a.coverage.school[tileOf(c.n, b)] >= .3 ? 'done' : 'open'; },
 },
 library: {
  find: c => {
   if (!canUse(c.s, 'library')) return [];
   return [...c.city.buildings.values()].filter(b => lived(b) && c.a.coverage.school[tileOf(c.n, b)] > .1 && (c.a.library.get(tileOf(c.n, b)) ?? 0) < .15 && hasLibrarySite(c, b)).sort((a, b) => a.id-b.id).map(b => ({ at: tileOf(c.n, b), ref: b.id }));
  },
  status: (c, w) => { const b = home(c, w); return !b ? 'gone' : (c.a.library.get(tileOf(c.n, b)) ?? 0) >= .3 ? 'done' : 'open'; },
 },
 nursery: {
  find: c => {
   if (!canUse(c.s, 'nursery')) return [];
   const coverage = nurseryCoverage(c.city);
   return [...c.city.buildings.values()].filter(b => lived(b) && (b.age?.[0] ?? .2) >= .1 && (coverage.get(tileOf(c.n, b)) ?? 0) < .15).sort((a, b) => a.id-b.id).map(b => ({ at: tileOf(c.n, b), ref: b.id }));
  },
  status: (c, w) => { const b = home(c, w); return !b ? 'gone' : (nurseryCoverage(c.city).get(tileOf(c.n, b)) ?? 0) >= .3 ? 'done' : 'open'; },
 },
 elder: {
  find: c => {
   const districts = districtAges(c.city);
   return [...c.city.buildings.values()].filter(b => {
    if (!lived(b)) return false;
    const d = districts.get(districtKey(c.city, b.x, b.y));
    return d && d.seniors >= DISTRICT_GROUP_MIN && d.seniors/d.population >= ELDER_DISTRICT_SHARE && !elderServed(c, b);
   }).sort((a, b) => a.id-b.id).map(b => ({ at: tileOf(c.n, b), ref: b.id }));
  },
  status: (c, w) => { const b = home(c, w); return !b ? 'gone' : elderServed(c, b) ? 'done' : 'open'; },
 },
 // Onboarding: farmland. Points at the first road tile on the map edge, where the food would come in from.
 farm: {
  find: c => {
   if (hasFarm(c) || !anyRoad(c)) return [];
   const n = c.n; let at = -1;
   for (let i = 0; i < n*n && at < 0; i++) { const x = i%n, y = (i/n)|0; if (c.city.roads[i] && (x === 0 || y === 0 || x === n-1 || y === n-1)) at = i; }
   if (at < 0) at = c.city.roads.findIndex(v => v > 0);
   return [{ at }];
  },
  status: c => hasFarm(c) ? 'done' : 'open',
 },
 // Onboarding: a bridge. The open water tile closest to the road network (walking over land, up to 24 steps); water in a
 // block not bought yet does not count, since no road can be laid there.
 bridge: {
  find: c => {
   if (bridgeCount(c.city) || !anyRoad(c) || !c.city.terrain.includes(WATER)) return [];
   const n = c.n, N = n*n, dist = new Int16Array(N).fill(-1), q: number[] = [];
   for (let i = 0; i < N; i++) if (c.city.roads[i]) { dist[i] = 0; q.push(i); }
   for (let h = 0; h < q.length; h++) {
    const i = q[h], x = i%n;
    if (c.city.terrain[i] === WATER) { if (c.city.isOpen(x, (i/n)|0)) return [{ at: i }]; continue; }
    if (dist[i] >= 24) continue;
    for (const j of [x > 0 ? i-1 : -1, x < n-1 ? i+1 : -1, i-n, i+n]) if (j >= 0 && j < N && dist[j] < 0) { dist[j] = dist[i]+1; q.push(j); }
   }
   return [];
  },
  status: c => bridgeCount(c.city) ? 'done' : c.city.terrain.includes(WATER) ? 'open' : 'gone',
 },
 // Onboarding: buses, once they are unlocked. Asked by the home with the longest commute.
 bus: {
  find: c => {
   if (!canUse(c.s, 'bus') || hasLine(c.s)) return [];
   const homes = c.a.traffic.employment.homes;
   const list = [...c.city.buildings.values()].filter(lived);
   const minutes = (b: Building) => { const m = homes.get(b.id)?.minutes ?? 0; return isFinite(m) ? m : 0; };
   return sorted(list, b => -minutes(b)*1e6+b.id).slice(0, 1).map(b => ({ at: tileOf(c.n, b), ref: b.id }));
  },
  status: (c, w) => hasLine(c.s) ? 'done' : home(c, w) ? 'open' : 'gone',
 },
 // Onboarding: map expansion, once there is a claim to spend. The first block that can be bought, by index.
 expand: {
  find: c => {
   if (bought(c.city) > 0 || expandLeft(c.city, c.s.milestone) <= 0) return [];
   const B = Math.ceil(c.n/BLOCK);
   for (let k = 0; k < B*B; k++) if (canExpand(c.city, k)) {
    const x = Math.min(c.n-1, (k%B)*BLOCK+(BLOCK>>1)), y = Math.min(c.n-1, ((k/B)|0)*BLOCK+(BLOCK>>1));
    return [{ at: y*c.n+x, ref: 0, n: k }];
   }
   return [];
  },
  status: c => bought(c.city) > 0 ? 'done' : 'open',
 },
 // A home with a street address, far from any park (park coverage, as on the building card).
 park: {
  find: c => { const addr = cityNames(c.city, c.s.streets).addr, districts = districtAges(c.city); return sorted([...c.city.buildings.values()].filter(b => lived(b) && addr.has(b.id) && c.a.coverage.park[tileOf(c.n, b)] < PARK_LOW), b => {
   const d = districts.get(districtKey(c.city, b.x, b.y));
   return (d && d.children >= DISTRICT_GROUP_MIN && d.children/d.population >= CHILD_DISTRICT_SHARE ? -1e9 : 0)+c.a.coverage.park[tileOf(c.n, b)]*1e6+b.id;
  })
   .map(b => ({ at: tileOf(c.n, b), ref: b.id })); },
  status: (c, w) => { const b = home(c, w); return !b ? 'gone' : c.a.coverage.park[tileOf(c.n, b)] >= PARK_OK ? 'done' : 'open'; },
 },
 shrine: {
  find: c => {
   if (!canUse(c.s, 'shrine') || nextFestival(c.s.day).inDays > 7) return [];
   const coverage = shrineCoverage(c.city), addr = cityNames(c.city, c.s.streets).addr;
   return sorted([...c.city.buildings.values()].filter(b => lived(b) && addr.has(b.id) && !coverage?.has(tileOf(c.n, b))), b => b.id)
    .map(b => ({ at: tileOf(c.n, b), ref: b.id }));
  },
  status: (c, w) => {
   const b = home(c, w);
   return !b ? 'gone' : shrineCoverage(c.city)?.has(tileOf(c.n, b)) ? 'done' : 'open';
  },
 },
 // A shop with few homes around it. Done at SHOP_OK residents nearby, or SHOP_MORE more than when it asked.
 shop: {
  find: c => {
   const list = [...c.city.buildings.values()].filter(b => hasShop(b.kind)).map(b => [b, residentsNear(c, b)] as const).filter(([, r]) => r < SHOP_FEW);
   return list.sort((p, q) => p[1]-q[1] || p[0].id-q[0].id).map(([b, r]) => ({ at: tileOf(c.n, b), ref: b.id, n: r }));
  },
  status: (c, w) => { const b = c.city.buildings.get(w.ref); return !b || !hasShop(b.kind) ? 'gone' : residentsNear(c, b) >= Math.min(SHOP_OK, w.n+SHOP_MORE) ? 'done' : 'open'; },
 },
 // The most congested road tile (traffic over its level's capacity).
 jam: {
  find: c => {
   const r = c.city.roads, f = c.a.traffic.flow, out: [number, number][] = [];
   for (let i = 0; i < r.length; i++) if (r[i]) { const l = loadOf(r, f, i); if (l > JAM) out.push([l, i]); }
   return out.sort((p, q) => q[0]-p[0] || p[1]-q[1]).slice(0, 4).map(([, i]) => ({ at: i }));
  },
  status: (c, w) => !c.city.roads[w.at] ? 'gone' : loadOf(c.city.roads, c.a.traffic.flow, w.at) <= JAM_OK ? 'done' : 'open',
 },
 // #103 step 5: a home that wants daily goods, in a network whose shops get them mostly from outside. Done when local wood and
 // workshops make most of them (or the shops stop selling imported ones).
 wood: {
  find: c => { const addr = cityNames(c.city, c.s.streets).addr; return [...c.city.buildings.values()].filter(b => lived(b) && addr.has(b.id) && (dailyImport(c, b.id) ?? 0) > WOOD_ASK).sort((p, q) => p.id-q.id).slice(0, 4).map(b => ({ at: tileOf(c.n, b), ref: b.id })); },
  status: (c, w) => { const b = home(c, w); if (!b) return 'gone'; const v = dailyImport(c, b.id); return v === null ? 'gone' : v <= WOOD_OK ? 'done' : 'open'; },
 },
 // A home in workshop smoke. Done when a row of trees (three more within reach) is planted, or the air clears.
 smoke: {
  find: c => sorted([...c.city.buildings.values()].filter(b => lived(b) && c.a.pollution[tileOf(c.n, b)] > SMOKE && near(c, b, SMOKE_REACH, o => ZONE_OF[o.kind] === 3) > 0), b => -c.a.pollution[tileOf(c.n, b)]*1e6+b.id)
   .map(b => ({ at: tileOf(c.n, b), ref: b.id, n: treesNear(c, b) })),
  status: (c, w) => { const b = home(c, w); if (!b) return 'gone'; return treesNear(c, b) >= w.n+TREES_MORE || c.a.pollution[tileOf(c.n, b)] < SMOKE_OK ? 'done' : 'open'; },
 },
};

/** Whether a wish is still open, came true, or no longer applies (the city changed on its own). */
export const wishStatus = (city: City, s: SimState, a: Analysis, w: Wish) => SPEC[w.kind].status({ city, s, a, n: city.size }, w);

type Draft = Omit<Wish, 'id' | 'day' | 'accepted'>;
/** Every wish the city could make today, one per kind, in WISH_KINDS order (no randomness). */
export function wishCandidates(city: City, s: SimState, a: Analysis): Draft[] {
 const c: Ctx = { city, s, a, n: city.size }, taken = new Set(s.wishes.map(wishKey));
 const declined = new Set(s.wishDeclined.filter(d => s.day-d.day < DECLINE_COOLDOWN).map(d => d.key));
 const pick: Draft[] = [];
 for (const kind of WISH_KINDS) {
  if (ONBOARDING.includes(kind) && s.wishOnce.includes(kind)) continue;
  if (s.wishes.some(w => w.kind === kind)) continue;
  const f = SPEC[kind].find(c).find(f => { const k = wishKey({ kind, at: f.at, ref: f.ref ?? 0 }); return !taken.has(k) && !declined.has(k); });
  if (f) pick.push({ kind, at: f.at, ref: f.ref ?? 0, n: f.n ?? 0 });
 }
 return pick;
}
/** The wish the city would make next, or null. Onboarding kinds first, in order; then one of the others by the wish stream. */
export function nextWish(city: City, s: SimState, a: Analysis): Draft | null {
 const pick = wishCandidates(city, s, a);
 if (!pick.length) return null;
 const first = pick.find(p => ONBOARDING.includes(p.kind));
 if (first) return first;
 const park = pick.find(p => p.kind === 'park'), districts = park ? districtAges(city) : null;
 const d = park ? districts?.get(districtKey(city, park.at%city.size, Math.floor(park.at/city.size))) : null;
 const weighted = d && d.children >= DISTRICT_GROUP_MIN && d.children/d.population >= CHILD_DISTRICT_SHARE ? [...pick, park!] : pick;
 return weighted[Math.floor(wishRand(s)*weighted.length)];
}

const thanks: Record<WishKind, string> = {
 tourist: '店里的灯想再多亮一会儿。也给远道来的客人留个座位。谢谢。',
 garbage: '清晨的小车把袋子收走了。巷口又能闻见面包香。谢谢。',
 school: '书包里装上了新课本。走过路口，就到学校了。谢谢。',
 library: '借来的书翻开了新的一页。放学以后，也有地方读书了。谢谢。',
 nursery: '早上把孩子送到老师手里，再安心赶去上班。谢谢。',
 shrine: '鸟居立起来了。下次过节，大家就约在这儿见吧。谢谢。',
 elder: '出门看病、等车，近了一些。可以慢慢走过去了。谢谢。',
 farm: '早市上有了本地的菜。番茄还带着露水。',
 bridge: '桥通了。第一次走到对岸，回头看见自己家的窗。',
 bus: '今天坐上了第一班车。窗外的街，看起来有点不一样。',
 expand: '城边那块地开放了。周末想去走一走。',
 park: '公园开了。午后坐在长椅上，风从树叶间吹过来。谢谢。',
 shop: '最近店里常有熟客。傍晚的灯，可以晚一点再关了。',
 jam: '早上的路顺多了。到的时候，咖啡还是热的。',
 smoke: '树种上了。阳台上的衣服，又是太阳的味道。',
 wood: '林场的木头做成了椅子。坐上去，还有一点树的味道。',
};
export const WISH_THANKS = thanks;

function reward(s: SimState, w: Wish) {
 if (!WISH.effects) return;
 const r = REWARD[w.kind];
 if (r.money && !s.free) s.money += r.money; // free build (#84): money is no limit, only the mood lifts
 if (r.mood) s.moodBoost = Math.min(MOOD_BOOST_MAX, s.moodBoost+r.mood);
}

/** One day of wishes, at the end of step(): fulfilled accepted wishes pay out and return their thanks, wishes that no
 * longer apply are withdrawn quietly, and a new one may come. Returns the wishes that came true today. */
export function stepWishes(city: City, s: SimState, a: Analysis): FulfilledWish[] {
 const done: FulfilledWish[] = [], keep: Wish[] = [];
 for (const w of s.wishes) {
  const st = wishStatus(city, s, a, w);
  if (st === 'open') keep.push(w);
  else if (st === 'done' && w.accepted) { done.push({ ...w, thanks: thanks[w.kind] }); reward(s, w); }
 }
 s.wishes = keep;
 const last = keep.reduce((m, w) => Math.max(m, w.day), -1e9);
 if (keep.length < MAX_WISHES && s.day >= s.wishNext && (keep.length === 0 || s.day-last >= WISH_GAP)) {
  const w = nextWish(city, s, a);
  if (w) {
   s.wishes = [...keep, { ...w, id: s.wishSeq++, day: s.day, accepted: false }];
   if (ONBOARDING.includes(w.kind) && !s.wishOnce.includes(w.kind)) s.wishOnce = [...s.wishOnce, w.kind];
  }
 }
 return done;
}

/** Player edits (edits.ts). Accepting marks a wish as taken on; declining drops it and holds the next one back a while. */
export function acceptWish(s: SimState, id: number): string | null {
 const w = s.wishes.find(x => x.id === id);
 if (!w) return '这个心愿已经不在了。';
 if (w.accepted) return '已经接下这个心愿了。';
 s.wishes = s.wishes.map(x => x.id === id ? { ...x, accepted: true } : x);
 return null;
}
export function declineWish(s: SimState, id: number): string | null {
 const w = s.wishes.find(x => x.id === id);
 if (!w) return '这个心愿已经不在了。';
 s.wishes = s.wishes.filter(x => x.id !== id);
 s.wishDeclined = [...s.wishDeclined.filter(d => s.day-d.day < DECLINE_COOLDOWN), { key: wishKey(w), day: s.day }].slice(-12);
 s.wishNext = Math.max(s.wishNext, s.day+DECLINE_GAP);
 return null;
}

// Copy (#81 tone: short, quiet, gentle about bad news). place: where the wish is, from #88's names.
export type WishText = { title: string; body: string; hint: string; reward: string; place: string };
// Free build (#84) pays no money: a money wish is thanked in the completion notice alone.
export const rewardText = (k: WishKind, free = 0) => { const r = REWARD[k]; return r.money ? (free ? '一句谢谢' : yuan(r.money)) : '居民心情小升一阵'; };
export function describeWish(city: City, s: Pick<SimState, 'streets'> & { free?: number }, w: Wish, names: CityNames = cityNames(city, s.streets)): WishText {
 const n = city.size, x = w.at%n, y = (w.at/n)|0, addr = names.addr.get(w.ref);
 const chome = addr ? (/町$/.test(addr.street) && !/通$/.test(addr.street) ? `${addr.street}${cn(addr.chome)}丁目` : addr.street) : '';
 const street = streetAt(names.streets, x, y, n)?.name ?? '';
 const place = w.kind === 'shop' || w.kind === 'tourist' ? names.shops.get(w.ref) ?? '街角的小店' : chome || street || (w.kind === 'bridge' ? '河边' : w.kind === 'expand' ? '城边' : '这一带');
 const reward = rewardText(w.kind, s.free);
 switch (w.kind) {
  case 'tourist': return { place, reward, title: `${place}想见见远道来的客人`, body: '街坊常来坐坐，也想听听城外的故事。城边要是有座火车站，旅人就能来这里逛一逛。', hint: `建一座火车站，或让每日游客达到 ${TOURIST_OK} 人；客运码头或机场也能迎客` };
  case 'garbage': return { place,reward,title:`${place}想有一辆收运小车`,body:'纸袋在巷口等了几天。要是清晨有人来收，出门就清爽了。',hint:'在临街空地建垃圾站，并在同一路网建填埋场或其他处理设施' };
  case 'school': return { place, reward, title: `${place}的孩子想在附近上学`, body: '想背上书包，和街坊的孩子一起走去学校。中学很好，不过得先学会读写。', hint: '在附近的路旁建一所小学' };
  case 'library': return { place, reward, title: `${place}的居民想借书读`, body: '学校教会了我们读书，街坊还想有个安静借书的地方。', hint: '在附近的路旁建一座图书馆，帮助学习也改善心情' };
  case 'nursery': return { place, reward, title: `${place}的家长想安心上班`, body: '白天有人照看孩子，就能多一位大人出门工作了。', hint: '在附近的路旁建一座保育园' };
  case 'elder': return { place, reward, title: `${place}的老人想走得近一些`, body: '这一带住着不少老人。附近要是有诊所，或一个可以歇脚等车的站，就不用走那么远了。', hint: '在附近建一座诊所或公交站' };
  case 'farm': return { place, reward, title: '想吃到本地种的菜', body: '菜都是从城外运来的。路边要是有一片田，早上就能买到刚摘的。', hint: '在路边划一片农业区（工业区工具里的「农田」）' };
  case 'bridge': return { place, reward, title: '河对岸的人想要一座桥', body: '隔着水能看见那边的灯。要是有一座桥，散步就能走过去。', hint: '用道路工具跨河铺一段路' };
  case 'bus': return { place, reward, title: '我们想坐公交上班', body: '早上出门的人越来越多。路口要是有一个站，就可以在车上看看书。', hint: '建两个公交站，再连成一条线' };
  case 'expand': return { place, reward, title: '想去城边那块地看看', body: '城边的草长得很高。听说那边也可以盖房子。', hint: '在「扩张地图」里买下相邻的一块地' };
  case 'park': return { place, reward, title: `${place}的住户想要一座公园`, body: '楼下没有可以坐一会儿的地方。附近要是有一片草地就好了。', hint: '在附近建一座街心公园' };
  case 'shrine': return { place, reward, title: `${place}的街坊想在鸟居前过节`, body: '过节那天，一出门就和邻居碰面，一起看灯笼就好了。', hint: '在附近的路旁建一座神社' };
  case 'shop': return { place, reward, title: `${place}想要更多客人`, body: '傍晚店里总是很安静。周围再多几户人家，灯就不会那么早熄了。', hint: '在这家店附近划住宅区' };
  case 'jam': return { place: street || place, reward, title: `${street || '这条街'}早上太堵了`, body: '上班的时候，车在这里排成一列。要是再多一条路就好了。', hint: '加修一条平行的路，或把这段升级成大道' };
  case 'wood': return { place, reward, title: '想买本地做的家具', body: '店里的桌椅都是城外运来的。附近要是有林场和工坊，木头就不用走那么远。', hint: '划一片林业区（工业区工具里的「林场」），同一片路网里留一片工坊' };
  case 'smoke': return { place, reward, title: '工坊的烟飘过来了', body: `${place}的阳台上，晾的衣服有一点烟的味道。中间要是有一排树就好了。`, hint: `在这栋楼周围种 ${TREES_MORE} 棵树` };
 }
}
