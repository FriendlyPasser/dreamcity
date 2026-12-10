// Every Chinese text in the interface has a translated entry, the browser language picks the
// default, and switching language changes nothing in the simulation.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import ts from 'typescript';
import { MESSAGES } from '../src/i18n/messages';
import { langFromBrowser, messageIn, zh, plural, count } from '../src/i18n';

const HAN = /[\u3000-\u303f\u4e00-\u9fff\uff00-\uffef]/;
const holes = (s: string) => [...new Set([...s.matchAll(/\{(\d+)(?::[^}]*)?\}/g)].map(m => m[1]))].sort().join();

function sourceKeys() {
 const keys = new Map<string, string>();
 for (const f of readdirSync('src').filter(f => f.endsWith('.ts'))) {
  const sf = ts.createSourceFile(f, readFileSync(`src/${f}`, 'utf8'), ts.ScriptTarget.Latest, true);
  const at = (n: ts.Node) => `${f}:${sf.getLineAndCharacterOfPosition(n.getStart()).line+1}`;
  const visit = (n: ts.Node) => {
   if (ts.isCallExpression(n) && n.expression.getText() === 'zh' && n.arguments[0] && ts.isStringLiteralLike(n.arguments[0])) keys.set(n.arguments[0].text, at(n));
   if (ts.isTaggedTemplateExpression(n) && n.tag.getText() === 'zh') {
    const t = n.template;
    keys.set(ts.isNoSubstitutionTemplateLiteral(t) ? t.text : t.templateSpans.reduce((k, s, i) => `${k}{${i}}${s.literal.text}`, t.head.text), at(n));
   }
   ts.forEachChild(n, visit);
  };
  visit(sf);
 }
 return keys;
}

test('every Chinese text passed to zh() has English and Japanese entries with the same values', () => {
 const keys = sourceKeys();
 assert.ok(keys.size > 1900, `${keys.size} keys`);
 const missing = [...keys].filter(([k]) => HAN.test(k) && !Object.hasOwn(MESSAGES, k)).map(([k, at]) => `${at} ${k}`);
 assert.deepEqual(missing, []);
 for (const [k, { en, ja }] of Object.entries(MESSAGES)) {
  assert.ok(ja.trim(), `empty Japanese translation for ${k}`);
  assert.equal(holes(en), holes(k), `values in ${k} → ${en}`);
  assert.equal(holes(ja), holes(k), `values in ${k} → ${ja}`);
  assert.ok(!HAN.test(en), `CJK left in English for ${k}: ${en}`);
 }
});

test('the browser language picks Chinese or Japanese when preferred, English otherwise', () => {
 assert.equal(langFromBrowser(['zh-CN', 'en']), 'zh');
 assert.equal(langFromBrowser(['zh-TW']), 'zh');
 assert.equal(langFromBrowser(['en-US', 'zh-CN']), 'en');
 assert.equal(langFromBrowser(['ja-JP', 'en']), 'ja');
 assert.equal(langFromBrowser(['ja']), 'ja');
 assert.equal(langFromBrowser(['fr-FR', 'ja']), 'en');
 assert.equal(langFromBrowser([]), 'zh');
 assert.equal(langFromBrowser(undefined), 'zh');
});

test('Chinese is shown as written; English plurals follow the count', () => {
 assert.equal(zh`居民 ${3} 人`, '居民 3 人');
 assert.equal(plural(1, 'house'), 'house');
 assert.equal(plural(2, 'house'), 'houses');
 assert.equal(plural('1,200', 'child', 'children'), 'children');
 assert.equal(count(1, 'stop'), '1 stop');
});

test('the Japanese cash warning shows months and the projected deadline', () => {
 assert.equal(messageIn('ja', '预计 {0} 个月后（{1}）资金见底', 3, '建都1年目 · 12月'),
  '3か月後（建都1年目 · 12月）に資金が底をつく見込みです');
});

test('the Japanese coastal goal includes both the population and commute limits', () => {
 const goal = messageIn('ja', '做到 1,500 人，且平均通勤不超过 12 分钟。');
 assert.match(goal, /人口1,500人/);
 assert.match(goal, /平均通勤時間を12分以内/);
});

test('Japanese road and zoning tools use per-tile prices and density labels', () => {
 const hint = messageIn('ja', '拖动铺设 L 形道路 · 可选步行商店街 / 小路 / 街道 / 大道 · 街道 ¥{0}/格', 10);
 assert.match(hint, /ドラッグ.*¥10\/マス/);
 assert.deepEqual((['低密度', '中密度', '高密度'] as const).map(key => messageIn('ja', key)), ['低密度', '中密度', '高密度']);
});

