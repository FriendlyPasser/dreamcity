import { zh } from './i18n';
import { SCENARIOS, scenarioIds, scenarioName, type ScenarioId } from './scenarios';
import type { SimState } from './sim';

const $ = <T extends HTMLElement = HTMLElement>(q: string) => document.querySelector<T>(q)!;
export const newCityTabs = () => `<div class="new-city-tabs seg" role="tablist" aria-label="${zh('新城市玩法')}">
 <button type="button" id="regular-tab" role="tab" aria-selected="true" aria-controls="regular-start">${zh('常规开局')}</button>
 <button type="button" id="scenario-tab" role="tab" aria-selected="false" aria-controls="scenario-start" tabindex="-1">${zh('故事剧本')}</button></div>`;
export const scenarioPicker = () => `<div id="scenario-start" role="tabpanel" aria-labelledby="scenario-tab" hidden>
 <div class="scenario-options" role="radiogroup" aria-label="${zh('选择剧本')}">${scenarioIds.map((id,i) =>
  `<label class="preset"><input type="radio" name="new-scenario" value="${id}"${i===0?' checked':''}>${scenarioName(id)}</label>`).join('')}</div>
 <div class="scenario-preview" aria-live="polite"><p id="scenario-intro"></p><ol id="scenario-preview-goals"></ol></div>
 <div class="choices"><button type="button" id="start-scenario" class="btn primary">${zh('开始剧本')}</button></div></div>`;
export const scenarioDialogMarkup = () => `<dialog id="scenario-dialog" aria-labelledby="scenario-title">
 <button type="button" id="scenario-close" class="icon-btn close" aria-label="${zh('关闭')}">✕</button>
 <small class="eyebrow">${zh('故事剧本')}</small><h2 id="scenario-title"></h2><p id="scenario-summary"></p>
 <ol class="scenario-goals" id="scenario-goals"></ol></dialog>`;
export const scenarioDialog = () => $<HTMLDialogElement>('#scenario-dialog');
export const pickedScenario = () => $<HTMLInputElement>('input[name="new-scenario"]:checked').value as ScenarioId;
export const scenarioTabActive = () => $('#scenario-tab').getAttribute('aria-selected') === 'true';
const goalList = (target: HTMLElement, id: ScenarioId, stage?: number) => {
 target.replaceChildren(...SCENARIOS[id].goals.map((goal, i) => {
  const item = document.createElement('li');
  item.textContent = stage !== undefined && i < stage ? zh`已完成：${goal.text}` : goal.text;
  if (i === stage) item.setAttribute('aria-current','step');
  return item;
 }));
};
export function wireScenarioUI() {
 const tabs = [$<HTMLButtonElement>('#regular-tab'), $<HTMLButtonElement>('#scenario-tab')];
 for (const [i,tab] of tabs.entries()) {
  tab.onclick = () => tabs.forEach((t,j) => {
   t.setAttribute('aria-selected',String(j===i)); t.tabIndex = j===i?0:-1;
   document.getElementById(t.getAttribute('aria-controls')!)!.hidden = j!==i;
  });
  tab.onkeydown = e => {
   const next = e.key==='Home'?0:e.key==='End'?1:e.key==='ArrowLeft'||e.key==='ArrowRight'?1-i:-1;
   if (next<0) return;
   e.preventDefault(); tabs[next].focus(); tabs[next].click();
  };
 }
 const preview = () => {
  const id = pickedScenario();
  $('#scenario-intro').textContent = SCENARIOS[id].introduction;
  goalList($('#scenario-preview-goals'),id);
 };
 document.querySelectorAll<HTMLInputElement>('input[name="new-scenario"]').forEach(i => i.onchange = preview);
 preview();
 $('#open-scenario').onclick = () => scenarioDialog().showModal();
 $('#scenario-close').onclick = () => scenarioDialog().close();
}

export function paintScenario(s: SimState) {
 const button = $('#open-scenario'), { scenario:id, scenarioStage:stage } = s;
 button.hidden = !id;
 if (!id) { if (scenarioDialog().open) scenarioDialog().close(); return; }
 const key = `${id}:${stage}`;
 if (button.dataset.state === key) return;
 button.dataset.state = key;
 const def = SCENARIOS[id], name = scenarioName(id), goal = def.goals[stage];
 button.textContent = goal ? zh`剧本 ${stage+1}/${def.goals.length}` : zh('剧本完成');
 button.title = name;
 $('#scenario-title').textContent = name;
 $('#scenario-summary').textContent = goal ? def.introduction : zh('剧本完成，这座城的故事还可以继续。');
 goalList($('#scenario-goals'),id,stage);
}
