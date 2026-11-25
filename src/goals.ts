// Mid-game goals and soft city events (#31). Pure: no DOM. Goals unlock after population milestones
// and ask for commute / books / greenery — not more people. Claiming is idempotent.
import { zh } from './i18n';
import { WATER, type City } from './core';
import { nearWater, openCount, startBlocks } from './terrain';
import type { SimState } from './sim';
import { LANDMARK_KINDS, landmarkIn } from './landmarks';

export type GoalId = 'commute' | 'books' | 'green' | 'waterfront' | 'frontier' | 'metro' | 'landmarks';
export type GoalDef = {
 id: GoalId;
 name: string;
 /** Milestone index that must already be reached before the goal opens. */
 need: number;
 reward: number;
 /** Visual city upgrade when claimed (rooftop gardens on tall houses). */
 facade?: boolean;
 line: string;
 hint: string;
 ready: (city: City, s: SimState) => boolean;
};

const treesAndParks = (city: City) => {
 let trees = 0, parks = 0;
 for (const b of city.buildings.values()) {
  if (b.kind === 'tree' && !b.wild) trees++;
  else if (b.kind === 'park' || b.kind === 'citypark') parks++; // a city park (#78) is a park too
 }
 return { trees, parks };
};

export const GOALS: GoalDef[] = [
 {
  id: 'commute', name: zh('畅通街区'), need: 3, reward: 4000,
  line: zh('上班的路变短了，傍晚回家也不那么累。'),
  hint: zh('街区（400 人）后：平均通勤 ≤ 8，且有人在岗。'),
  ready: (_c, s) => s.employed > 0 && s.commute > 0 && s.commute <= 8,
 },
 {
  id: 'books', name: zh('经营稳健'), need: 4, reward: 6000,
  line: zh('账本连续几个月收支相抵，市库终于松了一口气。'),
  hint: zh('城区（1000 人）后：近 3 个月税收都不低于维护。'),
  ready: (_c, s) => {
   const h = s.history.slice(-3);
   return h.length >= 3 && h.every(p => p.income >= p.upkeep);
  },
 },
 {
  id: 'green', name: zh('绿意满城'), need: 3, reward: 5000, facade: true,
  line: zh('街心公园与银杏连成一片，楼顶也悄悄多了花箱。'),
  hint: zh('街区后：至少 3 座公园，且树木 ≥ 40（或居民每 25 人一棵）。'),
  ready: (c, s) => {
   const { trees, parks } = treesAndParks(c);
   const need = Math.max(40, Math.ceil(s.pop / 25));
   return parks >= 3 && trees >= need;
  },
 },
 // Late nodes (#58): 河港 / 新城 / 都会 each open one goal about the new map — the water, the bought land, the buses.
 {
  id: 'waterfront', name: zh('临水人家'), need: 6, reward: 8000,
  line: zh('河边的窗台上晒着被子，桥上傍晚总有人停下来看水。'),
  hint: zh('河港（3000 人）后：至少 1 座桥，且水边 4 格内有 30 栋以上住宅。'),
  ready: c => { const w = waterfront(c); return w.bridges >= 1 && w.homes >= WATERFRONT_HOMES; },
 },
 {
  id: 'frontier', name: zh('新城拓荒'), need: 7, reward: 10000,
  line: zh('城市越过了最初的四块地，新街区的灯一盏盏亮起来。'),
  hint: zh('新城（5000 人）后：开放 8 块以上的地，且一半以上的住宅建在开局那 2×2 块之外。'),
  ready: c => openCount(c) >= 8 && outsideShare(c) >= .5,
 },
 {
  id: 'metro', name: zh('都会通勤'), need: 8, reward: 12000,
  line: zh('早高峰的公交一辆接一辆，站台上的人都认识司机。'),
  hint: zh('都会（8000 人）后：至少 3 条公交线，且每天乘客不少于居民的 10%。'),
  ready: (_c, s) => s.lines.length >= 3 && s.riders >= s.pop*.1,
 },
 // #78: the three landmarks (landmarks.ts), one per late milestone.
 {
  id: 'landmarks', name: zh('三座地标'), need: 8, reward: 15000,
  line: zh('灯塔、美术馆和电视塔都立起来了，明信片上的梦城终于有了样子。'),
  hint: zh('都会（8000 人）后：建成河港灯塔、梦城美术馆和电视塔。'),
  ready: c => LANDMARK_KINDS.every(k => landmarkIn(c, k)),
 },
];

