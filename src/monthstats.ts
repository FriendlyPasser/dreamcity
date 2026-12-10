import { zh } from './i18n';
import { industryRows, type IndustryRow } from './industry';
import type { Analysis, SimState } from './sim';
import type { City } from './core';
import { peopleReport, type PeopleReport } from './people';
import { wealthSummary } from './wealth';
import { ageSummary } from './age';
import { serviceRows, type ServiceRow } from './services';
import { garbageSummary, wasteRows } from './garbageview';
import { WASTE, isWaste } from './garbage';
import type { IncidentStats } from './incidents';
export { statMonthLabel } from './trends';

export type MonthStats = {
 day: number;
 incidents?: IncidentStats;
 industry: IndustryRow[];
 people: PeopleReport;
 wealth: ReturnType<typeof wealthSummary>;
 age: ReturnType<typeof ageSummary>['city'];
 services: ServiceRow[];
 garbage: { generated: number; collected: number; processed: number; stored: number; remaining: number; facilities: { id: number; label: string; rows: [string, string][] }[] };
};

export function captureMonthStats(city: City, s: SimState, a: Analysis): MonthStats {
 const garbage = garbageSummary(city, s, a);
 return {
  day: s.day,
  incidents: s.monthIncidents,
  industry: industryRows({ food: { stats: s.food, bal: a.food }, daily: { stats: s.daily, bal: a.daily }, appl: { stats: s.appl, bal: a.appl } }),
  people: peopleReport(city, s, a), wealth: wealthSummary(city), age: ageSummary(city, s).city,
  services: serviceRows(city, s, a),
  garbage: { ...garbage, facilities: garbage.facilities.map(b => ({ id: b.id, label: `${isWaste(b.kind) ? WASTE[b.kind].label : ''} · ${b.x}, ${b.y}`, rows: wasteRows(b, s, a).filter(([k]) => k !== zh('月维护')).map(([k, v]) => [k.replace(zh('今天'), zh('结算日')), v]) })) },
 };
}
