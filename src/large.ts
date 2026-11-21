// Large facilities (#78, part 2): one 3×3 big brother per service, unlocked by the population milestones from 城区 to 新城.
// Except for secondary education, each serves the same need as its small kind (base): its coverage counts toward that service's coverage map, its capacity
// toward that service's load. A large one reaches further along the roads and holds more people for its upkeep, but costs
// several small ones up front and needs a 3×3 lot on a street. A city park has no capacity: it reaches further and lifts
// land value around it a little more. The big plant just supplies more water and power.
import { isService, type Kind, type ServiceKind } from './core';

export type LargeKind = 'highschool' | 'hospital' | 'policehq' | 'firehq' | 'citypark' | 'powerplant';
export const LARGE_KINDS: LargeKind[] = ['highschool', 'hospital', 'policehq', 'firehq', 'citypark', 'powerplant'];
export const isLarge = (k: Kind): k is LargeKind => (LARGE_KINDS as string[]).includes(k);
// radius: road steps of coverage at budget 1 (as SERVICES[base].radius); capacity: residents served (as SERVICE_LOAD) or, for
// the plant, supply (as UTILITY_CAPACITY); 0 for the park. value / reach: the city park's extra land-value stamp.
export type Large = { base: ServiceKind; label: string; cost: number; upkeep: number; radius: number; capacity: number; desc: string; line: string; value?: number; reach?: number };
export const LARGE: Record<LargeKind, Large> = {
 highschool: { base: 'school', label: '中学', cost: 6500, upkeep: 260, radius: 26, capacity: 2400, desc: '小学打好基础，再来这里继续读书，操场上总有人在跑步',
  line: '放学铃一响，校门口的文具店和面包房就忙起来了。' },
 hospital: { base: 'clinic', label: '综合医院', cost: 7000, upkeep: 280, radius: 26, capacity: 2400, desc: '科室齐全的大医院，夜里也亮着灯',
  line: '住院部的窗口能看见半座城，探病的人顺手带一束花。' },
 policehq: { base: 'police', label: '公安分局', cost: 5500, upkeep: 220, radius: 24, capacity: 4500, desc: '管一大片街区的分局，巡逻车从这里出发',
  line: '分局门口的老警察记得每条小路的名字。' },
 firehq: { base: 'fire', label: '消防总站', cost: 5500, upkeep: 220, radius: 24, capacity: 4500, desc: '有训练塔和三台消防车的总站',
  line: '每周三上午的演练，孩子们趴在栏杆上看云梯升起来。' },
 citypark: { base: 'park', label: '城市公园', cost: 2600, upkeep: 100, radius: 16, capacity: 0, value: .06, reach: 6, desc: '有池塘和长椅的大公园，周边地价更高',
  line: '池塘边的长椅上，每天下午都坐着下棋的老人。' },
 powerplant: { base: 'utility', label: '大型水电站', cost: 9000, upkeep: 500, radius: 0, capacity: 6500, desc: '一座顶三座的水电站，冷却塔远远就能看见',
  line: '冷却塔冒出的白汽，远看像城边的一朵云。' },
};
// The service a building provides: its own kind for a small facility, the base for a large one, undefined otherwise.
export const serviceOf = (k: Kind): ServiceKind | undefined => isService(k) ? k : isLarge(k) ? LARGE[k].base : undefined;
// The large kind of a service.
export const largeOf = (k: ServiceKind): LargeKind => LARGE_KINDS.find(l => LARGE[l].base === k)!;
