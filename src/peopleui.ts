// Population, 5-need happiness breakdown, monthly migration flow, and age structure dialog (#111). Updates rows in place.
import { ZONE_OF, housesPeople, specs, type Building, type City } from './core';
import type { Spot } from './blockers';
import type { Analysis, SimState } from './sim';
import { NEED_KINDS, NEED_LABEL, peopleReport, type NeedKind, type NeedRow } from './people';
import { ageSummary } from './age';
import { wealthSummary } from './wealth';
import { addresses, streetAt, streetsOf } from './names';
import { yearParagraph, type YearReport } from './yearbook';

export type PopSelection = { id?: number | null; street?: { at: number; axis: 'x' | 'y' } | null };

export const peopleDialog = () => document.querySelector<HTMLDialogElement>('#pop-dialog')!;

export type PeopleUIHooks = {
 onLayer: (layer: string) => void;
 onLocate: (spot: Spot, what: string) => void;
};

const NEED_LAYER: Record<NeedKind, string> = {
 living: 'landValue',
 goods: 'food',
 work: 'traffic',
 safety: 'police',
 joy: 'park',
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
   hooks.onLocate(spot, `${NEED_LABEL[kind]}偏低的街区`);
  };

  const layerBtn = document.createElement('button');
  layerBtn.type = 'button';
  layerBtn.className = 'pop-layer';
  layerBtn.textContent = '看图层';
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
 rowEl.classList.toggle('low', r.hasPop && r.score < 0.6);

 if (r.worst) {
  worstSpots.set(r.kind, r.worst.spot);
  dom.worstBtn.disabled = false;
  dom.worstBtn.textContent = `最差：${r.worst.name}（${Math.round(r.worst.score * 100)}%）`;
 } else {
  worstSpots.delete(r.kind);
  dom.worstBtn.disabled = true;
  dom.worstBtn.textContent = r.hasPop ? '最差：各街区均达标' : '最差：—';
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
  if (near.length) return { name: `${specs[b.kind].label}周边`, buildings: near };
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
  pcts.textContent = `儿童 ${c}% · 成年 ${a}% · 老人 ${s}%`;
  const bar = document.createElement('div');
  bar.className = 'pop-age-bar';
  const seg = (cls: string, w: number) => { const el = document.createElement('i'); el.className = cls; el.style.width = `${w}%`; return el; };
  bar.append(seg('age-c', share[0] * 100), seg('age-a', share[1] * 100), seg('age-s', share[2] * 100));
  head.append(title, pcts);
  row.append(head, bar);
 } else {
  pcts.textContent = '暂无住宅人口';
  head.append(title, pcts);
  row.append(head);
 }
 return row;
}

