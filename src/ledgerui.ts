// Ledger & cash forecast modal dialog (#112 step 1). Updates DOM nodes in place so live ticks never detach controls.
import { zh } from './i18n';
import { yuan, type City } from './core';
import { ledgerReport, type LedgerRow } from './ledger';
import {
 LOAN_TIERS,
 LOAN_TIER_ORDER,
 MAX_ACTIVE_LOANS,
 creditLimit,
 outstandingPrincipal,
 borrowCheck,
 installmentFor,
 type LoanTier,
} from './loans';
import type { AnalysisView, SimState } from './sim';
import { sparkPoints } from './trends';

export const ledgerDialog = () => document.querySelector<HTMLDialogElement>('#ledger-dialog')!;

export type LedgerUIHooks = {
 onBorrow?: (tier: LoanTier) => void;
 onRepay?: (id: number) => void;
};

let ledgerHooks: LedgerUIHooks = {};

export function focusTreasury() {
 const el = document.querySelector<HTMLElement>('#ledger-treasury');
 el?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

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

type TreasuryTierDom = {
 btn: HTMLButtonElement;
 label: HTMLElement;
 principal: HTMLElement;
 meta: HTMLElement;
 inst: HTMLElement;
 reason: HTMLElement;
};

type TreasuryDom = {
 freeNotice: HTMLElement;
 content: HTMLElement;
 austerity: HTMLElement;
 limit: HTMLElement;
 used: HTMLElement;
 avail: HTMLElement;
 count: HTMLElement;
 tierBtns: Map<LoanTier, TreasuryTierDom>;
 emptyNote: HTMLElement;
 loansList: HTMLUListElement;
};

let treasuryRefs: TreasuryDom | null = null;

const signedYuan = (v: number) => (v > 0 ? `+${yuan(v)}` : v < 0 ? `−${yuan(-v)}` : yuan(0));

function ensureTreasuryDom(): TreasuryDom | null {
 if (treasuryRefs) return treasuryRefs;
 const host = document.querySelector<HTMLElement>('#ledger-treasury');
 if (!host) return null;
 host.textContent = '';

 const freeNotice = document.createElement('div');
 freeNotice.className = 'treasury-free';
 freeNotice.textContent = zh('自由建造模式下资金不限，无需借贷。');
 freeNotice.hidden = true;

 const content = document.createElement('div');
 content.className = 'treasury-content';

 const austerity = document.createElement('div');
 austerity.className = 'treasury-austerity';
 austerity.hidden = true;

 const head = document.createElement('header');
 head.className = 'treasury-head';
 const h3 = document.createElement('h3');
 h3.textContent = zh('信用金库');
 const stats = document.createElement('div');
 stats.className = 'treasury-stats';

 const mkStat = (lbl: string, id: string) => {
  const sp = document.createElement('span');
  sp.textContent = `${lbl} `;
  const b = document.createElement('b');
  b.id = id;
  sp.append(b);
  stats.append(sp);
  return b;
 };
 const limit = mkStat(zh('授信额度'), 'treasury-limit');
 const used = mkStat(zh('在贷待还'), 'treasury-used');
 const avail = mkStat(zh('可用额度'), 'treasury-avail');
 const count = mkStat(zh('在贷笔数'), 'treasury-count');
 head.append(h3, stats);

 const tiersBox = document.createElement('div');
 tiersBox.className = 'treasury-tiers';
 const tierBtns = new Map<LoanTier, TreasuryTierDom>();

 for (const tier of LOAN_TIER_ORDER) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'treasury-tier';
  btn.dataset.loanTier = tier;

  const top = document.createElement('span');
  top.className = 'tier-top';
  const label = document.createElement('strong');
  label.className = 'tier-label';
  const principal = document.createElement('b');
  principal.className = 'tier-principal';
  top.append(label, principal);

  const meta = document.createElement('span');
  meta.className = 'tier-meta';
  const inst = document.createElement('span');
  inst.className = 'tier-inst';
  const reason = document.createElement('small');
  reason.className = 'tier-reason';
  reason.hidden = true;

  btn.append(top, meta, inst, reason);
  btn.onclick = () => {
   if (!btn.disabled) ledgerHooks.onBorrow?.(tier);
  };
  tiersBox.append(btn);
  tierBtns.set(tier, { btn, label, principal, meta, inst, reason });
 }

 const loansBox = document.createElement('div');
 loansBox.className = 'treasury-loans-box';
 const loansHead = document.createElement('div');
 loansHead.className = 'treasury-loans-head';
 const loansTitle = document.createElement('strong');
 loansTitle.textContent = zh('在贷记录');
 const emptyNote = document.createElement('span');
 emptyNote.className = 'treasury-empty';
 emptyNote.id = 'treasury-loans-empty';
 emptyNote.textContent = zh('当前无在贷记录');
 loansHead.append(loansTitle, emptyNote);

 const loansList = document.createElement('ul');
 loansList.className = 'treasury-loans';
 loansList.id = 'treasury-loans';
 loansList.onclick = e => {
  const target = (e.target as Element).closest<HTMLButtonElement>('[data-loan-repay]');
  if (!target || target.disabled) return;
  const id = Number(target.dataset.loanRepay);
  if (!Number.isNaN(id)) ledgerHooks.onRepay?.(id);
 };
 loansBox.append(loansHead, loansList);

 content.append(austerity, head, tiersBox, loansBox);
 host.append(freeNotice, content);

 treasuryRefs = {
  freeNotice,
  content,
  austerity,
  limit,
  used,
  avail,
  count,
  tierBtns,
  emptyNote,
  loansList,
 };
 return treasuryRefs;
}

