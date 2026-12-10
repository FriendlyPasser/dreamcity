import { residentsOf, housesPeople, MAP_SIZE, BLOCK, WATER, TERRACE1, TERRACE2, ZONE_OF, type AgeShare, type Building, type City, type Kind } from './core';
import { zh } from './i18n';
import { createBareCity, noise1 } from './terrain';
import { buildingAccess, roadAccess, roadComponents } from './traffic';
import { sideTouches } from './freight';
import { workingUniversity } from './university';
import { nurseryCoverage } from './neighborhood';
import { readAge } from './age';
import { census, computeDemand, footprintPollution, newState, POLLUTED_LOT, seedRawSupplies, seedWorkshopFleet, type Analysis, type SimState } from './sim';
import { levelFor } from './progress';
import { SCENARIO_NAMES } from './goals';

export type ScenarioId = keyof typeof SCENARIO_NAMES;
type Goal = { text: string; met: (city: City, s: SimState, a: Analysis) => boolean };
type Scenario = { introduction: string; goals: readonly [Goal, Goal] };
export const scenarioName = (id: ScenarioId) => zh(SCENARIO_NAMES[id]);

const buildings = (c: City, kind: Kind) => [...c.buildings.values()].filter(b => b.kind === kind);
const homes = (c: City) => [...c.buildings.values()].filter(b => housesPeople(ZONE_OF[b.kind]) && residentsOf(b) > 0);
function lot(c: City, kind: Kind, x: number, y: number, age?: AgeShare) {
 const b = c.place(kind, x, y, (x+y)%5, (x+2*y)%4);
 if (!b || !c.openRect(x, y, x+b.w-1, y+b.d-1)) throw new Error(`Invalid scenario lot: ${kind} at ${x},${y}`);
 if (age) { b.age = [...age]; b.occ = .85; }
 for (let j = y; j < y+b.d; j++) for (let i = x; i < x+b.w; i++) c.zones[j*c.size+i] = ZONE_OF[kind];
 return b;
}
function road(c: City, x0: number, y0: number, x1: number, y1: number) {
 for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) c.roads[y*c.size+x] = 1;
}
function openAt(c: City, x: number, y: number) { c.open[c.blockOf(x,y)] = 1; }

function inland(c: City, id: 'smoke' | 'academy' | 'spring') {
 const m = c.size/2, y = m-1;
 road(c,m-18,y,m+16,y); road(c,m-12,m-10,m-12,m+7); road(c,m+10,m-8,m+10,m+6); road(c,m-12,m+5,m+10,m+5);
 lot(c,'utility',m-4,y-2); lot(c,'garbage',m-8,m+6); lot(c,'shop',m-16,m+1);
 lot(c,'shop',m-2,id==='academy' ? m+4 : m+1); lot(c,'shop',m+11,m+1); lot(c,'shop',m+14,m+1);
 lot(c,'police',m-5,m+6); lot(c,'fire',m-2,m+6); lot(c,'park',m+1,m+6);
 const age: AgeShare | undefined = id === 'spring' ? [.06,.29,.65] : id === 'academy' ? [.08,.48,.44] : undefined;
 for (const x of [-11,-8,-5,0,3,6]) {
  const home = lot(c,'home',m+x,m+1,age);
  if (id!=='spring') home.occ = id==='smoke' ? .7 : .8;
 }
 if (id === 'smoke') {
  lot(c,'home',m-14,m+1).occ = .7;
  road(c,m-12,m-9,m+10,m-9);
  for (const x of [-10,-7]) lot(c,'factory',m+x,m-11).occ = .7;
  lot(c,'factory',m+3,m-11);
  lot(c,'factory',m,m-3); lot(c,'landfill',m+13,m-4);
  lot(c,'hospital',m+11,m+6); lot(c,'clinic',m-11,m+6); lot(c,'school',m+4,m+6);
  lot(c,'park',m-8,m+3); lot(c,'park',m+8,m+2);
 } else if (id === 'academy') {
  lot(c,'university',m,y-4); lot(c,'shop',m+6,y-1); lot(c,'school',m-14,m-7);
  lot(c,'clinic',m-11,m+6); lot(c,'lab',m+7,m+6); lot(c,'factory',m-14,m-10);
  lot(c,'school',m-8,y-2);
  for (const x of [-11,5,7]) lot(c,'tree',m+x,y-3);
 } else {
  lot(c,'shrine',m-14,y-2); lot(c,'bathhouse',m+11,y-2);
  lot(c,'park',m+4,m+6); lot(c,'shop',m+7,m+4); lot(c,'lab',m+7,m+6);
  lot(c,'school',m-14,m-7);
  lot(c,'school',m-8,y-2); lot(c,'lab',m-2,y-2); lot(c,'forest',m+11,m+4);
  lot(c,'police',m+1,y-2); lot(c,'fire',m+8,y-4); lot(c,'park',m+8,m+2);
  for (const x of [-10,-6,5,7]) lot(c,'cottage',m+x,y-2,age);
 }
}