test('Japanese translations keep the units attached to numeric slots', () => {
 const units: Record<string, string> = {
  个月: '(?:か月|ヶ月|カ月|箇月|月間)', 月: '月', 年: '年', 日: '日', 天: '日',
  格: 'マス', 人: '人', 分: '分', 分钟: '分', 秒: '秒', '%': '[%％]', '％': '[%％]',
 };
 for (const [key, { ja: value }] of Object.entries(MESSAGES)) {
  if (key === '{0}天到了。') continue;
  for (const [, slot, per, unit] of key.matchAll(/\{(\d+)\}\s*(\/\s*)?(个月|月(?!份|维护)|年|日|天|格|人(?!口)|分钟|分|秒|[%％])/g)) {
   const suffix = per ? '\\/\\s*' : '';
   assert.match(value, new RegExp(`\\{${slot}\\}\\s*${suffix}${units[unit]}`), key);
  }
 }
 assert.equal(messageIn('ja', '{0} 月', 2), '2月');
 assert.equal(messageIn('ja', '{0} 月 {1} 日 {2}:{3}', 11, 25, '13', '15'), '11月25日 13:15');
});

test('Japanese translations do not use simplified Chinese forms in place of standard kanji', () => {
 const simplifiedOnly = /[临净击圾块垃头码盖实宽铁划拨这们说话进过边东车门开关处见问听买卖农长电计统类应传书图帮发专达线业务动时对难现结产导测显报馆项资环财该调级须转责货乡较层总压气续广录]/u;
 for (const [key, { ja }] of Object.entries(MESSAGES)) assert.doesNotMatch(ja, simplifiedOnly, key);
 assert.equal(messageIn('ja', '下一站「{0}」', '夢の街'), '次の目標：「夢の街」');
});

test('Japanese funding and city actions use the labels for their actual choices', () => {
 assert.equal(messageIn('ja', '不拨'), '支出なし');
 assert.equal(messageIn('ja', '相册'), 'アルバム');
});

test('Japanese trend notes do not add a year suffix to formatted months or dates', () => {
 const month = (m: number) => messageIn('ja', '{0} 月', m);
 const date = messageIn('ja', '建城第 {0} 年 · {1} 月 {2} 日', 1, 9, 1);
 assert.equal(messageIn('ja', '{0}至{1}，共 {2} 个月', month(9), month(2), 6), '9月〜2月、合計6か月');
 assert.match(messageIn('ja', '旧存档：此前的月份没有记录，从 {0} 起开始记录，本月结束后显示第一个点', date), /建都1年目 · 9月1日から/);
});

test('Japanese industry reports count goods and label incoming materials', () => {
 assert.equal(messageIn('ja', '件'), '件');
 assert.equal(messageIn('ja', '加工'), '加工');
 assert.equal(messageIn('ja', '城外运进{0}', messageIn('ja', '木材')), '木材を域外から輸入');
});

test('Japanese HUD, settings and finance labels describe what they show', () => {
 assert.equal(messageIn('ja', '多云'), '曇り');
 const fire = messageIn('ja', '消防总站');
 assert.equal(messageIn('ja', '解锁{0}', `警察署、${fire}、地下鉄`), '警察署、消防署、地下鉄を解放する');
 assert.match(messageIn('ja', '城市会自动保存：每月底、改名、切换城市和离开页面时。'), /^月末/);
 assert.equal(messageIn('ja', '授信 {0} · 在贷 {1} 笔{2}', '¥30,000', 0, ''), '融資限度額 ¥30,000 · 返済中の借入 0件');
 assert.equal(messageIn('ja', '岗位供给 {0} · 待业 {1}{2}', 0, 0, ''), '求人数 0 · 失業者 0');
 assert.equal(messageIn('ja', '月结余'), '月間収支');
 assert.equal(messageIn('ja', '{0} · 进 {1} / 出 {2}', '木材', 3, 5), '木材 · 輸入 3 / 輸出 5');
 const noRoutes = messageIn('ja', '公共交通 · 还没有线路（小镇解锁，用「公交」工具建站连线）。点击看公共交通');
 assert.ok(noRoutes.includes(`「${messageIn('ja', '小镇')}」で解放`));
 assert.ok(noRoutes.includes(`「${messageIn('ja', '公交')}」ツールで停留所を建て、つないで路線を作りましょう`));
 assert.match(noRoutes, /クリックして公共交通の詳細を表示$/);
 assert.equal(messageIn('ja', '一至二阶台地与坡道'), '1〜2段の台地と坂道');
});