function updateTreasuryDom(dom: TreasuryDom, sim: SimState) {
 if (sim.free) {
  dom.freeNotice.hidden = false;
  dom.content.hidden = true;
  return;
 }
 dom.freeNotice.hidden = true;
 dom.content.hidden = false;

 if (sim.austerity.active) {
  dom.austerity.hidden = false;
  dom.austerity.textContent = zh`⚠ 连续 ${sim.austerity.deficitMonths} 个月底资金为负触发财政紧缩：暂停新建设施与新贷款、预算上限 100%，月底资金转正（≥ ¥0）自动解除。`;
 } else {
  dom.austerity.hidden = true;
  dom.austerity.textContent = '';
 }

 const lim = creditLimit(sim);
 const out = outstandingPrincipal(sim.loans);
 const av = Math.max(0, lim - out);
 dom.limit.textContent = yuan(lim);
 dom.used.textContent = yuan(out);
 dom.avail.textContent = yuan(av);
 dom.count.textContent = zh`${sim.loans.length} / ${MAX_ACTIVE_LOANS} 笔`;

 for (const tier of LOAN_TIER_ORDER) {
  const tDom = dom.tierBtns.get(tier);
  if (!tDom) continue;
  const spec = LOAN_TIERS[tier];
  const chk = borrowCheck(sim, tier);
  const inst0 = installmentFor({ id: 0, tier, remaining: spec.principal, monthsLeft: spec.months, borrowedDay: sim.day });

  tDom.label.textContent = spec.label;
  tDom.principal.textContent = `+${yuan(spec.principal)}`;
  tDom.meta.textContent = zh`${spec.months} 个月 · 月息 ${(spec.monthlyRate * 100).toFixed(1)}%`;
  tDom.inst.textContent = zh`首月预还 ${yuan(inst0.principal + inst0.interest)}（本 ${yuan(inst0.principal)} + 息 ${yuan(inst0.interest)}）`;
  tDom.btn.disabled = !chk.ok;
  if (!chk.ok) {
   tDom.reason.hidden = false;
   tDom.reason.textContent = chk.reason;
  } else {
   tDom.reason.hidden = true;
   tDom.reason.textContent = '';
  }
 }

 const loans = sim.loans;
 dom.emptyNote.hidden = loans.length > 0;
 dom.loansList.hidden = loans.length === 0;

 while (dom.loansList.children.length > loans.length) {
  dom.loansList.lastElementChild?.remove();
 }
 while (dom.loansList.children.length < loans.length) {
  const li = document.createElement('li');
  li.className = 'treasury-loan-item';

  const info = document.createElement('div');
  info.className = 'treasury-loan-info';
  const tag = document.createElement('strong');
  tag.className = 'treasury-loan-tag';
  const rem = document.createElement('b');
  rem.className = 'treasury-loan-rem';
  const term = document.createElement('span');
  term.className = 'treasury-loan-term';
  const inst = document.createElement('span');
  inst.className = 'treasury-loan-inst';
  info.append(tag, rem, term, inst);

  const repayBtn = document.createElement('button');
  repayBtn.type = 'button';
  repayBtn.className = 'treasury-repay-btn';

  li.append(info, repayBtn);
  dom.loansList.append(li);
 }

 loans.forEach((l, idx) => {
  const li = dom.loansList.children[idx] as HTMLElement;
  const tag = li.querySelector('.treasury-loan-tag')!;
  const rem = li.querySelector('.treasury-loan-rem')!;
  const term = li.querySelector('.treasury-loan-term')!;
  const inst = li.querySelector('.treasury-loan-inst')!;
  const btn = li.querySelector<HTMLButtonElement>('.treasury-repay-btn')!;

  const spec = LOAN_TIERS[l.tier];
  const instVal = installmentFor(l);

  tag.textContent = `${spec.label} #${l.id}`;
  rem.textContent = zh`待还 ${yuan(l.remaining)}`;
  term.textContent = zh`剩余 ${l.monthsLeft} 期`;
  inst.textContent = zh`下期 ${yuan(instVal.principal + instVal.interest)}（本金 ${yuan(instVal.principal)} + 息 ${yuan(instVal.interest)}）`;

  btn.dataset.loanRepay = String(l.id);
  btn.textContent = zh`提前还清 ${yuan(l.remaining)}`;
  btn.disabled = sim.money < l.remaining;
 });
}

