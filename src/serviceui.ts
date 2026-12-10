// Service budget & coverage breakdown dialog (#109). Updates rows in place so live ticks never break range dragging.
import { zh, LOCALE } from './i18n';
import { SERVICE_KINDS, type ServiceKind } from './core';
import type { Spot } from './blockers';
import { SVC_NAME, serviceBudget, type SimState } from './sim';
import { paintStatsTitle } from './monthstatsui';
import type { ServiceRow } from './services';
import { isIncidentKind } from './incidents';
import { INCIDENT_LABEL, responseMinutes } from './incidentlabels';

export const serviceDialog = () => document.querySelector<HTMLDialogElement>('#service-dialog')!;

export type ServiceUIHooks = {
 onSorting: (on: boolean) => void;
 onBudget: (kind: ServiceKind, budget: number) => void;
 onLayer: (layer: string) => void;
 onLocate: (spot: Spot, layer: string | null) => void;
};

type RowRefs = {
 meta: HTMLElement;
 cover: HTMLElement;
 cap: HTMLElement;
 upkeep: HTMLElement;
 slider: HTMLInputElement;
 pct: HTMLElement;
 worstBtn: HTMLButtonElement;
 layerBtn: HTMLButtonElement | null;
};

let wired = false;
const refs = new Map<ServiceKind, RowRefs>();
const worstSpots = new Map<ServiceKind, { spot: Spot; layer: string | null }>();

function buildRows(box: HTMLElement, hooks: ServiceUIHooks) {
 if (refs.size) return;
 box.textContent = '';
 for (const kind of SERVICE_KINDS) {
  const row = document.createElement('div');
  row.className = 'svc-row';
  row.dataset.svc = kind;

  const head = document.createElement('div');
  head.className = 'svc-head';
  const title = document.createElement('strong');
  title.textContent = SVC_NAME[kind];
  const meta = document.createElement('span');
  meta.className = 'svc-meta';
  head.append(title, meta);

  const stats = document.createElement('div');
  stats.className = 'svc-stats';
  const cover = document.createElement('span');
  const cap = document.createElement('span');
  const upkeep = document.createElement('span');
  stats.append(cover, cap, upkeep);

  const ctrl = document.createElement('div');
  ctrl.className = 'svc-ctrl';
  const label = document.createElement('label');
  label.className = 'svc-slider';
  const slider = document.createElement('input');
  slider.type = 'range';
  slider.min = '50';
  slider.max = '150';
  slider.step = '10';
  slider.setAttribute('aria-label', zh`${SVC_NAME[kind]}预算`);
  const pct = document.createElement('b');
  slider.oninput = () => {
   const maxVal = Number(slider.max) || 150;
   const v = Math.min(Number(slider.value), maxVal);
   pct.textContent = `${v}%`;
   hooks.onBudget(kind, v / 100);
  };
  label.append(slider, pct);

  const actions = document.createElement('div');
  actions.className = 'svc-actions';
  const worstBtn = document.createElement('button');
  worstBtn.type = 'button';
  worstBtn.className = 'svc-worst';
  worstBtn.onclick = () => {
   const entry = worstSpots.get(kind);
   if (!entry) return;
   serviceDialog().close();
   hooks.onLocate(entry.spot, entry.layer);
  };

  let layerBtn: HTMLButtonElement | null = null;
  if (kind !== 'utility') {
   layerBtn = document.createElement('button');
   layerBtn.type = 'button';
   layerBtn.className = 'svc-layer';
   layerBtn.textContent = zh('看图层');
   layerBtn.onclick = () => {
    serviceDialog().close();
    hooks.onLayer(kind);
   };
   actions.append(worstBtn, layerBtn);
  } else {
   actions.append(worstBtn);
  }

  ctrl.append(label, actions);
  row.append(head, stats, ctrl);
  if(kind==='garbage'){
   const toggle=document.createElement('label');toggle.className='garbage-sorting';
   toggle.innerHTML=zh('<input type="checkbox" id="garbage-sorting"> 垃圾分类');
   toggle.querySelector('input')!.onchange=e=>hooks.onSorting((e.target as HTMLInputElement).checked);
   const note=document.createElement('p');note.className='note';note.textContent=zh('把瓶罐和纸盒分开放。可回收比例 25% → 60%，需要回收中心；居民心情暂减 1 个百分点。');
   const detail=document.createElement('div');detail.id='garbage-facilities';
   row.append(toggle,note,detail);
  }
  box.append(row);
  refs.set(kind, { meta, cover, cap, upkeep, slider, pct, worstBtn, layerBtn });
 }
}

