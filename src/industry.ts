// The industry panel (#103 step 5): one row per commodity, raw material → processing → sales, with imports and exports at the
// two ends, and the link that is short today. Pure: reads the day's chain balance (or the saved day totals when there is no
// analysis yet) and never touches the simulation.
import { zh, LOCALE } from './i18n';
import { CHAINS } from './chains';
import { chainTrade, supplyGap, type ChainBalance, type ChainGroup, type ChainId, type ChainStats, type Commodity } from './goods';

export const STAGES = ['import', 'raw', 'proc', 'sell', 'want'] as const;
export type Stage = typeof STAGES[number] | 'export';
// Why a chain falls short, worst first: residents' money, too few shops, the freight cap, raw material, processing, no way to
// the outside (parts, or a network with no gate), the city out of money for imports. out: exports the freight cap held back.
export type Short = 'poor' | 'shops' | 'freight' | 'raw' | 'proc' | 'cutoff' | 'broke' | 'out';
// The supply layer of each commodity (tools.ts Layer).
export const CHAIN_LAYER: Record<ChainId, 'supply' | 'supplyDaily' | 'supplyAppl'> = { food: 'supply', daily: 'supplyDaily', appl: 'supplyAppl' };
export const STAGE_OF: Record<Short, Stage> = { poor: 'sell', shops: 'sell', freight: 'import', raw: 'raw', proc: 'proc', cutoff: 'import', broke: 'import', out: 'export' };
// Units lost to each cause over every road network (a network is judged on its own, so a surplus in one does not hide a gap
// in another). Below one unit a day nothing counts.
export function shortfalls(k: Commodity, groups: readonly ChainGroup[]): Record<Short, number> {
 const r: Record<Short, number> = { poor: 0, shops: 0, freight: 0, raw: 0, proc: 0, cutoff: 0, broke: 0, out: 0 };
 for (const g of groups) {
  r.poor += Math.max(0, g.want-g.need)+(g.unaffordable ?? 0);
  r.shops += Math.max(0, g.need-g.retail);
  const gap = supplyGap(g)-(g.ordered === undefined ? g.unaffordable ?? 0 : 0);
  r.out += g.heldOut;
  if (gap < 1e-6) continue;
  if (g.heldIn >= 1) r.freight += gap;
  else if (g.outside) r.broke += gap; // a network with a way out imports what it lacks, unless the city cannot pay
  else if (!k.raw && g.raw <= 0) r.cutoff += gap;
  else r[g.raw <= g.proc ? 'raw' : 'proc'] += gap; // the scarcer of the two holds the chain back
 }
 return r;
}
// The cause losing the most, when it loses at least min units a day (a sliver of a big city's need is not a short link).
export function worstShort(s: Record<Short, number>, min = 1): Short | null {
 let best: Short | null = null, v = min;
 for (const k of Object.keys(s) as Short[]) if (k !== 'out' && s[k] >= v) { best = k; v = s[k]; }
 return best ?? (s.out >= 1 ? 'out' : null);
}
// What each cause says on the panel, and the fix. Short sentences (#81 tone).
export const SHORT_TEXT: Record<Short, (k: Commodity) => string> = {
 poor: k => zh`有人买不起${k.words.name}：收入不够。附近多些岗位、通勤短一点就好`,
 shops: k => zh`商店不够，${k.words.goods}卖不过来：增建商业区`,
 freight: () => zh('出入口的货运满了，进城的货排不上：把出城的路改成大道，或建一座货运站'),
 raw: k => k.raw ? zh`${k.words.raw}不够：划一片${k.words.rawZone}，或接通城外买${k.words.raw}` : zh`${k.words.raw}运不进来：把路网接到地图边缘`,
 proc: k => zh`${k.words.procSite}不够，加工跟不上：增建${k.words.procSite}（${k.words.procZone}）`,
 cutoff: k => zh`${k.words.raw}只能从城外运来：把这片路网接到地图边缘`,
 broke: k => zh`城市资金为负，进口不起${k.words.name}`,
 out: () => zh('出城货运满了，有货运不出去：把出城的路改成大道，或建一座货运站'),
};
// Keep a positive sub-unit flow distinguishable from zero (e.g. 0.45 imported appliances).
export const industryNumber = (v: number) => v > 0 && v < 1
 ? Number(v.toPrecision(2)).toLocaleString(LOCALE, { maximumFractionDigits: 20 })
 : Math.round(v).toLocaleString(LOCALE);
