// #81 scope 2: shop, street and house names. Auto names come from the seed and the layout and are not saved;
// only a street name the player has changed is stored.
import test from 'node:test';
import assert from 'node:assert/strict';
import { City } from '../src/core';
import { newState, openDemo } from '../src/sim';
import { applyEdit as edit } from '../src/edits';
import { inspectBuilding, formatBuildingCard } from '../src/inspect';
import { toStored, readSave, SAVE_VERSION, SAVE_FORMAT } from '../src/savefile';
import { shopOf } from '../src/shops';
import {
 SHOP_NAMES, STREET_STEMS, shopNames, streetsOf, addresses, applyStreetName, cn,
} from '../src/names';

const N = 32;
const road = (c: City, x0: number, y0: number, x1: number, y1: number, level = 1) => {
 for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) c.roads[y*c.size+x] = level;
};
const put = (c: City, kind: Parameters<City['place']>[0], x: number, y: number) => {
 const b = c.place(kind, x, y); assert.ok(b, `${kind} at ${x},${y}`); return b!;
};

test('word lists: five or more names per shop kind, thirty or more street stems, in the #81 tone', () => {
 assert.ok(STREET_STEMS.length >= 30, `${STREET_STEMS.length} stems`);
 assert.equal(new Set(STREET_STEMS).size, STREET_STEMS.length);
 for (const [k, list] of Object.entries(SHOP_NAMES)) {
  assert.ok(list.length >= 5, k);
  assert.ok(list.every(n => n.includes(k) || (k==='面包房' && /烘焙|菓子|点心/.test(n)) || (k==='拉面店' && /拉面/.test(n)) || (k==='食堂' && /荞麦/.test(n)) || (k==='书店' && /书/.test(n)) || (k==='花店' && /花/.test(n)) || (k==='喫茶店' && /喫茶|咖啡/.test(n)) || (k==='杂货铺' && /杂货/.test(n)) || (k==='青果店' && /青果|果/.test(n)) || (k==='理发店' && /理发/.test(n)) || (k==='汤屋' && /汤/.test(n))), k);
 }
 const all = [...STREET_STEMS, ...Object.values(SHOP_NAMES).flat()];
 for (const n of all) {
  assert.match(n, /^[\u4e00-\u9fff之]+$/, `"${n}": Chinese only`);
  assert.ok(!/[!！?？]/.test(n));
 }
});

test('the same seed and layout always give the same shop and street names; a different seed changes them', () => {
 const a = openDemo(), b = openDemo();
 assert.deepEqual([...shopNames(a)], [...shopNames(b)]);
 assert.deepEqual(streetsOf(a).list.map(s => s.name), streetsOf(b).list.map(s => s.name));
 const names = [...shopNames(a).values()];
 assert.ok(new Set(names).size === names.length || names.length > SHOP_NAMES[shopOf([...a.buildings.values()].find(x => x.kind==='shop')!)!.name].length, 'names prefer uniqueness');
 const c = openDemo(); c.land = { preset: 'plain', seed: 99 };
 const d = openDemo(); d.land = { preset: 'plain', seed: 99 };
 assert.deepEqual(streetsOf(c).list.map(s => s.name), streetsOf(d).list.map(s => s.name));
 assert.notDeepEqual(streetsOf(a).list.map(s => s.name), streetsOf(c).list.map(s => s.name));
 assert.notDeepEqual([...shopNames(a).values()].sort(), [...shopNames(c).values()].sort());
});

test('a two-lane road is one street; avenues, streets and alleys take different suffixes; two-wide crossings do not glue avenues together', () => {
 const c = new City(N);
 road(c, 2, 10, 24, 11, 3); // 大道, two tiles wide
 const av = streetsOf(c).list.filter(s => s.axis === 'x' && s.level === 3);
 assert.equal(av.length, 1, 'the two lanes are one avenue');
 assert.match(av[0].name, /通$/);
 // Two 街道 eight rows apart, joined by a two-tile-wide crossing of the same level: they must stay two streets.
 const d = new City(N);
 road(d, 2, 10, 24, 11); road(d, 2, 18, 24, 19); road(d, 8, 10, 9, 19);
 const horiz = streetsOf(d).list.filter(s => s.axis === 'x');
 assert.equal(horiz.length, 2, horiz.map(s => s.name+' '+s.y0+'-'+s.y1).join(','));
 const st = new City(N); road(st, 2, 10, 24, 10, 1);
 assert.match(streetsOf(st).list[0].name, /町$/);
 const alley = new City(N); road(alley, 2, 10, 12, 10, 2);
 assert.match(streetsOf(alley).list[0].name, /坂$|小路$/);
});

