// City events (#31, widened in #82 part two). At a month end, after a cooldown and a roll, the city may bring up one small event
// that fits the season and what the city has (snow, a harvest, a new bridge, the first bus). Each has two choices; whichever is
// picked leaves a trace on the map for a while (a market on that street, snowmen by the road), drawn by the presentation layer
// from sim.traces. Events roll on their own stream (sim.eventRng), never the simulation's rng.
import { zh } from './i18n';
import { WATER, ZONE_OF, housesPeople, residentsOf, type Building, type City } from './core';
import { readAge } from './age';
import { LARGE } from './large';
import { districtAges, districtKey } from './life';
import { hasShop } from './shops';
import { monthOf, seasonOf, type Season } from './seasons';
import { MOOD_BOOST_MAX } from './goals';
import { effectiveCoverage, roadDistance, serviceBudget, serviceCoverage, SERVICES, type SimState } from './sim';

export type TraceKind = 'table' | 'lamps' | 'benches' | 'umbrellas' | 'stalls' | 'poster' | 'snowman' | 'shovel' | 'crates' | 'stand'
 | 'ribbon' | 'lanterns' | 'bunting' | 'flowers' | 'mats' | 'chimes' | 'leaves' | 'leafpile' | 'boxes';
export const TRACE_KINDS: TraceKind[] = ['table', 'lamps', 'benches', 'umbrellas', 'stalls', 'poster', 'snowman', 'shovel', 'crates', 'stand', 'ribbon', 'lanterns', 'bunting', 'flowers', 'mats', 'chimes', 'leaves', 'leafpile', 'boxes'];
// A choice's mark on the map: what, on which tile, until which day.
export type Trace = { kind: TraceKind; at: number; until: number };
export const TRACE_DAYS = 20, MAX_TRACES = 6, EVENT_COOLDOWN = 60, EVENT_CHANCE = .35;
export type SoftEventId = 'neighbor' | 'rain_day' | 'market' | 'snow_day' | 'harvest' | 'bridge_open' | 'first_bus' | 'picnic' | 'cool_night' | 'leaves' | 'newcomers' | 'school_entry' | 'coming_age' | 'wedding' | 'golden_wedding';
export const AGE_EVENT = { schoolChildren: 24, ceremonyAdults: 60, grewUp: 8, weddingShare: .75, weddingAdults: 16, seniorShare: .45, seniors: 8 };
export type EventChoice = { id: string; label: string; note: string; trace: TraceKind; money?: number; mood?: number };
type Ctx = { city: City; s: SimState; n: number; season: Season };
export type SoftEvent = {
 id: SoftEventId; title: string; body: string;
 // once: comes at most once per city (it marks a first). spots: tiles where it could happen today; none means it cannot.
 once?: boolean; spots: (c: Ctx) => number[];
 choices: EventChoice[];
};

const lived = (b: Building) => housesPeople(ZONE_OF[b.kind]) && (b.occ ?? 1) > .3;
const each = (c: Ctx, test: (b: Building) => boolean) => { const out: Building[] = []; for (const b of c.city.buildings.values()) if (test(b)) out.push(b); return out; };
// A road tile touching the building's footprint (the street in front of it), or -1.
function streetBeside(c: Ctx, b: Building) {
 const { city, n } = c;
 for (let y = b.y-1; y <= b.y+b.d; y++) for (let x = b.x-1; x <= b.x+b.w; x++) {
  if (x < 0 || y < 0 || x >= n || y >= n || (x >= b.x && x < b.x+b.w && y >= b.y && y < b.y+b.d)) continue;
  if ((x === b.x-1 || x === b.x+b.w) && (y === b.y-1 || y === b.y+b.d)) continue; // corners do not touch
  if (city.roads[y*n+x]) return y*n+x;
 }
 return -1;
}
// An empty, open land tile next to the building (grass for a picnic), or -1.
function grassBeside(c: Ctx, b: Building) {
 const { city, n } = c;
 for (const [x, y] of [[b.x-1, b.y], [b.x+b.w, b.y], [b.x, b.y-1], [b.x, b.y+b.d]]) {
  if (x < 0 || y < 0 || x >= n || y >= n) continue;
  const i = y*n+x; if (!city.cells[i] && !city.roads[i] && city.terrain[i] !== WATER && city.isOpen(x, y)) return i;
 }
 return -1;
}
const streets = (c: Ctx, list: Building[]) => [...new Set(list.map(b => streetBeside(c, b)).filter(i => i >= 0))];
const homes = (c: Ctx) => streets(c, each(c, lived));
const trees = (c: Ctx, color: number) => each(c, b => b.kind === 'tree' && !b.wild && b.color === color);
const bridges = (c: Ctx) => { const out: number[] = []; for (let i = 0; i < c.city.roads.length; i++) if (c.city.roads[i] && c.city.terrain[i] === WATER) out.push(i); return out; };

