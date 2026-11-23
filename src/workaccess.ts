import type { Building, City } from './core';
import type { Employment } from './traffic';

export const LONG_COMMUTE = 25;
export const WORK_ISSUES = ['unreachable', 'long', 'noVacancy'] as const;
export type WorkIssue = typeof WORK_ISSUES[number];

export function workAccessHomes(city: Pick<City, 'buildings'>, employment: Pick<Employment, 'homes'>) {
 const groups: Record<WorkIssue, Building[]> = { unreachable: [], long: [], noVacancy: [] };
 for (const [id, home] of employment.homes) {
  const b = city.buildings.get(id);
  if (!b) continue;
  if (home.jobless > 0) {
   if (home.gap === 'noRoad' || home.gap === 'noRoute') groups.unreachable.push(b);
   else if (home.gap === 'noJob') groups.noVacancy.push(b);
  }
  if (home.workers > home.jobless && Number.isFinite(home.minutes) && home.minutes > LONG_COMMUTE) groups.long.push(b);
 }
 return groups;
}
