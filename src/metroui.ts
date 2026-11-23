import { zh } from './i18n';
import type { City, Point } from './core';
import type { SimState } from './sim';
import { landReason } from './edits';
import { canUse, MILESTONES, unlockLevel } from './progress';
import { MODES, TUNNEL, metroStopSpot, tunnelPlan } from './transit';
import type { CostTag } from './inspect';

export const METRO_TOOLS = new Set(['metrostation', 'tunnel']);
export class UndergroundView {
 on = false;
 private before: boolean | null = null;
 toggle() { this.on = !this.on; if (this.before !== null) this.before = this.on; }
 tool(metro: boolean) {
  if (metro && this.before === null) { this.before = this.on; this.on = true; }
  else if (!metro && this.before !== null) { this.on = this.before; this.before = null; }
 }
}
export function metroHint(mode: string, sim: SimState) {
 if (!METRO_TOOLS.has(mode)) return null;
 if (!canUse(sim, 'metro')) return zh`地铁在居民达到 ${MILESTONES[unlockLevel('metro')].pop} 人（梦城）时解锁`;
 return mode === 'tunnel' ? zh('在已开放地块下方拖动铺隧道 · 可以穿过河流和街区 · 拖过已有隧道可以拆掉')
  : zh('点击临街的 2×2 空地建地铁站 · 下方先铺隧道 · 每趟载 320 人，不占路面');
}
function refusal(sim: SimState): CostTag | null {
 if (!canUse(sim, 'metro')) return { text: zh`地铁 · 居民 ${MILESTONES[unlockLevel('metro')].pop} 人解锁`, bad: true };
 if (!sim.free && sim.austerity.active) return { text: zh('地铁 · 紧缩中暂停新建'), bad: true };
 return null;
}
export function metroStationCostTag(city: City, sim: SimState, p: Point): CostTag {
 const why = refusal(sim); if (why) return why;
 const land = landReason(city, p, 2, 2); if (land) return { text: zh`地铁站 · ${land}`, bad: true };
 const s = metroStopSpot(city, sim.tunnels, p), m = MODES.metro;
 if (!s.free) return { text: zh('地铁站 · 需要 2×2 空地'), bad: true };
 if (!s.road) return { text: zh('地铁站 · 需要临街'), bad: true };
 if (!s.tunnel) return { text: zh('地铁站 · 下方需要先铺隧道'), bad: true };
 if (!sim.free && sim.money < m.stopCost) return { text: zh`地铁站 · 资金不够（需 ¥${m.stopCost}）`, bad: true };
 return { text: zh`地铁站 · ${sim.free ? zh('自由建造') : `¥${m.stopCost}`} · 月维护 ¥${m.stopUpkeep}`, bad: false };
}
export function tunnelCostTag(city: City, sim: SimState, a: Point, b: Point): CostTag {
 const why = refusal(sim); if (why) return why;
 const p = tunnelPlan(city, sim.tunnels, a, b);
 if (p.closed) return { text: zh('隧道 · 这块地还没开放，请先在「扩张」里买下'), bad: true };
 if (p.off) return { text: zh`拆掉 ${p.tiles.length} 格隧道`, bad: false };
 const cost = p.add.length*TUNNEL.cost, bad = !sim.free && cost > sim.money;
 return { text: zh`隧道 ${p.add.length} 格 · ${sim.free ? zh('自由建造') : `¥${cost}`}${bad ? zh(' · 资金不够') : ''}`, bad };
}
