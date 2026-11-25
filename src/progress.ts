// Milestones (population unlocks) and the new-city tutorial. Pure: reads city and sim state, never renders.
import { zh } from './i18n';
import { emptyRoads, specs, type City, type ServiceKind, type CultureKind, type CleanKind } from './core';
import type { LandmarkKind } from './landmarks';
import type { LargeKind } from './large';
import type { FreightKind } from './freight';
import type { PassengerKind } from './tourism';
export type Unlock = 'landfill' | 'incinerator' | 'recycler' | PassengerKind | 'ferry' | 'metro' | ServiceKind | 'nursery' | 'library' | 'university' | 'tower' | 'bus' | 'tram' | LandmarkKind | LargeKind | FreightKind | CultureKind | CleanKind;
export const UNLOCK_LABEL: Record<Unlock, string> = { garbage: zh('垃圾站'), landfill: zh('填埋场'), incinerator: zh('焚烧厂'), recycler: zh('回收中心'), airport: zh('地方小机场'), university: specs.university.label, library: specs.library.label, nursery: specs.nursery.label, station: zh('火车站'), pier: zh('客运码头'), ferry: zh('渡轮'), metro: zh('地铁'), utility: zh('水电站'), police: zh('派出所'), fire: zh('消防站'), school: zh('小学'), clinic: zh('社区诊所'), park: zh('街心公园'), tower: zh('城市公寓（4 层以上）'), bus: zh('公交站与公交线路'), tram: zh('路面电车'), lighthouse: zh('地标：河港灯塔'), gallery: zh('地标：梦城美术馆'), tvtower: zh('地标：电视塔'), highschool: zh('中学'), hospital: zh('综合医院'), policehq: zh('公安分局'), firehq: zh('消防总站'), citypark: zh('城市公园'), powerplant: zh('大型水电站'), depot: zh('货运站'), dock: zh('码头（临水）'), shrine: specs.shrine.label, bathhouse: specs.bathhouse.label, community: specs.community.label, solar: specs.solar.label, windmill: specs.windmill.label };
// claims (#58): map blocks this milestone lets the player buy (on top of the earlier ones).
export type Milestone = { pop: number; name: string; reward: number; unlocks: Unlock[]; line: string; claims: number };
export const MILESTONES: Milestone[] = [
 { pop: 0, name: zh('空地'), reward: 0, unlocks: ['utility', 'park'], claims: 0, line: zh('一条从城外接来的大道，一片空地。') },
 { pop: 50, name: zh('小村'), reward: 2000, unlocks: ['police', 'fire'], claims: 1, line: zh('第一批邻居互相认识了。城边的一块地可以买下来了。') },
 { pop: 150, name: zh('小镇'), reward: 4000, unlocks: ['garbage', 'landfill', 'school', 'nursery', 'library', 'clinic', 'bus', 'shrine', 'bathhouse', 'community', 'solar'], claims: 1, line: zh('孩子们需要一所学校，第一条公交线也可以开了。') },
 { pop: 400, name: zh('街区'), reward: 6000, unlocks: ['recycler', 'tower', 'tram', 'windmill'], claims: 2, line: zh('街道热闹起来，楼可以盖得更高了。街上也可以铺轨，跑起路面电车。') },
 { pop: 1000, name: zh('城区'), reward: 10000, unlocks: ['incinerator', 'highschool', 'hospital', 'depot', 'station'], claims: 2, line: zh('傍晚的灯一盏接一盏亮起。小学和诊所挤不下了，可以建一所中学和一座综合医院。大道边也能建货运站了，城边可以建火车站迎接旅客。') },
 { pop: 2000, name: zh('梦城'), reward: 15000, unlocks: ['policehq', 'firehq', 'metro'], claims: 2, line: zh('这是一座会做梦的城市。公安分局和消防总站可以照看一大片街区了。地铁也能从地下，把远处的街区连在一起。') },
 { pop: 3000, name: zh('河港'), reward: 18000, unlocks: ['lighthouse', 'citypark', 'dock', 'pier', 'ferry'], claims: 3, line: zh('城市越过了第一道河岸，新的街区沿水展开。河口可以立一座灯塔，水边可以修码头和客运码头、开渡轮，城里也放得下一座城市公园了。') },
 { pop: 5000, name: zh('新城'), reward: 24000, unlocks: ['gallery', 'powerplant', 'university'], claims: 3, line: zh('一片新城在老城旁边长了出来。城里终于盖得起美术馆、大型水电站和大学了；大学的研究室给科技园带来新点子。') },
 { pop: 8000, name: zh('都会'), reward: 32000, unlocks: ['tvtower', 'airport'], claims: 4, line: zh('电视塔照看全城，小机场把远方的旅客带到这里。') },
 { pop: 15000, name: zh('港湾都市'), reward: 45000, unlocks: [], claims: 12, line: zh('灯火沿着港湾铺开了。又有 12 块地可以买下来了。') },
 { pop: 28000, name: zh('梦之都'), reward: 68000, unlocks: [], claims: 30, line: zh('最后 30 块地也可以买下来了。整张地图都可以是你的梦了。') },
];
// Map blocks the player may have bought by this milestone (#58).
export const claimsAt = (level: number) => MILESTONES.slice(0, level+1).reduce((a, m) => a+m.claims, 0);
export const levelFor = (pop: number) => { let k = 0; MILESTONES.forEach((m, i) => { if (pop >= m.pop) k = i; }); return k; };
export const unlockLevel = (u: Unlock) => MILESTONES.findIndex(m => m.unlocks.includes(u));
export const isUnlocked = (level: number, u: Unlock) => unlockLevel(u) <= level;
// What a city may use: everything in free build (#84), else what its milestone has unlocked.
export const canUse = (s: { milestone: number; free?: number }, u: Unlock) => !!s.free || isUnlocked(s.milestone, u);
// Before the 街区 milestone buildings stop at three floors (no cap in free build).
export const floorCap = (level: number, free = 0) => free || isUnlocked(level, 'tower') ? Infinity : 3;
// Milestones only move forward. Returns the milestones newly passed, in order. Free build (#84) records them without a reward.
// paid: false in a challenge without milestone rewards (#84, 小本经营).
export function advanceMilestone(s: { pop: number; milestone: number; money: number; free?: number }, paid = true) {
 const passed: Milestone[] = [];
 while (s.milestone+1 < MILESTONES.length && s.pop >= MILESTONES[s.milestone+1].pop) { s.milestone++; const m = MILESTONES[s.milestone]; if (!s.free && paid) s.money += m.reward; passed.push(m); }
 return passed;
}
// Tutorial for a fresh map. Each step is done when its check passes; `tool` is the button the card points at.
type Counts = { size: number; roads: number; zones: number[]; utility: number; trees: number; parks: number };
export function counts(city: City): Counts {
 const k: Counts = { size: city.size, roads: 0, zones: [0, 0, 0, 0, 0, 0, 0], utility: 0, trees: 0, parks: 0 };
 for (let i = 0; i < city.roads.length; i++) { k.roads += city.roads[i]; k.zones[city.zones[i]]++; }
 for (const b of city.buildings.values()) { if (b.kind==='utility') k.utility++; else if (b.kind==='tree'&&!b.wild) k.trees++; else if (b.kind==='park') k.parks++; }
 return k;
}
export type TutorialStep = { title: string; body: string; tool: string; service?: ServiceKind; waitForTime?: boolean; done: (k: Counts, s: { pop: number; milestone: number; speed?: number }) => boolean };
export const TUTORIAL: TutorialStep[] = [
 { title: zh('建一座水电站'), body: zh('选「公共」→ 水电站，点在大道旁的空地上。没有水电，什么都长不起来。'), tool: 'service', service: 'utility', done: k => k.utility > 0 },
 { title: zh('铺一条街'), body: zh('选「道路」，从通往城外的大道向北或向南拖出一条支路（连着城外，居民才搬得进来）。'), tool: 'road', done: k => k.roads >= emptyRoads(k.size)+5 },
 { title: zh('划一片住宅区'), body: zh('选「住宅区」（可选低 / 中 / 高密度或商住一体），在道路两侧 3 格内拖出一片地。'), tool: 'zoneR', done: k => k.zones[1]+k.zones[4]+k.zones[5]+k.zones[6] >= 12 },
 { title: zh('给居民找工作'), body: zh('再划一块商业区和一块工业区。工业离住宅远一点，污染会少些。'), tool: 'zoneC', done: k => k.zones[2] >= 6 && k.zones[3] >= 6 },
 { title: zh('等第一户人家搬进来'), body: zh('按 ▶ 让时间流动。有水电、靠近道路、需求为正的空地会慢慢长出房子。'), tool: 'select', waitForTime: true, done: (_, s) => s.pop >= 20 },
 { title: zh('种点绿'), body: zh('种三棵银杏，或在住宅旁建一座街心公园。绿意会抬高地价。'), tool: 'tree', done: k => k.trees >= 3 || k.parks > 0 },
 { title: zh('长成小村'), body: zh('居民到 50 人会解锁派出所和消防站。之后就交给你了。'), tool: 'select', done: (_, s) => s.milestone >= 1 },
];