test('the same resident count is formatted with English plural forms and a Japanese counter', () => {
 assert.equal(messageIn('en', '{0} · 居民 {1} 人', '東町', 1), '東町 · 1 resident');
 assert.equal(messageIn('en', '{0} · 居民 {1} 人', '東町', 3), '東町 · 3 residents');
 assert.equal(messageIn('ja', '{0} · 居民 {1} 人', '東町', 1), '東町 · 住民1人');
 assert.equal(messageIn('ja', '{0} · 居民 {1} 人', '東町', 3), '東町 · 住民3人');
});

const run = (lang: string) => JSON.parse(execFileSync(process.execPath, ['--import', 'tsx', 'tests/helpers/lang-run.ts', '120'],
 { env: { ...process.env, DREAMCITY_LANG: lang }, maxBuffer: 64 << 20 }).toString());

test('the same city plays out day by day the same in all three languages', () => {
 const zhRun = run('zh'), enRun = run('en'), jaRun = run('ja'), again = run('en');
 assert.deepEqual(enRun.days, zhRun.days);
 assert.equal(enRun.city, zhRun.city);
 assert.deepEqual(jaRun.days, zhRun.days);
 assert.equal(jaRun.city, zhRun.city);
 assert.deepEqual(again.shops, enRun.shops, 'English names are fixed by the seed and the building');
 assert.deepEqual(again.addr, enRun.addr);
 assert.deepEqual(enRun.shops.map((p: [number, string]) => p[0]), zhRun.shops.map((p: [number, string]) => p[0]));
 assert.equal(enRun.streets.length, zhRun.streets.length);
 assert.deepEqual(jaRun.shops.map((p: [number, string]) => p[0]), zhRun.shops.map((p: [number, string]) => p[0]));
 assert.equal(jaRun.streets.length, zhRun.streets.length);
 assert.notDeepEqual(jaRun.shops, zhRun.shops);
 assert.notDeepEqual(jaRun.streets, zhRun.streets);
 for (const name of [...jaRun.streets, ...jaRun.shops.map((p: [number, string]) => p[1])])
  assert.doesNotMatch(name, /[樱绿风边银烧见枫穗雾萤杂书铺发汤]/u);
 for (const t of [...enRun.shops.map((p: [number, string]) => p[1]), ...enRun.streets, ...enRun.addr.map((p: [number, string]) => p[1])]) assert.ok(!HAN.test(t), t);
 assert.ok(zhRun.shops.every((p: [number, string]) => HAN.test(p[1])));
 assert.equal(new Set(enRun.shops.map((p: [number, string]) => p[1])).size, new Set(zhRun.shops.map((p: [number, string]) => p[1])).size);
});

test('the monthly worst districts identify the same blocks in Chinese and English', () => {
 const code = `import { workAccessCity } from './e2e/work-access-city.ts';
const { sim } = workAccessCity(false, 'district-names');
console.log(JSON.stringify(sim.monthStats.people.needs.map(({ kind, worst }) => ({ kind, ...worst }))));`;
 const districts = (lang: string): { kind: string; name: string; score: number; pop: number; spot: { id: number } }[] =>
  JSON.parse(execFileSync(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', code],
   { env: { ...process.env, DREAMCITY_LANG: lang } }).toString());
 const chinese = districts('zh'), english = districts('en');
 const locations = (rows: typeof chinese) => rows.map(({ kind, score, pop, spot }) => ({ kind, score, pop, spot }));
 assert.deepEqual(locations(english), locations(chinese));
 assert.deepEqual(chinese.map(row => row.name), ['白百合町二丁目', '白百合町二丁目', '丘小路', '白百合町二丁目', '白百合町二丁目']);
 assert.deepEqual(english.map(row => row.name), ['White Lily Street, Block 2', 'White Lily Street, Block 2', 'Hill Hill', 'White Lily Street, Block 2', 'White Lily Street, Block 2']);
});

test('the English year-in-review paragraph keeps a space between its sentences', () => {
 const code = `const { yearParagraph } = await import('./src/yearbook.ts');
const r = { day: 180, births: 16, entrants: 22, grewUp: 24, left: 37, movedIn: 929, movedOut: 881, population: 1211, income: 23774, spend: 22368,
 biggestIncome: { label: '住宅税', amount: 15584 }, biggestSpend: { label: '公共设施', amount: 19200 }, borrowed: 5000, repaid: 0, months: 12 };
process.stdout.write(yearParagraph(r, { ...r, income: 23741 }));`;
 const text = execFileSync(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', code], { env: { ...process.env, DREAMCITY_LANG: 'en' } }).toString();
 assert.doesNotMatch(text, /[.)][A-Z]/);
 assert.match(text, /last year\. Over 12 settled months/);
 assert.match(text, /\(¥19,200\)\. Borrowed ¥5,000/);
 assert.ok(text.endsWith('principal.'));
});