const shores = (m: number) => [[m-26,m-10], [m-4,m+7], [m+14,2*m-1]] as const;
function archipelago(c: City) {
 const m = c.size/2, n = c.size, wave = noise1(2332, 9);
 c.terrain.fill(WATER);
 c.roads.fill(0);
 for (const [k,[left,right]] of shores(m).entries()) {
  for (let x = left; x <= right; x++) {
   const offset = Math.round(2*wave(x)), h = k===2 ? 12 : 9;
   for (let y = m-h+offset; y <= m+h+offset; y++) c.terrain[y*n+x] = 0;
  }
  road(c,left,m,right,m);
  if (k===2) { openAt(c,m+BLOCK,m); openAt(c,m+BLOCK,m-1); }
  const x = k===0 ? right-1 : left;
  lot(c,'pier',x,m+1); lot(c,'utility',left+3,m-2);
  lot(c,'home',left+6,m+1).occ = .8;
  lot(c,'shop',left+7,m-1); lot(c,'park',left+3,m+1);
  road(c,left+2,m,left+2,m+5);
  lot(c,'farm',left+6,m-4).occ = .3; lot(c,'factory',left+4,m-4);
  for (let y = m+5; y <= m+7; y++) c.roads[y*n+left+2] = 3;
  lot(c,'depot',left+3,m+6);
  lot(c,'fire',left+3,m+4); lot(c,'police',left+8,m-3);
  lot(c,'shop',left+9,m-1); lot(c,'school',left+8,m+1);
  lot(c,'garbage',left+10,m+1); lot(c,'clinic',left+10,m-3);
 }
}

function harbor(c: City) {
 const n = c.size, m = n/2, wave = noise1(2335, 11);
 const x = n-21;
 for (let i = 0; i < n; i++) {
  const offset = i >= n-BLOCK ? 0 : Math.round(3*wave(i));
  for (let y = 0; y < n; y++) c.terrain[y*n+i] = y >= m+9+offset ? WATER : y < m-7+offset ? TERRACE2 : y < m-2+offset ? TERRACE1 : 0;
 }
 for (const y of [m-1,m,m+8]) { openAt(c,n-1,y); openAt(c,n-BLOCK-1,y); }
 road(c,x,m-12,x,m+2); road(c,x,m-9,n-1,m-9); road(c,x,m-5,n-10,m-5);
 road(c,n-12,m+6,n-3,m+6); road(c,n-12,m+3,n-12,m+6);
 lot(c,'station',n-3,m+1); lot(c,'pier',n-5,m+7); lot(c,'utility',n-10,m+1);
 lot(c,'home',x+1,m-11); lot(c,'home',x+4,m-11); lot(c,'home',x+1,m-7); lot(c,'home',x+6,m-7);
 lot(c,'shop',x+3,m-4); lot(c,'shrine',x+5,m-4); lot(c,'park',x+1,m+1);
 lot(c,'shop',x+4,m-8); lot(c,'shop',x+7,m-8); lot(c,'shop',x+10,m-8);
 lot(c,'lab',n-10,m-11); lot(c,'factory',n-7,m-11); lot(c,'lab',n-4,m-11);
 lot(c,'school',x+7,m-11); lot(c,'fire',x-2,m-11); lot(c,'police',x-2,m-7);
 lot(c,'clinic',x-2,m+1); lot(c,'garbage',x+1,m-4);
}

