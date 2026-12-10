// Where residents move (#355): newcomers from outside and unhappy residents who look for a better home in the city first.
import { ZONE_OF, jobsOf, offersJobs, occOf, uses, type AgeShare, type Building, type City, type Workplace } from './core';
import { applyInMigration } from './age';
import { MINUTES_PER_TILE, buildingAccess, towardJobs } from './traffic';
import type { Analysis } from './sim';

// A home's score: expected mood, plus `job` × how near an open job is (none within `reach` minutes counts 0), plus `land` ×
// land value. A resident moves within the city to a home `better` more satisfying, or `nearer` minutes closer to their job.
export const HOME_PICK = { job: .5, land: .25, reach: 30, better: .05, nearer: 5 };
export type Opening = { b: Building; e: number; room: number; score?: number };
export type Move = { from: number; to: number; n: number };

const byScore = (p: Opening, q: Opening) => q.score!-p.score! || p.e-q.e || p.b.id-q.b.id;
type IndexedOpening = { opening: Opening; mood: number; x: number; y: number; next: number };

function available(open: IndexedOpening[], i: number) {
 while (i < open.length && open[i].next !== i) {
  const next = open[i].next;
  i = open[i].next = next < open.length ? open[next].next : next;
 }
 return i;
}

/** Score every opening and sort each list best first; the distance to a city entrance only breaks ties. */
export function rankOpenings(city: City, a: Analysis, access: Int32Array, lists: Opening[][]) {
 const all = lists.flat(); if (!all.length) return;
 const n = city.size, { filled } = a.traffic.employment, sources: number[] = [];
 for (const b of city.buildings.values()) {
  if (!offersJobs(ZONE_OF[b.kind]) || jobsOf(b) <= (filled.get(b.id) ?? 0)) continue;
  const at = buildingAccess(city, b, access); if (at >= 0) sources.push(at);
 }
 for (const post of a.publicStaff.values()) if (post.road >= 0 && post.filled < post.jobs) sources.push(post.road);
 const homes = all.map(o => buildingAccess(city, o.b, access));
 const route = sources.length ? towardJobs(city, a.traffic.cost, sources, new Set(homes.filter(t => t >= 0))) : null;
 all.forEach((o, i) => {
  const idx = o.b.y*n+o.b.x, d = homes[i] >= 0 && route ? route.dist[homes[i]] : Infinity;
  const near = isFinite(d) ? Math.max(0, 1-d*MINUTES_PER_TILE/HOME_PICK.reach) : 0;
  o.score = Math.round((a.happiness[idx]+HOME_PICK.job*near+HOME_PICK.land*a.landValue[idx])*1e6)/1e6;
 });
 for (const l of lists) l.sort(byScore);
}

/** Residents leaving a home (`leaving`, by building id) first take a better opening on the same road network: one that is more
 * satisfying, or nearer the job most of its workers hold. Movers take their jobs with them and their savings; whoever
 * finds nothing leaves the city. Openings must be ranked; their room shrinks as movers take it. Returns the moves. */
export function moveWithin(city: City, a: Analysis, access: Int32Array, comp: Int32Array, leaving: Map<number, number>, openings: Opening[], ages?: ReadonlyMap<number, AgeShare>, displaced?: ReadonlySet<number>): Move[] {
 const n = city.size, moves: Move[] = [];
 if (!leaving.size || !openings.length) return moves;
 const compOf = (b: Building) => { const at = buildingAccess(city, b, access); return at >= 0 ? comp[at] : -1; };
 const networks = new Map<number, IndexedOpening[]>();
 for (const o of openings) {
  if (o.room <= 0 || leaving.has(o.b.id)) continue;
  const b = o.b, net = compOf(b);
  if (net < 0) continue;
  let open = networks.get(net);
  if (!open) networks.set(net, open = []);
  open.push({ opening: o, mood: a.happiness[b.y*n+b.x], x: b.x+b.w/2, y: b.y+b.d/2, next: open.length });
 }
 for (const [id, lost] of [...leaving].sort((p, q) => p[0]-q[0])) {
  const b = city.buildings.get(id), open = b && networks.get(compOf(b)); if (!b || !open) continue;
  const mood = a.happiness[b.y*n+b.x], places = city.workplaces.get(id) ?? [];
  const main = places.reduce<Workplace | null>((m, p) => !m || p.n > m.n ? p : m, null), job = main ? city.buildings.get(main.id) : undefined;
  const x = job ? job.x+job.w/2 : 0, y = job ? job.y+job.d/2 : 0;
  const limit = job ? (Math.abs(b.x+b.w/2-x)+Math.abs(b.y+b.d/2-y))*MINUTES_PER_TILE-HOME_PICK.nearer : -1;
  let left = lost;
  for (let i = available(open, 0); i < open.length && left > 0; i = available(open, i+1)) {
   const { opening: o, mood: expected, x: tx, y: ty } = open[i];
   if (!(displaced?.has(id) || expected >= mood+HOME_PICK.better || job && (Math.abs(tx-x)+Math.abs(ty-y))*MINUTES_PER_TILE <= limit)) continue;
   const k = Math.min(left, o.room);
   carry(city, a, b, o.b, k, lost, ages?.get(id));
   o.room -= k; left -= k;
   if (o.room <= 0) open[i].next = available(open, i+1);
   moves.push({ from: id, to: o.b.id, n: k });
  }
  if (left < lost) leaving.set(id, left);
 }
 return moves;
}

// k of the `lost` residents leaving `from` settle in `to`, with their share of the home's jobs and their savings.
function carry(city: City, a: Analysis, from: Building, to: Building, k: number, lost: number, age?: AgeShare) {
 const cap = uses(to).r, oldPop = occOf(to)*cap, saved = city.savingsOf(to.id);
 applyInMigration(to, k, age);
 city.setSavings(to.id, oldPop+k > 0 ? (saved*oldPop+city.savingsOf(from.id)*k)/(oldPop+k) : 0);
 const home = a.traffic.employment.homes.get(from.id), places = city.workplaces.get(from.id)?.map(p => ({ ...p }));
 const residents = occOf(from)*uses(from).r+lost;
 let workers = home && places && residents > 0 ? Math.round(k*home.workers/residents) : 0;
 if (!workers || !places) return;
 const mine = new Map((city.workplaces.get(to.id) ?? []).map(p => [p.id, { ...p }]));
 for (const p of [...places].sort((p, q) => q.n-p.n || p.id-q.id)) {
  if (workers <= 0) break;
  const t = Math.min(p.n, workers);
  p.n -= t; workers -= t;
  const m = mine.get(p.id);
  if (m) { m.minutes = (m.minutes*m.n+p.minutes*t)/(m.n+t); m.n += t; } else mine.set(p.id, { ...p, n: t });
 }
 const rest = places.filter(p => p.n > 0);
 if (rest.length) city.workplaces.set(from.id, rest); else city.workplaces.delete(from.id);
 city.workplaces.set(to.id, [...mine.values()].sort((p, q) => p.id-q.id).map(p => ({ ...p, minutes: Math.round(p.minutes*100)/100 })));
}
