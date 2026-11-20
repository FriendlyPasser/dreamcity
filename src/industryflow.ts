// Presentation geometry only: one scale per commodity, never a new simulation balance.
import { industryNumber as number, STAGES, type IndustryRow, type Stage } from './industry';

export const FLOW_KEYS = ['rawIn', 'local', 'rawOut', 'stock', 'exported', 'imported', 'sold', 'gap'] as const;
export type FlowKey = typeof FLOW_KEYS[number];
export type Point = { x: number; y: number };
export type FlowNode = Point & { stage: Stage; width: number; height: number; visible: boolean };
export type FlowBand = {
 key: FlowKey; from: Stage; to: Stage; amount: number; width: number; d: string;
 kind: 'local' | 'outside' | 'gap'; title: string;
};
export type IndustryFlow = {
 width: number; height: number; compact: boolean; scale: number;
 nodes: FlowNode[]; bands: FlowBand[]; gapLabel: Point;
};
const curve = (a: Point, b: Point) => {
 const m = (a.x+b.x)/2;
 return `M ${a.x} ${a.y} C ${m} ${a.y}, ${m} ${b.y}, ${b.x} ${b.y}`;
};
// A branch leaves the top/bottom of a station, bends outside the main row, then approaches its destination.
const detour = (a: Point, b: Point, lane: number) =>
 `M ${a.x} ${a.y} C ${a.x} ${lane}, ${a.x+12} ${lane}, ${a.x+24} ${lane} C ${(a.x+b.x)/2} ${lane}, ${b.x} ${lane}, ${b.x} ${b.y}`;

export function industryFlow(r: IndustryRow, width: number, maxBand = 52): IndustryFlow {
 const compact = width < 600, nodeWidth = (width-4*28)/5;
 const digits = (v: number) => number(v).length;
 const textWidth = Math.max(1, nodeWidth-(compact ? 4 : 10));
 const lines = (length: number) => Math.ceil(length*(compact ? 6.2 : 6)/textWidth);
 const numericLines = Math.max(...r.nodes.map(n => compact
  ? lines(digits(n.value))+(n.capacity === null ? 0 : lines(digits(n.capacity)))+1
  : lines(digits(n.value)+(n.capacity === null ? 0 : digits(n.capacity)+3)+2)));
 const h = compact ? Math.max(64, Math.ceil(29+numericLines*12.65)) : Math.max(maxBand <= 36 ? 52 : 60, 33+numericLines*14);
 const gap = Math.max(0, r.want-r.sold), stock = Math.max(0, r.local-r.exported);
 const values = { rawIn: r.rawIn, local: r.local, rawOut: r.rawOut, stock, exported: r.exported, imported: r.imported, sold: r.sold, gap };
 const max = Math.max(1, r.rawLocal+r.rawIn, r.rawIn+r.imported, r.local, r.proc, r.exported+r.rawOut, r.want, ...Object.values(values));
 const scale = maxBand/max;
 // Zero has no ribbon. The 3px visibility floor is only for positive slivers; amounts remain exact.
 const thick = (v: number) => v > 0 ? Math.max(3, v*scale) : 0;
 const exportWidth = thick(r.rawOut)+thick(r.exported), hasExport = r.rawOut+r.exported >= 1 || r.short === 'out';
 const exportHeight = Math.max(compact ? Math.ceil(18+(lines(digits(r.exported+r.rawOut))+1)*12.65) : 32, exportWidth);
 const top = hasExport ? exportHeight+6 : 0;
 const pitch = nodeWidth+28, cy = top+h/2;
 const nodes: FlowNode[] = STAGES.map((stage, i) => ({ stage, x: i*pitch, y: top, width: nodeWidth, height: h, visible: true }));
 const exportNode: FlowNode = { stage: 'export', x: 4*pitch, y: 0, width: nodeWidth, height: exportHeight, visible: hasExport };
 nodes.push(exportNode);
 const by = (stage: Stage) => nodes.find(n => n.stage === stage)!;
 const right = (stage: Stage): Point => ({ x: by(stage).x+nodeWidth, y: cy });
 const left = (stage: Stage): Point => ({ x: by(stage).x, y: cy });
 const middle = (stage: Stage, bottom: boolean): Point => ({ x: by(stage).x+nodeWidth/2, y: bottom ? top+h : top });
 const bypass = top+h+thick(r.imported)/2+4;
 const deficitY = cy+thick(r.sold)/2+thick(gap)/2+2;
 const deficitStart = { ...right('sell'), y: deficitY }, deficitEnd = { ...left('want'), y: deficitY };
 const specs: { key: FlowKey; from: Stage; to: Stage; kind: FlowBand['kind']; d: string; title: string }[] = [
  { key: 'rawIn', from: 'import', to: 'raw', kind: 'outside', d: curve(right('import'), left('raw')), title: `城外运进${r.rawName}` },
  { key: 'local', from: 'raw', to: 'proc', kind: 'local', d: curve(right('raw'), left('proc')), title: `${r.rawName}送去${r.id === 'appl' ? '组装' : '加工'}` },
  { key: 'rawOut', from: 'raw', to: 'export', kind: 'outside', d: detour(middle('raw', false), { x: exportNode.x, y: thick(r.rawOut)/2 }, thick(r.rawOut)/2), title: `${r.rawName}运出城` },
  { key: 'stock', from: 'proc', to: 'sell', kind: 'local', d: curve(right('proc'), left('sell')), title: `城里产的${r.goodsName}送进商店` },
  { key: 'exported', from: 'proc', to: 'export', kind: 'outside', d: detour(middle('proc', false), { x: exportNode.x, y: thick(r.rawOut)+thick(r.exported)/2 }, thick(r.rawOut)+thick(r.exported)/2), title: `${r.goodsName}运出城` },
  { key: 'imported', from: 'import', to: 'sell', kind: 'outside', d: detour(middle('import', true), middle('sell', true), bypass), title: `进口成品${r.goodsName}` },
  { key: 'sold', from: 'sell', to: 'want', kind: 'local', d: curve(right('sell'), left('want')), title: `居民买到${r.name}` },
  { key: 'gap', from: 'sell', to: 'want', kind: 'gap', d: curve(deficitStart, deficitEnd), title: `居民没买到${r.name}` },
 ];
 const bands = specs.map(s => ({ ...s, amount: values[s.key], width: thick(values[s.key]), title: `${s.title} ${number(values[s.key])} ${r.unit}` }));
 const gapLabel = { x: (deficitStart.x+deficitEnd.x)/2, y: Math.max(top+h+12, deficitY+thick(gap)/2+12) };
 const height = Math.max(top+h+3, r.imported > 0 ? bypass+thick(r.imported)/2+3 : 0, gap > 0 ? gapLabel.y+3 : 0);
 return { width, height, compact, scale, nodes, bands, gapLabel };
}
