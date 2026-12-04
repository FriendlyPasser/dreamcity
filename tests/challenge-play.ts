import assert from 'node:assert/strict';
import { City } from '../src/core';
import { step } from '../src/sim';
import { applyEdit } from '../src/edits';
import type { Challenge, ChallengeId } from '../src/challenges';
import { playChallenge, PLAYS } from '../scripts/challengeplay';

// The balance run (scripts/challengeplay.ts, `npm run balance:challenges`): a scripted player builds each map from its start
// under its rules, through applyEdit, and each one stamps. The months are the reference in docs/challenges.md; a sim change
// that moves them has to update that table too.
// #109 garbage: the scripted player now pays for collection and landfill capacity as the town grows.
// Re-pinned after residential floor upgrades keep headcount: island was 37, coast was 13; nosmoke, shoestring and buses stay.
const REFERENCE: Record<ChallengeId, number> = { island: 48, nosmoke: 22, shoestring: 8, coast: 13, buses: 17 };

export function assertPlaysThrough(ch: Challenge) {
 const log: string[] = [], r = playChallenge(ch.id, PLAYS[ch.id], REFERENCE[ch.id]+2, log);
 assert.equal(r.stamped, REFERENCE[ch.id], `${ch.id}: stamped in month ${r.stamped}`);
 assert.equal(r.sim.chDone, 1); assert.ok(ch.ready(r.city, r.sim), ch.id);
 // Nothing the plan tried was refused by a rule (the rules' messages all name the map).
 assert.deepEqual(log.filter(l => l.includes(`「${ch.name}」`)), [], ch.id);
 if (ch.id === 'island' || ch.id === 'coast') assert.ok(r.rows.at(-1)!.bridges > 0, ch.id);
 if (ch.id === 'buses') {
  for (const riding of [0, 1, 2]) {
   const city = City.from(r.city.serialize()), s = structuredClone(r.sim), original = structuredClone(s.lines);
   s.chDone = 0;
   const emptyStops = [82, 85, 88].map(x => city.place('stop', x, 126)!.id);
   const editLine = (k: number, stops: number[]) => assert.ok(applyEdit(city, s, { t: 'line', line: { ...original[k], stops } }).ok);
   editLine(0, emptyStops); editLine(1, emptyStops);
   if (riding >= 1) editLine(1, original[1].stops);
   if (riding === 2) editLine(0, original[0].stops);
   for (let d = 0; d < 29; d++) step(city, s);
   assert.equal(s.chDone, 0, 'adjusted stops never stamp mid-month');
   const result = step(city, s);
   assert.equal(result.monthEnd, true);
   assert.equal(s.chDone, riding === 2 ? 1 : 0, `${riding} ridden lines at the next month end`);
   if (!riding) assert.equal(s.riders, 0);
   else assert.ok(s.riders > 0);
  }
 }
}
