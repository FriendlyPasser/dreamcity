// Ledger & cash forecast modal dialog (#112 step 1). Updates DOM nodes in place so live ticks never detach controls.
import type { City } from './core';
import { ledgerReport, type LedgerRow } from './ledger';
import type { Analysis, SimState } from './sim';
import { sparkPoints } from './trends';

export const ledgerDialog = () => document.querySelector<HTMLDialogElement>('#ledger-dialog')!;

const SVG_NS = 'http://www.w3.org/2000/svg';
const expanded = new Set<string>();
let wired = false;
let rowKey = '';

type RowDom = {
 nameIcon: HTMLElement;
 label: HTMLElement;
 poly: SVGPolylineElement;
 amt: HTMLElement;
 itemsList: HTMLUListElement;
};
const rowRefs = new Map<string, RowDom>();

const int = (v: number) => Math.round(v).toLocaleString('zh-CN');
const yuan = (v: number) => `¥${int(v)}`;
const signedYuan = (v: number) => (v > 0 ? `+${yuan(v)}` : v < 0 ? `−${yuan(-v)}` : yuan(0));

/** Attach dialog listeners once. */
export function wireLedger() {
 if (wired) return;
 wired = true;
 const dlg = ledgerDialog();
 document.querySelector<HTMLButtonElement>('#ledger-close')!.onclick = () => dlg.close();
 dlg.onclick = e => {
  if (e.target === dlg) { dlg.close(); return; }
  const btn = (e.target as Element).closest<HTMLButtonElement>('[data-led-toggle]');
  if (!btn) return;
  const id = btn.dataset.ledToggle!;
  if (expanded.has(id)) expanded.delete(id); else expanded.add(id);
  const open = expanded.has(id);
  btn.setAttribute('aria-expanded', open ? 'true' : 'false');
  const icon = btn.querySelector<HTMLElement>('.led-name i');
  if (icon) icon.textContent = open ? '▾' : '▸';
  const row = btn.closest('.led-row');
  row?.classList.toggle('open', open);
  const items = row?.querySelector<HTMLElement>('.led-items');
  if (items) items.hidden = !open;
 };
}

function buildRow(r: LedgerRow): HTMLElement {
 const isOpen = expanded.has(r.id);
 const row = document.createElement('div');
 row.className = `led-row${isOpen ? ' open' : ''}`;
 row.dataset.ledRow = r.id;

 const btn = document.createElement('button');
 btn.type = 'button';
 btn.className = 'led-head';
 btn.dataset.ledToggle = r.id;
 btn.setAttribute('aria-expanded', isOpen ? 'true' : 'false');

 const name = document.createElement('span');
 name.className = 'led-name';
 const icon = document.createElement('i');
 icon.setAttribute('aria-hidden', 'true');
 icon.textContent = isOpen ? '▾' : '▸';
 const label = document.createElement('span');
 name.append(icon, label);

 const svg = document.createElementNS(SVG_NS, 'svg');
 svg.setAttribute('class', 'spark led-spark');
 svg.setAttribute('viewBox', '0 0 64 18');
 svg.setAttribute('width', '64');
 svg.setAttribute('height', '18');
 svg.setAttribute('aria-hidden', 'true');
 const poly = document.createElementNS(SVG_NS, 'polyline');
 svg.append(poly);

 const amt = document.createElement('b');
 amt.className = 'led-amt';
 btn.append(name, svg, amt);

 const itemsList = document.createElement('ul');
 itemsList.className = 'led-items';
 itemsList.hidden = !isOpen;

 row.append(btn, itemsList);
 rowRefs.set(r.id, { nameIcon: icon, label, poly, amt, itemsList });
 return row;
}

function updateRowDom(r: LedgerRow) {
 const dom = rowRefs.get(r.id);
 if (!dom) return;
 const isOpen = expanded.has(r.id);
 dom.nameIcon.textContent = isOpen ? '▾' : '▸';
 dom.label.textContent = r.label;
 dom.amt.textContent = r.kind === 'income'
  ? (r.amount > 0 ? `+${yuan(r.amount)}` : yuan(0))
  : (r.amount > 0 ? `−${yuan(r.amount)}` : yuan(0));

 if (r.spark.length) {
  const lo = Math.min(...r.spark), hi = Math.max(...r.spark);
  dom.poly.setAttribute('points', sparkPoints(r.spark, 64, 18, lo, hi));
 } else {
  dom.poly.removeAttribute('points');
 }

 dom.itemsList.hidden = !isOpen;
 while (dom.itemsList.children.length > r.items.length) dom.itemsList.lastElementChild?.remove();
 while (dom.itemsList.children.length < r.items.length) {
  const li = document.createElement('li');
  const sp = document.createElement('span');
  const titleNode = document.createTextNode('');
  const sm = document.createElement('small');
  sp.append(titleNode, sm);
  const b = document.createElement('b');
  li.append(sp, b);
  dom.itemsList.append(li);
 }
 r.items.forEach((it, idx) => {
  const li = dom.itemsList.children[idx]!;
  const sp = li.firstElementChild as HTMLElement;
  sp.firstChild!.textContent = it.label;
  sp.querySelector('small')!.textContent = it.meta;
  li.lastElementChild!.textContent = yuan(it.amount);
 });
}

