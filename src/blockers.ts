// Growth blockers (#28): what is holding the city back and where, read from the same rules the simulation uses (lotBlock,
// demandOf, the commute analysis). Pure; the UI lists them and steps through their spots.
import { zh, COLON } from './i18n';
import { City, ZONE_OF, ZONE_NAME, housesPeople, iso, type Zone } from './core';
import { FOOD_CHAIN } from './food';
import { CHAINS } from './chains';
import { chainGaps, supplyShort, type ChainBalance, type ChainGroup, type Commodity, type ExtraRaw } from './goods';
import { roadAccess, roadComponents } from './traffic';
import { motorRoad } from './roads';
import { LONG_COMMUTE } from './workaccess';
import { lotBlock, lotOpen, lotUtility, demandOf, buildingEntry, GROW_MIN_DEMAND, ROAD_REACH, type AnalysisView, type LotBlock, type SimState } from './sim';
import { shoppingCatchment } from './shopping';
import { ICON } from './icons';
export const shoppingShortage = (nearby: number) => `<span aria-hidden="true">${ICON.bread}</span> ${zh`附近 ${nearby} 户买不到`}`;
// A place to show: its bounding box, a tile inside it (tx, ty) for the lot card, and the building id when it is one.
export type Spot = { x: number; y: number; w: number; d: number; tx: number; ty: number; id?: number; tiles: number };
export type BlockerKey = LotBlock | 'space' | 'cutoff' | 'stranded' | 'noJob' | 'commute' | 'service' | 'noFood' | 'noGoods' | 'noCrops' | 'imports'
 // #103 step 2: the same four for daily goods and appliances (Commodity.keys).
 | 'noDaily' | 'noDailyStock' | 'noWood' | 'dailyImports' | 'noAppl' | 'noApplStock' | 'noParts' | 'applImports';
