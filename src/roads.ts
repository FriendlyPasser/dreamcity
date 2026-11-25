// Road levels (#57, #233). Level 4 is a pedestrian street where only trams and local waste collection may enter.
// 街道 keeps the numbers roads had before levels existed, so old saves (all 1) simulate exactly as before.
import { zh } from './i18n';
import type { Building, City } from './core';
export type RoadLevel = 1 | 2 | 3 | 4;
export type RoadSpec = {
 name: string; short: string; desc: string;
 cost: number;     // per tile to build
 upkeep: number;   // per tile per month
 capacity: number; // commuters per tile before it slows down
 time: number;     // free-flow travel cost per tile (街道 = 1; lower is faster)
 noise: number; side: number; // noise on the tile and on each off-road neighbour
 value: number;    // land value added to each off-road neighbour
};
export const ROAD_LEVELS: Record<RoadLevel, RoadSpec> = {
 1: { name: zh('街道'), short: zh('双车道 · 标准'), desc: zh('普通双车道：容量、噪音、造价都居中'), cost: 20, upkeep: .5, capacity: 80, time: 1, noise: .25, side: .08, value: 0 },
 2: { name: zh('小路'), short: zh('单车道 · 安静'), desc: zh('窄巷小路：便宜、安静，路边住宅地价略高，但容量只有街道一半、车速慢'), cost: 12, upkeep: .3, capacity: 40, time: 1.3, noise: .12, side: .03, value: .03 },
 3: { name: zh('大道'), short: zh('四车道 · 快速'), desc: zh('四车道大道：容量是街道两倍、车速更快，但贵、吵，适合做城市干道'), cost: 50, upkeep: 1.2, capacity: 160, time: .8, noise: .4, side: .14, value: -.02 },
 4: { name: zh('步行商店街'), short: zh('步行 · 可铺轨'), desc: zh('暖色石板步道：汽车和货车禁行，可铺电车轨道，沿街店铺营业额增加 12%'), cost: 35, upkeep: .6, capacity: 0, time: 3, noise: .02, side: 0, value: .05 },
};
// Picker order: quiet to busy.
export const ROAD_ORDER: RoadLevel[] = [4, 2, 1, 3];
export const isLevel = (v: unknown): v is RoadLevel => v === 1 || v === 2 || v === 3 || v === 4;
export const motorRoad = (v: number) => !!v && v !== 4;
export const PEDESTRIAN_SHOP_BOOST = .12;
export function pedestrianFrontage(city: City, b: Pick<Building, 'x' | 'y' | 'w' | 'd'>) {
 for (let x=b.x; x<b.x+b.w; x++) if (city.level(x,b.y-1)===4 || city.level(x,b.y+b.d)===4) return true;
 for (let y=b.y; y<b.y+b.d; y++) if (city.level(b.x-1,y)===4 || city.level(b.x+b.w,y)===4) return true;
 return false;
}
// Spec of a road tile value; non-road tiles read as 街道 so callers that guard on the road never see undefined.
export const roadSpec = (v: number) => ROAD_LEVELS[(isLevel(v) ? v : 1) as RoadLevel];
// Cost of turning a tile of level `from` (0 = empty) into `to`: full price on fresh ground, only the difference when upgrading,
// nothing when downgrading (no refunds, like demolition).
export const levelCost = (from: number, to: RoadLevel) => from ? Math.max(0, ROAD_LEVELS[to].cost-roadSpec(from).cost) : ROAD_LEVELS[to].cost;
