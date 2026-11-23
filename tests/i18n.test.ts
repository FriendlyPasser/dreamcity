// English version (#201): every Chinese text in the interface has an English entry, the browser language picks the
// default, and switching language changes nothing in the simulation.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import ts from 'typescript';
import { EN } from '../src/i18n/en';
import { langFromBrowser, zh, plural, count } from '../src/i18n';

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

test('every Chinese text passed to zh() has an English entry with the same values in it', () => {
 const keys = sourceKeys();
 assert.ok(keys.size > 1900, `${keys.size} keys`);
 const missing = [...keys].filter(([k]) => HAN.test(k) && !Object.hasOwn(EN, k)).map(([k, at]) => `${at} ${k}`);
 assert.deepEqual(missing, []);
 for (const [k, v] of Object.entries(EN)) {
  assert.ok(!HAN.test(v), `CJK left in English for ${k}: ${v}`);
  assert.equal(holes(v), holes(k), `values in ${k} → ${v}`);
 }
});

test('the browser language picks the first-launch default: Chinese for zh-*, English otherwise', () => {
 assert.equal(langFromBrowser(['zh-CN', 'en']), 'zh');
 assert.equal(langFromBrowser(['zh-TW']), 'zh');
 assert.equal(langFromBrowser(['en-US', 'zh-CN']), 'en');
 assert.equal(langFromBrowser(['ja-JP']), 'en');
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

const run = (lang: string) => JSON.parse(execFileSync(process.execPath, ['--import', 'tsx', 'tests/helpers/lang-run.ts', '120'],
 { env: { ...process.env, DREAMCITY_LANG: lang }, maxBuffer: 64 << 20 }).toString());

test('the same city plays out day by day the same in Chinese and English, with names in each language', () => {
 const zhRun = run('zh'), enRun = run('en'), again = run('en');
 assert.deepEqual(enRun.days, zhRun.days);
 assert.equal(enRun.city, zhRun.city);
 assert.deepEqual(again.shops, enRun.shops, 'English names are fixed by the seed and the building');
 assert.deepEqual(again.addr, enRun.addr);
 assert.deepEqual(enRun.shops.map((p: [number, string]) => p[0]), zhRun.shops.map((p: [number, string]) => p[0]));
 assert.equal(enRun.streets.length, zhRun.streets.length);
 for (const t of [...enRun.shops.map((p: [number, string]) => p[1]), ...enRun.streets, ...enRun.addr.map((p: [number, string]) => p[1])]) assert.ok(!HAN.test(t), t);
 assert.ok(zhRun.shops.every((p: [number, string]) => HAN.test(p[1])));
 assert.equal(new Set(enRun.shops.map((p: [number, string]) => p[1])).size, new Set(zhRun.shops.map((p: [number, string]) => p[1])).size);
});

test('the monthly worst districts identify the same blocks in Chinese and English', () => {
 const code = `import { workAccessCity } from './e2e/work-access-city.ts';
const { sim } = workAccessCity();
console.log(JSON.stringify(sim.monthStats.people.needs.map(({ kind, worst }) => ({ kind, ...worst }))));`;
 const districts = (lang: string): { kind: string; name: string; score: number; pop: number; spot: { id: number } }[] =>
  JSON.parse(execFileSync(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', code],
   { env: { ...process.env, DREAMCITY_LANG: lang } }).toString());
 const chinese = districts('zh'), english = districts('en');
 const locations = (rows: typeof chinese) => rows.map(({ kind, score, pop, spot }) => ({ kind, score, pop, spot }));
 assert.deepEqual(locations(english), locations(chinese));
 assert.deepEqual(chinese.map(row => row.name), Array(5).fill('白百合町二丁目'));
 assert.deepEqual(english.map(row => row.name), Array(5).fill('White Lily Street, Block 2'));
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
