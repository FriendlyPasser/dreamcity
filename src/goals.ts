// Mid-game goals and soft city events (#31). Pure: no DOM. Goals unlock after population milestones
// and ask for commute / books / greenery — not more people. Claiming is idempotent.
import { WATER, type City } from './core';
import { nearWater, openCount, startBlocks } from './terrain';
import type { SimState } from './sim';

export type GoalId = 'commute' | 'books' | 'green' | 'waterfront' | 'frontier' | 'metro';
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
  if (b.kind === 'tree') trees++;
  else if (b.kind === 'park') parks++;
 }
 return { trees, parks };
};

export const GOALS: GoalDef[] = [
 {
  id: 'commute', name: '畅通街区', need: 3, reward: 4000,
  line: '上班的路变短了，傍晚回家也不那么累。',
  hint: '街区（400 人）后：平均通勤 ≤ 8，且有人在岗。',
  ready: (_c, s) => s.employed > 0 && s.commute > 0 && s.commute <= 8,
 },
 {
  id: 'books', name: '经营稳健', need: 4, reward: 6000,
  line: '账本连续几个月收支相抵，市库终于松了一口气。',
  hint: '城区（1000 人）后：近 3 个月税收都不低于维护。',
  ready: (_c, s) => {
   const h = s.history.slice(-3);
   return h.length >= 3 && h.every(p => p.income >= p.upkeep);
  },
 },
 {
  id: 'green', name: '绿意满城', need: 3, reward: 5000, facade: true,
  line: '街心公园与银杏连成一片，楼顶也悄悄多了花箱。',
  hint: '街区后：至少 3 座公园，且树木 ≥ 40（或居民每 25 人一棵）。',
  ready: (c, s) => {
   const { trees, parks } = treesAndParks(c);
   const need = Math.max(40, Math.ceil(s.pop / 25));
   return parks >= 3 && trees >= need;
  },
 },
 // Late nodes (#58): 河港 / 新城 / 都会 each open one goal about the new map — the water, the bought land, the buses.
 {
  id: 'waterfront', name: '临水人家', need: 6, reward: 8000,
  line: '河边的窗台上晒着被子，桥上傍晚总有人停下来看水。',
  hint: '河港（3000 人）后：至少 1 座桥，且水边 4 格内有 30 栋以上住宅。',
  ready: c => { const w = waterfront(c); return w.bridges >= 1 && w.homes >= WATERFRONT_HOMES; },
 },
 {
  id: 'frontier', name: '新城拓荒', need: 7, reward: 10000,
  line: '城市越过了最初的四块地，新街区的灯一盏盏亮起来。',
  hint: '新城（5000 人）后：开放 8 块以上的地，且一半以上的住宅建在开局那 2×2 块之外。',
  ready: c => openCount(c) >= 8 && outsideShare(c) >= .5,
 },
 {
  id: 'metro', name: '都会通勤', need: 8, reward: 12000,
  line: '早高峰的公交一辆接一辆，站台上的人都认识司机。',
  hint: '都会（8000 人）后：至少 3 条公交线，且每天乘客不少于居民的 10%。',
  ready: (_c, s) => s.lines.length >= 3 && s.riders >= s.pop*.1,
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

export const goalById = (id: string) => GOALS.find(g => g.id === id);
/** What a claimed goal tells the UI: plain data only, so it can cross postMessage (GoalDef carries a ready() function). */
export type GoalNote = { id: GoalId; name: string; line: string; reward: number; facade: boolean };
export const goalNote = (g: GoalDef): GoalNote => ({ id: g.id, name: g.name, line: g.line, reward: g.reward, facade: !!g.facade });

export function openGoals(s: SimState): GoalDef[] {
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
  s.money += g.reward;
  if (g.facade) s.facade = 1;
  got.push(g);
 }
 return got;
}

// Soft events: rare, healing, two choices. Frequency ~ every 90+ days, ~18% at month end.
export type SoftEventId = 'neighbor' | 'rain_day' | 'market';
export type SoftEvent = {
 id: SoftEventId;
 title: string;
 body: string;
 choices: { id: string; label: string; note: string; apply: (s: SimState) => void }[];
};

// Mood from an event: happiness itself is recomputed from the map every day, so a choice adds to sim.moodBoost instead, which
// step() lays on top of the day's happiness and lets fade (PR #43 review). Capped so events stay a nudge.
export const MOOD_BOOST_MAX = .1;
const boost = (s: SimState, v: number) => { s.moodBoost = Math.min(MOOD_BOOST_MAX, s.moodBoost + v); };

export const SOFT_EVENTS: SoftEvent[] = [
 {
  id: 'neighbor', title: '邻里小聚',
  body: '几户人家想在街口摆一张长桌，分享刚烤好的面包。要不要帮他们挪开路边的花箱？',
  choices: [
   { id: 'help', label: '帮忙布置', note: '邻里多了笑声。', apply: s => { boost(s, .04); } },
   { id: 'quiet', label: '保持安静', note: '大家各自安静地过了一晚。', apply: s => { boost(s, .01); } },
  ],
 },
 {
  id: 'rain_day', title: '一场小雨',
  body: '春雨打湿了银杏叶。有人提议把长椅擦干，也有人想干脆发一把伞给路人。',
  choices: [
   { id: 'benches', label: '擦干长椅', note: '公园又坐满了人。', apply: s => { boost(s, .03); } },
   { id: 'umbrellas', label: '分发雨伞', note: '花了一点钱，换来几句谢谢。', apply: s => { s.money -= 200; boost(s, .05); } },
  ],
 },
 {
  id: 'market', title: '周末市集',
  body: '商户想在大道旁办一场小市集。人多一点会吵，但也能让空铺热闹起来。',
  choices: [
   { id: 'host', label: '办起来', note: '市集带来一点额外税收。', apply: s => { s.money += 500; boost(s, .02); } },
   { id: 'skip', label: '下次再说', note: '街道保持平日的节奏。', apply: s => {} },
  ],
 },
];

export const softById = (id: string) => SOFT_EVENTS.find(e => e.id === id);

/** Maybe queue a soft event at month end. `roll` / `pick` come from the sim RNG (0..1). */
export function maybeQueueSoftEvent(s: SimState, roll: number, pickRoll: number): SoftEvent | null {
 if (s.pendingEvent) return null;
 if (s.day - s.eventDay < 90) return null;
 // ~18% once the cooldown clears.
 if (roll > 0.18) return null;
 const pick = SOFT_EVENTS[Math.floor(pickRoll * SOFT_EVENTS.length) % SOFT_EVENTS.length];
 s.pendingEvent = pick.id;
 return pick;
}

export function resolveSoftEvent(s: SimState, choiceId: string): { ok: boolean; note?: string } {
 if (!s.pendingEvent) return { ok: false };
 const ev = softById(s.pendingEvent);
 if (!ev) { s.pendingEvent = null; return { ok: false }; }
 const ch = ev.choices.find(c => c.id === choiceId);
 if (!ch) return { ok: false };
 ch.apply(s);
 s.pendingEvent = null;
 s.eventDay = s.day;
 return { ok: true, note: ch.note };
}

export const DEFAULT_CITY_NAME = '未命名街区';
export function normalizeCityName(raw: string): string {
 const t = raw.replace(/\s+/g, ' ').trim().slice(0, 24);
 return t || DEFAULT_CITY_NAME;
}
