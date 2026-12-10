// Population, 5-need happiness breakdown, monthly migration flow, and age structure dialog (#111). Updates rows in place.
import { zh, LOCALE, shown, ENUM } from './i18n';
import { ZONE_OF, housesPeople, specs, type Building, type City } from './core';
import type { Spot } from './blockers';
import type { AnalysisView, SimState } from './sim';
import { currentWorkDiagnosis, LOW_NEED_SCORE, NEED_KINDS, NEED_LABEL, type NeedKind, type NeedRow } from './people';
import { ageSummary } from './age';
import { paintStatsTitle } from './monthstatsui';
import { addresses, streetAt, streetsOf } from './names';
import { compareYears, yearParagraph } from './yearbook';
import { WORK_ISSUES, workAccessHomes } from './workaccess';
import { WORK_ACCESS_CLEAR, WORK_ACCESS_NOTE, WORK_ACCESS_WAIT } from './workaccessui';

export type PopSelection = { id?: number | null; street?: { at: number; axis: 'x' | 'y' } | null };

export const peopleDialog = () => document.querySelector<HTMLDialogElement>('#pop-dialog')!;

export type PeopleUIHooks = {
 onLayer: (layer: string) => void;
 onLocate: (spot: Spot, what: string) => void;
 onWorkAccess: () => void;
};

const NEED_LAYER: Record<NeedKind, string> = {
 living: 'landValue',
 goods: 'food',
 work: 'traffic',
 safety: 'police',
 joy: 'park',
};

const WORK_SCORE_LABEL = {
 tax: zh('住宅税率'),
 joblessness: zh('待业'),
 commute: zh('通勤'),
};

type NeedDom = {
 pct: HTMLElement;
 fill: HTMLElement;
 worstBtn: HTMLButtonElement;
};

let wired = false;
const refs = new Map<NeedKind, NeedDom>();
const worstSpots = new Map<NeedKind, Spot>();

function buildRows(box: HTMLElement, hooks: PeopleUIHooks) {
 if (refs.size) return;
 box.textContent = '';
 for (const kind of NEED_KINDS) {
  const row = document.createElement('div');
  row.className = 'pop-need';
  row.dataset.need = kind;

  const top = document.createElement('div');
  top.className = 'pop-need-head';
  const title = document.createElement('strong');
  title.textContent = NEED_LABEL[kind];
  const pct = document.createElement('b');
  top.append(title, pct);

  const meter = document.createElement('div');
  meter.className = 'meter pop-meter';
  const fill = document.createElement('i');
  meter.append(fill);

  const sub = document.createElement('div');
  sub.className = 'pop-need-sub';
  const desc = document.createElement('span');
  const actions = document.createElement('div');
  actions.className = 'pop-need-acts';

  const worstBtn = document.createElement('button');
  worstBtn.type = 'button';
  worstBtn.className = 'pop-worst';
  worstBtn.onclick = () => {
   const spot = worstSpots.get(kind);
   if (!spot) return;
   peopleDialog().close();
   hooks.onLocate(spot, zh`${NEED_LABEL[kind]}偏低的街区`);
  };

  const layerBtn = document.createElement('button');
  layerBtn.type = 'button';
  layerBtn.className = 'pop-layer';
  layerBtn.textContent = zh('看图层');
  layerBtn.onclick = () => {
   peopleDialog().close();
   hooks.onLayer(NEED_LAYER[kind]);
  };

  actions.append(worstBtn, layerBtn);
  sub.append(desc, actions);
  row.append(top, meter, sub);
  box.append(row);
  refs.set(kind, { pct, fill, worstBtn });
  desc.dataset.role = 'desc';
 }
}

/** Attach population panel listeners once. */
export function wirePeople(hooks: PeopleUIHooks) {
 if (wired) return;
 wired = true;
 const dlg = peopleDialog();
 buildRows(document.querySelector<HTMLElement>('#pop-needs')!, hooks);
 document.querySelector<HTMLButtonElement>('#pop-close')!.onclick = () => dlg.close();
 document.querySelector('#pop-flow')!.addEventListener('click', e => {
  if (!(e.target instanceof Element) || !e.target.closest('#pop-work-map')) return;
  dlg.close();
  hooks.onWorkAccess();
 });
 dlg.onclick = e => { if (e.target === dlg) dlg.close(); };
}

