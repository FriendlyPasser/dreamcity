// The industry panel dialog (#103 step 5). Opens from the 产业 entry on the info rail; one row per commodity. A node or the row's
// name jumps to that commodity's supply layer; the short link, when it is the freight cap, to the traffic layer.
import { industryRows, CHAIN_LAYER, type IndustryRow } from './industry';
import type { ChainBalance, ChainId, ChainStats } from './goods';

const $ = <T extends HTMLElement>(s: string) => document.querySelector<T>(s)!;
export const industryDialog = () => $<HTMLDialogElement>('#industry-dialog');
export type IndustryInput = Record<ChainId, { bal?: ChainBalance | null; stats: ChainStats }>;

let jump: (layer: string) => void = () => {};
export function wireIndustry(onJump: (layer: string) => void) {
 jump = onJump;
 $('#industry-close').onclick = () => industryDialog().close();
 $('#industry-rows').onclick = e => {
  const t = (e.target as HTMLElement).closest<HTMLElement>('[data-layer]');
  if (!t) return;
  industryDialog().close();
  jump(t.dataset.layer!);
 };
}
const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
function rowHtml(r: IndustryRow) {
 const nodes = r.nodes.map(nd => `<li class="ind-node${nd.short ? ' short' : ''}" data-stage="${nd.stage}"><button type="button" data-layer="${nd.short ? r.layer : CHAIN_LAYER[r.id]}" aria-label="${esc(`${r.name} · ${nd.label} · ${nd.value}${nd.short ? ' · 短了' : ''}`)}"><small>${esc(nd.label)}</small><b>${esc(nd.value)}</b></button></li>`).join('');
 return `<section class="ind-row${r.short ? ' warn' : ''}" data-chain="${r.id}"><header><button type="button" class="ind-name" data-layer="${CHAIN_LAYER[r.id]}">${esc(r.name)}<small>${r.want >= 1 ? `买到 ${Math.round(r.fed*100)}%` : '—'}</small></button></header>`
  +`<ol class="ind-flow">${nodes}</ol><p class="ind-note">${r.short ? `<button type="button" class="btn-text" data-layer="${r.layer}">${esc(r.note)} ›</button>` : esc(r.note)}</p></section>`;
}
let last = '';
export function paintIndustry(input: IndustryInput) {
 const html = industryRows(input).map(rowHtml).join('');
 if (html === last) return;
 last = html; $('#industry-rows').innerHTML = html;
}
export function openIndustry(input: IndustryInput) {
 last = ''; paintIndustry(input);
 const d = industryDialog(); if (!d.open) d.showModal();
}