export const WATERFRONT_HOMES = 30;
/** Bridges (road tiles on water) and homes within 4 tiles of water. */
export function waterfront(city: City) {
 let bridges = 0, homes = 0;
 for (let i = 0; i < city.terrain.length; i++) if (city.terrain[i] === WATER && city.roads[i]) bridges++;
 if (!bridges) return { bridges, homes };
 const near = nearWater(city, 4);
 for (const b of city.buildings.values()) if (b.kind === 'home' && near[b.y*city.size+b.x] > 0) homes++;
 return { bridges, homes };
}
/** Share of homes standing outside the middle 2×2 start blocks. */
export function outsideShare(city: City) {
 const start = new Set(startBlocks(city.size));
 let all = 0, out = 0;
 for (const b of city.buildings.values()) if (b.kind === 'home') { all++; if (!start.has(city.blockOf(b.x, b.y))) out++; }
 return all ? out/all : 0;
}

/** What a claimed goal tells the UI: plain data only, so it can cross postMessage (GoalDef carries a ready() function). */
export type GoalNote = { id: GoalId; name: string; line: string; reward: number; facade: boolean };
export const goalNote = (g: GoalDef): GoalNote => ({ id: g.id, name: g.name, line: g.line, reward: g.reward, facade: !!g.facade });

export function openGoals(s: SimState): GoalDef[] {
 if (s.scenario) return [];
 return GOALS.filter(g => s.milestone >= g.need && !s.goalsDone.includes(g.id));
}

export function readyGoals(city: City, s: SimState): GoalDef[] {
 return openGoals(s).filter(g => g.ready(city, s));
}

/** Claim every ready goal once. Returns newly claimed defs (order stable). */
export function claimReadyGoals(city: City, s: SimState): GoalDef[] {
 const got: GoalDef[] = [];
 for (const g of readyGoals(city, s)) {
  if (s.goalsDone.includes(g.id)) continue;
  s.goalsDone = [...s.goalsDone, g.id];
  if (!s.free) s.money += g.reward; // free build (#84): no rewards
  if (g.facade) s.facade = 1;
  got.push(g);
 }
 return got;
}

// Mood from an event or a festival: happiness itself is recomputed from the map every day, so a lift goes into sim.moodBoost
// instead, which step() lays on top of the day's happiness and lets fade (PR #43 review). Capped so it stays a nudge.
// The city events themselves live in events.ts (#82).
export const MOOD_BOOST_MAX = .1;

export const DEFAULT_CITY_NAME = '未命名街区';
export const DEMO_CITY_NAME = '银杏街区';
// Names the game gives a city, stored in Chinese whatever the language so they show in the player's language.
export const CHALLENGE_CITY_NAMES: Record<string, string> = { island: '河心岛', nosmoke: '没有烟囱', shoestring: '小本经营', coast: '窄长海岸', buses: '公交之城' };
export const SCENARIO_NAMES = {
 smoke: '煤烟散去之后', islands: '潮声群岛', academy: '银杏学园都市', spring: '老街的春天', harbor: '坡道上的海港町',
} as const;
const GIVEN_NAMES = new Set([DEFAULT_CITY_NAME, DEMO_CITY_NAME, ...Object.values(CHALLENGE_CITY_NAMES), ...Object.values(SCENARIO_NAMES)]);
export const cityShown = (name: string) => GIVEN_NAMES.has(name) ? zh(name) : name;
export function normalizeCityName(raw: string): string {
 const t = raw.replace(/\s+/g, ' ').trim().slice(0, 24);
 return t || DEFAULT_CITY_NAME;
}