export const SOFT_EVENTS: SoftEvent[] = [
 { id: 'school_entry', title: zh('入学式'), body: zh('校门口的新书包排成了小队。老师想给第一次上学的孩子留一张合影。'),
  spots: c => {
   if (monthOf(c.s.day) !== 3) return [];
   const budget = serviceBudget(c.s, 'school'), k = Math.sqrt(budget);
   const effective = effectiveCoverage(c.city, 'school', budget, roadDistance(c.city)).cov;
   return each(c, b => b.kind === 'school' || b.kind === 'highschool').filter(school => {
    const radius = Math.round((school.kind === 'highschool' ? LARGE.highschool.radius : SERVICES.school.radius)*k);
    const cov = serviceCoverage(c.city, 'school', radius, [school], false);
    return each(c, lived).reduce((sum, b) => {
     const i = b.y*c.n+b.x;
     return sum + (cov[i] > .1 && effective[i] > .1 ? residentsOf(b)*readAge(b)[0] : 0);
    }, 0) >= AGE_EVENT.schoolChildren;
   }).map(b => b.y*c.n+b.x);
  },
  choices: [
   { id: 'photo', label: zh('留下合影'), note: zh('照片贴在了教室门边。每个名字，都认真写好了。'), trace: 'poster', money: -100, mood: .03 },
   { id: 'flowers', label: zh('送一束花'), note: zh('讲台上放了一束花。新的学期开始了。'), trace: 'flowers', mood: .02 },
  ] },
 { id: 'coming_age', title: zh('成人式'), body: zh('今年长大的孩子，穿着整齐的衣服回到街区。想和从前的邻居再坐一会儿。'),
  spots: c => monthOf(c.s.day) === 0 && c.s.popYear.grewUp >= AGE_EVENT.grewUp && each(c, lived).reduce((sum, b) => sum+residentsOf(b)*readAge(b)[1], 0) >= AGE_EVENT.ceremonyAdults ? homes(c) : [],
  choices: [
   { id: 'gather', label: zh('摆一张长桌'), note: zh('长桌边，说起了小时候的事。'), trace: 'table', money: -150, mood: .04 },
   { id: 'card', label: zh('写一张贺卡'), note: zh('贺卡放进衣袋。往后的路，慢慢走。'), trace: 'poster', mood: .02 },
  ] },
 { id: 'wedding', title: zh('街区里的婚礼'), body: zh('街角的一对年轻人要办婚礼。邻居想把门前那一小段路装点起来。'),
  spots: c => {
   if (c.season !== 'spring' && c.season !== 'autumn') return [];
   const districts = districtAges(c.city);
   return streets(c, each(c, b => {
    const d = districts.get(districtKey(c.city, b.x, b.y));
    return lived(b) && !!d && d.adults/d.population >= AGE_EVENT.weddingShare && d.adults >= AGE_EVENT.weddingAdults;
   }));
  },
  choices: [
   { id: 'flowers', label: zh('摆上鲜花'), note: zh('鲜花摆到门口。路过的人都轻声说了祝福。'), trace: 'flowers', money: -100, mood: .03 },
   { id: 'ribbon', label: zh('系上彩带'), note: zh('彩带在风里轻轻动。今天的街角很温柔。'), trace: 'ribbon', mood: .02 },
  ] },
 { id: 'golden_wedding', title: zh('金婚纪念'), body: zh('楼里两位老人一起走过了很多年。邻居想陪他们在门口坐一坐，听听从前的街。'),
  spots: c => streets(c, each(c, b => lived(b) && readAge(b)[2] >= AGE_EVENT.seniorShare && residentsOf(b)*readAge(b)[2] >= AGE_EVENT.seniors)),
  choices: [
   { id: 'tea', label: zh('泡一壶茶'), note: zh('茶慢慢凉了，故事还没说完。'), trace: 'table', money: -80, mood: .03 },
   { id: 'bench', label: zh('搬来长椅'), note: zh('两个人并肩坐着，看街上的人来来往往。'), trace: 'benches', mood: .02 },
  ] },
 { id: 'neighbor', title: zh('邻里小聚'), body: zh('几户人家想在街口摆一张长桌，分享刚烤好的面包。要不要帮他们挪开路边的花箱？'),
  spots: c => c.season === 'winter' ? [] : homes(c),
  choices: [
   { id: 'help', label: zh('帮忙布置'), note: zh('长桌摆在了街口。邻里多了笑声。'), trace: 'table', mood: .04 },
   { id: 'quiet', label: zh('保持安静'), note: zh('各家门口点了一盏小灯，安静地过了一晚。'), trace: 'lamps', mood: .01 },
  ] },
 { id: 'rain_day', title: zh('一场小雨'), body: zh('雨打湿了街边的长椅。有人想把长椅擦干，也有人想在路口放一桶伞。'),
  spots: c => c.season === 'spring' || c.season === 'summer' ? homes(c) : [],
  choices: [
   { id: 'benches', label: zh('擦干长椅'), note: zh('长椅擦干了。雨停以后，又坐满了人。'), trace: 'benches', mood: .03 },
   { id: 'umbrellas', label: zh('放一桶伞'), note: zh('路口多了一桶伞。借走的人，会再还回来。'), trace: 'umbrellas', money: -200, mood: .05 },
  ] },
 { id: 'market', title: zh('周末市集'), body: zh('商户想在店门口的街上办一场小市集。人多一点会吵，但街上会热闹起来。'),
  spots: c => streets(c, each(c, b => hasShop(b.kind))),
  choices: [
   { id: 'host', label: zh('办起来'), note: zh('小摊沿着街摆开了，会热闹一阵子。'), trace: 'stalls', money: 500, mood: .02 },
   { id: 'skip', label: zh('下次再说'), note: zh('街角贴了一张告示：下回再见。'), trace: 'poster' },
  ] },
 { id: 'snow_day', title: zh('下雪天'), body: zh('昨晚下了一场雪。孩子们想在路边堆雪人，大人们想先把人行道扫出来。'),
  spots: c => c.season === 'winter' ? homes(c) : [],
  choices: [
   { id: 'snowman', label: zh('堆雪人'), note: zh('路边站了几个雪人，围着旧围巾。'), trace: 'snowman', mood: .03 },
   { id: 'sweep', label: zh('先扫雪'), note: zh('人行道扫出来了。雪堆在路边，像一排小山。'), trace: 'shovel', money: -150, mood: .02 },
  ] },
 { id: 'harvest', title: zh('丰收'), body: zh('今年的田收成不错。农户想在路边摆一个菜摊，也想分一些给邻居。'),
  spots: c => c.season === 'autumn' ? streets(c, each(c, b => b.kind === 'farm')) : [],
  choices: [
   { id: 'sell', label: zh('摆摊卖'), note: zh('路边的菜摊摆了起来。南瓜堆得很高。'), trace: 'crates', money: 400 },
   { id: 'share', label: zh('分给邻居'), note: zh('田边放了一个无人小摊。篮子里的菜，随便拿。'), trace: 'stand', mood: .03 },
  ] },
 { id: 'bridge_open', title: zh('新桥通车'), once: true, body: zh('桥通车了。有人想在桥上挂一串彩旗，也有人想傍晚提着灯走过去。'),
  spots: c => bridges(c),
  choices: [
   { id: 'ribbon', label: zh('挂彩旗'), note: zh('桥上挂起了彩旗，风一吹就响。'), trace: 'ribbon', money: -100, mood: .03 },
   { id: 'walk', label: zh('提灯走过'), note: zh('傍晚，一串灯慢慢走过了桥。'), trace: 'lanterns', mood: .04 },
  ] },
 { id: 'first_bus', title: zh('公交首发'), once: true, body: zh('第一班公交要开了。站台上的人想挂一串彩旗，也有人想摆几盆花。'),
  spots: c => c.s.lines.some(l => l.stops.length >= 2) ? streets(c, c.s.lines.flatMap(l => l.stops).map(id => c.city.buildings.get(id)).filter((b): b is Building => !!b)) : [],
  choices: [
   { id: 'bunting', label: zh('挂彩旗'), note: zh('站台挂起了彩旗。司机按了一声喇叭。'), trace: 'bunting', mood: .03 },
   { id: 'flowers', label: zh('摆几盆花'), note: zh('站台边多了几盆花。等车的时候，有点香。'), trace: 'flowers', mood: .02 },
  ] },
 { id: 'picnic', title: zh('樱花下的野餐'), body: zh('樱花开了。有人想在树下铺野餐布，也有人想晚上点灯看夜樱。'),
  spots: c => c.season === 'spring' && trees(c, 1).length >= 3 ? [...new Set(trees(c, 1).map(b => grassBeside(c, b)).filter(i => i >= 0))] : [],
  choices: [
   { id: 'mats', label: zh('铺野餐布'), note: zh('树下铺开了几块野餐布。花瓣落在饭团上。'), trace: 'mats', mood: .04 },
   { id: 'night', label: zh('点灯看夜樱'), note: zh('树下挂起了灯笼。夜里的樱花，是另一种颜色。'), trace: 'lanterns', money: -150, mood: .05 },
  ] },
 { id: 'cool_night', title: zh('夏夜纳凉'), body: zh('晚上还是有点热。邻居们想把长凳搬到门外，也有人想挂一串风铃。'),
  spots: c => c.season === 'summer' ? homes(c) : [],
  choices: [
   { id: 'benches', label: zh('搬出长凳'), note: zh('门外摆了长凳。有人摇着扇子，聊到很晚。'), trace: 'benches', mood: .03 },
   { id: 'chimes', label: zh('挂风铃'), note: zh('屋檐下挂了风铃。风来的时候，叮的一声。'), trace: 'chimes', mood: .02 },
  ] },
 { id: 'leaves', title: zh('落叶'), body: zh('银杏叶落满了人行道。要扫起来，还是先留一阵，给路过的人看？'),
  spots: c => c.season === 'autumn' && trees(c, 3).length >= 5 ? streets(c, trees(c, 3)) : [],
  choices: [
   { id: 'keep', label: zh('先留着'), note: zh('人行道铺满了金色的叶子。走上去，沙沙响。'), trace: 'leaves', mood: .03 },
   { id: 'sweep', label: zh('扫成一堆'), note: zh('叶子扫成了几堆。有人在旁边烤红薯。'), trace: 'leafpile', mood: .02 },
  ] },
 { id: 'newcomers', title: zh('新邻居'), body: zh('这个月有新邻居搬来。要不要在门口放一盆花，或者帮他们搬一下箱子？'),
  spots: c => c.s.movedIn > 0 ? homes(c) : [],
  choices: [
   { id: 'flowers', label: zh('送一盆花'), note: zh('新邻居的门口，多了一盆花。'), trace: 'flowers', mood: .02 },
   { id: 'boxes', label: zh('帮忙搬箱子'), note: zh('箱子在门口排成一列。搬完，一起喝了茶。'), trace: 'boxes', mood: .03 },
  ] },
];
export const softById = (id: string) => SOFT_EVENTS.find(e => e.id === id);

