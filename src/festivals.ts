// Seasonal festivals (#82, part two). One festival a season on a fixed calendar date. Whether a festival is on is read from the
// sim date alone (like the season), so the decorations are never saved. How lively it is comes from the city: cherry trees and
// parks for 花见, shopping streets and food for 夏日祭, ginkgo for 银杏祭, mood and waterside homes for 雪灯节. A livelier
// festival lifts mood a little more and brings shops a little more income while it lasts (FESTIVAL.effects turns both off).
// No randomness: the same city on the same day is always exactly as lively.
import { zh, LOCALE, LIST, isEn } from './i18n';
import { WATER, ZONE_OF, housesPeople, residentsOf, clamp01, type City } from './core';
import { hasShop } from './shops';
import { nearWater } from './terrain';
import { CAL_START, type Season } from './seasons';
import { MOOD_BOOST_MAX } from './goals';
import { shrineCoverage, SHRINE_FESTIVAL_BOOST } from './neighborhood';
import type { SimState } from './sim';
import { fundedFestivalLive, fundingOf } from './funding';

export type FestivalId = 'hanami' | 'natsu' | 'ginkgo' | 'yuki';
// start: day of the calendar year (0 = 1 January, 30-day months); the festival runs FESTIVAL_DAYS from there.
export type Festival = { id: FestivalId; name: string; season: Season; month: number; date: number; start: number; looks: string };
const at = (month: number, date: number) => (month-1)*30+date-1;
// In calendar order. Index into this list is what the save keeps (festLast).
export const FESTIVALS: Festival[] = [
 { id: 'yuki', name: zh('雪灯节'), season: 'winter', month: 2, date: 10, start: at(2, 10), looks: zh('满意度和临水的人家') },
 { id: 'hanami', name: zh('花见'), season: 'spring', month: 4, date: 1, start: at(4, 1), looks: zh('樱花树和公园') },
 { id: 'natsu', name: zh('夏日祭'), season: 'summer', month: 7, date: 20, start: at(7, 20), looks: zh('商店街和食物供应') },
 { id: 'ginkgo', name: zh('银杏祭'), season: 'autumn', month: 11, date: 3, start: at(11, 3), looks: zh('银杏树') },
];
export const FESTIVAL_DAYS = 7, NOTICE_DAYS = 7, YEAR = 360;
// Test switch: with effects off a festival still comes and is counted, but gives no mood and no income.
export const FESTIVAL = { effects: true };
// mood: the lift at full liveliness (sits in sim.moodBoost, so it fades after the festival); income: extra money per shop job
// per festival day at full liveliness (a month of commercial tax is about 0.9 per job, so a full festival week adds roughly
// two months' worth to the shops' share, a small but noticeable bump).
export const FEST_BOOST = { mood: .05, income: .25 };
// What "full" means for each input. Below it liveliness grows in proportion; a city with none of it still holds a small one.
export const FULL = { cherry: 30, parks: 4, shops: 24, ginkgo: 50, waterside: 30, moodLow: .45, moodHigh: .8 };

export const yearDay = (day: number) => (day+CAL_START)%YEAR;
/** The festival on this sim day, and which of its days it is (1-based); null on ordinary days. */
export function festivalOn(day: number): { fest: Festival; index: number; dayOf: number } | null {
 const yd = yearDay(day);
 for (let i = 0; i < FESTIVALS.length; i++) { const f = FESTIVALS[i], k = (yd-f.start+YEAR)%YEAR; if (k < FESTIVAL_DAYS) return { fest: f, index: i, dayOf: k+1 }; }
 return null;
}
/** The next festival that has not started yet, and how many days until it does (1 = tomorrow). */
export function nextFestival(day: number): { fest: Festival; index: number; inDays: number } {
 const yd = yearDay(day);
 let best = { fest: FESTIVALS[0], index: 0, inDays: YEAR+1 };
 FESTIVALS.forEach((f, i) => { const k = (f.start-yd+YEAR)%YEAR || YEAR; if (k < best.inDays) best = { fest: f, index: i, inDays: k }; });
 return best;
}

