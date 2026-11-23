import { industryRows, type IndustryRow } from './industry';
import type { Analysis, SimState } from './sim';
import { monthOf } from './seasons';

export type MonthStats = { day: number; industry: IndustryRow[] };

export function captureMonthStats(s: SimState, a: Analysis): MonthStats {
 return { day: s.day, industry: industryRows({ food: { stats: s.food, bal: a.food }, daily: { stats: s.daily, bal: a.daily }, appl: { stats: s.appl, bal: a.appl } }) };
}

export function statMonthLabel(day: number): string {
 return `建城第 ${Math.floor((day-1)/360)+1} 年 · ${monthOf(day-1)+1} 月`;
}
