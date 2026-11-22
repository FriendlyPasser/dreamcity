import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Growth, advanceRise, settle, swayAt, flashAt, LAND_AT, SETTLE_END, SWAY_S, FLASH_S, OVERSHOOT, MAX_PUFFS, MAX_FLASHES, MAX_SWAYS, PUFFS_PER_LANDING } from '../src/growth';
import { drawBuilding } from '../src/art';

// #83 part 5: small growth touches. Presentation only, capped, off with reduced motion.

const g = (): any => new Proxy({}, { get: () => function (this: any) { return this; } });
const base = [{ x: 0, y: 0 }, { x: 32, y: 16 }, { x: 64, y: 0 }];

test('a rise lands exactly once before removal, even when a frame skips past settling', () => {
 for (const ages of [[0, LAND_AT, LAND_AT+.1, SETTLE_END, 5], [0, SETTLE_END+1, 5]]) {
  const born = new Map([[7, 0]]), landed = new Set<number>(); let landings = 0;
  for (const u of ages) {
   const scale = advanceRise(7, u, born, landed, () => {
    assert.ok(born.has(7), 'landing happens before removal');
    landings++;
   });
   assert.equal(scale, settle(u));
  }
  assert.equal(landings, 1);
  assert.equal(born.size, 0); assert.equal(landed.size, 0);
 }
 const born = new Map<number, number>(), landed = new Set<number>();
 assert.equal(advanceRise(7, 0, born, landed, () => assert.fail('no rise to land')), 1);
});

test('a rising building overshoots a little at the landing, dips, and settles at exactly full height', () => {
 assert.equal(settle(0), 0);
 assert.ok(Math.abs(settle(LAND_AT)-(1+OVERSHOOT)) < 1e-9, 'peak at the landing');
 let prev = 0;
 for (let u = .01; u < LAND_AT; u += .01) { const v = settle(u); assert.ok(v >= prev, `rises steadily at ${u}`); prev = v; }
 const after = Array.from({ length: 50 }, (_, i) => settle(LAND_AT+(SETTLE_END-LAND_AT)*i/50));
 assert.ok(Math.min(...after) < 1 && Math.min(...after) > .96, 'a small dip under full height');
 assert.ok(Math.max(...after) <= 1+OVERSHOOT+1e-9);
 assert.equal(settle(SETTLE_END), 1); assert.equal(settle(5), 1);
 // No jumps: neighbouring samples stay close.
 for (let u = 0; u < SETTLE_END+.1; u += .005) assert.ok(Math.abs(settle(u+.005)-settle(u)) < .05, `smooth at ${u}`);
});

test('a planted tree sways a few times and comes to rest; a sign flashes and goes dark', () => {
 assert.equal(swayAt(0), 0); assert.equal(swayAt(SWAY_S), 0); assert.equal(swayAt(SWAY_S+1), 0);
 const lean = Array.from({ length: 140 }, (_, i) => swayAt(i/100));
 assert.ok(Math.max(...lean.map(Math.abs)) < .14, 'a small lean');
 let flips = 0; for (let i = 1; i < lean.length; i++) if (Math.sign(lean[i]) !== Math.sign(lean[i-1]) && lean[i] !== 0) flips++;
 assert.ok(flips >= 3, 'swings back and forth');
 assert.equal(flashAt(0), 0); assert.equal(flashAt(FLASH_S), 0);
 assert.ok(Math.max(...Array.from({ length: 120 }, (_, i) => flashAt(i/100))) > .8);
});

test('dust, flashes and sways stay under their caps however much grows at once, and all clear away', () => {
 const gr = new Growth(g());
 for (let i = 0; i < 200; i++) gr.land(base, [{ x: i, y: 0 }, { x: i, y: 5 }]);
 assert.ok(gr.puffCount <= MAX_PUFFS && gr.puffCount >= MAX_PUFFS-PUFFS_PER_LANDING);
 assert.equal(gr.flashCount, MAX_FLASHES);
 assert.ok(gr.skipped > 0);
 for (let i = 0; i < 100; i++) gr.plant(i, 0);
 assert.equal(gr.swayCount, MAX_SWAYS);
 for (let k = 0; k < 120; k++) gr.frame(1/60);
 assert.equal(gr.puffCount, 0, 'dust settles within two seconds'); assert.equal(gr.flashCount, 0);
 assert.equal(gr.lean(3, SWAY_S*1000+1), 0); assert.equal(gr.swayCount, MAX_SWAYS-1, 'a finished sway is dropped');
 gr.plant(500, 0); gr.land(base, []); gr.clear();
 assert.equal(gr.busy, false);
});

test('shops record where their signs are; homes and trees have none', () => {
 const shop = drawBuilding({ kind: 'shop', w: 1, d: 1, floors: 2, color: 0, variant: 0, id: 7 });
 assert.ok(shop.signs.length >= 1, 'a shop has at least one sign');
 const bb = shop.g.getLocalBounds();
 for (const p of shop.signs) assert.ok(p.x >= bb.x && p.x <= bb.x+bb.width && p.y >= bb.y && p.y <= bb.y+bb.height, `sign ${p.x},${p.y} inside the picture`);
 for (let id = 0; id < 30; id++) assert.ok(drawBuilding({ kind: 'shop', w: 1, d: 1, floors: 1, color: 0, variant: 0, id }).signs.length >= 1, `every shop kind (id ${id})`);
 assert.equal(drawBuilding({ kind: 'home', w: 1, d: 1, floors: 1, color: 0, variant: 0 }).signs.length, 0);
 assert.equal(drawBuilding({ kind: 'tree', w: 1, d: 1, floors: 0, color: 3, variant: 0 }).signs.length, 0);
});

test('growth touches never reach the simulation, and reduced motion turns them off', () => {
 const src = readFileSync('src/growth.ts', 'utf8');
 assert.doesNotMatch(src, /from '\.\/(sim|edits|core|worker|simhost|savefile)'/);
 const main = readFileSync('src/main.ts', 'utf8');
 const scene = readFileSync('src/scene.ts', 'utf8'), tools = readFileSync('src/toolsui.ts', 'utf8');
 assert.match(main, /if\(!reducedMotion\.matches\)for\(const b of list\)if\(!city\.buildings\.has\(b\.id\)\)born\.set/, 'no rise with reduced motion');
 assert.match(scene, /function landing\(bd:Building\)\{\s+if\(view\.camera\.zoom<\.45\|\|view\.reducedMotion\.matches\)return;/, 'no dust, flash or sway with reduced motion or zoomed out');
 assert.match(main, /reducedMotion\.addEventListener\('change',\(\)=>\{if\(reducedMotion\.matches\)\{growth\.clear\(\);born\.clear\(\);/);
 assert.match(tools, /e\.t==='tree'&&e\.decor===undefined&&!view\.reducedMotion\.matches/);
});