const bridgeDistricts = (c: City) => {
 const n = c.size, comp = roadComponents(c), islands = shores(n/2);
 const all = (1 << islands.length)-1, districts = new Map<number, number>();
 for (const [island,[left,right]] of islands.entries()) {
  for (let y = 0; y < n; y++) for (let x = left; x <= right; x++) {
   const i = y*n+x, component = comp[i];
   if (component < 0 || c.terrain[i] === WATER) continue;
   const mask = (districts.get(component) ?? 0) | (1 << island);
   if (mask === all) return true;
   districts.set(component,mask);
  }
 }
 return false;
};
const connectedPorts = (c: City) => {
 const road = roadAccess(c, 3), comp = roadComponents(c);
 const component = (b: Building) => comp[buildingAccess(c,b,road)] ?? -1;
 const rail = new Set(buildings(c,'station').map(component).filter(k => k >= 0));
 return buildings(c,'pier').some(b => rail.has(component(b)));
};
const cleanHousing = (c: City, a: Analysis) => {
 const occupied = homes(c);
 return occupied.reduce((n,b) => n + residentsOf(b),0) >= 100 &&
  occupied.every(b => footprintPollution(a.pollution,c.size,b) < POLLUTED_LOT);
};
const familyCare = (c: City, s: SimState, a: Analysis) => {
 if (s.funding.childcare === 'none' || s.austerity.active) return false;
 const nursery = nurseryCoverage(c);
 return homes(c).some(b => {
  const i = b.y*c.size+b.x;
  return a.coverage.clinic[i] > 0 && (nursery.get(i) ?? 0) > 0;
 });
};
const near = (a: Building, b: Building, distance: number) => Math.abs(a.x-b.x)+Math.abs(a.y-b.y) <= distance;
const campusHomes = (c: City, a: Analysis, u = workingUniversity(c)) =>
 !!u && homes(c).filter(b => near(b,u,12) && readAge(b)[2]<=.2 && (a.library.get(b.y*c.size+b.x) ?? 0)>0).length >= 3;
const campusTram = (c: City, a: Analysis) => {
 const u = workingUniversity(c);
 return !!u && campusHomes(c,a,u) && a.transit.plan.lines.some(l => l.ok && l.kind==='tram' && l.stops.length>=3 &&
  l.stops.some(id => { const stop = c.buildings.get(id); return !!stop && near(stop,u,8); }));
};
const islandFerry = (c: City, a: Analysis) => a.transit.plan.lines.some(l => l.ok && l.kind==='ferry' &&
 shores(c.size/2).every(([lo,hi]) => l.stops.some(id => { const x = c.buildings.get(id)?.x ?? -1; return x>=lo && x<=hi; })));

