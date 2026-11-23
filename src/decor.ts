// Street decorations (#78, part one): 1×1 flower beds, small plazas and fountains. Like a tree they are cheap, need no
// street frontage and lift the land value around them a little; they sit under the 树木 tool as options. A decoration is a
// 'decor' building whose variant is its index here, so the save, undo, worker mirror and import/export carry it as-is.
import { zh } from './i18n';
import type { Building } from './core';

export type DecorId = 'bed' | 'plaza' | 'fountain';
// value / reach: the land-value stamp (same falloff as a tree's, sim.ts stamp). A tree gives .07 over 3 tiles and cleans the air;
// a decoration does not clean the air, so the bed and the plaza give less, the fountain (the dear one) a little more.
export type Decor = { id: DecorId; label: string; cost: number; value: number; reach: number; line: string };
export const DECORS: readonly Decor[] = [
 { id: 'bed', label: zh('花坛'), cost: 40, value: .05, reach: 2, line: zh('一圈矮砖围着时令花，路过的人会放慢脚步。') },
 { id: 'plaza', label: zh('小广场'), cost: 80, value: .06, reach: 3, line: zh('铺石小广场，一张长椅一盏街灯，傍晚有人在这里等人。') },
 { id: 'fountain', label: zh('喷泉'), cost: 200, value: .09, reach: 3, line: zh('街角的小喷泉，夏天孩子们围着玩水，冬天停水歇一季。') },
];
export const decorOf = (b: Pick<Building, 'kind' | 'variant'>): Decor | null => b.kind === 'decor' ? DECORS[b.variant] ?? null : null;
