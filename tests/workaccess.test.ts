import { test } from 'node:test';
import assert from 'node:assert/strict';
import { City } from '../src/core';
import type { HomeJobs } from '../src/traffic';
import { LONG_COMMUTE, workAccessHomes } from '../src/workaccess';

test('current job access groups homes by the actual gap and commutes, not citywide vacancies', () => {
 const c = new City(32);
 const a = c.place('cottage', 2, 2)!, b = c.place('cottage', 4, 2)!;
 const both = c.place('cottage', 6, 2)!, fine = c.place('cottage', 8, 2)!;
 const emptied = c.place('cottage', 10, 2)!;
 const home = (gap: HomeJobs['gap'], jobless: number, minutes: number): HomeJobs =>
  ({ gap, jobless, minutes, workers: 4, internal: 0, commuting: 4-jobless, bus: 0, by: [] });
 const employment = { jobs: 100, homes: new Map([
  [a.id, home('noRoad', 4, Infinity)],
  [b.id, home('noRoute', 4, Infinity)],
  [both.id, home('noJob', 2, LONG_COMMUTE + 1)],
  [fine.id, home(null, 0, LONG_COMMUTE)],
  [emptied.id, home(null, 4, Infinity)],
  [99, home('noRoad', 4, Infinity)],
 ]) };
 assert.deepEqual(workAccessHomes(c, employment), { unreachable: [a, b], long: [both], noVacancy: [both] });
 assert.deepEqual(workAccessHomes(c, { homes: new Map() }), { unreachable: [], long: [], noVacancy: [] });
});