export const SCENARIOS: Record<ScenarioId, Scenario> = {
 smoke: { introduction: zh('工坊包围着住宅，填埋场就在街边。账本入不敷出，街坊们想换一种活法。'), goals: [
  { text: zh('让至少 100 位居民住在低污染住宅里，全城住宅的污染低于 20%。'), met: (c,_s,a) => cleanHousing(c,a) },
  { text: zh('保持住宅空气清洁，开出林场、科技厂房和城市公园，并让一个月的收入覆盖开支。'), met: (c,s,a) =>
   s.day%30===0 && s.lastIncome>=s.lastUpkeep && cleanHousing(c,a) &&
   (['forest','lab'] as const).every(k => buildings(c,k).some(b => a.dist[b.y*c.size+b.x]<=3)) &&
   buildings(c,'citypark').some(b => sideTouches(b.x,b.y,b.w,b.d,(x,y) => c.road(x,y))) },
 ] },
 islands: { introduction: zh('三座岛隔水相望。码头都修好了，但还没有一班船，也没有一座桥。'), goals: [
  { text: zh('开通一条停靠三座岛的渡轮线路。'), met: (c,_s,a) => islandFerry(c,a) },
  { text: zh('保留渡轮，用跨海桥梁把三座岛的街道连成一片。'), met: (c,_s,a) => bridgeDistricts(c) && islandFerry(c,a) },
 ] },
 academy: { introduction: zh('老大学还在开课，附近住户却一年比一年年长。给年轻家庭留一片生活的街区。'), goals: [
  { text: zh('在运营的大学附近，让至少 3 栋以儿童和成年人为主的住宅（合计至少 80%）获得图书馆服务。'), met: (c,_s,a) => campusHomes(c,a) },
  { text: zh('保留学园住宅和图书馆服务，开通一条至少 3 站、经过大学附近的电车干线。'), met: (c,_s,a) => campusTram(c,a) },
 ] },
 spring: { introduction: zh('澡堂和神社还是老样子，孩子的笑声却越来越少。让老街成为年轻家庭愿意留下的地方。'), goals: [
  { text: zh('让保育园和诊所同时服务到居民，并在财政中启用育儿补贴。'), met: familyCare },
  { text: zh('保持育儿支持，等到一次年度结算中出生人数超过老年人口离开人数。'), met: (c,s,a) => s.popYear.day===s.day-1 && s.popYear.births>s.popYear.left && familyCare(c,s,a) },
 ] },
 harbor: { introduction: zh('坡上的住户看得见海。火车站已开门，客运码头却还隔着一段断路。'), goals: [
  { text: zh('修通客运码头与火车站之间的道路。'), met: connectedPorts },
  { text: zh('保持火车站与客运码头连通，单日接待至少 250 位游客。'), met: (c,s) => connectedPorts(c) && s.tourists>=250 },
 ] },
};
export const scenarioIds = Object.keys(SCENARIOS) as ScenarioId[];
export const isScenarioId = (id: unknown): id is ScenarioId => typeof id === 'string' && Object.hasOwn(SCENARIOS,id);

const STARTS = {
 smoke: { seed: 2331, money: 30000, level: 6, preset: 'plain' },
 islands: { seed: 2332, money: 42000, level: 6, preset: 'bay' },
 academy: { seed: 2333, money: 32000, level: 7, preset: 'plain' },
 spring: { seed: 2334, money: 28000, level: 2, preset: 'plain' },
 harbor: { seed: 2335, money: 36000, level: 6, preset: 'terrace' },
} as const;
export function createScenario(id: ScenarioId) {
 const { seed, money, level, preset } = STARTS[id];
 const city = createBareCity(MAP_SIZE, { preset, seed });
 if (id==='islands') archipelago(city);
 else if (id==='harbor') harbor(city);
 else inland(city,id);
 const sim = newState(seed), k = census(city, sim);
 sim.scenario = id; sim.cityName = SCENARIO_NAMES[id]; sim.money = money;
 sim.pop = k.pop; sim.jobs = k.jobs; sim.milestone = Math.max(level,levelFor(k.pop));
 sim.demand = computeDemand(k,sim.taxes,sim.happiness);
 seedRawSupplies(city, sim);
 if (id==='islands') seedWorkshopFleet(city, sim);
 if (id==='smoke') {
  sim.lastIncome = sim.ledger.tax = 180;
  sim.ledger.services = Math.round(k.serviceUpkeep); sim.ledger.roads = Math.round(k.roadUpkeep);
  sim.lastUpkeep = sim.ledger.services+sim.ledger.roads;
 }
 return { city, sim };
}

export function stepScenario(city: City, s: SimState, a: Analysis) {
 if (!s.scenario) return;
 if (SCENARIOS[s.scenario].goals[s.scenarioStage]?.met(city,s,a)) s.scenarioStage++;
}

export const scenarioCenter = (id: SimState['scenario'], size: number) =>
 id==='harbor' ? { x:size-14, y:size/2-1 } : undefined;