/** Repaint population dialog contents in place from the latest city, sim, and analysis. */
export function paintPeople(city: City, sim: SimState, analysis: Analysis | null, sel?: PopSelection) {
 const rep = peopleReport(city, sim, analysis);
 const sum = document.querySelector<HTMLElement>('#pop-summary')!;
 sum.textContent = `居民 ${rep.pop.toLocaleString('zh-CN')} 人 · 岗位 ${rep.jobs.toLocaleString('zh-CN')} · 在岗 ${rep.employed.toLocaleString('zh-CN')} · 幸福 ${Math.round(rep.happiness * 100)}%${rep.commute ? ` · 平均通勤 ${Math.round(rep.commute)} 分` : ''}`;
 paintYearbook(sim);

 const flow = document.querySelector<HTMLElement>('#pop-flow')!;
 flow.textContent = '';
 const counts = document.createElement('div');
 counts.className = 'pop-flow-counts';
 counts.textContent = `本月迁移：搬入 +${rep.movedIn} 人 · 搬出 −${rep.movedOut} 人`;
 const reasons = document.createElement('div');
 reasons.className = 'pop-flow-reasons';
 if (rep.reasons.length) {
  reasons.textContent = `主要搬出原因：${rep.reasons.map(r => `${r.label} ${r.count} 人`).join('、')}`;
 } else {
  reasons.textContent = rep.movedOut > 0 ? '主要搬出原因：零星调整' : '本月暂无居民搬出';
 }
 const ws = wealthSummary(city, analysis?.econ?.homes);
 const wealthLine = document.createElement('div');
 wealthLine.className = 'pop-wealth-line';
 if (ws.pop > 0) {
  const pPoor = Math.round((ws.poor / ws.pop) * 100);
  const pRich = Math.round((ws.rich / ws.pop) * 100);
  const pMid = Math.max(0, 100 - pPoor - pRich);
  wealthLine.textContent = `富裕程度：拮据 ${pPoor}% · 小康 ${pMid}% · 宽裕 ${pRich}%（均蓄 ¥${ws.avgSavings.toFixed(1)}）`;
 } else {
  wealthLine.textContent = '富裕程度：暂无住宅人口';
 }
 flow.append(counts, reasons, wealthLine);

 const ageEl = document.querySelector<HTMLElement>('#pop-age')!;
 ageEl.textContent = '';
 const ageSum = ageSummary(city, sim, resolveDistrict(city, sim, sel));
 const yr = document.createElement('div');
 yr.className = 'pop-age-yr';
 yr.textContent = ageSum.year.day >= 0
  ? `3月1日自然结算：出生 +${ageSum.year.births} · 长大 ${ageSum.year.grewUp} · 老人离开 −${ageSum.year.left}`
  : '每年 3 月 1 日结算出生、长大与老人离开';
 ageEl.append(makeAgeBar('全城年龄', ageSum.city.share, ageSum.city.pop));
 if (ageSum.selected && ageSum.selected.pop > 0) {
  ageEl.append(makeAgeBar(`街区：${ageSum.selected.name}`, ageSum.selected.share, ageSum.selected.pop));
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
 const title = document.createElement('h3'); title.textContent = '年度小结';
 const paragraph = document.createElement('p'); paragraph.textContent = yearParagraph(now, prev);
 const note = document.createElement('p'); note.className = 'yearbook-note';
 note.textContent = '每年 3 月 1 日记下。入学按结算前儿童的十二分之一估算；收支只计已结算月份及提前还本，借款另记。';
 const table = document.createElement('table');
 const head = table.createTHead().insertRow();
 for (const label of ['这一年的记录', '今年', '去年']) { const th = document.createElement('th'); th.scope = 'col'; th.textContent = label; head.append(th); }
 const body = table.createTBody();
 const numeric: [string, keyof YearReport][] = [['出生', 'births'], ['入学', 'entrants'], ['长大', 'grewUp'], ['老人离开', 'left'], ['搬入', 'movedIn'], ['搬出', 'movedOut'], ['现有人口', 'population'], ['收入', 'income'], ['支出', 'spend'], ['借入', 'borrowed'], ['偿还本金', 'repaid']];
 const money = new Set(['income', 'spend', 'borrowed', 'repaid']);
 const row = (label: string, a: string, b: string) => {
  const tr = body.insertRow(), th = document.createElement('th'); th.scope = 'row'; th.textContent = label; tr.append(th);
  for (const text of [a, b]) tr.insertCell().textContent = text;
 };
 for (const [label, key] of numeric) {
  const format = (r: YearReport) => `${money.has(key) ? '¥' : ''}${Math.round(r[key] as number).toLocaleString('zh-CN')}`;
  row(label, format(now), prev ? format(prev) : '—');
 }
 for (const [label, key] of [['主要收入', 'biggestIncome'], ['主要支出', 'biggestSpend']] as const) {
  const format = (r: YearReport) => `${r[key].label} ¥${Math.round(r[key].amount).toLocaleString('zh-CN')}`;
  row(label, format(now), prev ? format(prev) : '—');
 }
 row('已结算月份', `${now.months} 个月`, prev ? `${prev.months} 个月` : '—');
 section.append(title, paragraph, table, note);
}

/** Paint and open the population breakdown modal. */
export function openPeople(city: City, sim: SimState, analysis: Analysis | null, sel?: PopSelection) {
 paintPeople(city, sim, analysis, sel);
 const dlg = peopleDialog();
 if (!dlg.open) dlg.showModal();
}