const eventRand = (s: SimState) => { s.eventRng = Math.imul(1664525, s.eventRng)+1013904223|0; return (s.eventRng>>>0)/4294967296; };
/** Events that could come today, each with its spots (season, city state, once-only, not the same one twice in a row). */
export function eventCandidates(city: City, s: SimState) {
 const c: Ctx = { city, s, n: city.size, season: seasonOf(s.day) };
 return SOFT_EVENTS.filter(e => e.id !== s.eventLast && !(e.once && s.eventOnce.includes(e.id))).map(e => ({ e, spots: e.spots(c) })).filter(x => x.spots.length > 0);
}
/** Maybe queue an event at month end, on the events' own stream. Returns it, or null. */
export function maybeQueueSoftEvent(city: City, s: SimState): SoftEvent | null {
 if (s.pendingEvent || s.day-s.eventDay < EVENT_COOLDOWN) return null;
 if (eventRand(s) > EVENT_CHANCE) return null;
 const list = eventCandidates(city, s); if (!list.length) return null;
 const { e, spots } = list[Math.floor(eventRand(s)*list.length)];
 queueEvent(s, e, spots[Math.floor(eventRand(s)*spots.length)]);
 return e;
}
function queueEvent(s: SimState, e: SoftEvent, at: number) {
 s.pendingEvent = e.id; s.eventAt = at; s.eventLast = e.id;
 if (e.once && !s.eventOnce.includes(e.id)) s.eventOnce = [...s.eventOnce, e.id];
}
/** Test hook and old saves: queue a named event at its first spot (or nowhere in particular). */
export function forceEvent(city: City, s: SimState, id: string): boolean {
 const e = softById(id); if (!e || s.pendingEvent) return false;
 queueEvent(s, e, e.spots({ city, s, n: city.size, season: seasonOf(s.day) })[0] ?? -1);
 return true;
}
/** Where an event's trace goes when it was queued without a spot (older saves): any road tile, or nowhere. */
const fallbackSpot = (city: City) => city.roads.findIndex(v => v > 0);

export function resolveSoftEvent(s: SimState, choiceId: string, city?: City): { ok: boolean; note?: string; trace?: Trace } {
 if (!s.pendingEvent) return { ok: false };
 const ev = softById(s.pendingEvent);
 if (!ev) { s.pendingEvent = null; return { ok: false }; }
 const ch = ev.choices.find(c => c.id === choiceId);
 if (!ch) return { ok: false };
 if (ch.money) s.money += ch.money;
 if (ch.mood) s.moodBoost = Math.min(MOOD_BOOST_MAX, s.moodBoost+ch.mood);
 const at = s.eventAt >= 0 ? s.eventAt : city ? fallbackSpot(city) : -1;
 let trace: Trace | undefined;
 if (at >= 0) { trace = { kind: ch.trace, at, until: s.day+TRACE_DAYS }; s.traces = [...s.traces, trace].slice(-MAX_TRACES); }
 s.pendingEvent = null; s.eventAt = -1;
 s.eventDay = s.day;
 return { ok: true, note: ch.note, trace };
}
/** Traces whose days are over leave the map. */
export const liveTraces = (s: Pick<SimState, 'traces' | 'day'>) => s.traces.filter(t => t.until > s.day);