/** Attach service dialog listeners once. */
export function wireServices(hooks: ServiceUIHooks) {
 if (wired) return;
 wired = true;
 const dlg = serviceDialog();
 const box = document.querySelector<HTMLElement>('#service-rows')!;
 buildRows(box, hooks);
 document.querySelector<HTMLButtonElement>('#service-close')!.onclick = () => dlg.close();
 dlg.onclick = e => { if (e.target === dlg) dlg.close(); };
}

function updateRow(r: ServiceRow) {
 const dom = refs.get(r.kind);
 if (!dom) return;
 dom.meta.textContent = zh`${r.count} 座`;
 dom.cover.textContent = r.total ? zh`覆盖 ${r.covered} / ${r.total} 人` : zh('暂无居民');
 if (r.kind === 'utility') dom.cap.textContent = zh`容量 ${r.demand ?? 0} / ${r.capacity ?? 0}`;
 else if (r.capacity !== null) dom.cap.textContent = zh`负载 ${r.loadResidents ?? 0} / ${r.capacity}`;
 else dom.cap.textContent = zh('无容量上限');
 dom.upkeep.textContent = zh`维护 ¥${r.upkeep.toLocaleString(LOCALE)}/月`;

 if (r.worst) {
  worstSpots.set(r.kind, { spot: r.worst.spot, layer: r.layer });
  dom.worstBtn.disabled = false;
  dom.worstBtn.textContent = zh`最缺：${r.worst.name}（差 ${r.worst.lackPop} 人）`;
 } else {
  worstSpots.delete(r.kind);
  dom.worstBtn.disabled = true;
  dom.worstBtn.textContent = r.total ? zh('最缺：全城覆盖良好') : zh('最缺：—');
 }
}

/** Repaint service dialog metrics in place from the latest simulation state. */
export function paintServices(sim: SimState) {
 const stats = sim.monthStats;
 paintStatsTitle('#service-title', zh('设施预算与覆盖'), stats?.day);
 let wait = document.querySelector<HTMLElement>('#service-wait');
 if (!wait) { wait = document.createElement('p'); wait.id = 'service-wait'; wait.textContent = zh('首月结算后可查看'); document.querySelector('#service-rows')!.before(wait); }
 wait.hidden = !!stats;
 const maxPct = !sim.free && sim.austerity.active ? 100 : 150;
 for (const kind of SERVICE_KINDS) {
  const dom = refs.get(kind)!;
  const pct = Math.min(Math.round(serviceBudget(sim, kind)*100), maxPct);
  dom.slider.max = String(maxPct);
  if (document.activeElement !== dom.slider) dom.slider.value = String(pct);
  dom.pct.textContent = `${pct}%`;
  dom.meta.hidden = !stats;
  dom.cover.parentElement!.style.display = stats ? '' : 'none';
  dom.worstBtn.hidden = !stats;
 }
 document.querySelector<HTMLInputElement>('#garbage-sorting')!.checked = sim.sorting;
 if (!stats) { document.querySelector('#garbage-facilities')!.textContent = ''; return; }
 for (const r of stats.services) updateRow(r);
 for (const kind of SERVICE_KINDS) if (isIncidentKind(kind)) {
  const row = refs.get(kind)!, total = stats.incidents?.[kind];
  row.cover.textContent = `${INCIDENT_LABEL[kind]} · ${total?.count ?? 0}`;
  row.cap.textContent = `${zh('平均到场')} · ${total?.answered ? responseMinutes(total.minutes/total.answered) : '—'}`;
 }
 const r=refs.get('garbage'),detail=document.querySelector<HTMLElement>('#garbage-facilities');
 if(r&&detail){
  const s=stats.garbage;
  r.meta.textContent=zh`${s.facilities.length} 座 · 收运与处理`;
  r.cover.textContent=zh`产生 ${s.generated.toFixed(1)} / 天 · 收运 ${s.collected.toFixed(1)} / 天 · 处理 ${s.processed.toFixed(1)} / 天`;
  r.cap.textContent=zh`站内暂存 ${s.stored.toFixed(1)} · 填埋剩余 ${s.remaining.toFixed(1)}`;
  detail.replaceChildren(...s.facilities.map(b => {
   const row = document.createElement('div'); row.className = 'garbage-facility'; row.dataset.wasteId = String(b.id);
   const label = document.createElement('b'); label.textContent = b.label;
   const values = document.createElement('span'); values.textContent = b.rows.map(([k,v]) => `${k} ${v}`).join(' · ');
   row.append(label, values); return row;
  }));
  if (!s.facilities.length) { const note = document.createElement('p'); note.className = 'note'; note.textContent = zh('还没有垃圾设施。小镇起，可在公共 → 垃圾里建设。'); detail.append(note); }
 }
}

/** Paint and open the service panel modal. */
export function openServices(sim: SimState) {
 paintServices(sim);
 const dlg = serviceDialog();
 if (!dlg.open) dlg.showModal();
}