function ensureSections(incomeRows: LedgerRow[], expenseRows: LedgerRow[]) {
 const nextKey = `${incomeRows.map(r => r.id).join(',')}|${expenseRows.map(r => r.id).join(',')}`;
 const host = document.querySelector<HTMLElement>('#ledger-sections')!;
 if (nextKey === rowKey && rowRefs.size) return;
 rowKey = nextKey;
 rowRefs.clear();
 host.textContent = '';

 const sum = document.createElement('p');
 sum.className = 'led-summary';
 sum.id = 'led-summary';
 sum.append(document.createElement('span'), document.createElement('b'));

 const cols = document.createElement('div');
 cols.className = 'led-cols';

 const makeGroup = (title: string, ariaLabel: string, amtId: string, rows: LedgerRow[]) => {
  const sec = document.createElement('section');
  sec.className = 'led-group';
  sec.setAttribute('aria-label', ariaLabel);
  const head = document.createElement('header');
  head.className = 'led-group-head';
  const h3 = document.createElement('h3');
  h3.textContent = title;
  const b = document.createElement('b');
  b.id = amtId;
  head.append(h3, b);
  sec.append(head);
  for (const r of rows) sec.append(buildRow(r));
  return sec;
 };

 cols.append(
  makeGroup('收入明细', '收入明细', 'led-inc-total', incomeRows),
  makeGroup('支出明细', '支出明细', 'led-exp-total', expenseRows),
 );
 host.append(sum, cols);
}

/** Paint the ledger dialog with current city, sim, and analysis data. */
export function paintLedger(city: City, sim: SimState, analysis?: Analysis | null) {
 wireLedger();
 const r = ledgerReport(city, sim, analysis);
 document.querySelector<HTMLElement>('#ledger-change')!.textContent = r.changeNote;

 const mtd = r.mtd;
 const fc = r.forecast;
 const warnDeplete = !fc.free && (fc.alreadyOut || fc.depletionMonths !== null);
 const fcHtml = fc.free
  ? `<p class="led-card-main">自由建造 · 资金不限</p><p class="led-card-sub">无见底风险与资金限制</p>`
  : fc.basedOnMonths === 0
   ? `<p class="led-card-main">等待首月结算</p><p class="led-card-sub">满 1 个月后按近 3 个月均净收支推算未来 6 个月</p>`
   : `<p class="led-card-main">6 个月后预计：<b>${yuan(fc.projectedMoney6m ?? sim.money)}</b></p>
      <p class="led-card-sub">近 ${fc.basedOnMonths} 个月月均净结余 ${signedYuan(fc.avgNet ?? 0)}</p>
      ${warnDeplete ? `<p class="led-warn">${fc.alreadyOut ? '资金已见底（≤ ¥0）' : `预计 ${fc.depletionMonths} 个月后（${fc.depletionMonthLabel}）资金见底`}</p>` : ''}`;

 document.querySelector<HTMLElement>('#ledger-cards')!.innerHTML = `
  <article class="led-card" id="led-mtd">
   <header><strong>本月进行中</strong><span>已过 ${mtd.elapsedDays} / ${mtd.totalDays} 天</span></header>
   <p class="led-card-main">月底预计结余：<b>${signedYuan(mtd.projectedNet)}</b></p>
   <p class="led-card-sub">截至今日收 +${yuan(mtd.incomeSoFar)} / 支 −${yuan(mtd.upkeepSoFar)}（月度按全月推算收 +${yuan(mtd.projectedIncome)} / 支 −${yuan(mtd.projectedUpkeep)}）</p>
   <p class="led-card-sub">${mtd.projectedEndMoney === null ? '自由建造：月底资金不限' : `月底预计资金 ${yuan(mtd.projectedEndMoney)}`}</p>
  </article>
  <article class="led-card${warnDeplete ? ' warn' : ''}" id="led-forecast">
   <header><strong>6 个月资金预测</strong><span>${fc.basedOnMonths ? `近 ${fc.basedOnMonths} 个月均值` : '暂无样本'}</span></header>
   ${fcHtml}
  </article>
 `;

 ensureSections(r.incomeRows, r.expenseRows);
 const sumEl = document.querySelector<HTMLElement>('#led-summary')!;
 sumEl.firstElementChild!.textContent = r.settled ? `${r.monthLabel}已结算` : '首月尚未结算';
 sumEl.lastElementChild!.textContent = `上月结余 ${signedYuan(r.net)}${r.rewardsIncome > 0 ? `（含一次性奖励 +${yuan(r.rewardsIncome)}）` : ''}`;
 document.querySelector<HTMLElement>('#led-inc-total')!.textContent = `+${yuan(r.totalIncome)}`;
 document.querySelector<HTMLElement>('#led-exp-total')!.textContent = `−${yuan(r.totalExpense)}`;
 for (const row of r.incomeRows) updateRowDom(row);
 for (const row of r.expenseRows) updateRowDom(row);
}

/** Paint and open the ledger & forecast dialog. */
export function openLedger(city: City, sim: SimState, analysis?: Analysis | null) {
 paintLedger(city, sim, analysis);
 const dlg = ledgerDialog();
 if (!dlg.open) dlg.showModal();
}
