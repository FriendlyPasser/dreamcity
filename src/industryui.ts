// Stable DOM while the worker publishes new totals: only labels, geometry and marks change under the pointer.
import { zh } from './i18n';
import { industryNumber as number, CHAIN_LAYER, type IndustryRow, type Node, type Short, type Stage } from './industry';
import type { MonthStats } from './monthstats';
import { paintStatsTitle } from './monthstatsui';
import { industryFlow, FLOW_KEYS } from './industryflow';
import { ICON } from './tools';
import type { ChainBalance, ChainId, ChainStats } from './goods';

const $ = <T extends HTMLElement>(s: string) => document.querySelector<T>(s)!;
export const industryDialog = () => $<HTMLDialogElement>('#industry-dialog');
export type IndustryInput = Record<ChainId, { bal?: ChainBalance | null; stats: ChainStats }>;
const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
const SHORT_ICON: Record<Short, { name: string; d: string }> = {
 poor: { name: zh('钱不够'), d: 'M4 4 20 20M7 5a8 8 0 0 1 12 10M17 19A8 8 0 0 1 5 9M10 7h4m-4 4h3m-1-4v8' },
 shops: { name: zh('商店不够'), d: 'M3 11V8l2-4h12l2 4v3M4 11v9h10M8 20v-6h5M15 16h7m-3.5-3.5v7' },
 freight: { name: zh('货运满了'), d: 'M2 6h11v10H2zM13 10h4l3 3v3h-7M5 18h1m10 0h1M19 4v3m3-3v6' },
 raw: { name: zh('原料不够'), d: 'M3 20h18M6 17V8m6 9V4m6 13V8M3 9l3-3 3 3m0-2 3-4 3 4m0 2 3-3 3 3M3 21 21 3' },
 proc: { name: zh('加工不够'), d: 'M3 20V9l5 3V9l5 3V4h4v8M3 20h10M6 16h2m9 0h6m-3-3v6' },
 cutoff: { name: zh('路没接到城外'), d: 'M3 4v6l5 3-5 3v4M21 4v6l-5 3 5 3v4M10 4v4m4 8v4M9 11l6 4m0-4-6 4' },
 broke: { name: zh('城市没钱进口'), d: 'M4 7h16v13H4zM4 7l12-4v4M14 12h6v4h-6zM8 12v3m-2-1.5h4' },
 out: { name: zh('出城货运满了'), d: 'M2 6h11v10H2zM13 10h4l3 3v3h-7M5 18h1m10 0h1M19 4v3m3-3v6' },
};
const nodeIcon = (r: Pick<IndustryRow, 'id'>, stage: Stage) => {
 switch (stage) {
  case 'import': case 'export': return ICON.swap;
  case 'raw': return r.id === 'daily' ? ICON.tree : r.id === 'food' ? ICON.bread : ICON.bolt;
  case 'proc': return ICON.factory;
  case 'sell': return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 11V8l2-4h14l2 4v3M4 11v9h16v-9M9 20v-6h6v6M3 8h18"/></svg>';
  case 'want': return ICON.people;
 }
};
function nodeHtml(r: IndustryRow, nd: Node) {
 return `<div class="ind-node" data-stage="${nd.stage}"><button type="button"><span class="ind-node-head"><span class="ind-icon" aria-hidden="true">${nodeIcon(r, nd.stage)}</span><span class="ind-label">${esc(nd.label)}</span></span><b><span class="ind-amount"></span><span class="ind-capacity"></span><span class="ind-unit"> ${r.unit}</span></b><span class="ind-parts" hidden>${zh`全靠进口`}</span><span class="ind-meter" hidden><i></i></span></button><span class="ind-short" role="img" hidden><svg viewBox="0 0 24 24" aria-hidden="true"><path/></svg></span></div>`;
}
function rowHtml(r: IndustryRow) {
 return `<section class="ind-row" data-chain="${r.id}"><header><button type="button" class="ind-name" data-layer="${CHAIN_LAYER[r.id]}">${esc(r.name)}</button><span class="ind-fed"></span></header><div class="ind-flow"><svg class="ind-bands" role="img" aria-label="${zh`${r.name}一天流量`}"><defs><pattern id="ind-${r.id}-outside" patternUnits="userSpaceOnUse" width="8" height="8" patternTransform="rotate(35)"><rect class="ind-paper" width="8" height="8"/><rect class="ind-stripe" width="4" height="8"/></pattern><pattern id="ind-${r.id}-gap" patternUnits="userSpaceOnUse" width="8" height="8" patternTransform="rotate(35)"><rect class="ind-paper" width="8" height="8"/><rect class="ind-pink" width="4" height="8"/></pattern></defs>${FLOW_KEYS.map(key => `<path class="ind-band" data-flow="${key}" fill="none"><title/></path>`).join('')}<text class="ind-gap-number" text-anchor="middle"></text></svg>${r.nodes.map(nd => nodeHtml(r, nd)).join('')}</div></section>`;
}
let jump: (layer: string) => void = () => {};
let latest: MonthStats | null = null;
export function wireIndustry(onJump: (layer: string) => void) {
 jump = onJump;
 const legend = document.querySelector('.ind-legend')!;
 const sample = { id: 'food' as const };
 legend.insertAdjacentHTML('beforebegin', `<div class="ind-stages" aria-label="${zh`工序图例`}">${(['import','raw','proc','sell','want','export'] as Stage[]).map((stage,i) => `<span><i class="ind-icon" aria-hidden="true">${nodeIcon(sample,stage)}</i>${[zh('进口'),zh('原料'),zh('加工'),zh('商店'),zh('居民'),zh('出口')][i]}</span>`).join('')}</div>`);
 legend.insertAdjacentHTML('afterend', zh('<div class="ind-detail" aria-live="polite"><span>悬停或点按节点、流量带查看数量</span> <button type="button" hidden>查看供应图层 →</button></div>'));
 const detail = document.querySelector<HTMLElement>('.ind-detail')!;
 let shownTarget: Element | null = null, activatedTarget: Element | null = null;
 industryDialog().addEventListener('close', () => { shownTarget = null; activatedTarget = null; });
 const show = (e: Event) => {
  const target = e.target instanceof Element ? e.target.closest<HTMLElement>('.ind-node button, .ind-band') : null;
  if (!target) return;
  const activation = e.type === 'click' || e.type === 'keydown';
  const keyboard = e.type === 'keydown' || (e instanceof MouseEvent && e.detail === 0);
  if (activation && shownTarget === target && target.dataset.layer && (keyboard || activatedTarget === target)) {
   industryDialog().close(); jump(target.dataset.layer); return;
  }
  if (shownTarget !== target) activatedTarget = null;
  shownTarget = target;
  if (activation) activatedTarget = target;
  detail.querySelector('span')!.textContent = target.getAttribute('aria-label') || target.querySelector('title')?.textContent || '';
  const link = detail.querySelector('button')!;
  link.hidden = !target.dataset.layer;
  link.onclick = () => { industryDialog().close(); jump(target.dataset.layer!); };
 };
 $('#industry-rows').addEventListener('pointerover', show);
 $('#industry-rows').addEventListener('focusin', show);
 $('#industry-rows').addEventListener('click', show);
 $('#industry-rows').addEventListener('keydown', e => {
  if (e.key === 'Enter' && e.target instanceof Element && e.target.matches('.ind-band')) {
   e.preventDefault(); show(e);
  }
 });
 $('#industry-close').onclick = () => industryDialog().close();
 $('#industry-rows').onclick = e => {
  const t = e.target instanceof Element ? e.target.closest<HTMLElement>('[data-layer]') : null;
  if (!t || t.closest('.ind-node')) return;
  industryDialog().close(); jump(t.dataset.layer!);
 };
 let width = 0;
 new ResizeObserver(entries => {
  const next = entries[0].contentRect.width;
  if (next === width) return;
  width = next;
  if (latest && industryDialog().open) paintIndustry(latest);
 }).observe($('#industry-rows'));
 window.addEventListener('resize', () => { if (latest && industryDialog().open) paintIndustry(latest); });
}
function paintRow(el: HTMLElement, r: IndustryRow) {
 const flow = el.querySelector<HTMLElement>('.ind-flow')!, geometry = industryFlow(r, flow.clientWidth, innerHeight <= 640 ? 36 : 52);
 el.classList.toggle('warn', !!r.short);
 flow.classList.toggle('compact', geometry.compact);
 flow.style.height = `${geometry.height}px`;
 const fed = el.querySelector<HTMLElement>('.ind-fed')!, percent = Math.round(r.fed*100);
 fed.textContent = zh`买到 ${percent}%`; fed.classList.toggle('low', percent < 100);
 const svg = flow.querySelector('svg')!;
 svg.setAttribute('viewBox', `0 0 ${geometry.width} ${geometry.height}`);
 svg.setAttribute('width', `${geometry.width}`); svg.setAttribute('height', `${geometry.height}`);
 for (const band of geometry.bands) {
  const path = svg.querySelector<SVGPathElement>(`[data-flow="${band.key}"]`)!;
  path.setAttribute('d', band.d); path.setAttribute('stroke-width', `${band.width}`);
  path.setAttribute('stroke', band.kind === 'local' ? 'var(--ind-color)' : `url(#ind-${r.id}-${band.kind})`);
  path.style.display = band.amount > 0 && (band.to !== 'export' || geometry.nodes.some(n => n.stage === 'export' && n.visible)) ? '' : 'none';
  path.dataset.amount = `${band.amount}`; path.dataset.from = band.from; path.dataset.to = band.to;
  path.querySelector('title')!.textContent = band.title;
  path.setAttribute('aria-label', band.title); path.setAttribute('tabindex', band.amount > 0 ? '0' : '-1');
 }
 const gap = svg.querySelector<SVGTextElement>('.ind-gap-number')!;
 gap.setAttribute('x', `${geometry.gapLabel.x}`); gap.setAttribute('y', `${geometry.gapLabel.y}`);
 gap.textContent = r.want > r.sold ? `−${number(r.want-r.sold)}` : '';
 for (const nd of r.nodes) {
  const node = el.querySelector<HTMLElement>(`.ind-node[data-stage="${nd.stage}"]`)!, pos = geometry.nodes.find(n => n.stage === nd.stage)!;
  node.hidden = !pos.visible;
  Object.assign(node.style, { left: `${pos.x}px`, top: `${pos.y}px`, width: `${pos.width}px`, height: `${pos.height}px` });
  node.classList.toggle('short', nd.short);
  const button = node.querySelector('button')!, value = `${number(nd.value)}${nd.capacity === null ? '' : ` / ${number(nd.capacity)}`} ${r.unit}`;
  const parts = nd.stage === 'raw' && r.id === 'appl';
  const label = `${r.name} · ${nd.label} · ${parts ? zh('全靠进口 · ') : ''}${value}${nd.short ? ` · ${r.shortText}` : ''}`;
  button.title = label; button.setAttribute('aria-label', label); button.dataset.layer = nd.short ? r.layer : CHAIN_LAYER[r.id];
  node.querySelector('.ind-amount')!.textContent = number(nd.value);
  node.querySelector('.ind-capacity')!.textContent = nd.capacity === null ? '' : number(nd.capacity);
  node.classList.toggle('parts', parts);
  node.querySelector<HTMLElement>('.ind-parts')!.hidden = !parts;
  const meter = node.querySelector<HTMLElement>('.ind-meter')!;
  meter.hidden = nd.capacity === null;
  const ratio = nd.capacity ? Math.min(1, nd.value/nd.capacity) : nd.stage === 'want' ? 1 : 0;
  meter.querySelector('i')!.style.width = `${ratio*100}%`;
  meter.classList.toggle('low', nd.stage === 'want' && ratio < 1);
  const badge = node.querySelector<HTMLElement>('.ind-short')!;
  badge.hidden = !nd.short;
  if (nd.short && r.short) {
   const icon = SHORT_ICON[r.short];
   badge.dataset.reason = r.short; badge.setAttribute('aria-label', icon.name);
   badge.querySelector('path')!.setAttribute('d', icon.d);
  }
 }
}
export function paintIndustry(input: MonthStats | null) {
 latest = input;
 const box = $('#industry-rows');
 paintStatsTitle('#industry-title', zh('产业'), input?.day);
 for (const selector of ['.ind-detail', '.ind-legend', '.ind-stages']) document.querySelector<HTMLElement>(selector)!.style.display = input ? '' : 'none';
 if (!input) { box.textContent = zh('首月结算后可查看'); delete box.dataset.month; return; }
 const rows = input.industry;
 const detail = document.querySelector<HTMLElement>('.ind-detail')!;
 if (box.dataset.month !== String(input.day)) {
  detail.querySelector('span')!.textContent = zh('悬停或点按节点、流量带查看数量');
  detail.querySelector('button')!.hidden = true;
  box.dataset.month = String(input.day);
 }
 if (box.children.length !== rows.length) box.innerHTML = rows.map(rowHtml).join('');
 if (!industryDialog().open) return;
 rows.forEach((r, i) => { const el = box.children.item(i); if (el instanceof HTMLElement) paintRow(el, r); });
}
export function openIndustry(input: MonthStats | null) {
 const d = industryDialog(); if (!d.open) d.showModal();
 paintIndustry(input);
}
