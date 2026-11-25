import type { Graphics } from 'pixi.js';
import type { Building, City } from './core';
import { project, type Facing } from './camera';
import { zh } from './i18n';
import type { Employment } from './traffic';
import { LONG_COMMUTE, WORK_ISSUES, workAccessHomes, type WorkIssue } from './workaccess';

const LABELS: Record<WorkIssue, string> = {
 unreachable: zh('道路到不了岗位'),
 long: zh`平均通勤超过 ${LONG_COMMUTE} 分钟`,
 noVacancy: zh('可达岗位已满或无合适空缺'),
};
const COLORS = { unreachable: 0xb04661, long: 0xa65d13, noVacancy: 0x4267aa };
export const WORK_ACCESS_NOTE = zh('统计月只记录搬出人数和原因；地图显示当前住宅，不是搬出地点。');
export const WORK_ACCESS_CLEAR = zh('当前未发现就业可达性问题。');
export const WORK_ACCESS_WAIT = zh('正在获取当前就业数据。');

export function WorkAccessOverlay(graphics: Graphics, locate: (b: Building) => void) {
 const status = document.querySelector<HTMLElement>('#work-access-status')!;
 let groups: ReturnType<typeof workAccessHomes> | null = null, lastCity: City | null = null, lastEmployment: Employment | null = null;
 let lastFacing: Facing = 0;
 let next = { unreachable: 0, long: 0, noVacancy: 0 };
 const buttons = WORK_ISSUES.map((key, i) => {
  const button = document.createElement('button');
  button.type = 'button';
  button.dataset.workIssue = key;
  const badge = document.createElement('span');
  badge.className = 'work-access-badge';
  badge.style.backgroundColor = '#' + COLORS[key].toString(16);
  badge.textContent = 'I'.repeat(i + 1);
  badge.setAttribute('aria-hidden', 'true');
  const label = document.createElement('span');
  button.append(badge, label);
  button.onclick = () => {
   const homes = groups?.[key];
   if (homes?.length) locate(homes[next[key]++ % homes.length]);
  };
  return { button, label };
 });
 document.querySelector('#work-access-keys')!.append(...buttons.map(x => x.button));

 function paint(city: City, employment: Employment | null, facing: Facing = 0) {
  if (lastCity === city && lastEmployment === employment && lastFacing === facing) return;
  if (lastCity !== city) next = { unreachable: 0, long: 0, noVacancy: 0 };
  lastCity = city; lastEmployment = employment; lastFacing = facing;
  groups = employment ? workAccessHomes(city, employment) : null;
  graphics.clear();
  const marks = new Map<Building, WorkIssue[]>();
  WORK_ISSUES.forEach((key, i) => {
   const homes = groups?.[key] ?? [], { button, label } = buttons[i];
   button.hidden = !homes.length;
   if (homes.length) label.textContent = zh`${LABELS[key]} · ${homes.length} 栋`;
   for (const b of homes) {
    let list = marks.get(b);
    if (!list) marks.set(b, list = []);
    list.push(key);
   }
  });
  status.textContent = !employment ? WORK_ACCESS_WAIT : marks.size ? zh('点击图例可逐栋定位。') : WORK_ACCESS_CLEAR;
  const iso = project(facing);
  for (const [b, issues] of marks) {
   const ez = city.elev(b.x, b.y);
   const corners = [iso(b.x, b.y, ez), iso(b.x+b.w, b.y, ez), iso(b.x+b.w, b.y+b.d, ez), iso(b.x, b.y+b.d, ez)];
   const color = COLORS[issues[0]];
   graphics.poly(corners.flatMap(p => [p.x, p.y])).fill({ color, alpha: .14 }).stroke({ color, width: 3 });
   const { x, y } = corners.reduce((front, p) => p.y > front.y ? p : front);
   issues.forEach((key, i) => {
    const cx = x + (i - (issues.length - 1)/2)*19, cy = y + 2;
    graphics.circle(cx, cy, 8).fill(COLORS[key]).stroke({ color: 0xfffbef, width: 1.75 });
    const n = WORK_ISSUES.indexOf(key)+1;
    for (let j = 0; j < n; j++) {
     const dx = (j - (n - 1)/2)*3.5;
     graphics.moveTo(cx+dx, cy-3.5).lineTo(cx+dx, cy+3.5).stroke({ color: 0xfffbef, width: 1.5, cap: 'round' });
    }
   });
  }
 }
 function focusFirst() {
  const key = WORK_ISSUES.find(key => groups?.[key].length);
  if (key && groups) {
   next[key] = 1;
   locate(groups[key][0]);
   buttons[WORK_ISSUES.indexOf(key)].button.focus({ preventScroll: true });
  }
 }
 return { paint, focusFirst };
}
