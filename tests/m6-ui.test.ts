import test from 'node:test';
import assert from 'node:assert/strict';
import { dateLabel, monthOf } from '../src/seasons';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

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
 assert.match(css, /\.inspector\{[^}]*width:260px/);
 assert.match(css, /\.tool-context\{/);
 assert.match(css, /#debug-panel/);
});

test('main UI shell has overview-only inspector, drawers, tool context and debug gate', () => {
 const src = readFileSync(resolve('src/main.ts'), 'utf8');
 assert.match(src, /panel-title">城市手记</);
 assert.equal(/城市手记 <span>M5<\/span>/.test(src), false);
 assert.match(src, /id="drawer-finance"/);
 assert.match(src, /id="drawer-layer"/);
 assert.match(src, /id="drawer-settings"/);
 assert.match(src, /class="tool-context"/);
 assert.match(src, /id="debug-panel"/);
 assert.match(src, /has\('debug'\)/);
 assert.match(src, /e\.key==='F3'/);
 // Services live in the tool context, not the right panel.
 const inspector = src.slice(src.indexOf('class="inspector"'), src.indexOf('id="drawer-finance"'));
 assert.equal(/data-service/.test(inspector), false);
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

test('successful map edits are undoable by restoring a prior snapshot', () => {
 const c = createEmpty(64), s = newState(3); s.money = 5000;
 for (let i = 0; i < c.size*c.size; i++) c.roads[i] = 0;
 const snap = { roads: c.roads.slice(), money: s.money };
 const r = applyEdit(c, s, { t: 'road', a: { x: 1, y: 1 }, b: { x: 6, y: 1 } });
 assert.equal(r.ok, true); assert.ok(c.road(3, 1));
 c.roads.set(snap.roads); s.money = snap.money;
 assert.equal(c.road(3, 1), false); assert.equal(s.money, 5000);
});

test('main UI wires cost tag, building card, layer buttons, confirm and undo', () => {
 const src = readFileSync(resolve('src/main.ts'), 'utf8');
 assert.match(src, /id="cost-tag"/);
 assert.match(src, /id="building-card"/);
 assert.match(src, /data-layer=/);
 assert.match(src, /id="confirm-dialog"/);
 assert.match(src, /ctrlKey\|\|e\.metaKey/);
 assert.match(src, /undoLast/);
 assert.match(src, /coveragePreview/);
 assert.match(src, /safety/);
});

test('toast, tool context and toolbar stack in one bottom dock instead of fixed offsets', () => {
 const css = readFileSync(resolve('src/style.css'), 'utf8');
 const src = readFileSync(resolve('src/main.ts'), 'utf8');
 const dock = src.slice(src.indexOf('<div class="dock">'), src.indexOf('<footer>'));
 for (const id of ['id="toast"', 'class="tool-context"', 'class="toolbar"']) assert.ok(dock.includes(id), `${id} sits in .dock`);
 for (const sel of ['.tool-context', '.toolbar', '#toast']) {
  const rule = css.match(new RegExp(`(^|\\n)\\s*${sel.replace('.', '\\.')}\\{([^}]*)\\}`))?.[2] ?? '';
  assert.equal(/position:fixed|bottom:/.test(rule), false, `${sel} has no own fixed offset`);
 }
 assert.match(css, /\.inspector\{[^}]*overflow-y:auto/);
 assert.equal(/innerHTML=`[\s\S]*?style="/.test(src.slice(0, src.indexOf('`;', src.indexOf('innerHTML=`')))), false);
});
