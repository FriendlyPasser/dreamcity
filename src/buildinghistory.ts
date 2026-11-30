import type { City } from './core';
import type { Analysis, SimState } from './sim';
import { buildingInspectionContext, inspectBuilding, type BuildingReport } from './inspect';
import { cityNames } from './names';
import { monthLabel } from './seasons';

export type BuildingMonthSum = { days: number; turnover: number; profit: number; raw: number[] };
export type BuildingMonth = { day: number; label: string; reports: Record<number, BuildingReport> };

export function countBuildingDay(city: City, s: SimState, a: Analysis) {
 for (const b of city.buildings.values()) {
  const sum = s.buildingSums[b.id] ??= { days: 0, turnover: 0, profit: 0, raw: [0, 0, 0] };
  sum.days++;
  const firm = a.econ.firms.get(b.id);
  sum.turnover += firm?.turnover ?? 0;
  sum.profit += firm?.profit ?? 0;
  sum.raw[0] += a.food.role.get(b.id)?.raw ?? 0;
  sum.raw[1] += a.daily.role.get(b.id)?.raw ?? 0;
  sum.raw[2] += a.appl.role.get(b.id)?.raw ?? 0;
 }
 for (const id of Object.keys(s.buildingSums)) if (!city.buildings.has(Number(id))) delete s.buildingSums[Number(id)];
}

export function settleBuildingMonth(city: City, s: SimState, a: Analysis, settledDay = s.day) {
 const reports: Record<number, BuildingReport> = {}, names = cityNames(city, s.streets), lastDay = { ...s, day: settledDay-1 };
 const context = buildingInspectionContext(city);
 for (const b of city.buildings.values()) {
  const sum = s.buildingSums[b.id] ?? { days: 0, turnover: 0, profit: 0, raw: [0, 0, 0] };
  const report = Object.fromEntries(Object.entries(inspectBuilding(city, lastDay, a, b, names, sum, context)).filter(([, value]) => value !== undefined)) as BuildingReport;
  reports[b.id] = report;
 }
 s.buildingMonth = { day: settledDay, label: monthLabel(settledDay-1), reports: structuredClone(reports) };
 s.buildingSums = {};
}
