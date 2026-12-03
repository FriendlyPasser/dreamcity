import { zh } from './i18n';
import { type Building, type City } from './core';
import { GARBAGE, WASTE, garbageGeneration, isWaste } from './garbage';
import { levelFor } from './progress';
import { serviceBudget, type AnalysisView, type SimState } from './sim';

const sum = (m: ReadonlyMap<number, number>) => [...m.values()].reduce((s, n) => s+n, 0);
export function garbageSummary(city: City, sim: SimState, a: AnalysisView | null) {
 const facilities = [...city.buildings.values()].filter(b => isWaste(b.kind)).sort((a,b)=>a.id-b.id);
 return {
  generated: a && sim.milestone >= levelFor(150) ? sum(garbageGeneration(city,a)) : 0,
  collected: a ? sum(a.garbage.collected) : 0,
  processed: a ? sum(a.garbage.processed) : 0,
  stored: facilities.reduce((s,b)=>s+(b.kind==='garbage'?b.store??0:0),0),
  remaining: facilities.reduce((s,b)=>s+(b.kind==='landfill'?Math.max(0,GARBAGE.landfillCap-(b.fill??0)):0),0),
  facilities,
 };
}
export function wasteRows(b: Building, sim: SimState, a: AnalysisView | null): [string,string][] {
 if(!isWaste(b.kind))return [];
 const budget=serviceBudget(sim,'garbage'), amount=a?.garbage.processed.get(b.id)??0;
 const rows:[string,string][]=[[zh('日处理能力'),zh`${(WASTE[b.kind].throughput*budget).toFixed(1)} / 天`],[zh('今天处理'),zh`${amount.toFixed(1)} / 天`]];
 if(b.kind==='garbage')rows.splice(0,2,[zh('日收运能力'),zh`${(GARBAGE.collect*budget).toFixed(1)} / 天 · 沿道路 ${Math.round(GARBAGE.radius*Math.sqrt(budget))} 格`],[zh('今天收运'),zh`${(a?.garbage.collected.get(b.id)??0).toFixed(1)} / 天`],[zh('站内暂存'),`${(b.store??0).toFixed(1)} / ${GARBAGE.storeCap}`]);
 if(b.kind==='landfill')rows.push([zh('累计填埋'),`${(b.fill??0).toFixed(1)} / ${GARBAGE.landfillCap}`],[zh('剩余容量'),`${Math.max(0,GARBAGE.landfillCap-(b.fill??0)).toFixed(1)}${(b.fill??0)>=GARBAGE.landfillCap?zh(' · 已满，暂停接收'):''}`]);
 if(b.kind==='recycler')rows.push([zh('再生木材'),zh`${(a?.garbage.raw.get(b.id)?.daily??0).toFixed(1)} / 天`],[zh('再生零件'),zh`${(a?.garbage.raw.get(b.id)?.appl??0).toFixed(1)} / 天`]);
 if(b.kind==='incinerator')rows.push([zh('余热水电'),zh`${(amount*GARBAGE.power).toFixed(1)} / 天`],[zh('周边环境'),zh('烟囱带来污染与噪音，请离住宅远一些')]);
 rows.push([zh('月维护'),sim.free?zh('自由建造 · 免费'):zh`¥${Math.round(WASTE[b.kind].upkeep*budget)} · 垃圾预算`]);
 return rows;
}
