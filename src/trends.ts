// Monthly trends (#28, #112): up to 36 month-end points kept in SimState.history, with 1-year / 3-year view for the finance drawer.
// Pure (no DOM), so the numbers shown are tested against what the simulation recorded.
import { zh, LOCALE } from './i18n';
import { yuan } from './core';
import { monthOf, dateLabel } from './seasons';
import type { MonthPoint, SimState } from './sim';
import { FOOD_CHAIN } from './food';
export type TrendLine = { label: string; values: number[]; dashed?: boolean };
export type TrendRow = { key: string; title: string; latest: string; delta: string; trend: 'up' | 'down' | 'flat'; good: boolean | null; lines: TrendLine[]; note?: string };
const sign = (v: number, f: (v: number) => string) => v > 0 ? `+${f(v)}` : v < 0 ? `−${f(-v)}` : '±0';
const int = (v: number) => Math.round(v).toLocaleString(LOCALE);
const pct = (v: number) => `${Math.round(v*100)}%`, pts = (v: number) => zh`${Math.round(v*100)} 点`, min = (v: number) => zh`${v.toFixed(1)} 分`;
// Month a point closes ("3 月"): the point is recorded on the first day after the month ends.
export const monthLabel = (p: Pick<MonthPoint, 'day'>) => zh`${monthOf(p.day-1)+1} 月`;
export const statMonthLabel = (day: number) => `${dateLabel(day-1).split(' · ')[0]} · ${monthLabel({ day })}`;
// higherIsGood: null when neither direction is better by itself.
function row(key: string, title: string, h: MonthPoint[], get: (p: MonthPoint) => number, show: (v: number) => string, step: (v: number) => string, higherIsGood: boolean | null, lines?: TrendLine[], note?: string): TrendRow {
 const v = h.map(get), last = v[v.length-1], first = v[0], d = v.length > 1 ? last-first : 0;
 const eps = Math.abs(first)*.01+1e-9, trend = Math.abs(d) <= eps ? 'flat' : d > 0 ? 'up' : 'down';
 return { key, title, latest: show(last), delta: v.length > 1 ? sign(d, step) : '—', trend, good: trend === 'flat' || higherIsGood === null ? null : (trend === 'up') === higherIsGood, lines: lines ?? [{ label: title, values: v }], note };
}
/** Rows for the trend panel; empty when nothing is recorded yet. Deltas compare the newest point with the oldest shown. */
export function trendRows(history: MonthPoint[], free = 0): TrendRow[] {
 const h = history;
 if (!h.length) return [];
 const last = h[h.length-1];
 return [
  row('pop', zh('人口'), h, p => p.pop, int, int, true),
  row('employed', zh('实际就业'), h, p => p.employed, int, int, true,
   [{ label: zh('岗位供给'), values: h.map(p => p.jobs), dashed: true }, { label: zh('实际就业'), values: h.map(p => p.employed) }],
   zh`岗位供给 ${int(last.jobs)} · 待业 ${int(last.jobless)}${last.stranded ? zh`（其中 ${int(last.stranded)} 人到不了岗位）` : ''}`),
  row('net', zh('月结余'), h, p => p.income-p.upkeep, yuan, yuan, true,
   [{ label: zh('收入'), values: h.map(p => p.income) }, { label: zh('支出'), values: h.map(p => p.upkeep), dashed: true }],
   zh`收入 ${yuan(last.income)} · 支出 ${yuan(last.upkeep)} · 资金 ${free ? zh('不限') : yuan(last.money)}`),
  row('happiness', zh('满意度'), h, p => p.happiness, pct, pts, true),
  row('commute', zh('平均通勤'), h, p => p.commute, min, min, false),
  // #53: share of food need met; the note shows the month's trade. Named by the chain's words (#103).
  row('food', zh`${FOOD_CHAIN.words.name}满足`, h, p => p.fed, pct, pts, true, undefined, zh`每天需要 ${int(last.food)} ${FOOD_CHAIN.words.unit} · 进口 ${yuan(last.imports)} · 出口 ${yuan(last.exports)}`),
 ];
}
/** What the panel says about how much history there is (an old save's months before loading were never recorded). */
export function historyNote(s: Pick<SimState, 'history' | 'historyFrom' | 'day'>, shown: MonthPoint[] = s.history): string {
 const h = shown;
 if (!h.length) return s.historyFrom > 0 ? zh`旧存档：此前的月份没有记录，从 ${dateLabel(s.historyFrom)} 起开始记录，本月结束后显示第一个点` : zh('第一个月结束后开始记录');
 const span = zh`${monthLabel(h[0])}至${monthLabel(h[h.length-1])}，共 ${h.length} 个月`;
 return s.historyFrom > 0 && h[0].day-s.historyFrom < 30 && h.length === s.history.length ? zh`${span}（旧存档，从 ${dateLabel(s.historyFrom)} 起记录）` : span;
}
/** SVG polyline points for values on a w×h box; all lines of a row share one scale (lo..hi). */
export function sparkPoints(values: number[], w: number, h: number, lo = Math.min(...values), hi = Math.max(...values)) {
 const span = hi-lo || 1, dx = values.length > 1 ? w/(values.length-1) : 0;
 return values.map((v, i) => `${(values.length > 1 ? i*dx : w/2).toFixed(1)},${(h-1-(v-lo)/span*(h-2)).toFixed(1)}`).join(' ');
}
export function formatTrends(s: Pick<SimState, 'history' | 'historyFrom' | 'day'> & { free?: number }, months: 12 | 36 = 12): string {
 const shown = s.history.slice(-months);
 const rows = trendRows(shown, s.free), W = 96, H = 26;
 const body = rows.map(r => {
  const all = r.lines.flatMap(l => l.values), lo = Math.min(...all), hi = Math.max(...all);
  const svg = `<svg class="spark" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" aria-hidden="true">${r.lines.map(l => `<polyline points="${sparkPoints(l.values, W, H, lo, hi)}"${l.dashed ? ' class="dashed"' : ''}/>`).join('')}</svg>`;
  const tone = r.good === null ? '' : r.good ? ' good' : ' bad';
  return `<li class="trend" data-trend="${r.key}"><div class="trend-head"><span>${r.title}</span><b>${r.latest}</b><em class="delta${tone}" title="${zh`与 ${monthLabel(shown[0])} 相比`}">${r.delta}</em></div>${svg}${r.note ? `<small>${r.note}</small>` : ''}</li>`;
 }).join('');
 return `<p class="note soft" id="trend-note">${shown.length ? `${statMonthLabel(shown[shown.length-1].day)} · ` : ''}${historyNote(s, shown)}</p>${rows.length ? `<ul class="trends">${body}</ul>` : ''}`;
}
