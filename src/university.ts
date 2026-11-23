import { zh } from './i18n';
import type { Building, City, Point } from './core';
import { cultureAt, cultureOpen } from './neighborhood';

export const UNIVERSITY = {
 label: zh('大学'), cost: 16000, upkeep: 600, reach: 10, output: .2, custom: .15,
 desc: zh('钟楼下的研究室亮着灯，学生下课后走进附近的商店街'),
 line: zh('钟声越过草坪，研究室的新点子送到全城的科技园。'),
} as const;
export function universityIn(city: City): Building | undefined {
 for (const b of city.buildings.values()) if (b.kind === 'university') return b;
 return undefined;
}
export function workingUniversity(city: City): Building | undefined {
 const b = universityIn(city);
 return b && cultureOpen(city, b) ? b : undefined;
}
export const universityCustom = (campus: Building | undefined, p: Point) =>
 campus ? UNIVERSITY.custom*cultureAt(campus, p, UNIVERSITY.reach) : 0;
