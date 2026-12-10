import { zh, LOCALE, shown, LIST, paren, isEn } from './i18n';
import { housesPeople, ZONE_OF, uses, occOf, type City } from './core';
import { readAge, type AnnualPopStats } from './age';
import { FUNDING_KEYS, fundingExpenseLabel } from './funding';
import type { SimState } from './sim';

// One twelfth of children start school each settlement year; an observation, not a cohort transition.
export const ENTRY_SHARE = 1 / 12;
export type YearFlow = { movedIn: number; movedOut: number; movedWithin: number; borrowed: number; earlyRepaid: number };
export const noYearFlow = (): YearFlow => ({ movedIn: 0, movedOut: 0, movedWithin: 0, borrowed: 0, earlyRepaid: 0 });
export type YearCategory = { label: string; amount: number };
export type YearReport = {
 day: number; births: number; entrants: number; grewUp: number; left: number;
 movedIn: number; movedOut: number; movedWithin?: number; population: number;
 income: number; spend: number; biggestIncome: YearCategory; biggestSpend: YearCategory;
 borrowed: number; repaid: number; months: number;
};
export function compareYears(now: YearReport, prev: YearReport | null) {
 const reports = prev ? [now, prev] : [now];
 const group = (keys: ('births' | 'entrants' | 'grewUp' | 'left' | 'movedIn' | 'movedOut' | 'income' | 'spend')[]) => {
  const scale = Math.max(1, ...reports.flatMap(r => keys.map(k => r[k])));
  return keys.map(key => ({ key, values: reports.map(r => ({ value: r[key], percent: r[key] / scale * 100 })) }));
 };
 return {
  population: group(['births', 'entrants', 'grewUp', 'left']),
  migration: group(['movedIn', 'movedOut']),
  finance: group(['income', 'spend']),
  years: reports.map((r, i) => ({ label: i === 0 ? zh('今年') : zh('去年'), months: r.months,
   net: r.movedIn - r.movedOut, topIncome: r.biggestIncome, topSpend: r.biggestSpend,
   borrowed: r.borrowed, repaid: r.repaid })),
  populationChange: { from: prev?.population ?? null, to: now.population },
 };
}
export function schoolEntrants(city: City): number {
 let children = 0;
 for (const b of city.buildings.values()) if (housesPeople(ZONE_OF[b.kind])) children += uses(b).r * occOf(b) * readAge(b)[0];
 return Math.round(children * ENTRY_SHARE);
}
const biggest = (items: Record<string, number>): YearCategory => {
 const [label, amount] = Object.entries(items).sort((a, b) => b[1] - a[1])[0];
 return { label: amount > 0 ? label : '暂无', amount };
};
export function buildYearReport(s: SimState, annual: AnnualPopStats, entrants: number, population: number): YearReport {
 const months = s.history.filter(p => p.day > annual.day - 360 && p.day <= annual.day).slice(-12);
 const income: Record<string, number> = { '住宅税': 0, '商业税': 0, '工业税': 0, '车费': 0, '奖励与节庆': 0, '未分类收入': 0 };
 const spend: Record<string, number> = { '道路': 0, '公共设施': 0, '货运设施': 0, '绿化': 0, '公共交通': 0, '贷款利息': 0, '偿还本金': s.yearFlow.earlyRepaid, '未分类支出': 0 };
 let totalIncome = 0, totalSpend = s.yearFlow.earlyRepaid, repaid = s.yearFlow.earlyRepaid;
 for (const p of months) {
  const d = p.detail;
  totalIncome += p.income + (d?.rewards ?? 0); totalSpend += p.upkeep;
  if (!d) { income['未分类收入'] += p.income; spend['未分类支出'] += p.upkeep; continue; }
  income['住宅税'] += d.taxR; income['商业税'] += d.taxC; income['工业税'] += d.taxI;
  income['车费'] += d.fares; income['奖励与节庆'] += d.rewards;
  spend['道路'] += d.roads; spend['公共设施'] += Object.values(d.svc).reduce((a, b) => a + b, 0);
  spend['货运设施'] += d.freight; spend['绿化'] += d.trees; spend['公共交通'] += d.transit;
  spend['贷款利息'] += d.loanInterest; spend['偿还本金'] += d.loanRepay;
  if (d.funding) for (const key of FUNDING_KEYS) {
   const label = fundingExpenseLabel(key);
   spend[label] = (spend[label] ?? 0)+d.funding[key];
  }
  repaid += d.loanRepay;
 }
 return { ...annual, entrants, movedIn: Math.round(s.yearFlow.movedIn), movedOut: Math.round(s.yearFlow.movedOut), movedWithin: Math.round(s.yearFlow.movedWithin ?? 0), population,
  income: totalIncome, spend: totalSpend, biggestIncome: biggest(income), biggestSpend: biggest(spend),
  borrowed: s.yearFlow.borrowed, repaid, months: months.length };
}
const num = (n: number) => Math.round(n).toLocaleString(LOCALE);
const compare = (now: number, prev: number, unit: string) => now === prev ? zh('和去年一样') : zh`比去年${now > prev ? zh('多') : zh('少')} ${num(Math.abs(now - prev))}${unit}`;
export function yearParagraph(now: YearReport, prev: YearReport | null): string {
 const end = isEn ? '.' : '。';
 return [
  zh`这一年，${num(now.births)} 个孩子出生，${num(now.entrants)} 个孩子入学，${num(now.grewUp)} 个孩子长大，${num(now.left)} 位老人离开了。`,
  zh`搬来 ${num(now.movedIn)} 人，搬走 ${num(now.movedOut)} 人，如今城里有 ${num(now.population)} 人${prev ? `${LIST}${compare(now.population, prev.population, zh(' 人'))}` : zh('，还没有去年的记录可以比较')}。`,
  ...(now.months === 0 ? [zh('账本里还没有结算过的月份，等月底再来看看。')] : [
   zh`已结算的 ${now.months} 个月，收入 ¥${num(now.income)}${prev ? paren(compare(now.income, prev.income, zh(' 元'))) : ''}，支出 ¥${num(now.spend)}${prev ? paren(compare(now.spend, prev.spend, zh(' 元'))) : ''}。`,
   `${now.biggestIncome.amount > 0 ? zh`收入最多的是${shown(now.biggestIncome.label)}（¥${num(now.biggestIncome.amount)}）` : zh('还没有收入记录')}${isEn ? '. ' : '，'}${now.biggestSpend.amount > 0 ? zh`支出最多的是${shown(now.biggestSpend.label)}（¥${num(now.biggestSpend.amount)}）` : zh('还没有支出记录')}${end}`,
  ]),
  ...(now.borrowed || now.repaid ? [zh`借入 ¥${num(now.borrowed)}，偿还本金 ¥${num(now.repaid)}。`] : []),
 ].join(isEn ? ' ' : '');
}