export type Blocker = { key: BlockerKey; zone?: Zone; title: string; hint: string; count: number; spots: Spot[] };
const MAX_SPOTS = 40, LOW_COVER = .2;
const ZONES: Zone[] = [1, 4, 5, 6, 2, 3, 7, 8, 9];
const short = (z: Zone) => ZONE_NAME[z].replace(/区$/, '');
// Connected (4-way) groups of the marked tiles, largest first, as bounding boxes.
export function clusters(n: number, marked: Uint8Array): Spot[] {
 const seen = new Uint8Array(marked.length), out: Spot[] = [], q: number[] = [];
 for (let s = 0; s < marked.length; s++) {
  if (!marked[s] || seen[s]) continue;
  let x0 = n, y0 = n, x1 = 0, y1 = 0, tiles = 0; q.length = 0; q.push(s); seen[s] = 1;
  for (let h = 0; h < q.length; h++) {
   const i = q[h], x = i%n, y = (i/n)|0; tiles++;
   x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
   for (const j of [x>0?i-1:-1, x<n-1?i+1:-1, y>0?i-n:-1, y<n-1?i+n:-1]) if (j>=0 && marked[j] && !seen[j]) { seen[j] = 1; q.push(j); }
  }
  out.push({ x: x0, y: y0, w: x1-x0+1, d: y1-y0+1, tx: s%n, ty: (s/n)|0, tiles });
 }
 return out.sort((a, b) => b.tiles-a.tiles || a.y-b.y || a.x-b.x);
}
const LOT_TEXT: Record<LotBlock, (z: Zone) => [string, string]> = {
 road: z => [zh`${short(z)}空地离道路太远`, zh`分区要在道路 ${ROAD_REACH} 格以内才会生长：在附近修路`],
 outside: z => [zh`${short(z)}空地不通城外`, zh('这片路网没有通往城外的道路，没人能搬进来：把道路修到地图边缘')],
 utility: z => [zh`${short(z)}空地没有水电`, zh('水电沿道路送达：把这片道路接到有水电站的路网')],
 plantFull: () => [zh('水电容量已满，新建筑停止生长'), zh('再建一座水电站（新城后可建一座顶三座的大型水电站），或提高服务预算')],
 demand: z => [zh`${short(z)}需求不足`, zh('需求为正才会生长：看底栏需求条的说明（岗位、税率、满意度）')],
};
/** Every growth blocker with its spots, most widespread first. */
export function growthBlockers(city: City, sim: Pick<SimState, 'demand'> & Partial<Pick<SimState, 'money'>>, a: AnalysisView): Blocker[] {
 const n = city.size, N = n*n, out: Blocker[] = [];
 // Empty zoned tiles, by the first rule that stops them (per zone, so each group points at one kind of district).
 const marks = new Map<string, Uint8Array>(), counts = new Map<string, number>(), open = new Array(7).fill(0), zoned = new Array(7).fill(0);
 for (let i = 0; i < N; i++) {
  const z = city.zones[i] as Zone; if (!z || city.roads[i]) continue;
  zoned[z]++;
  if (city.cells[i]) continue;
  if (lotOpen(city, a, i)) open[z]++;
  const b = lotBlock(city, a, sim, i); if (!b) continue;
  const k = b === 'plantFull' ? `plantFull:0:${a.utilityComponent[i]}` : `${b}:${z}`;
  let m = marks.get(k); if (!m) marks.set(k, m = new Uint8Array(N));
  m[i] = 1; counts.set(k, (counts.get(k) ?? 0)+1);
 }
 for (const [k, m] of marks) {
  const [b, zs] = k.split(':') as [LotBlock, string], z = Number(zs ?? 0) as Zone, [title, hint] = LOT_TEXT[b](z);
  const d = b === 'demand' ? zh` · 当前 ${demandOf(sim.demand, z) >= 0 ? '+' : ''}${demandOf(sim.demand, z).toFixed(2)}` : '';
  const u = b === 'plantFull' ? lotUtility(a, m.indexOf(1)) : undefined;
  const util = u ? zh`（需求 ${Math.round(u.demand)} / 供给 ${Math.round(u.capacity)}）` : '';
  out.push({ key: b, zone: z || undefined, title: title+d+util, hint, count: counts.get(k)!, spots: clusters(n, m).slice(0, MAX_SPOTS) });
 }
 // Demand without room: a zone that wants to grow but has no open lot left.
 if ([...a.utilityNetworks.values()].some(u => u.capacity > u.demand)) for (const z of ZONES) {
  const dem = demandOf(sim.demand, z);
  if (zoned[z] && !open[z] && dem > GROW_MIN_DEMAND && !out.some(b => b.zone === z && b.key === 'utility')) {
   const m = new Uint8Array(N); for (let i = 0; i < N; i++) if (city.zones[i] === z && !city.roads[i]) m[i] = 1;
   out.push({ key: 'space', zone: z, title: zh`${short(z)}需求 +${dem.toFixed(2)}，但已无可建空地`, hint: zh`在道路两侧再划${ZONE_NAME[z]}`, count: 1, spots: clusters(n, m).slice(0, MAX_SPOTS) });
  }
 }
 // Homes: workers who cannot reach any job, too few jobs, long commutes, and thin services keeping homes half empty.
 const emp = a.traffic.employment, by: Record<'cutoff' | 'stranded' | 'noJob' | 'commute' | 'service', { spots: Spot[]; count: number }> = {
  cutoff: { spots: [], count: 0 }, stranded: { spots: [], count: 0 }, noJob: { spots: [], count: 0 }, commute: { spots: [], count: 0 }, service: { spots: [], count: 0 },
 };
 for (const b of city.buildings.values()) {
  const z = ZONE_OF[b.kind]; if (!housesPeople(z)) continue;
  const h = emp.homes.get(b.id), at = b.y*n+b.x, spot = (tiles: number): Spot => ({ x: b.x, y: b.y, w: b.w, d: b.d, tx: b.x, ty: b.y, id: b.id, tiles });
  if (h?.jobless && (h.gap === 'noRoad' || h.gap === 'noRoute')) { by.stranded.spots.push(spot(h.jobless)); by.stranded.count += h.jobless; }
  else if (h?.jobless && h.gap === 'noJob') { by.noJob.spots.push(spot(h.jobless)); by.noJob.count += h.jobless; }
  if (h && h.workers > h.jobless && isFinite(h.minutes) && h.minutes > LONG_COMMUTE) { by.commute.spots.push(spot(Math.round(h.minutes))); by.commute.count++; }
  if (buildingEntry(a.entry, n, b) < 0) { by.cutoff.spots.push(spot(1)); by.cutoff.count++; }
  const c = a.coverage;
  if ((b.occ ?? 1) < .6 && c.utility[at] > 0 && Math.min(c.police[at], c.fire[at], c.school[at], c.clinic[at]) < LOW_COVER) { by.service.spots.push(spot(1)); by.service.count++; }
 }
 const add = (key: BlockerKey, title: string, hint: string) => { const g = by[key as keyof typeof by]; if (g.count) out.push({ key, title, hint, count: g.count, spots: g.spots.sort((p, q) => q.tiles-p.tiles).slice(0, MAX_SPOTS) }); };
 add('cutoff', zh`${by.cutoff.count} 栋住宅不通城外，不会有新居民搬入`, zh('把这片路网接到地图边缘的道路上'));
 add('stranded', zh`${by.stranded.count} 名劳动力到不了任何岗位`, zh('把住宅的道路接到商业 / 工业区'));
 add('noJob', zh`岗位不足：${by.noJob.count} 名劳动力待业`, zh('可达岗位已满：增建商业 / 工业区'));
 add('commute', zh`${by.commute.count} 栋住宅通勤超过 ${LONG_COMMUTE} 分钟`, zh('在附近设岗位，或加修道路分流'));
 add('service', zh`${by.service.count} 栋住宅入住不足且缺少服务覆盖`, zh('派出所、消防站、小学、诊所覆盖不足会压低满意度和入住率'));
 for (const k of CHAINS) chainBlockers(k, a[k.id], a.rawInTransit, city, sim.money ?? 1, out);
 const weight = (b: Blocker) => b.key === 'plantFull' ? 1e9 : b.key === 'space' ? 1e8 : b.count;
 return out.sort((p, q) => weight(q)-weight(p) || p.title.localeCompare(q.title));
}
// One commodity chain (#53, #103): residents short of it, shops out of stock, processors without raw material, and goods bought
// from outside. Each hint names the weakest stage of the networks involved, the same causes as the building card.
const SHORT = .95;
function chainBlockers(k: (typeof CHAINS)[number], f: ChainBalance, waiting: ExtraRaw, city: City, money: number, out: Blocker[]) {
 const hungry: Spot[] = [], goods: Spot[] = [], crops: Spot[] = [], shops: Spot[] = [], short = new Set<ChainGroup>(), w = k.words;
 const enRoute = new Set<ChainGroup>();
 let unfed = 0;
 for (const [id, share] of f.share) {
  const b = city.buildings.get(id); if (!b) continue;
  const g = f.groups[f.group.get(id)!], r = f.role.get(id)!, spot = (tiles: number): Spot => ({ x: b.x, y: b.y, w: b.w, d: b.d, tx: b.x, ty: b.y, id, tiles });
  if (r.need) { if (share < SHORT) { const n = Math.round(r.need*(1-share)); unfed += n; hungry.push(spot(n)); short.add(g); } }
  else if (r.retail) { if (share < SHORT) goods.push(spot(1)); if (g.imported > 0) shops.push(spot(1)); }
  else if (r.proc && share < SHORT) {
   if (waiting.get(id)?.[k.id]) enRoute.add(g); else crops.push(spot(1));
  }
 }
 const top = (l: Spot[]) => l.sort((p, q) => q.tiles-p.tiles).slice(0, MAX_SPOTS), gs = [...short];
 const stage = (gl: ChainGroup[]) => {
  if (gl.some(g => enRoute.has(g))) return zh('原料还在路上，货车到厂后开始加工');
  const t = gl.reduce((s, g) => ({ raw: s.raw+g.raw, proc: s.proc+g.proc }), { raw: 0, proc: 0 });
  return !k.raw || t.raw > t.proc ? zh`加工跟不上：增建${w.procSite}（${w.procZone}）` : zh`缺${w.raw}：划${w.rawZone}`;
 };
 if (unfed) {
  const hint = !gs.some(supplyShort) ? zh`附近商店不够，居民买不到${w.name}：增建商业区`
   : gs.some(g => !g.outside) ? zh`路网不通城外，${w.name}只能本地产：${stage(gs)}，或把道路修到地图边缘以进口`
   : money <= 0 ? zh`城市资金为负，进口不起${w.name}：先止住亏损（税率、预算）` : stage(gs);
  out.push({ key: k.keys.short as BlockerKey, title: zh`${unfed} 名居民${w.short}`, hint, count: unfed, spots: top(hungry) });
 }
 if (goods.length) out.push({ key: k.keys.stock as BlockerKey, title: zh`${goods.length} 家商店缺${w.goods}`, hint: stage(f.groups), count: goods.length, spots: top(goods) });
 if (crops.length) out.push({ key: k.keys.raw as BlockerKey, title: zh`${crops.length} 座${w.procSite}缺${w.raw}`, hint: k.raw ? zh`在同一路网划${w.rawZone}；连通城外可进口${w.raw}` : zh`${w.raw}只能从城外运来：把这片路网接到地图边缘`, count: crops.length, spots: top(crops) });
 const s = f.stats;
 if (s.imported >= 1) out.push({ key: k.keys.imports as BlockerKey, title: zh`每天进口${w.goods} ${Math.round(s.imported)} ${w.unit}（每月约 ¥${Math.round(s.imported*k.price.goodIn*30)}）`,
  hint: zh`本地自给更省钱：${stage(f.groups.filter(g => g.imported > 0))}`, count: Math.round(s.imported), spots: top(shops) });
}
// Why one empty zoned tile is (not) growing, for the lot card. Same rules as growthBlockers.
export function inspectLot(city: City, sim: Pick<SimState, 'demand'>, a: AnalysisView | null, x: number, y: number) {
 const n = city.size, i = y*n+x, z = city.zones[i] as Zone;
 if (!z || city.cells[i] || city.roads[i]) return null;
 const title = zh`${ZONE_NAME[z]} · 空地`;
 if (!a) return { title, zone: z, reasons: [zh('正在统计…')], ok: false };
 const b = lotBlock(city, a, sim, i), dem = demandOf(sim.demand, z);
 const food = lotFood(city, a, x, y), more = food ? [food] : [];
 if (a.shopping.missing.size) {
  const access = roadAccess(city, ROAD_REACH), motorAccess = city.roads.includes(4) ? roadAccess(city, ROAD_REACH, motorRoad) : access;
  const nearby = shoppingCatchment(city, access, a.shopping.missing, motorAccess).get(i) ?? 0;
  if (nearby) more.push(shoppingShortage(nearby));
 }
 if (!b) return { title, zone: z, reasons: [dem <= GROW_MIN_DEMAND
  ? zh`附近商店供不应求，等待开发`
  : zh`条件已满足，等待开发（需求 +${dem.toFixed(2)}，越高长得越快）`, ...more], ok: true };
 const [t, hint] = LOT_TEXT[b](z);
 return { title, zone: z, reasons: [`${t}${b === 'demand' ? zh`（当前 ${dem >= 0 ? '+' : ''}${dem.toFixed(2)}）` : ''}${COLON}${hint}`, ...more], ok: false };
}
// The food chain on the lot card (#59): what the lot's road network is short of, and whether this lot's zone is the fix.
// Same gaps the demand pulls on (chainGaps); null when the network feeds itself or nobody there needs food yet.
export const lotFood = (city: City, a: AnalysisView, x: number, y: number) => lotChain(FOOD_CHAIN, a.food, city, x, y);
export function lotChain(k: Commodity, bal: ChainBalance, city: City, x: number, y: number): string | null {
 const n = city.size, z = city.zones[y*n+x] as Zone;
 let road = -1;
 for (let r = 0; r <= ROAD_REACH && road < 0; r++) for (let dy = -r; dy <= r && road < 0; dy++) for (let dx = -r; dx <= r; dx++) {
  if (Math.abs(dx)+Math.abs(dy) !== r) continue;
  const tx = x+dx, ty = y+dy; if (tx >= 0 && ty >= 0 && tx < n && ty < n && city.roads[ty*n+tx]) { road = ty*n+tx; break; }
 }
 if (road < 0) return null;
 const comp = roadComponents(city)[road], g = bal.groups.find(g => g.comp === comp);
 if (!g || g.need <= 0) return null;
 const gap = chainGaps(k, g), worst = Math.max(gap.retail, gap.raw, gap.proc), w = k.words;
 if (worst <= 0) return null;
 const sells = z === 2 || z === 6;
 if (gap.retail === worst) return sells ? zh`这片路网的商店不够，居民买不到足够的${w.name}：这块地长出商店正好补上` : zh`这片路网缺商店，居民买不到足够的${w.name}：附近划商业区`;
 if (k.raw && gap.raw === worst) return z === k.raw.zone ? zh`这片路网缺${w.raw}：${w.rawSite}在这里会长得更快` : zh`这片路网缺${w.rawSite}（${w.raw} ${Math.round(g.raw)} / 需要 ${Math.round(g.need)} ${w.unit}）：附近划${w.rawZone}`;
 if (!k.raw) return z === k.proc.zone ? zh`这片路网的${w.procSite}不够：${w.procSite}在这里会长得更快` : zh`这片路网缺${w.procSite}（能组装 ${Math.round(g.proc)} / 需要 ${Math.round(g.need)} ${w.unit}）：附近划${w.procZone}`;
 return z === k.proc.zone ? zh`这片路网的${w.procSite}加工不过来：${w.procSite}在这里会长得更快` : zh`这片路网缺${w.procSite}（能加工 ${Math.round(g.proc)} / ${w.raw} ${Math.round(g.raw)} ${w.unit}）：附近划${w.procZone}`;
}
/** Next / previous index in a list of n, wrapping. */
export const cycle = (i: number, n: number, dir: 1 | -1) => n ? ((i+dir)%n+n)%n : 0;
/** Camera that puts a spot's centre in the middle of the visible area (view: the screen rect not covered by bars and docks),
 * zoomed in to at least minZoom so a target found from far out is big enough to see. */
export function centerOn(spot: Pick<Spot, 'x' | 'y' | 'w' | 'd'>, view: { x0: number; y0: number; x1: number; y1: number }, zoom: number, minZoom = .9, project = iso) {
 const z = Math.max(zoom, minZoom), q = project(spot.x+spot.w/2, spot.y+spot.d/2);
 return { x: (view.x0+view.x1)/2-q.x*z, y: (view.y0+view.y1)/2-q.y*z, zoom: z };
}