export type Node = { stage: Stage; label: string; value: number; capacity: number | null; short: boolean };
export type IndustryRow = {
 id: ChainId; name: string; unit: string; rawName: string; goodsName: string; layer: string;
 nodes: Node[]; short: Short | null; shortText: string; fed: number;
 rawLocal: number; rawIn: number; rawOut: number; local: number; proc: number;
 imported: number; exported: number; sold: number; want: number;
};
// One row per chain. bal: today's balance from the analysis (per network); stats: the saved day totals, used as a single
// network when there is no analysis yet (right after loading).
export function industryRows(chains: Record<ChainId, { bal?: ChainBalance | null; stats: ChainStats }>): IndustryRow[] {
 return CHAINS.map(k => {
  const { bal, stats: s } = chains[k.id], w = k.words, u = w.unit;
  const groups: ChainGroup[] = bal?.groups ?? [{ ...s, rawOrder: s.proc, hauled: s.proc, comp: 0, outside: s.imported+s.rawIn+s.exported+s.rawOut > 0, ship: 0 }];
  const short = s.want >= 1 || s.heldOut >= 1 ? worstShort(shortfalls(k, groups), Math.max(1, .02*s.want)) : null, at = short ? STAGE_OF[short] : null;
  const nodes: Node[] = [
   { stage: 'import', label: zh('城外运进'), value: s.rawIn+s.imported, capacity: null, short: at === 'import' },
   { stage: 'raw', label: k.raw ? `${w.raw} · ${w.rawSite}` : w.raw, value: k.raw ? s.raw : s.raw+s.rawIn, capacity: null, short: at === 'raw' },
   { stage: 'proc', label: k.raw ? zh`${w.procSite}加工` : zh`${w.procSite}组装`, value: s.local, capacity: s.proc, short: at === 'proc' },
   { stage: 'sell', label: zh('商店卖出'), value: s.sold, capacity: null, short: at === 'sell' },
   { stage: 'want', label: zh('居民想要'), value: s.sold, capacity: s.want, short: false },
   { stage: 'export', label: zh('运出城'), value: s.exported+s.rawOut, capacity: null, short: at === 'export' },
  ];
  return {
   id: k.id, name: w.name, unit: u, rawName: w.raw, goodsName: w.goods,
   layer: short === 'freight' || short === 'out' ? 'traffic' : CHAIN_LAYER[k.id],
   nodes, short, shortText: short ? SHORT_TEXT[short](k) : '', fed: s.fed,
   rawLocal: s.raw, rawIn: s.rawIn, rawOut: s.rawOut, local: s.local, proc: s.proc,
   imported: s.imported, exported: s.exported, sold: s.sold, want: s.want,
  };
 });
}
// Today's import cost and export income per commodity, at each network's freight discount (the money shops and workshops paid
// and earned, as in the day's books). Falls back to list prices on the saved totals.
export function tradeByChain(chains: Record<ChainId, { bal?: ChainBalance | null; stats: ChainStats }>, exportPremium: Partial<Record<ChainId, number>> = {}) {
 return CHAINS.map(k => {
  const { bal, stats } = chains[k.id];
  let imports = 0, exports = 0;
  for (const g of bal?.groups ?? [stats]) { const t = chainTrade(k, g); imports += t.imports; exports += t.exports; }
  exports += exportPremium[k.id] ?? 0;
  return { id: k.id, name: k.words.name, imports, exports, unitsIn: stats.imported+stats.rawIn, unitsOut: stats.exported+stats.rawOut };
 });
}
