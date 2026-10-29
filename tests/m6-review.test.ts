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
