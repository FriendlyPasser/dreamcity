import test from 'node:test';
import assert from 'node:assert/strict';
import { City } from '../src/core';
import { newState, serviceCoverage, roadDistance, SERVICES } from '../src/sim';
import { serviceCostTag, safetyLabel, servicePreview } from '../src/inspect';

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

test('preview of one planned facility (no overload) equals coverage with it built and lists only the cells it adds', () => {
 const c = new City(40);
 for (let x = 0; x < 40; x++) c.roads[20*40+x] = 1;
 c.place('police', 2, 18);
 const s = newState(1), r = Math.round(SERVICES.police.radius*Math.sqrt(s.budget)), base = serviceCoverage(c, 'police', r);
 const { cov, gain, changed } = servicePreview(c, 'police', s.budget, roadDistance(c), { x: 30, y: 18 }, base);
 const all = serviceCoverage(c, 'police', r, [{ x: 30, y: 18, w: 2, d: 2 }]);
 for (let i = 0; i < cov.length; i++) assert.ok(Math.abs(cov[i]-all[i]) < 1e-6, `cell ${i}`);
 assert.ok(gain.length > 0);
 for (const i of [...gain, ...changed]) assert.ok(Math.abs(i % 40 - 30) <= r+2, 'with nobody overloading, only cells around the planned site move');
});

test('demand tooltip reads the same constants as computeDemand and points the same way', async () => {
 const { computeDemand, DEMAND } = await import('../src/sim');
 const { explainDemand } = await import('../src/inspect');
 const tax = { r: 9, c: 9, i: 9 };
 const short = { pop: 1000, cJobs: 100, iJobs: 100 }, rich = { pop: 200, cJobs: 300, iJobs: 300 };
 const dShort = computeDemand(short, tax, .5), dRich = computeDemand(rich, tax, .5);
 assert.ok(dRich.r > dShort.r);
 const tShort = explainDemand(1, short, tax, .5, dShort).lines.join('|'), tRich = explainDemand(1, rich, tax, .5, dRich).lines.join('|');
 assert.match(tShort, new RegExp(`缺岗位：劳动力约 ${Math.round(1000*DEMAND.workers)} 人`));
 assert.match(tRich, /岗位充裕/);
 const high = { r: 15, c: 9, i: 9 };
 assert.ok(computeDemand(short, high, .5).r < dShort.r);
 assert.match(explainDemand(1, short, high, .5, computeDemand(short, high, .5)).lines.join('|'), new RegExp(`约降 ${DEMAND.tax}`));
});

// "Modified keys do not pan" is now checked with real key events in e2e/input.spec.ts (#11).
test('demand tip lives outside the dock panels and alerts run per snapshot', async () => {
 const { readFileSync } = await import('node:fs');
 const main = readFileSync(new URL('../src/main.ts', import.meta.url), 'utf8'), css = readFileSync(new URL('../src/style.css', import.meta.url), 'utf8');
 const shell = readFileSync(new URL('../src/shell.ts', import.meta.url), 'utf8'); // the markup moved to shell.ts (#30)
 const dock = shell.slice(shell.indexOf('<div class="dock">'), shell.indexOf('<div id="cost-tag"'));
 assert.ok(!dock.includes('demand-tip'), 'tip is not nested in the blurred dock panels');
 assert.match(css, /\.demand-tip\{position:fixed/);
 const hudSrc = readFileSync(new URL('../src/hud.ts', import.meta.url), 'utf8');
 const hud = hudSrc.slice(hudSrc.indexOf('function updateHud')).split(/\n function /)[0];
 assert.match(hud, /function updateHud/);
 assert.doesNotMatch(hud, /updateAlerts|refreshDemandTips|refreshTrends/);
 assert.match(hudSrc, /function update\(\)\{updateAlerts\(\);refreshDemandTips\(\);refreshTrends\(\);\}/);
 assert.match(main, /hud\.update\(\);toolsUI\.refreshExpand\(\);/); // #28 trends, #58 the expansion bar refresh per snapshot too
});