function updateRow(r: NeedRow) {
 const dom = refs.get(r.kind);
 if (!dom) return;
 const rowEl = dom.pct.closest('.pop-need')!;
 const desc = rowEl.querySelector<HTMLElement>('[data-role="desc"]');
 if (desc) desc.textContent = r.desc;

 const pct = r.hasPop ? Math.round(r.score * 100) : 0;
 dom.pct.textContent = r.hasPop ? `${pct}%` : '—';
 dom.fill.style.width = `${r.hasPop ? pct : 0}%`;
 rowEl.classList.toggle('low', r.hasPop && r.score < LOW_NEED_SCORE);

 if (r.worst) {
  worstSpots.set(r.kind, r.worst.spot);
  dom.worstBtn.disabled = false;
  dom.worstBtn.textContent = zh`最差：${r.worst.name}（${Math.round(r.worst.score * 100)}%）`;
 } else {
  worstSpots.delete(r.kind);
  dom.worstBtn.disabled = true;
  dom.worstBtn.textContent = r.hasPop ? zh('最差：各街区均达标') : zh('最差：—');
 }
}

function resolveDistrict(city: City, sim: SimState, sel?: PopSelection): { name: string; buildings: Building[] } | null {
 if (!sel) return null;
 const n = city.size;
 if (sel.street) {
  const map = streetsOf(city, sim.streets);
  const s = streetAt(map, sel.street.at % n, (sel.street.at / n) | 0, n);
  if (!s) return null;
  const addr = addresses(city, map), list: Building[] = [];
  for (const [bid, a] of addr) if (a.anchor === s.anchor && a.axis === s.axis) {
   const b = city.buildings.get(bid);
   if (b && housesPeople(ZONE_OF[b.kind])) list.push(b);
  }
  return { name: s.name, buildings: list };
 }
 if (sel.id != null) {
  const b = city.buildings.get(sel.id);
  if (!b) return null;
  const map = streetsOf(city, sim.streets);
  const addr = addresses(city, map);
  const a = addr.get(b.id);
  if (a) {
   const list: Building[] = [];
   for (const [bid, x] of addr) if (x.anchor === a.anchor && x.axis === a.axis) {
    const rb = city.buildings.get(bid);
    if (rb && housesPeople(ZONE_OF[rb.kind])) list.push(rb);
   }
   return { name: a.street, buildings: list };
  }
  const near: Building[] = [];
  for (const x of city.buildings.values()) {
   if (housesPeople(ZONE_OF[x.kind]) && Math.abs(x.x - b.x) <= 8 && Math.abs(x.y - b.y) <= 8) near.push(x);
  }
  if (near.length) return { name: zh`${specs[b.kind].label}周边`, buildings: near };
 }
 return null;
}

function makeAgeBar(label: string, share: readonly [number, number, number], pop: number) {
 const row = document.createElement('div');
 row.className = 'pop-age-row';
 const head = document.createElement('div');
 head.className = 'pop-age-head';
 const title = document.createElement('span');
 title.textContent = label;
 const pcts = document.createElement('b');
 if (pop > 0) {
  const c = Math.round(share[0] * 100), a = Math.round(share[1] * 100), s = Math.max(0, 100 - c - a);
  pcts.textContent = zh`儿童 ${c}% · 成年 ${a}% · 老人 ${s}%`;
  const bar = document.createElement('div');
  bar.className = 'pop-age-bar';
  const seg = (cls: string, w: number) => { const el = document.createElement('i'); el.className = cls; el.style.width = `${w}%`; return el; };
  bar.append(seg('age-c', share[0] * 100), seg('age-a', share[1] * 100), seg('age-s', share[2] * 100));
  head.append(title, pcts);
  row.append(head, bar);
 } else {
  pcts.textContent = zh('暂无住宅人口');
  head.append(title, pcts);
  row.append(head);
 }
 return row;
}

