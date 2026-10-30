import test from 'node:test';
import assert from 'node:assert/strict';
import { createEmpty, createDemo } from '../src/core';
import { newState } from '../src/sim';
import { SimHost, type Snapshot, type FromHost } from '../src/simhost';
import { GOALS } from '../src/goals';

// The worker hands every message to postMessage, which structured-clones it: a function anywhere (e.g. GoalDef.ready) throws
// DataCloneError and the snapshot never arrives (#43 review). Clone every shape the host posts, with a goal completing.
function host() {
 const posted: FromHost[] = [];
 let t = 0;
 const h = new SimHost((s: Snapshot) => posted.push(s), () => t += 5, m => posted.push(m));
 return { h, posted };
}
const cloneAll = (posted: FromHost[]) => { for (const m of posted) assert.doesNotThrow(() => structuredClone(m), `${m.type} must be clonable`); };

test('snapshots with a completed goal, acks and dumps all survive structuredClone', () => {
 const { h, posted } = host();
 const c = createEmpty(64);
 for (let i = 0; i < 3; i++) c.place('park', 4+i*3, 4);
 for (let i = 0; i < 40; i++) c.place('tree', 10+(i%10), 10+((i/10)|0));
 const s = newState(5); s.milestone = 3; s.pop = 0; s.pendingEvent = 'neighbor';
 h.handle({ type: 'load', seq: 1, city: c.serialize(), sim: s });
 h.advance();
 const snap = posted.find((m): m is Snapshot => m.type==='state' && m.events.goals.length > 0);
 assert.ok(snap, 'a goal completed this day');
 const g = snap!.events.goals.find(x => x.id==='green')!;
 assert.deepEqual(g, { id: 'green', name: GOALS[2].name, line: GOALS[2].line, reward: GOALS[2].reward, facade: true });
 assert.deepEqual(structuredClone(snap!.events), snap!.events);

 h.handle({ type: 'edit', seq: 2, edit: { t: 'rename', name: '银杏' } });
 h.handle({ type: 'edit', seq: 3, edit: { t: 'road', a: { x: 1, y: 1 }, b: { x: 5, y: 1 } } });
 h.handle({ type: 'edit', seq: 4, edit: { t: 'event', choice: 'help' } });
 h.handle({ type: 'dump', id: 7 });
 h.tick(1e6);
 assert.ok(posted.filter(m => m.type==='ack').length === 3 && posted.some(m => m.type==='dump'));
 assert.equal(h.sim.pendingEvent, null);
 cloneAll(posted);
});

test('a busy demo city: a month of snapshots, analysis included, clones cleanly', () => {
 const { h, posted } = host();
 const c = createDemo(), s = newState(3);
 h.handle({ type: 'load', seq: 1, city: c.serialize(), sim: s });
 h.tick(0);
 for (let d = 0; d < 31; d++) h.advance();
 assert.ok(posted.filter(m => m.type==='state').length >= 31);
 cloneAll(posted);
});