/** Attach dialog listeners once. */
export function wireLedger(hooks?: LedgerUIHooks) {
 if (hooks) ledgerHooks = hooks;
 if (wired) return;
 wired = true;
 ensureTreasuryDom();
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
  makeGroup(zh('收入明细'), zh('收入明细'), 'led-inc-total', incomeRows),
  makeGroup(zh('支出明细'), zh('支出明细'), 'led-exp-total', expenseRows),
 );
 host.append(sum, cols);
}

/** Paint the ledger dialog with current city, sim, and analysis data. */
export function paintLedger(city: City, sim: SimState, analysis?: AnalysisView | null) {
 wireLedger();
 const tDom = ensureTreasuryDom();
 if (tDom) updateTreasuryDom(tDom, sim);
 const r = ledgerReport(city, sim, analysis);
 document.querySelector<HTMLElement>('#ledger-change')!.textContent = r.changeNote;

 const mtd = r.mtd;
 const fc = r.forecast;
 const warnDeplete = !fc.free && (fc.alreadyOut || fc.depletionMonths !== null);
 const fcHtml = fc.free
  ? zh(`<p class="led-card-main">自由建造 · 资金不限</p><p class="led-card-sub">无见底风险与资金限制</p>`)
  : fc.basedOnMonths === 0
   ? zh(`<p class="led-card-main">等待首月结算</p><p class="led-card-sub">满 1 个月后按近 3 个月均净收支推算未来 6 个月</p>`)
   : `<p class="led-card-main">${zh`6 个月后预计：`}<b>${yuan(fc.projectedMoney6m ?? sim.money)}</b></p>
      <p class="led-card-sub">${zh`近 ${fc.basedOnMonths} 个月月均净结余 ${signedYuan(fc.avgNet ?? 0)}`}</p>
      ${warnDeplete ? `<p class="led-warn">${fc.alreadyOut ? zh('资金已见底（≤ ¥0）') : zh`预计 ${fc.depletionMonths} 个月后（${fc.depletionMonthLabel}）资金见底`}</p>` : ''}`;

 document.querySelector<HTMLElement>('#ledger-cards')!.innerHTML = `
  <article class="led-card" id="led-mtd">
   <header><strong>${zh`本月进行中`}</strong><span>${zh`已过 ${mtd.elapsedDays} / ${mtd.totalDays} 天`}</span></header>
   <p class="led-card-main">${zh`月底预计结余：`}<b>${signedYuan(mtd.projectedNet)}</b></p>
   <p class="led-card-sub">${zh`截至今日收 +${yuan(mtd.incomeSoFar)} / 支 −${yuan(mtd.upkeepSoFar)}（月度按全月推算收 +${yuan(mtd.projectedIncome)} / 支 −${yuan(mtd.projectedUpkeep)}）`}</p>
   <p class="led-card-sub">${mtd.projectedEndMoney === null ? zh('自由建造：月底资金不限') : zh`月底预计资金 ${yuan(mtd.projectedEndMoney)}`}</p>
  </article>
  <article class="led-card${warnDeplete ? ' warn' : ''}" id="led-forecast">
   <header><strong>${zh`6 个月资金预测`}</strong><span>${fc.basedOnMonths ? zh`近 ${fc.basedOnMonths} 个月均值` : zh('暂无样本')}</span></header>
   ${fcHtml}
  </article>
 `;

 ensureSections(r.incomeRows, r.expenseRows);
 const sumEl = document.querySelector<HTMLElement>('#led-summary')!;
 sumEl.firstElementChild!.textContent = r.settled ? zh`${r.monthLabel}已结算` : zh('首月尚未结算');
 sumEl.lastElementChild!.textContent = zh`上月结余 ${signedYuan(r.net)}${r.rewardsIncome > 0 ? zh`（含一次性奖励 +${yuan(r.rewardsIncome)}）` : ''}`;
 document.querySelector<HTMLElement>('#led-inc-total')!.textContent = `+${yuan(r.totalIncome)}`;
 document.querySelector<HTMLElement>('#led-exp-total')!.textContent = `−${yuan(r.totalExpense)}`;
 for (const row of r.incomeRows) updateRowDom(row);
 for (const row of r.expenseRows) updateRowDom(row);
}

/** Paint and open the ledger & forecast dialog. */
export function openLedger(city: City, sim: SimState, analysis?: AnalysisView | null) {
 paintLedger(city, sim, analysis);
 const dlg = ledgerDialog();
 if (!dlg.open) dlg.showModal();
}
