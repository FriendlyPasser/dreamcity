// Landmarks (#78): one each unlocked at 河港, 新城 and 都会, at most one of each per city. They serve nobody: they lift land value
// and mood around them, cost a lot to build (where late-game money goes) and need a street on one side, like a facility.
// All three are 3×3 (draw order checked in tests/occlusion.test.ts). Building all three is the 「三座地标」 goal (goals.ts).
import { zh } from './i18n';
import type { Building, City, Kind } from './core';

export type LandmarkKind = 'lighthouse' | 'gallery' | 'tvtower';
export const LANDMARK_KINDS: LandmarkKind[] = ['lighthouse', 'gallery', 'tvtower'];
export const isLandmark = (k: Kind): k is LandmarkKind => (LANDMARK_KINDS as string[]).includes(k);
// reach / value / cheer: land-value and mood stamps (sim.ts stamp, linear falloff over reach tiles).
export type Landmark = { label: string; cost: number; reach: number; value: number; cheer: number; desc: string; line: string };
export const LANDMARKS: Record<LandmarkKind, Landmark> = {
 lighthouse: { label: zh('河港灯塔'), cost: 12000, reach: 8, value: .12, cheer: .04, desc: zh('红白条纹的灯塔，夜里转着光'),
  line: zh('傍晚灯塔一亮，河边散步的人就知道该回家吃饭了。') },
 gallery: { label: zh('梦城美术馆'), cost: 20000, reach: 10, value: .15, cheer: .05, desc: zh('白墙长窗的美术馆，门口有一座雕塑'),
  line: zh('周末的美术馆门口总排着小队，看完展的人顺路在商店街喝杯咖啡。') },
 tvtower: { label: zh('电视塔'), cost: 30000, reach: 12, value: .18, cheer: .06, desc: zh('全城都看得见的电视塔，顶上的红灯整夜闪'),
  line: zh('从哪条街抬头都能看见电视塔，迷路的孩子就朝着它走回家。') },
};
export const landmarkIn = (city: City, kind: LandmarkKind): Building | undefined => { for (const b of city.buildings.values()) if (b.kind === kind) return b; return undefined; };
