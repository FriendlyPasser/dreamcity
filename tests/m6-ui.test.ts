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
