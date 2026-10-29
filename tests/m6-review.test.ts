import test from 'node:test';
import assert from 'node:assert/strict';
import { City } from '../src/core';
import { newState, serviceCoverage } from '../src/sim';
import { serviceCostTag, safetyLabel, mergePreview } from '../src/inspect';

test('service cost tag says a locked facility is locked before anything else', () => {
 const c = new City(32), s = newState(1);
 s.money = 1e6; s.milestone = 0;
 const t = serviceCostTag(c, s, 'school', { x: 3, y: 3 });
 assert.equal(t.bad, true);
 assert.match(t.text, /150 人解锁/);
 s.milestone = 2;
 assert.doesNotMatch(serviceCostTag(c, s, 'school', { x: 3, y: 3 }).text, /解锁/);
});

test('safety slot label shows the in-game date and when it was written', () => {
 assert.match(safetyLabel(undefined), /暂无/);
 const at = new Date(2026, 9, 29, 14, 3).getTime();
 assert.equal(safetyLabel({ sim: { day: 30 }, savedAt: at }), '应急档：建城第 1 年 · 10 月 1 日 · 存于 10 月 29 日 14:03');
});

test('preview of one planned facility merges with existing coverage and lists only the cells it adds', () => {
 const c = new City(40);
 for (let x = 0; x < 40; x++) c.roads[20*40+x] = 1;
 c.place('police', 2, 18);
 const base = serviceCoverage(c, 'police', 6), fresh = serviceCoverage(c, 'police', 6, [{ x: 30, y: 18, w: 2, d: 2 }], false);
 assert.equal(fresh[20*40+4], 0, 'the existing station is not part of the planned reach');
 const { cov, gain } = mergePreview(base, fresh), all = serviceCoverage(c, 'police', 6, [{ x: 30, y: 18, w: 2, d: 2 }]);
 for (let i = 0; i < cov.length; i++) assert.ok(Math.abs(cov[i]-all[i]) < 1e-6, `cell ${i}`);
 assert.ok(gain.length > 0);
 for (const i of gain) assert.ok(i % 40 > 18, 'gains are around the planned site only');
});

test('demand tooltip reads the same constants as computeDemand and points the same way', async () => {
 const { computeDemand, DEMAND } = await import('../src/sim');
 const { explainDemand } = await import('../src/inspect');
 const tax = { r: 9, c: 9, i: 9 };
 const short = { pop: 1000, cJobs: 100, iJobs: 100 }, rich = { pop: 200, cJobs: 300, iJobs: 300 };
 const dShort = computeDemand(short, tax, .5), dRich = computeDemand(rich, tax, .5);
 assert.ok(dRich.r > dShort.r);
 const tShort = explainDemand(1, short, tax, .5, dShort).lines.join('|'), tRich = explainDemand(1, rich, tax, .5, dRich).lines.join('|');
 assert.match(tShort, new RegExp(`缺岗位：居民约 ${Math.round(1000*DEMAND.workers)} 人`));
 assert.match(tRich, /岗位充裕/);
 const high = { r: 15, c: 9, i: 9 };
 assert.ok(computeDemand(short, high, .5).r < dShort.r);
 assert.match(explainDemand(1, short, high, .5, computeDemand(short, high, .5)).lines.join('|'), new RegExp(`约降 ${DEMAND.tax}`));
});

test('demand tip lives outside the inspector, alerts and minimap run per snapshot, and modified keys do not pan', async () => {
 const { readFileSync } = await import('node:fs');
 const main = readFileSync(new URL('../src/main.ts', import.meta.url), 'utf8'), css = readFileSync(new URL('../src/style.css', import.meta.url), 'utf8');
 const inspector = main.slice(main.indexOf('class="inspector'), main.indexOf('</aside>', main.indexOf('class="inspector')));
 assert.ok(!inspector.includes('demand-tip'), 'tip is not nested in the scrolling panel');
 assert.doesNotMatch(css, /\.inspector\{position:relative/);
 assert.match(css, /\.demand-tip\{position:fixed/);
 assert.match(main, /if\(e\.ctrlKey\|\|e\.metaKey\|\|e\.altKey\)return;/);
 const hud = main.slice(main.indexOf('function updateHud'), main.indexOf('\nfunction', main.indexOf('function updateHud')+10));
 assert.doesNotMatch(hud, /updateAlerts|refreshDemandTips/);
 assert.match(main, /function simChanged\(\)\{updateAlerts\(\);refreshDemandTips\(\);minimapDirty=true;paintMinimap\(\);\}/);
});