export type Liveliness = { live: number; parts: { label: string; have: number; full: number }[] };
export const localFestivalLive = (live: number, shrine: number) => live+(1-live)*SHRINE_FESTIVAL_BOOST*shrine;
/** How lively a festival would be in this city today, 0..1, with the inputs behind it (for the tooltip and the tests). */
export function liveliness(city: City, s: Pick<SimState, 'happiness' | 'food' | 'pop'> & Partial<Pick<SimState, 'funding' | 'austerity'>>, id: FestivalId): Liveliness {
 const base = festivalInputs(city, s, id), coverage = shrineCoverage(city);
 const tier = fundingOf(s).festival, funded = (live: number) => fundedFestivalLive(live, tier);
 if (!coverage) return { ...base, live: funded(base.live) };
 let reached = 0, total = 0;
 for (const b of city.buildings.values()) if (housesPeople(ZONE_OF[b.kind])) {
  const pop = residentsOf(b);
  total += pop;
  reached += pop*(coverage.get(b.y*city.size+b.x) ?? 0);
 }
 const share = total ? reached/total : 0;
 return { live: funded(localFestivalLive(base.live, share)), parts: [...base.parts, { label: zh('神社覆盖 %'), have: Math.round(share*100), full: 100 }] };
}
function festivalInputs(city: City, s: Pick<SimState, 'happiness' | 'food' | 'pop'>, id: FestivalId): Liveliness {
 let cherry = 0, ginkgo = 0, parks = 0, shops = 0;
 for (const b of city.buildings.values()) {
  if (b.kind === 'tree' && !b.wild) { if (b.color === 1) cherry++; else if (b.color === 3) ginkgo++; }
  else if (b.kind === 'park' || b.kind === 'citypark') parks++;
  else if (hasShop(b.kind)) shops++;
 }
 const share = (have: number, full: number) => clamp01(have/full);
 switch (id) {
  case 'hanami': return { live: .5*share(cherry, FULL.cherry)+.5*share(parks, FULL.parks), parts: [{ label: zh('樱花树'), have: cherry, full: FULL.cherry }, { label: zh('公园'), have: parks, full: FULL.parks }] };
  case 'natsu': {
   const fed = s.food.need > 0 ? s.food.fed : 0;
   return { live: .6*share(shops, FULL.shops)+.4*fed, parts: [{ label: zh('商店'), have: shops, full: FULL.shops }, { label: zh('食物供应 %'), have: Math.round(fed*100), full: 100 }] };
  }
  case 'ginkgo': return { live: share(ginkgo, FULL.ginkgo), parts: [{ label: zh('银杏树'), have: ginkgo, full: FULL.ginkgo }] };
  case 'yuki': {
   const mood = s.pop > 0 ? clamp01((s.happiness-FULL.moodLow)/(FULL.moodHigh-FULL.moodLow)) : 0, waterside = watersideHomes(city);
   return { live: .5*mood+.5*share(waterside, FULL.waterside), parts: [{ label: zh('满意度 %'), have: s.pop > 0 ? Math.round(s.happiness*100) : 0, full: Math.round(FULL.moodHigh*100) }, { label: zh('临水人家'), have: waterside, full: FULL.waterside }] };
  }
 }
}
/** Lived-in homes within four tiles of water. */
export function watersideHomes(city: City) {
 if (!city.terrain.includes(WATER)) return 0;
 const near = nearWater(city, 4); let k = 0;
 for (const b of city.buildings.values()) if (housesPeople(ZONE_OF[b.kind]) && residentsOf(b) > 0 && near[b.y*city.size+b.x] > 0) k++;
 return k;
}
/** People who came, from population and liveliness; rounded to tens so the summary reads like a town notice. */
export const attendance = (pop: number, live: number) => Math.round(pop*(.2+.6*live)/10)*10;

// What the summary says when a festival ends. last: the same festival's attendance a year before (0: first time).
export type FestivalNote = { index: number; people: number; last: number; income: number; tourists?: number };
const num = (v: number) => v.toLocaleString(LOCALE);
export function festivalSummary(n: FestivalNote) {
 const f = FESTIVALS[n.index], head = zh`今年的${f.name}来了 ${num(n.people)} 人`;
 const diff = n.people-n.last, cmp = !n.last ? zh('这是城里第一次办。') : Math.abs(diff) <= Math.max(10, n.last*.05) ? zh('和去年差不多。') : diff > 0 ? zh`比去年多了 ${num(diff)} 人。` : zh`比去年少了 ${num(-diff)} 人。`;
 const tail = [n.tourists ? zh`其中游客 ${num(n.tourists)} 人。` : '', cmp, n.income > 0 ? zh`商店街多了 ¥${num(n.income)} 进账。` : ''].filter(Boolean);
 return `${head}${isEn ? '. ' : LIST}${tail.join(isEn ? ' ' : '')}`;
}

/** One sim day of festivals, called by step() after the census (cJobs / pop: today's shop jobs and residents): during a festival, lift mood and add shop income by how
 * lively it is; on its last day, record who came and return the summary. Touches no rng. */
export function stepFestival(city: City, s: SimState, cJobs: number, pop = s.pop): FestivalNote | null {
 const on = festivalOn(s.day); if (!on) return null;
 s.festTourists = (s.festTourists ?? 0)+(s.tourists ?? 0);
 const { live } = liveliness(city, s, on.fest.id);
 if (FESTIVAL.effects) {
  s.moodBoost = Math.min(MOOD_BOOST_MAX, Math.max(s.moodBoost, FEST_BOOST.mood*live));
  const gain = Math.round(cJobs*FEST_BOOST.income*live);
  s.money += gain; s.festGain += gain;
 }
 if (on.dayOf < FESTIVAL_DAYS) return null;
 const note: FestivalNote = { index: on.index, people: attendance(pop, live)+s.festTourists, ...(s.festTourists ? { tourists: s.festTourists } : {}), last: s.festLast[on.index] ?? 0, income: s.festGain };
 s.festLast = s.festLast.map((v, i) => i === on.index ? note.people : v);
 s.festGain = 0; s.festTourists = 0;
 return note;
}

// Copy for the date chip (#81 tone).
export function festivalChip(day: number): { text: string; soon: boolean; on: boolean } {
 const on = festivalOn(day);
 if (on) return { text: zh`${on.fest.name} · 第 ${on.dayOf} 天`, soon: false, on: true };
 const nx = nextFestival(day);
 return { text: nx.inDays === 1 ? zh`明天是${nx.fest.name}` : zh`${nx.fest.name} · 还有 ${nx.inDays} 天`, soon: nx.inDays <= NOTICE_DAYS, on: false };
}
