// Challenge maps in the page (#84): the welcome dialog's map picker, the tool bar's locks with their reasons, and the progress
// note in settings. The rules themselves live in challenges.ts and are checked by applyEdit (the worker runs it too); this
// file only shows them.
import { zh, LIST } from './i18n';
import { challengeById, zoneRule, roadRule, expandRule, type ChallengeId } from './challenges';
import { challengeCode, readChallengeCode, shareableChallengeCode } from './challengecode';
import type { City, Zone } from './core';
import type { RoadLevel } from './roads';
import type { SimState } from './sim';

const $ = <T extends HTMLElement = HTMLElement>(q: string) => document.querySelector<T>(q)!;
export type NewMode = 'build' | 'free' | 'challenge';
export const pickedMode = () => (document.querySelector<HTMLInputElement>('input[name="new-mode"]:checked')?.value ?? 'build') as NewMode;
export const pickedChallenge = () => (document.querySelector<HTMLInputElement>('input[name="new-challenge"]:checked')?.value ?? 'island') as ChallengeId;
const START_LABEL = zh('从一片空地开始 <small>带新手引导</small>'), CHALLENGE_LABEL = zh('开始挑战 <small>月份从今天算起</small>');
// Every player who picks a map gets the same city, so months can be compared (no online board).
export const SAME_START = zh('谁选这张图都是同一个开局，可以和朋友比谁用的月份少。');
// The welcome dialog: 挑战 swaps the terrain row for the map row and says what the picked map asks.
function syncWelcome() {
 const on = pickedMode() === 'challenge', ch = challengeById(pickedChallenge())!;
 $('#challenge-row').hidden = !on; $('#challenge-line').hidden = !on; $('#preset-row').hidden = on;
 $('#challenge-redeem').hidden = !on;
 $('#challenge-line').textContent = on ? zh`${ch.line}目标：${ch.goal}${SAME_START}` : '';
 $('#start-guided').innerHTML = on ? CHALLENGE_LABEL : START_LABEL;
}
function codeStatus(message = '', invalid = false) {
 $('#challenge-code-status').textContent = message;
 $<HTMLInputElement>('#challenge-code').setAttribute('aria-invalid', String(invalid));
}
export function resetChallengeCode() {
 $<HTMLInputElement>('#challenge-code').value = '';
 codeStatus();
}
export function wireWelcome() {
 document.querySelectorAll<HTMLInputElement>('input[name="new-mode"], input[name="new-challenge"]').forEach(i => i.addEventListener('change', () => {
  resetChallengeCode(); syncWelcome();
 }));
 const input = $<HTMLInputElement>('#challenge-code');
 const redeem = () => {
  const id = readChallengeCode(input.value);
  if (!id) { codeStatus(zh('挑战码无效或版本不受支持。'), true); input.focus(); return; }
  $<HTMLInputElement>(`input[name="new-challenge"][value="${id}"]`).checked = true;
  input.value = challengeCode(id);
  syncWelcome();
  codeStatus(zh('已选中分享的开局。点「开始挑战」新建城市。'));
 };
 input.addEventListener('input', () => codeStatus());
 input.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); redeem(); } });
 $('#use-challenge-code').onclick = redeem;
 syncWelcome();
}
export function wireChallengeShare() {
 const input = $<HTMLInputElement>('#challenge-share-code'), status = $('#challenge-share-status');
 $('#copy-challenge-code').onclick = async () => {
  const code = input.value;
  try {
   await navigator.clipboard.writeText(code);
   if (input.value === code) status.textContent = zh('已复制。朋友可以用它从同一张挑战地图开始。');
  } catch {
   if (input.value !== code) return;
   input.focus(); input.select();
   status.textContent = zh('无法自动复制，请手动复制选中的挑战码。');
  }
 };
}
export function paintChallengeShare(city: City, s: SimState) {
 const code = shareableChallengeCode(city, s.challenge);
 $('#challenge-share').hidden = !code;
 $<HTMLInputElement>('#challenge-share-code').value = code ?? '';
 $('#challenge-share-status').textContent = '';
}
// One tile in the tool bar: locked (disabled, the rule as its line and tooltip) or back to its own line.
function lockTile(b: HTMLButtonElement, why: string) {
 const span = b.querySelector('span')!; b.dataset.line ??= span.textContent ?? '';
 b.disabled = !!why; b.classList.toggle('ruled', !!why); b.title = why;
 span.textContent = why ? zh('挑战里不能用') : b.dataset.line;
 if (why) b.setAttribute('aria-description', why); else b.removeAttribute('aria-description');
}
// The tool bar under the city's rules. Returns the zone and road level to fall back to when the picked one is locked.
export function paintLocks(s: SimState, indZone: Zone, roadLevel: RoadLevel) {
 document.querySelectorAll<HTMLButtonElement>('[data-industry]').forEach(b => lockTile(b, zoneRule(s, Number(b.dataset.industry) as Zone)));
 document.querySelectorAll<HTMLButtonElement>('[data-road-level]').forEach(b => lockTile(b, roadRule(s, Number(b.dataset.roadLevel) as RoadLevel)));
 const ex = $<HTMLButtonElement>('#expand-open'), why = expandRule(s); ex.disabled = !!why; ex.title = why || zh('查看和购买相邻的地块');
 $('#go-free').hidden = !!s.free || !!challengeById(s.challenge);
 return { indZone: zoneRule(s, indZone) ? 7 as Zone : indZone, roadLevel: roadRule(s, roadLevel) ? 1 as RoadLevel : roadLevel };
}
// The settings line: name, month and progress only; the goal and rules go in its tooltip.
export function challengeTag(city: City, s: SimState) {
 const ch = challengeById(s.challenge); if (!ch) return { text: '', title: '' };
 if (s.chDone) return { text: zh`✓ 挑战「${ch.name}」完成了：用了 ${s.chMonths} 个月`, title: zh('章已经盖在城市列表里。') };
 return { text: zh`◎ 挑战「${ch.name}」 · 第 ${s.chMonths+1} 个月 · ${ch.progress(city, s)}`, title: zh`${ch.goal}规则：${ch.rules.join(LIST)}。` };
}
export function paintChallengeNote(city: City, s: SimState) {
 const { text: t, title } = challengeTag(city, s), n = $('#challenge-note'); n.hidden = !t; if (n.textContent !== t) n.textContent = t; n.title = title;
}
