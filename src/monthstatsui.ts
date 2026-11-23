import { statMonthLabel } from './trends';

export function paintStatsTitle(selector: string, title: string, day?: number) {
 const el = document.querySelector<HTMLElement>(selector)!;
 el.textContent = day === undefined ? title : `${title} · `;
 if (day !== undefined) {
  const label = document.createElement('small'); label.className = 'stat-month'; label.textContent = statMonthLabel(day);
  el.append(label);
 }
}
