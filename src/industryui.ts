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
// Painted in place while the panel is open (the city keeps running behind it): text, marks and links change, the elements
// stay, so a link under the pointer is never swapped out mid-click. The rows are built once per opening.
function paintRow(el: HTMLElement, r: IndustryRow) {
 el.classList.toggle('warn', !!r.short);
 el.querySelector('.ind-name small')!.textContent = r.want >= 1 ? `买到 ${Math.round(r.fed*100)}%` : '—';
 el.querySelectorAll<HTMLElement>('.ind-node').forEach((li, i) => {
  const nd = r.nodes[i], b = li.querySelector('button')!;
  li.classList.toggle('short', nd.short);
  b.dataset.layer = nd.short ? r.layer : CHAIN_LAYER[r.id];
  b.setAttribute('aria-label', `${r.name} · ${nd.label} · ${nd.value}${nd.short ? ' · 短了' : ''}`);
  b.querySelector('small')!.textContent = nd.label; b.querySelector('b')!.textContent = nd.value;
 });
 const note = el.querySelector<HTMLElement>('.ind-note')!, btn = note.querySelector<HTMLButtonElement>('button');
 if (r.short) {
  const text = `${r.note} ›`;
  if (btn) { if (btn.textContent !== text) btn.textContent = text; btn.dataset.layer = r.layer; }
  else note.innerHTML = `<button type="button" class="btn-text" data-layer="${r.layer}">${esc(text)}</button>`;
 } else if (btn || note.textContent !== r.note) note.textContent = r.note;
}
export function paintIndustry(input: IndustryInput) {
 const rows = industryRows(input), box = $('#industry-rows'), els = box.querySelectorAll<HTMLElement>('.ind-row');
 if (els.length !== rows.length) { box.innerHTML = rows.map(rowHtml).join(''); return; }
 rows.forEach((r, i) => paintRow(els[i], r));
}
export function openIndustry(input: IndustryInput) {
 $('#industry-rows').innerHTML = '';
 paintIndustry(input);
 const d = industryDialog(); if (!d.open) d.showModal();
}
