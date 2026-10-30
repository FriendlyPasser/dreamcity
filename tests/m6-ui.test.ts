import test from 'node:test';
import assert from 'node:assert/strict';
import { dateLabel, monthOf } from '../src/seasons';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
// The UI lives in main.ts (behaviour), shell.ts (markup) and tools.ts (catalogs) since #30; source checks read all three.
const uiSrc = () => ['src/main.ts', 'src/shell.ts', 'src/tools.ts'].map(p => readFileSync(resolve(p), 'utf8')).join('\n');

test('date label reads as founding-year wording without changing the calendar', () => {
 assert.equal(dateLabel(0), '建城第 1 年 · 9 月 1 日');
 assert.equal(dateLabel(30), '建城第 1 年 · 10 月 1 日');
 assert.equal(dateLabel(120), '建城第 1 年 · 1 月 1 日'); // still September-based year; wording only
 assert.equal(monthOf(120), 0);
 assert.equal(dateLabel(359), '建城第 1 年 · 8 月 30 日');
 assert.equal(dateLabel(360), '建城第 2 年 · 9 月 1 日');
});

test('player CSS drops Google Fonts and keeps a ≥11px floor for HUD text', () => {
 const css = readFileSync(resolve('src/style.css'), 'utf8');
 assert.equal(/fonts\.googleapis\.com/.test(css), false);
 assert.equal(/@import\s+url/.test(css), false);
 assert.match(css, /Songti SC|STSong|SimSun/);
 // Absolute px sizes used for player-facing chrome should be ≥ 11.
 const sizes = [...css.matchAll(/font-size:\s*(\d+)px/g)].map(m => Number(m[1]));
 assert.ok(sizes.length > 0);
 for (const n of sizes) assert.ok(n >= 11, `font-size ${n}px is below 11px`);
 assert.match(css, /\.info-rail\{[^}]*position:fixed/);
 assert.match(css, /\.tool-context\{/);
 assert.match(css, /#debug-panel/);
});

test('main UI shell has info rail, drawers, tool context and debug gate', () => {
 const src = uiSrc();
 assert.match(src, /class="info-rail"/);
 assert.equal(/城市手记/.test(src), false);
 assert.match(src, /id="drawer-finance"/);
 assert.equal(/id="drawer-layer"/.test(src), false);
 assert.match(src, /class="info-btn layer-btn"/);
 assert.match(src, /id="drawer-settings"/);
 assert.match(src, /class="tool-context"/);
 assert.match(src, /id="debug-panel"/);
 assert.match(src, /has\('debug'\)/);
 assert.match(src, /e\.key==='F3'/);
 // Services live in the tool context, not the info rail.
 const rail = src.slice(src.indexOf('class="info-rail"'), src.indexOf('id="drawer-finance"'));
 assert.equal(/data-service/.test(rail), false);
 // Population and milestone progress sit in the dock, left of city demand.
 const dock = src.slice(src.indexOf('class="dock-left"'), src.indexOf('class="toolbar"'));
 assert.ok(dock.indexOf('id="pop"') >= 0 && dock.indexOf('id="ms-fill"') < dock.indexOf('class="demand-box"'));
 assert.match(src, /id="services"/);
});

import { createEmpty, createDemo } from '../src/core';
import { newState, analyze, serviceCoverage, SERVICES } from '../src/sim';
import { applyEdit } from '../src/edits';
import { roadCostTag, zoneCostTag, eraseCostTag, clearPlan, inspectBuilding } from '../src/inspect';

test('cost tags report road length, money shortfall and blocked paths', () => {
 const c = createEmpty(64), s = newState(1); s.money = 100;
 // Clear the default avenue so a short east-west road on empty dirt is fresh.
 for (let i = 0; i < c.size*c.size; i++) c.roads[i] = 0;
 const ok = roadCostTag(c, s.money, { x: 10, y: 10 }, { x: 14, y: 10 });
 assert.equal(ok.bad, false); assert.match(ok.text, /5 格/); assert.match(ok.text, /¥100/);
 s.money = 40;
 const poor = roadCostTag(c, s.money, { x: 10, y: 10 }, { x: 14, y: 10 });
 assert.equal(poor.bad, true); assert.match(poor.text, /资金不够/);
 c.place('home', 12, 10);
 const blocked = roadCostTag(c, 9999, { x: 10, y: 10 }, { x: 14, y: 10 });
 assert.equal(blocked.bad, true); assert.match(blocked.text, /挡住/);
});

test('zone and erase tags count cells and buildings', () => {
 const c = createEmpty(64);
 for (let i = 0; i < c.size*c.size; i++) c.roads[i] = 0;
 const z = zoneCostTag(c, { x: 2, y: 2 }, { x: 5, y: 4 }, 1);
 assert.equal(z.bad, false); assert.match(z.text, /12 格/);
 c.place('home', 3, 3); c.roads[4*64+4] = 1;
 const plan = clearPlan(c, { x: 3, y: 3 }, { x: 4, y: 4 });
 assert.ok(plan.buildings >= 1 && plan.roads >= 1);
 const tag = eraseCostTag(c, { x: 3, y: 3 }, { x: 4, y: 4 });
 assert.match(tag.text, /栋/); assert.match(tag.text, /格路/);
});

test('building inspect explains missing utilities', () => {
 const c = createEmpty(64), s = newState(2);
 for (let i = 0; i < c.size*c.size; i++) c.roads[i] = 0;
 for (let x = 8; x < 20; x++) c.roads[12*64+x] = 1;
 const b = c.place('home', 10, 10)!; b.occ = .2;
 const a = analyze(c, s);
 const r = inspectBuilding(c, s, a, b);
 assert.ok(r.coverage.utility <= 0);
 assert.ok(r.reasons.some(x => /水电/.test(x)));
});

test('service coverage preview grows when an extra station is seeded', () => {
 const c = createEmpty(64);
 for (let i = 0; i < c.size*c.size; i++) c.roads[i] = 0;
 for (let x = 5; x < 40; x++) c.roads[20*64+x] = 1;
 const before = serviceCoverage(c, 'utility', 30);
 const after = serviceCoverage(c, 'utility', 30, [{ x: 10, y: 19, w: 2, d: 2 }]);
 let gained = 0;
 for (let i = 0; i < before.length; i++) if (after[i] > before[i] + .05) gained++;
 assert.ok(gained > 10, `gained ${gained}`);
 assert.ok(SERVICES.utility.cost > 0);
});

// Cost tag, building card, layer buttons, confirm dialog and Ctrl+Z are exercised in a real browser by e2e/flow.spec.ts
// and e2e/layout.spec.ts (#11); only the wiring the browser suite does not reach yet stays as a source check.
test('main UI wires the coverage preview and saves the city before switching', () => {
 const src = uiSrc();
 assert.match(src, /coveragePreview/);
 assert.match(src, /saveBeforeSwitch/);
});

import { collectProblems, summarizeProblems, explainDemand } from '../src/inspect';
import { census, BASE_TAX } from '../src/sim';

test('collectProblems flags buildings without utilities and near-empty ones', () => {
 const c = createEmpty(64), s = newState(4);
 for (let i = 0; i < c.size*c.size; i++) c.roads[i] = 0;
 for (let x = 5; x < 40; x++) c.roads[16*64+x] = 1;
 // House north of the road, no utility nearby →「没有水电」.
 const dark = c.place('home', 8, 14)!; dark.occ = .8;
 assert.ok(dark);
 const a = analyze(c, s);
 const problems = collectProblems(c, a);
 assert.ok(problems.some(p => p.id === dark.id && p.kind === 'noUtility'));
 // Add a station on the road so the nearby house gets coverage; low occ →「已废弃」.
 const util = c.place('utility', 12, 14)!;
 const empty = c.place('home', 20, 14)!; empty.occ = .1;
 assert.ok(util && empty);
 const a2 = analyze(c, s);
 const p2 = collectProblems(c, a2);
 // dark may still lack coverage if far; empty should be abandoned (has utility).
 const hit = p2.find(p => p.id === empty.id);
 assert.ok(a2.coverage.utility[empty.y*64+empty.x] > 0, 'empty house should have utility');
 assert.ok(hit && hit.kind === 'abandoned', `expected abandoned, got ${hit?.kind}`);
 assert.ok(!p2.some(p => p.id === util.id));
 const sum = summarizeProblems(p2);
 assert.ok(sum.abandoned >= 1);
});

test('explainDemand mentions jobs, tax and happiness drivers', () => {
 const c = { pop: 200, cJobs: 10, iJobs: 5 };
 const taxes = { r: BASE_TAX + 5, c: BASE_TAX, i: BASE_TAX };
 const d = { r: -0.1, c: 0.4, i: 0.3 };
 const r = explainDemand(1, c, taxes, 0.3, d);
 assert.match(r.title, /住宅/);
 assert.ok(r.lines.some(l => /岗位|就业/.test(l)));
 assert.ok(r.lines.some(l => /税率/.test(l)));
 assert.ok(r.lines.some(l => /满意度/.test(l)));
 const com = explainDemand(2, c, taxes, 0.5, d);
 assert.ok(com.lines.some(l => /客流|商业/.test(l)));
});

// WASD pan and the demand tip are covered in a real browser by e2e/input.spec.ts and e2e/layout.spec.ts (#11).
test('main UI wires alerts, without a minimap', () => {
 const src = uiSrc();
 assert.match(src, /id="alerts"/);
 assert.doesNotMatch(src, /minimap/i);
 assert.match(src, /explainDemand/);
 assert.match(src, /collectProblems/);
});

test('tool context and toolbar stack in one bottom dock; the toast sits under the top-right buttons and fades', () => {
 const css = readFileSync(resolve('src/style.css'), 'utf8');
 const src = uiSrc();
 const dock = src.slice(src.indexOf('<div class="dock">'), src.indexOf('<div id="cost-tag"'));
 for (const id of ['class="tool-context"', 'class="toolbar"']) assert.ok(dock.includes(id), `${id} sits in .dock`);
 assert.equal(dock.includes('id="toast"'), false);
 assert.match(css, /\.notices\{position:fixed;right:/);
 assert.match(src, /<div class="notices"><div id="toast"/);
 assert.match(src, /setTimeout\(\(\)=>hideToast\(t\),5000\)/);
 for (const sel of ['.tool-context', '.toolbar']) {
  const rule = css.match(new RegExp(`(^|\\n)\\s*${sel.replace('.', '\\.')}\\{([^}]*)\\}`))?.[2] ?? '';
  assert.equal(/position:fixed|bottom:/.test(rule), false, `${sel} has no own fixed offset`);
 }
 assert.match(css, /\.dock-row\{display:flex/);
 assert.equal(/innerHTML=`[\s\S]*?style="/.test(src.slice(0, src.indexOf('`;', src.indexOf('innerHTML=`')))), false);
});
