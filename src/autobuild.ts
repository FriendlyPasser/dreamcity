import { City, type Zone } from './core';
import { demandOf, type SimState } from './sim';
import { landReason, roadPlan, type Edit } from './edits';
import { roadPlanRule, zoneRule } from './challenges';
import { austerityBuildRefusal } from './loans';
import { neighbours, roadAccess } from './traffic';

export function autoStep(city: City, sim: SimState): { edit: Edit } | { pause: string } {
 const refusal = austerityBuildRefusal(sim);
 if (refusal) return { pause: refusal };
 const z = ([1, 2, 3] as Zone[]).filter(z => !zoneRule(sim, z)).sort((a, b) => demandOf(sim.demand, b)-demandOf(sim.demand, a))[0];
 if (!z || demandOf(sim.demand, z) <= .1) return { pause: '暂时没有建设需求' };
 if (sim.money < 100) return { pause: '资金不足，保留周转金' };
 const n = city.size, connected = new Uint8Array(n*n), roads: number[] = [];
 for (let i = 0; i < n*n; i++) if (city.roads[i] && (i%n===0 || i%n===n-1 || i<n || i>=n*(n-1))) { connected[i]=1; roads.push(i); }
 for (let h=0; h<roads.length; h++) for (const j of neighbours(roads[h], n)) if (j>=0 && city.roads[j] && !connected[j]) { connected[j]=1; roads.push(j); }
 const access = roadAccess(city, 3);
 const empty = (x:number,y:number) => city.inside(x,y) && !landReason(city,{x,y}) && !city.roads[y*n+x] && !city.zones[y*n+x] && !city.at(x,y);
 const available = (x:number,y:number) => empty(x,y) && access[y*n+x]>=0 && !!connected[access[y*n+x]];
 for (let i=0; i<n*n; i++) {
  const x=i%n,y=(i/n)|0;
  if (!available(x,y) || !available(x+1,y) || !available(x,y+1) || !available(x+1,y+1)) continue;
  return { edit: {t:'zone',z,a:{x,y},b:{x:x+1,y:y+1}} };
 }
 let poor=false;
 for (const i of roads) for (const [dx,dy] of [[1,0],[0,1],[-1,0],[0,-1]]) {
  const x=i%n,y=(i/n)|0, a={x:x+dx,y:y+dy};
  let length=0;
  while (length<4 && empty(x+dx*(length+1),y+dy*(length+1))) length++;
  if (!length) continue;
  const b={x:x+dx*length,y:y+dy*length}, plan=roadPlan(city,sim.money,a,b,1);
  if (plan.blocked || plan.closed || plan.bridges || roadPlanRule(city,sim,plan,1)) continue;
  if (plan.cost+100>sim.money) { poor=true; continue; }
  return {edit:{t:'road',a,b,level:1}};
 }
 return {pause:poor?'资金不足，无法延伸道路':'没有合适的空地'};
}
