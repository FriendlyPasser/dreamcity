// Calendar, seasons, day–night light and weather. Pure functions: no DOM, no PixiJS.
// Day 0 is 1 September so a new city opens in ginkgo season.
import { lang, messageIn, zh, type Lang } from './i18n';
export const CAL_START = 240;
export type Season = 'spring' | 'summer' | 'autumn' | 'winter';
export const SEASON_LABEL: Record<Season, string> = { spring: zh('春'), summer: zh('夏'), autumn: zh('秋'), winter: zh('冬') };
export const monthOf = (day: number) => Math.floor((day+CAL_START)%360/30); // 0 = January
export const monthLabel = (day: number, locale: Lang = lang) => messageIn(locale, '建城第 {0} 年 · {1} 月', Math.floor(day/360)+1, monthOf(day)+1);
const SEASONS: Season[] = ['winter','winter','spring','spring','spring','summer','summer','summer','autumn','autumn','autumn','winter'];
export const seasonOf = (day: number) => SEASONS[monthOf(day)];
// Years count from the founding day; months and days follow the calendar.
export function dateLabel(day: number) { return zh`建城第 ${Math.floor(day/360)+1} 年 · ${monthOf(day)+1} 月 ${(day+CAL_START)%30+1} 日`; }
// One visual day lasts DAY_SECONDS of unpaused real time, whatever the game speed, so fast-forward never strobes.
export const DAY_SECONDS = 150;
const mixc = (a: number, b: number, t: number) => { const m = (s: number) => Math.round(((a>>s)&255)*(1-t)+((b>>s)&255)*t); return m(16)<<16|m(8)<<8|m(0); };
// t: time of day 0..1 (0 = midnight, .5 = noon). night: 0 by day, 1 deep night; tint multiplies the scene.
// About 55% of the cycle is full day and 30% full night. Dusk and dawn pass through a warm peach; moonlight favours blue over violet, keeping the green channel clear.
const smooth = (a: number, b: number, v: number) => { const k = Math.max(0, Math.min(1, (v-a)/(b-a))); return k*k*(3-2*k); };
export function daylight(t: number) {
 t = ((t%1)+1)%1;
 const sun = -Math.cos(t*Math.PI*2); // -1 midnight … 1 noon
 const night = smooth(-.2, -.6, sun), dusk = Math.max(0, 1-Math.abs(sun+.18)/.3);
 let tint = mixc(0xffffff, 0x466a9e, night);
 tint = mixc(tint, 0xffc39e, dusk*.5*(1-night*.7));
 return { night, dusk, tint };
}
// Cast shadows in view space (+u is screen down-right, +v screen down-left). The sun swings from the morning side to the
// evening side; shadows are longest at dawn and dusk, shortest at noon, and fade out at night and under cloud.
// length: tiles of shadow per pixel of height.
export function sunShadow(t: number, cloud = 0) {
 t = ((t%1)+1)%1;
 const a = Math.max(-1, Math.min(1, (t-.5)/.3)), angle = (50+60*a)*Math.PI/180, high = Math.cos(a*Math.PI/2);
 const alpha = .36*(1-daylight(t).night)*(1-.6*Math.max(0, Math.min(1, cloud)));
 return { du: Math.cos(angle), dv: Math.sin(angle), length: (1+2.4*(1-high))/60, alpha };
}
export const clockLabel = (t: number) => { const m = Math.floor((((t%1)+1)%1)*1440); return `${String(Math.floor(m/60)).padStart(2, '0')}:${String(m%60).padStart(2, '0')}`; };
export type Weather = 'clear' | 'cloudy' | 'rain' | 'snow';
export const WEATHER_LABEL: Record<Weather, string> = { clear: zh('晴'), cloudy: zh('多云'), rain: zh('小雨'), snow: zh('小雪') };
// Weather for a visual day, by season. Deterministic so the same day always looks the same.
export function weatherOf(index: number, season: Season): Weather {
 let h = Math.imul(index+1, 2654435761)>>>0; h ^= h>>>15; h = Math.imul(h, 2246822519)>>>0; h ^= h>>>13;
 const r = (h>>>0)/4294967296;
 if (season==='winter') return r < .3 ? 'snow' : r < .55 ? 'cloudy' : 'clear';
 const wet = season==='spring' ? .28 : season==='summer' ? .22 : .15;
 return r < wet ? 'rain' : r < wet+.25 ? 'cloudy' : 'clear';
}
// Weather pulls the light toward a cool grey. Rain only a little: its grey comes from the wet ground and the haze (#276).
export function weatherTint(tint: number, w: { cloud: number; rain: number; snow: number }) {
 return mixc(tint, 0xb9c0d8, Math.min(1, w.cloud*.18+w.rain*.12+w.snow*.12));
}
