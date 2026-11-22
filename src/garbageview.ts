import { type Building, type City } from './core';
import { GARBAGE, WASTE, garbageGeneration, isWaste } from './garbage';
import { levelFor } from './progress';
import { serviceBudget, type Analysis, type SimState } from './sim';

const sum = (m: ReadonlyMap<number, number>) => [...m.values()].reduce((s, n) => s+n, 0);
export function garbageSummary(city: City, sim: SimState, a: Analysis | null) {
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
export function wasteRows(b: Building, sim: SimState, a: Analysis | null): [string,string][] {
 if(!isWaste(b.kind))return [];
 const budget=serviceBudget(sim,'garbage'), amount=a?.garbage.processed.get(b.id)??0;
 const rows:[string,string][]=[['日处理能力',`${(WASTE[b.kind].throughput*budget).toFixed(1)} / 天`],['今天处理',`${amount.toFixed(1)} / 天`]];
 if(b.kind==='garbage')rows.splice(0,2,['日收运能力',`${(GARBAGE.collect*budget).toFixed(1)} / 天 · 沿道路 ${Math.round(GARBAGE.radius*Math.sqrt(budget))} 格`],['今天收运',`${(a?.garbage.collected.get(b.id)??0).toFixed(1)} / 天`],['站内暂存',`${(b.store??0).toFixed(1)} / ${GARBAGE.storeCap}`]);
 if(b.kind==='landfill')rows.push(['累计填埋',`${(b.fill??0).toFixed(1)} / ${GARBAGE.landfillCap}`],['剩余容量',`${Math.max(0,GARBAGE.landfillCap-(b.fill??0)).toFixed(1)}${(b.fill??0)>=GARBAGE.landfillCap?' · 已满，暂停接收':''}`]);
 if(b.kind==='recycler')rows.push(['再生木材',`${(a?.garbage.raw.get(b.id)?.daily??0).toFixed(1)} / 天`],['再生零件',`${(a?.garbage.raw.get(b.id)?.appl??0).toFixed(1)} / 天`]);
 if(b.kind==='incinerator')rows.push(['余热水电',`${(amount*GARBAGE.power).toFixed(1)} / 天`],['周边环境','烟囱带来污染与噪音，请离住宅远一些']);
 rows.push(['月维护',sim.free?'自由建造 · 免费':`¥${Math.round(WASTE[b.kind].upkeep*budget)} · 垃圾预算`]);
 return rows;
}