test('paving two streets together and cutting one: auto names follow the new layout; a player name stays with its stamp', () => {
 const c = new City(N);
 road(c, 2, 10, 8, 10); road(c, 14, 10, 20, 10);
 const two = streetsOf(c).list.filter(s => s.axis === 'x');
 assert.equal(two.length, 2);
 const [left, right] = two.sort((p, q) => p.x0-q.x0);
 const joined = new City(N); road(joined, 2, 10, 20, 10);
 assert.equal(streetsOf(joined).list.filter(s => s.axis === 'x').length, 1);
 const again = new City(N); road(again, 2, 10, 20, 10);
 assert.equal(streetsOf(joined).list[0].name, streetsOf(again).list[0].name);
 // Rename the left street, then pave the gap: the whole street keeps the player's name.
 const r = applyStreetName(c, [], left.anchor, 'x', '银杏坂');
 assert.ok(r.ok && r.stamps.length === 1);
 road(c, 9, 10, 13, 10);
 const one = streetsOf(c, r.stamps).list.filter(s => s.axis === 'x');
 assert.equal(one.length, 1);
 assert.equal(one[0].name, '银杏坂');
 assert.equal(one[0].renamed, true);
 // Cut it in the middle: the half that still has the stamp keeps the name, the other half gets an auto name.
 for (let x = 10; x <= 12; x++) c.roads[10*N+x] = 0;
 const cut = streetsOf(c, r.stamps).list.filter(s => s.axis === 'x').sort((p, q) => p.x0-q.x0);
 assert.equal(cut.length, 2);
 const kept = cut.find(s => s.renamed), other = cut.find(s => !s.renamed);
 assert.equal(kept?.name, '银杏坂');
 assert.ok(other && other.name !== '银杏坂');
});

test('house numbers are unique on a street, and the card titles follow the #81 rules', () => {
 const c = new City(N); road(c, 0, 10, 31, 10);
 const homes = [put(c, 'home', 2, 8), put(c, 'home', 6, 8), put(c, 'home', 10, 8), put(c, 'home', 2, 11)];
 const shop = put(c, 'shop', 16, 11);
 const map = streetsOf(c), addr = addresses(c, map), names = shopNames(c);
 const nums = homes.map(b => addr.get(b.id)!);
 assert.equal(new Set(nums.map(a => a.number)).size, nums.length, 'unique on the street');
 assert.ok(nums.every(a => a.street === map.list[0].name));
 assert.match(nums[0].text, new RegExp(`^${map.list[0].name}${cn(nums[0].chome)}丁目 ${nums[0].number} 号$`));
 const s = newState(), htmlHome = formatBuildingCard(inspectBuilding(c, s, null, homes[0]));
 assert.match(htmlHome, new RegExp(`<div class="panel-title">${nums[0].text}<small>花园住宅 · 2 层</small>`));
 const htmlShop = formatBuildingCard(inspectBuilding(c, s, null, shop));
 assert.match(htmlShop, new RegExp(`<div class="panel-title">${names.get(shop.id)}<small>1 层 · ${shopOf(shop)!.name}</small>`));
 const mixed = put(c, 'mixed', 20, 8);
 const htmlMix = formatBuildingCard(inspectBuilding(c, s, null, mixed));
 assert.match(htmlMix, new RegExp(`<div class="panel-title">${shopNames(c).get(mixed.id)}<small>2 层 · 底层${shopOf(mixed)!.name}</small>`));
});

test('a renamed street is the only name written to the save, and it comes back after a load; a version-9 save gets an empty list', () => {
 const c = openDemo(), s = newState(7);
 const street = streetsOf(c).list[0];
 const before = toStored({ city: c.serialize(), sim: s, savedAt: 1 });
 assert.equal(before.version, SAVE_VERSION);
 assert.deepEqual(before.sim.streets, []);
 const r = edit(c, s, { t: 'street', at: street.anchor, axis: street.axis, name: '夕烧小路' });
 assert.ok(r.ok, r.msg);
 assert.equal(s.streets.length, 1);
 assert.equal(s.streets[0].name, '夕烧小路');
 const stored = toStored({ city: c.serialize(), sim: s, savedAt: 1 });
 assert.equal(JSON.stringify(stored).includes('桔梗') || JSON.stringify(stored).includes(street.auto), false, 'auto names are not in the save');
 assert.deepEqual(stored.sim.streets, s.streets);
 const loaded = readSave(stored);
 assert.equal(streetsOf(c, loaded.sim.streets).list.find(t => t.anchor === street.anchor && t.axis === street.axis)?.name, '夕烧小路');
 // Empty name restores the auto name and drops the stamp.
 edit(c, s, { t: 'street', at: street.anchor, axis: street.axis, name: '   ' });
 assert.deepEqual(s.streets, []);
 assert.equal(streetsOf(c, s.streets).list.find(t => t.anchor === street.anchor && t.axis === street.axis)?.name, street.auto);
 const v9 = { format: SAVE_FORMAT, version: 9, savedAt: 1, city: c.serialize(), sim: { ...newState(7) } };
 delete (v9.sim as { streets?: unknown }).streets;
 const g = readSave(v9);
 assert.equal(g.sim.streets.length, 0);
 assert.equal(SAVE_VERSION, 10);
});
