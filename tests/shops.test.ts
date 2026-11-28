// #81 scope 1: shop kinds. Each shop (and each mixed-use ground floor) is one kind, fixed by its building id; presentation only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { City, createDemo } from '../src/core';
import { analyze, newState, openDemo } from '../src/sim';
import { artKey } from '../src/art';
import { measureTextureKeys } from '../src/perf';
import { inspectBuilding, formatBuildingCard } from '../src/inspect';
import { voiceLine, DOWNSTAIRS } from '../src/voice';
import { SHOPS, shopIndex, shopOf } from '../src/shops';
import { SAVE_VERSION } from '../src/savefile';

test('eight to twelve kinds, each with its own name, sign picture and doorstep props', () => {
 assert.ok(SHOPS.length >= 8 && SHOPS.length <= 12, `${SHOPS.length} kinds`);
 assert.equal(new Set(SHOPS.map(s => s.name)).size, SHOPS.length);
 assert.equal(new Set(SHOPS.map(s => s.icon)).size, SHOPS.length, 'one sign picture per kind');
 assert.ok(new Set(SHOPS.map(s => s.sign)).size >= 4, 'several sign shapes');
 for (const s of SHOPS) assert.ok(s.props.length, s.name);
 assert.ok(new Set(SHOPS.map(s => s.props.join('+'))).size >= SHOPS.length-1, 'doorsteps differ');
});

test('the kind is fixed by the building id, and only shops and mixed-use buildings have one', () => {
 const c = openDemo(), again = openDemo();
 for (const b of c.buildings.values()) {
  assert.equal(shopIndex(b), shopIndex(again.buildings.get(b.id)!), `#${b.id}`);
  assert.equal(shopIndex(b) >= 0, b.kind === 'shop' || b.kind === 'mixed', b.kind);
 }
 assert.equal(shopOf({ kind: 'mixed', id: 7 }), shopOf({ kind: 'shop', id: 7 }));
 assert.equal(shopOf({ kind: 'shop' }), null, 'no id, no kind');
 // Nothing new is saved: the kind is recomputed from the id the save already keeps.
 assert.ok(SAVE_VERSION >= 10);
});

test('kinds spread evenly over a big city, and neighbours are not handed out in order', () => {
 const c = createDemo(true), count = new Array(SHOPS.length).fill(0);
 let n = 0, same = 0, prev = -1;
 for (const b of c.buildings.values()) { const k = shopIndex(b); if (k < 0) continue; count[k]++; n++; if (k === prev) same++; prev = k; }
 assert.ok(n > 1000, `${n} shops`);
 for (const [k, m] of count.entries()) assert.ok(m > n/SHOPS.length*.7 && m < n/SHOPS.length*1.3, `${SHOPS[k].name}: ${m} of ${n}`);
 assert.ok(same < n/SHOPS.length*1.5, `${same} shops repeat the previous one`);
 // The demo street shows most of the kinds.
 assert.ok(new Set([...openDemo().buildings.values()].map(shopIndex).filter(k => k >= 0)).size >= 7);
});

test('texture budget: a kind replaces the colour in the key, so the dense city gains at most one key per kind and variant', () => {
 const t = measureTextureKeys('stress');
 // 66 per season before #81 (docs/perf-baseline.md); its shops are one 2×1 size in 3 variants.
 assert.ok(t.keysPerSeason.every(k => k <= 66+SHOPS.length*3-15), `keys per season ${t.keysPerSeason}`);
 const c = createDemo(true), shops = new Set<string>();
 for (const b of c.buildings.values()) if (b.kind === 'shop') shops.add(artKey(b, 'autumn'));
 assert.ok(shops.size <= SHOPS.length*3, `${shops.size} shop keys`);
 const shop = [...c.buildings.values()].find(b => b.kind === 'shop')!;
 assert.equal(artKey(shop, 'autumn'), artKey({ ...shop, color: (shop.color+1)%5 }, 'autumn'), 'the colour no longer splits shop keys');
 assert.equal(artKey(shop, 'spring'), artKey(shop, 'autumn'));
 assert.notEqual(artKey(shop, 'spring'), artKey(shop, 'winter'), 'winter roofs carry snow (#276)');
});

test('the card names the kind under the title; a mixed-use home on a good day talks about the shop downstairs', () => {
 const c = openDemo(), s = newState(7), a = analyze(c, s);
 const shop = [...c.buildings.values()].find(b => b.kind === 'shop')!, r = inspectBuilding(c, s, a, shop);
 assert.equal(r.shop, shopOf(shop)!.name);
 assert.match(formatBuildingCard(r), new RegExp(`<small>${shop.floors} 层 · ${r.shop}</small>`));
 const home = [...c.buildings.values()].find(b => b.kind === 'home')!;
 assert.equal(inspectBuilding(c, s, a, home).shop, null);
 for (const k of SHOPS) assert.ok(DOWNSTAIRS[k.name]?.startsWith(`楼下是${k.name}。`), k.name);
 const m = new City(64); for (let x = 0; x < 64; x++) m.roads[20*64+x] = 1;
 const mixed = m.place('mixed', 10, 18, 0, 0, { w: 2, d: 2, floors: 3 })!;
 const mr = inspectBuilding(m, s, analyze(m, s), mixed);
 assert.match(formatBuildingCard(mr), new RegExp(`3 层 · 底层${mr.shop}`));
 assert.equal(voiceLine({ ...mr, why: [] }), DOWNSTAIRS[mr.shop!].replace(`楼下是${mr.shop}`, `楼下是${mr.shopName}`));
});