/** Repaint population dialog contents in place from the latest city, sim, and analysis. */
export function paintPeople(city: City, sim: SimState, analysis: AnalysisView | null, sel?: PopSelection) {
 const stats = sim.monthStats;
 paintStatsTitle('#pop-title', zh('居民生活得怎么样'), stats?.day);
 paintYearbook(sim);
 for (const id of ['pop-flow', 'pop-age', 'pop-needs']) document.getElementById(id)!.style.display = stats ? '' : 'none';
 if (!stats) { document.querySelector('#pop-summary')!.textContent = zh('首月结算后可查看'); return; }
 const rep = stats.people;
 const sum = document.querySelector<HTMLElement>('#pop-summary')!;
 sum.textContent = zh`居民 ${rep.pop.toLocaleString(LOCALE)} 人 · 岗位 ${rep.jobs.toLocaleString(LOCALE)} · 在岗 ${rep.employed.toLocaleString(LOCALE)} · 幸福 ${Math.round(rep.happiness * 100)}%${rep.commute ? zh` · 平均通勤 ${Math.round(rep.commute)} 分` : ''}`;

 const flow = document.querySelector<HTMLElement>('#pop-flow')!;
 const restoreWorkFocus = document.activeElement?.id === 'pop-work-map';
 const previousHelp = peopleDialog().open ? flow.querySelector<HTMLDetailsElement>('#pop-work-help') : null;
 const restoreHelpFocus = document.activeElement?.id === 'pop-work-help-label';
 flow.textContent = '';
 const counts = document.createElement('div');
 counts.className = 'pop-flow-counts';
 counts.textContent = zh`统计月迁移：搬入 +${rep.movedIn} 人 · 搬出 −${rep.movedOut} 人 · 市内搬家 ${rep.movedWithin ?? 0} 人`;
 const reasons = document.createElement('div');
 reasons.className = 'pop-flow-reasons';
 if (rep.reasons.length) {
  const hasWork = rep.reasons.some(r => r.kind === 'work');
  if (!hasWork) {
   reasons.textContent = zh`主要搬出原因：${rep.reasons.map(r => zh`${r.label} ${r.count} 人`).join(ENUM)}`;
  } else {
   const groups = analysis && workAccessHomes(city, analysis.traffic.employment);
   const hasIssues = groups && WORK_ISSUES.some(key => groups[key].length);
   const work = document.createElement('button');
   work.type = 'button';
   work.id = 'pop-work-map';
   work.disabled = !hasIssues;
   work.title = zh('在地图查看当前就业可达性');
   reasons.append(zh`主要搬出原因：${''}`);
   rep.reasons.forEach(({ kind, label, count }, i) => {
    if (i) reasons.append(ENUM);
    const text = zh`${label} ${count} 人`;
    if (kind === 'work' && hasIssues) {
     work.textContent = zh`${text} · 看当前地图`;
     reasons.append(work);
    } else reasons.append(text);
   });
   if (hasIssues) {
    const help = document.createElement('details');
    help.id = 'pop-work-help';
    help.open = previousHelp?.open ?? false;
    const label = document.createElement('summary');
    label.id = 'pop-work-help-label';
    label.className = 'pop-work-note';
    label.textContent = zh('统计月 ≠ 当前地图');
    label.title = WORK_ACCESS_NOTE;
    const explanation = document.createElement('div');
    explanation.textContent = WORK_ACCESS_NOTE;
    help.append(label, explanation);
    reasons.append(help);
   } else {
    const note = document.createElement('div');
    note.className = 'pop-work-note';
    note.textContent = groups ? WORK_ACCESS_CLEAR : WORK_ACCESS_WAIT;
    reasons.append(note);
   }
   if (analysis && !hasIssues) {
    const diagnosis = currentWorkDiagnosis(city, sim, analysis);
    if (diagnosis?.factors.length) {
     const detail = document.createElement('div');
     detail.className = 'pop-work-score';
     const heading = zh`工作满意度（当前）：${diagnosis.name}（${Math.round(diagnosis.score * 100)}%）`;
     const factors = diagnosis.factors.map(({ key, points }) => zh`${WORK_SCORE_LABEL[key]} −${points} 点`);
     detail.textContent = [heading, ...factors].join(' · ');
     reasons.append(detail);
    }
   }
  }
 } else {
  reasons.textContent = rep.movedOut > 0 ? zh('主要搬出原因：零星调整') : zh('统计月暂无居民搬出');
 }
 const ws = stats.wealth;
 const wealthLine = document.createElement('div');
 wealthLine.className = 'pop-wealth-line';
 if (ws.pop > 0) {
  const pPoor = Math.round((ws.poor / ws.pop) * 100);
  const pRich = Math.round((ws.rich / ws.pop) * 100);
  const pMid = Math.max(0, 100 - pPoor - pRich);
  wealthLine.textContent = zh`富裕程度：拮据 ${pPoor}% · 小康 ${pMid}% · 宽裕 ${pRich}%（均蓄 ¥${ws.avgSavings.toFixed(1)}）`;
 } else {
  wealthLine.textContent = zh('富裕程度：暂无住宅人口');
 }
 flow.append(counts, reasons, wealthLine);
 if (restoreWorkFocus) document.getElementById('pop-work-map')?.focus({preventScroll:true});
 if (restoreHelpFocus) document.getElementById('pop-work-help-label')?.focus({preventScroll:true});

 const ageEl = document.querySelector<HTMLElement>('#pop-age')!;
 ageEl.textContent = '';
 const ageSum = ageSummary(city, sim, resolveDistrict(city, sim, sel));
 const yr = document.createElement('div');
 yr.className = 'pop-age-yr';
 yr.textContent = ageSum.year.day >= 0
  ? zh`3月1日自然结算：出生 +${ageSum.year.births} · 长大 ${ageSum.year.grewUp} · 老人离开 −${ageSum.year.left}`
  : zh('每年 3 月 1 日结算出生、长大与老人离开');
 ageEl.append(makeAgeBar(zh('全城年龄'), stats.age.share, stats.age.pop));
 if (ageSum.selected && ageSum.selected.pop > 0) {
  ageEl.append(makeAgeBar(zh`当前街区（实时）：${ageSum.selected.name}`, ageSum.selected.share, ageSum.selected.pop));
 }
 ageEl.append(yr);

 for (const r of rep.needs) updateRow(r);
}

