import { specs, type Building, type City } from './core';
import { demolitionKeepsakes, type DemolitionEdit, type Edit, type EditResult } from './edits';
import { clearCutsOutside } from './inspect';
import { zh } from './i18n';
import { dateLabel } from './seasons';
import { shopOf } from './shops';
import { FINAL_ACT, type StoryArc } from './stories';
import type { SimState } from './sim';

type AskChoice = (title: string, body: string, choices: [string, string, boolean?][]) => Promise<string>;

export function confirmDemolition(city: City, e: DemolitionEdit, ask: AskChoice, apply: (edit: DemolitionEdit) => void) {
 const plaques = demolitionKeepsakes(city, e);
 const gate = e.t === 'clear' && clearCutsOutside(city, e.a, e.b);
 if (!plaques.length && !gate) { apply(e); return; }
 const title = plaques.length ? zh('要和老店道别吗？') : zh('拆掉最后一个城外出入口？');
 const keepsake = zh('这里有街坊亲手挂上的老店铭牌。拆除后，这扇陪伴大家多年的店门就不会再开了。');
 const outside = zh('这是最后一段通到地图边缘的道路。拆掉后没人能从城外搬进来，住宅会停止增长。');
 const body = [plaques.length ? keepsake : '', gate ? outside : ''].filter(Boolean).join(' ');
 void ask(title, body, [['cancel',zh('保留'),true],['ok',zh('仍然拆除')]]).then(choice => {
  if (choice === 'ok') apply({ ...e, confirmedKeepsakes: plaques });
 });
}

const stages = [
 { body: zh('一位常来的客人问店主：能把什么留在这条街上？'),
  choices: [zh('在门边放一盏灯'), zh('在窗边摆一本留言簿')] },
 { body: zh('季节变了，老客人还是沿着同一条路走来。老板想为他们多做一点事。'),
  choices: [zh('下雨天借把伞'), zh('在门口添条长凳')] },
 { body: zh('店门天天开着。街坊说，要给这段一起度过的日子留一点纪念。'),
  choices: [zh('收下街坊们的老照片'), zh('记下这一街的人情故事')] },
 { body: zh('又是一年，街坊带来一块金色铭牌。刻哪几个字，由你来选。'),
  choices: [zh('街角常明'), zh('一街旧友')] },
];
const reactions = [
 [zh('门边的灯亮起来了，晚归的人都认得这点暖光。'), zh('留言簿翻了好几页，里头写满了街坊的名字。')],
 [zh('几把借出去的伞都回来了，伞柄上还系着谢条。'), zh('长凳坐得发亮了，熟客总会给路过的人让个座。')],
 [zh('旧照片挂在墙上，孩子们在里面认出了年轻时的家人。'), zh('店主把记下来的故事念给孩子们听，街坊也围了过来。')],
];
const storyKey = (a: StoryArc) => `${a.building}/${a.started}/${a.act}`;
const buildingName = (b: Building) => zh(shopOf(b)?.name ?? specs[b.kind].label);

export function StoryUI(view: { city: City; sim: SimState }, ask: AskChoice, edit: (e: Edit) => EditResult, busy: () => boolean, fail: (msg: string) => void) {
 const chip = document.querySelector<HTMLButtonElement>('#story-notice')!;
 let currentCity: City|undefined, seen = new Map<number,string>(), lastOpened = -1, active = false;
 async function show(a: StoryArc) {
  const city = view.city, b = city.buildings.get(a.building);
  if (!b) return;
  active = true; seen.set(a.building, storyKey(a)); lastOpened = a.building;
  const stage = stages[a.act], title = zh`${buildingName(b)} · 第 ${a.act+1} 幕，共 ${FINAL_ACT+1} 幕`;
  const last = a.act && a.choice !== null ? reactions[a.act-1][a.choice]+'\n\n' : '';
  const choices: [string, string][] = [['0',stage.choices[0]],['1',stage.choices[1]],['cancel',zh('稍后再看')]];
  if (view.sim.storyEndings.length) choices.push(['journal',zh('街坊故事簿')]);
  const option = await ask(title, last+stage.body, choices);
  active = false;
  if (city === view.city && (option === '0' || option === '1')) {
   const r = edit({ t: 'storyChoice', building: a.building, started: a.started, act: a.act, choice: option === '0' ? 0 : 1 });
   if (!r.ok && r.msg) fail(r.msg);
  }
  if (city === view.city && option === 'journal') void journal();
  sync(false);
 }
 async function journal() {
  active = true;
  const lines = [...view.sim.storyEndings].reverse().map(e => {
   const name = zh(shopOf({ kind: 'shop', id: e.building })!.name);
   const note = e.title ? zh`街坊为${name}挂上「${zh(e.title)}」铭牌。` : zh`${name}的店门已经不在了，街坊路过时还会想起这里。`;
   return `${dateLabel(e.day)}\n${note}`;
  });
  await ask(zh('街坊故事簿'), lines.join('\n\n'), [['close',zh('合上故事簿'),true]]);
  active = false;
 }
 chip.onclick = () => {
  if (active || busy()) return;
  const pending = view.sim.stories.filter(a => a.pending);
  const a = pending.find(a => seen.get(a.building) !== storyKey(a)) ?? pending.find(a => a.building !== lastOpened) ?? pending[0];
  if (a) void show(a); else if (view.sim.storyEndings.length) void journal();
 };
 function sync(autoprompt = true) {
  if (view.city !== currentCity) { currentCity = view.city; seen = new Map(); lastOpened = -1; }
  const pending = view.sim.stories.filter(a => a.pending);
  for (const id of seen.keys()) if (!view.sim.stories.some(a => a.building === id)) seen.delete(id);
  chip.hidden = !pending.length && !view.sim.storyEndings.length;
  chip.textContent = pending.length ? zh('街坊故事有新一幕') : zh('街坊故事簿');
  chip.classList.toggle('warn', pending.length > 0);
  const next = pending.find(a => a.act > 0 && seen.get(a.building) !== storyKey(a));
  if (autoprompt && next && !active && !busy()) void show(next);
 }
 return sync;
}