function paintYearbook(sim: SimState) {
 let section = document.querySelector<HTMLElement>('#pop-yearbook');
 if (!section) {
  section = document.createElement('section'); section.id = 'pop-yearbook';
  document.querySelector('#pop-summary')!.after(section);
 }
 const now = sim.yearReport, prev = sim.yearPrev;
 section.hidden = !now;
 if (!now) return;
 section.textContent = '';
 const title = document.createElement('h3'); title.textContent = zh('年度小结');
 const paragraph = document.createElement('p'); paragraph.textContent = yearParagraph(now, prev);
 const note = document.createElement('p'); note.className = 'yearbook-note';
 note.textContent = zh('每年 3 月 1 日记下。入学按结算前儿童的十二分之一估算；收支只计已结算月份及提前还本，借款另记。');
 const data = compareYears(now, prev);
 const el = (tag: string, text: string, cls = '') => {
  const node = document.createElement(tag); node.textContent = text; node.className = cls; return node;
 };
 const number = (n: number) => Math.round(n).toLocaleString(LOCALE);
 const signed = (n: number) => `${n < 0 ? '−' : n > 0 ? '+' : ''}${number(Math.abs(n))}`;
 const legend = el('div', '', 'yearbook-legend');
 data.years.forEach((y, i) => legend.append(el('span', zh`${y.label} · 已结算 ${y.months} 个月`, `yearbook-year yearbook-y${i}`)));
 if (!prev) legend.append(el('span', zh('去年 · 暂无记录'), 'yearbook-note'));
 const labels = { births: zh('出生'), entrants: zh('入学'), grewUp: zh('长大'), left: zh('老人离开'), movedIn: zh('搬入'), movedOut: zh('搬出'), income: zh('收入'), spend: zh('支出') };
 const charts = el('div', '', 'yearbook-charts');
 const group = (title: string, rows: typeof data.population, money = false) => {
  const block = el('div', '', 'yearbook-group'); block.append(el('h4', title));
  rows.forEach(row => {
   const metric = el('div', '', 'yearbook-metric'); metric.dataset.metric = row.key;
   metric.append(el('strong', labels[row.key]));
   row.values.forEach((v, i) => {
    const line = el('div', '', `yearbook-bar-row yearbook-y${i}`);
    const track = el('span', '', 'yearbook-track');
    const bar = el('span', '', 'yearbook-bar'); bar.style.width = `${v.percent}%`; track.append(bar); track.setAttribute('aria-hidden', 'true');
    line.append(el('span', data.years[i].label), track, el('span', money ? `¥${number(v.value)}` : zh`${number(v.value)} 人`, 'yearbook-value'));
    metric.append(line);
   });
   if (money) data.years.forEach((y, i) => {
    const top = row.key === 'income' ? y.topIncome : y.topSpend;
    metric.append(el('div', zh`${y.label}主要${labels[row.key]}：${shown(top.label)} ¥${number(top.amount)}`, `yearbook-top yearbook-y${i}`));
   });
   block.append(metric);
  });
  charts.append(block); return block;
 };
 group(zh('人口 · 同一刻度'), data.population);
 const migration = group(zh('迁移 · 搬入搬出同一刻度'), data.migration);
 data.years.forEach((y, i) => migration.append(el('div', zh`${y.label}净迁移 ${signed(y.net)} 人 · ${y.net > 0 ? zh('净迁入') : y.net < 0 ? zh('净迁出') : zh('迁入迁出持平')}`, `yearbook-net yearbook-y${i}`)));
 const population = el('p', zh`现有人口：${data.populationChange.from === null ? '' : `${number(data.populationChange.from)} → `}${number(data.populationChange.to)} 人${prev ? zh`（${signed(now.population - prev.population)} 人）` : zh('（首年记录）')}`, 'yearbook-population');
 group(zh('财政 · 收入支出同一刻度'), data.finance, true);
 const debt = el('div', '', 'yearbook-debt');
 data.years.forEach((y, i) => debt.append(el('div', zh`${y.label}：借入 ¥${number(y.borrowed)} · 偿还本金 ¥${number(y.repaid)}`, `yearbook-y${i}`)));
 section.append(title, legend, charts, population, debt, paragraph, note);
}

/** Paint and open the population breakdown modal. */
export function openPeople(city: City, sim: SimState, analysis: AnalysisView | null, sel?: PopSelection) {
 paintPeople(city, sim, analysis, sel);
 const dlg = peopleDialog();
 if (!dlg.open) dlg.showModal();
}
