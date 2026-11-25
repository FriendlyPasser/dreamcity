// Shop, street and house names (#81). Presentation only: auto names are computed from the city's terrain seed and
// the layout, and are not saved. A street name the player has changed is stored as a stamp on one of its tiles.
import { City, ZONE_OF, housesPeople, type Building } from './core';
import { shopOf, hasShop } from './shops';
import { zh, isEn, lang } from './i18n';

export const SHOP_NAMES: Record<string, string[]> = {
 面包房: ['森之面包房', '麦穗烘焙', '小豆菓子铺', '朝之面包房', '暖屋烘焙', '黄油面包房', '石窑面包房', '麦田点心铺'],
 食堂: ['日和食堂', '川边荞麦屋', '午后食堂', '木绵食堂', '河风食堂', '秋月食堂', '窗边食堂', '青石食堂'],
 拉面店: ['一灯拉面', '夜凪拉面', '麦穗拉面', '三日月拉面', '青石拉面', '雨后拉面', '灶火拉面', '桥边拉面'],
 书店: ['月见书店', '猫町旧书堂', '青叶书店', '窗边书房', '旧桥书屋', '河风书店', '星见书房', '树荫书堂'],
 花店: ['小春花店', '四季花屋', '朝露花店', '庭前花屋', '雨后花店', '窗边花屋', '野花小铺', '柿之花屋'],
 喫茶店: ['河畔喫茶', '晴日咖啡', '午后喫茶', '窗边喫茶', '白日咖啡', '林荫喫茶', '星见咖啡', '暖屋喫茶'],
 杂货铺: ['风铃杂货', '日用杂货铺', '小物杂货', '街角杂货', '舟屋杂货', '木箱杂货', '青帘杂货', '窗边杂货'],
 青果店: ['青果八百屋', '晨果铺', '田间青果', '绿筐青果', '夏果铺', '朝露青果', '竹篮青果', '河岸果铺'],
 理发店: ['青空理发', '街角理发', '剪风理发', '窗边理发', '晨光理发', '白布理发', '梳风理发', '青叶理发'],
 汤屋: ['柚子汤屋', '月见汤屋', '石庭汤屋', '温泉汤屋', '川雾汤屋', '杉之汤屋', '夜风汤屋', '白汤之屋'],
};
// English names (#201) are chosen by the same index as the Chinese ones, so a building or street keeps its place in
// the list whichever language is shown; they are written in English rather than transliterated.
export const EN_SHOP_NAMES: Record<string, string[]> = {
 面包房: ['Forest Bakery', 'Wheat Ear Bakehouse', 'Little Bean Sweets', 'Morning Bakery', 'Warm House Bakery', 'Butter Bakery', 'Stone Oven Bakery', 'Wheatfield Treats'],
 食堂: ['Fair Day Diner', 'Riverside Soba House', 'Afternoon Diner', 'Kapok Diner', 'River Breeze Diner', 'Autumn Moon Diner', 'Window Seat Diner', 'Bluestone Diner'],
 拉面店: ['One Lantern Ramen', 'Evening Calm Ramen', 'Wheat Ear Ramen', 'Crescent Moon Ramen', 'Bluestone Ramen', 'After the Rain Ramen', 'Hearth Fire Ramen', 'Bridgeside Ramen'],
 书店: ['Moonview Books', 'Cat Town Old Books', 'Green Leaf Books', 'Window Seat Books', 'Old Bridge Bookroom', 'River Breeze Books', 'Stargazer Books', 'Treeshade Books'],
 花店: ['Little Spring Flowers', 'Four Seasons Florist', 'Morning Dew Flowers', 'Garden Gate Florist', 'After the Rain Flowers', 'Window Box Florist', 'Wildflower Corner', 'Persimmon Florist'],
 喫茶店: ['Riverside Kissaten', 'Sunny Day Coffee', 'Afternoon Kissaten', 'Window Seat Kissaten', 'Daylight Coffee', 'Treeshade Kissaten', 'Stargazer Coffee', 'Warm House Kissaten'],
 杂货铺: ['Wind Chime Goods', 'Everyday Goods', 'Small Things', 'Corner General Store', 'Boathouse Goods', 'Wooden Crate Goods', 'Blue Curtain Goods', 'Window Seat Goods'],
 青果店: ['Green Fruit Grocer', 'Morning Fruit Stand', 'Field Greens', 'Green Basket Grocer', 'Summer Fruit Stand', 'Morning Dew Greens', 'Bamboo Basket Grocer', 'Riverbank Fruit'],
 理发店: ['Blue Sky Barber', 'Corner Barber', 'Wind Cut Barber', 'Window Barber', 'Morning Light Barber', 'White Cloth Barber', 'Combed Wind Barber', 'Green Leaf Barber'],
 汤屋: ['Yuzu Bathhouse', 'Moonview Bathhouse', 'Stone Garden Bathhouse', 'Hot Spring House', 'River Mist Bathhouse', 'Cedar Bathhouse', 'Night Breeze Bathhouse', 'White Water Bathhouse'],
};
const JA_SHOP_NAMES: Record<string, string[]> = {
 面包房: ['森のパン屋', '麦穂ベーカリー', '小豆菓子店', '朝のパン屋', 'ぬくもりベーカリー', 'バターのパン屋', '石窯パン工房', '麦畑のおやつ屋'],
 食堂: ['日和食堂', '川辺のそば屋', '午後の食堂', '木綿食堂', '川風食堂', '秋月食堂', '窓辺食堂', '青石食堂'],
 拉面店: ['一灯ラーメン', '夜凪ラーメン', '麦穂ラーメン', '三日月ラーメン', '青石ラーメン', '雨上がりラーメン', 'かまどラーメン', '橋のたもとのラーメン屋'],
 书店: ['月見書店', '猫町古書堂', '青葉書店', '窓辺書房', '古橋書房', '川風書店', '星見書房', '木陰書堂'],
 花店: ['小春花店', '四季の花屋', '朝露花店', '庭先の花屋', '雨上がり花店', '窓辺の花屋', '野の花屋', '柿の木花店'],
 喫茶店: ['川辺喫茶', '晴れの日珈琲', '午後の喫茶店', '窓辺喫茶', 'ひなた珈琲', '木陰喫茶', '星見珈琲', 'ぬくもり喫茶'],
 杂货铺: ['風鈴雑貨店', '日用雑貨店', '小物屋', '街角雑貨店', '舟屋雑貨店', '木箱雑貨店', '青のれん雑貨店', '窓辺雑貨店'],
 青果店: ['青果八百屋', '朝の果物屋', '畑の青果店', '緑かご青果', '夏の果物屋', '朝露青果', '竹かご青果', '川辺の果物屋'],
 理发店: ['青空理髪店', '街角理髪店', '風切り理髪店', '窓辺理髪店', '朝光理髪店', '白布理髪店', '風の理髪店', '青葉理髪店'],
 汤屋: ['柚子の湯', '月見の湯', '石庭の湯', '温泉湯屋', '川霧の湯', '杉の湯', '夜風の湯', '白湯の里'],
};
export const EN_STREET_STEMS = [
 'Cherry', 'Sunrise', 'Green', 'Weathervane', 'Riverside', 'Tidewatch', 'Ginkgo', 'Sunset', 'Moonview', 'Greenleaf',
 'White Lily', 'Bellflower', 'Wisteria', 'Persimmon', 'Plum', 'Bamboo', 'Pine', 'Cedar', 'Maple', 'Willow',
 'Hydrangea', 'Kapok', 'Wheat Ear', 'River Breeze', 'Sea Breeze', 'Hill', 'Forest', 'Grove', 'Little Spring', 'Fair Day',
 'Mistview', 'Snowview', 'Starview', 'Firefly', 'South Wind', 'Iris',
];
// Stems only; the suffix is added from the road's level (大道「通」, 街道「町」, 小路「坂 / 小路」).
export const STREET_STEMS = [
 '樱', '朝日', '绿', '风见', '川边', '汐见', '银杏', '夕烧', '月见', '青叶',
 '白百合', '桔梗', '藤', '柿', '梅', '竹', '松', '杉', '枫', '柳',
 '紫阳', '木绵', '麦穗', '河风', '海风', '丘', '森', '林', '小春', '晴日',
 '雾见', '雪见', '星见', '萤', '南风', '杜若',
];
const JA_STREET_STEMS = [
 '桜', '朝日', '緑', '風見', '川辺', '汐見', '銀杏', '夕焼け', '月見', '青葉',
 '白百合', '桔梗', '藤', '柿', '梅', '竹', '松', '杉', '楓', '柳',
 '紫陽花', '木綿', '麦穂', '川風', '海風', '丘', '森', '林', '小春', '晴日',
 '霧見', '雪見', '星見', '蛍', '南風', '杜若',
];
export const NAME_ZOOM = 1.2, STREET_NAME_MAX = 16, CHOME = 8;
export type StreetStamp = { at: number; axis: 'x' | 'y'; name: string };
export type Street = {
 axis: 'x' | 'y'; level: number; tiles: number[];
 x0: number; y0: number; x1: number; y1: number; anchor: number;
 auto: string; name: string; renamed: boolean;
};
export type StreetMap = { list: Street[]; at: Int32Array; seed: number };

export const nameSeed = (city: Pick<City, 'land'>) => city.land?.seed ?? 42;
export const mixInt = (a: number, b = 0) => {
 let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b, 0xc2b2ae35);
 h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); return (h ^ h >>> 16) >>> 0;
};
export function normalizeStreetName(raw: string) {
 return raw.replace(/\s+/g, ' ').trim().slice(0, STREET_NAME_MAX);
}
export function cn(n: number) {
 const d = ['', '一', '二', '三', '四', '五', '六', '七', '八', '九'];
 if (n <= 0) return '一';
 if (n < 10) return d[n];
 if (n === 10) return '十';
 if (n < 20) return '十'+d[n-10];
 if (n < 100) return d[(n/10)|0]+'十'+d[n%10];
 return String(n);
}
export function autoStreetName(level: number, seed: number, axis: 'x' | 'y', anchor: number, taken: Set<string>) {
 if (isEn) {
  const en = (i: number) => EN_STREET_STEMS[i]+(level === 3 ? ' Avenue' : level === 2 ? (i%2 ? ' Hill' : ' Lane') : ' Street');
  const at = mixInt(seed, mixInt(anchor, axis === 'x' ? 1 : 2)) % EN_STREET_STEMS.length;
  for (let k = 0; k < EN_STREET_STEMS.length; k++) { const name = en((at+k) % EN_STREET_STEMS.length); if (!taken.has(name)) return name; }
  return `${en(at)} ${(anchor%20)+1}`;
 }
 const suffix = (stem: string, i: number) => level === 3 ? (stem.length === 1 ? stem+'町通' : stem+'通')
  : level === 2 ? (i%2 ? stem+'坂' : stem+'小路') : stem+'町';
 const stems = lang === 'ja' ? JA_STREET_STEMS : STREET_STEMS;
 const start = mixInt(seed, mixInt(anchor, axis === 'x' ? 1 : 2)) % stems.length;
 for (let k = 0; k < stems.length; k++) {
  const i = (start+k) % stems.length, name = suffix(stems[i], i+start);
  if (!taken.has(name)) return name;
 }
 return suffix(stems[start], start)+cn((anchor%20)+1);
}
export function shopNameOf(b: Pick<Building, 'kind' | 'id'>, seed: number, taken?: Set<string>) {
 const kind = shopOf(b)?.name, list = kind && (isEn ? EN_SHOP_NAMES : lang === 'ja' ? JA_SHOP_NAMES : SHOP_NAMES)[kind]; if (!list) return null;
 const start = mixInt(seed, b.id) % list.length;
 if (!taken) return list[start];
 for (let k = 0; k < list.length; k++) { const n = list[(start+k)%list.length]; if (!taken.has(n)) return n; }
 return list[start];
}
export function shopNames(city: City) {
 const seed = nameSeed(city), taken = new Set<string>(), out = new Map<number, string>();
 const shops = [...city.buildings.values()].filter(b => hasShop(b.kind)).sort((a, b) => a.id-b.id);
 for (const b of shops) { const n = shopNameOf(b, seed, taken)!; taken.add(n); out.set(b.id, n); }
 return out;
}

// A street is a maximal straight run of the same road level, continuing through crossings. Two adjacent parallel
// runs (a two-tile 大道 or the demo's paired lanes) are one street. Runs shorter than 2 tiles are not named.
type Run = { axis: 'x' | 'y'; level: number; a0: number; a1: number; b0: number; b1: number; tiles: number[] };
function collectRuns(city: City): Run[] {
 const n = city.size, out: Run[] = [];
 const walk = (axis: 'x' | 'y') => {
  for (let b = 0; b < n; b++) for (let a = 0; a < n; ) {
   const x = axis === 'x' ? a : b, y = axis === 'x' ? b : a, level = city.roads[y*n+x];
   if (!level) { a++; continue; }
   let a1 = a;
   while (a1+1 < n) {
    const x2 = axis === 'x' ? a1+1 : b, y2 = axis === 'x' ? b : a1+1;
    if (city.roads[y2*n+x2] !== level) break; a1++;
   }
   if (a1-a+1 >= 4) {
    const tiles: number[] = [];
    for (let k = a; k <= a1; k++) tiles.push(axis === 'x' ? b*n+k : k*n+b);
    out.push({ axis, level, a0: a, a1, b0: b, b1: b, tiles });
   }
   a = a1+1;
  }
 };
 walk('x'); walk('y'); return out;
}
function mergeRuns(runs: Run[]): Run[] {
 const by = new Map<string, Run[]>(), out: Run[] = [];
 for (const r of runs) { const k = `${r.axis}:${r.level}`; (by.get(k) ?? by.set(k, []).get(k)!).push(r); }
 for (const group of by.values()) {
  const list = group.sort((p, q) => p.b0-q.b0 || p.a0-q.a0);
  const used = new Uint8Array(list.length);
  for (let i = 0; i < list.length; i++) {
   if (used[i]) continue;
   let cur = { ...list[i], tiles: [...list[i].tiles] }; used[i] = 1;
   let grew = true;
   while (grew) {
    grew = false;
    for (let j = 0; j < list.length; j++) {
     if (used[j]) continue;
     const o = list[j];
     if (o.b0 > cur.b1+1 || o.b1+1 < cur.b0) continue;
     const lo = Math.max(cur.a0, o.a0), hi = Math.min(cur.a1, o.a1), over = hi-lo+1;
     const short = Math.min(cur.a1-cur.a0+1, o.a1-o.a0+1);
     // Twin lanes of the same street overlap almost completely; a short crossing stub must not glue two avenues together.
     if (over < short*.8) continue;
     cur = { ...cur, a0: Math.min(cur.a0, o.a0), a1: Math.max(cur.a1, o.a1), b0: Math.min(cur.b0, o.b0), b1: Math.max(cur.b1, o.b1), tiles: cur.tiles.concat(o.tiles) };
     used[j] = 1; grew = true;
    }
   }
   out.push(cur);
  }
 }
 return out;
}
const boxOf = (r: Run, n: number) => r.axis === 'x'
 ? { x0: r.a0, x1: r.a1, y0: r.b0, y1: r.b1, anchor: r.b0*n+r.a0 }
 : { x0: r.b0, x1: r.b1, y0: r.a0, y1: r.a1, anchor: r.a0*n+r.b0 };

export function streetsOf(city: City, stamps: StreetStamp[] = [], seed = nameSeed(city)): StreetMap {
 const n = city.size, at = new Int32Array(n*n).fill(-1), taken = new Set<string>();
 const stampOf = (s: { axis: 'x' | 'y'; tiles: number[] }) => {
  const hits = stamps.filter(p => p.axis === s.axis && s.tiles.includes(p.at));
  if (!hits.length) return null;
  hits.sort((a, b) => a.at-b.at);
  return hits[0].name;
 };
 const list: Street[] = mergeRuns(collectRuns(city))
  .sort((p, q) => p.axis.localeCompare(q.axis) || p.b0-q.b0 || p.a0-q.a0)
  .map(r => {
   const box = boxOf(r, n), auto = autoStreetName(r.level, seed, r.axis, box.anchor, taken);
   taken.add(auto);
   const custom = stampOf(r), name = custom || auto;
   if (custom) taken.add(custom);
   const s: Street = { axis: r.axis, level: r.level, tiles: r.tiles, ...box, auto, name, renamed: !!custom };
   return s;
  });
 // A crossing belongs to two streets; remember both via the first write for painting, but streetAt picks the longer one.
 for (let i = 0; i < list.length; i++) for (const t of list[i].tiles) if (at[t] < 0) at[t] = i;
 return { list, at, seed };
}
export function streetAt(map: StreetMap, x: number, y: number, size: number): Street | null {
 const i = y*size+x, a = map.at[i]; if (a < 0) return null;
 const hits = map.list.filter(s => s.tiles.includes(i));
 if (hits.length <= 1) return map.list[a] ?? null;
 return hits.sort((p, q) => q.tiles.length-p.tiles.length || p.axis.localeCompare(q.axis) || p.anchor-q.anchor)[0];
}

export type Address = { street: string; streetId: number; chome: number; district: string; number: number; text: string; anchor: number; axis: 'x' | 'y' };
// The side of the street a building sits on, and how far along it, from the tiles of its footprint that touch the street.
function frontage(b: Building, on: Set<number>, axis: 'x' | 'y', n: number) {
 let side = 0, along = 0, hits = 0;
 const touch = (x: number, y: number, sd: number, al: number) => { if (!on.has(y*n+x)) return; hits++; side += sd; along += al; };
 for (let y = b.y; y < b.y+b.d; y++) for (let x = b.x; x < b.x+b.w; x++) {
  if (axis === 'x') { touch(x, y-1, 0, x); touch(x, y+1, 1, x); }
  else { touch(x-1, y, 0, y); touch(x+1, y, 1, y); }
 }
 if (!hits) return null;
 return { side: side/hits >= .5 ? 1 : 0, along: along/hits, hits };
}
function districtName(street: Street, chome: number) {
 const hasBlocks = street.renamed ? /(?:町| Street)$/.test(street.name) : street.level === 1;
 if (!hasBlocks) return street.name;
 return isEn ? `${street.name}, Block ${chome}` : `${street.name}${cn(chome)}丁目`;
}
/** House numbers for every building that fronts a named street. Unique on that street; odd/even follow the two sides. */
// Each building is checked only against the streets on the tiles around it (a tile index), not against every street:
// the result is the same, but the dense test city's addresses take milliseconds instead of a second.
export function addresses(city: City, map: StreetMap) {
 const n = city.size, out = new Map<number, Address>();
 const homes = [...city.buildings.values()].filter(b => housesPeople(ZONE_OF[b.kind]) || hasShop(b.kind));
 const sets = map.list.map(s => new Set(s.tiles)), onTile = new Map<number, number[]>();
 map.list.forEach((s, i) => { for (const t of s.tiles) { const l = onTile.get(t); if (l) l.push(i); else onTile.set(t, [i]); } });
 const rowsOf: { b: Building; side: number; along: number }[][] = map.list.map(() => []);
 for (const b of homes) {
  const near = new Set<number>();
  for (let y = b.y-1; y <= b.y+b.d; y++) for (let x = b.x-1; x <= b.x+b.w; x++) if (x >= 0 && y >= 0 && x < n && y < n) for (const i of onTile.get(y*n+x) ?? []) near.add(i);
  for (const i of near) { const f = frontage(b, sets[i], map.list[i].axis, n); if (f) rowsOf[i].push({ b, side: f.side, along: f.along }); }
 }
 for (const [si, s] of map.list.entries()) {
  const rows = rowsOf[si];
  rows.sort((p, q) => p.along-q.along || p.side-q.side || p.b.id-q.b.id);
  const next = [1, 2];
  for (const r of rows) {
   if (out.has(r.b.id)) continue;
   const number = next[r.side]; next[r.side] += 2;
   const chome = Math.floor(Math.max(0, r.along-(s.axis === 'x' ? s.x0 : s.y0))/CHOME)+1;
   const district = districtName(s, chome);
   const text = isEn ? `${number} ${district}` : `${district} ${number} 号`;
   out.set(r.b.id, { street: s.name, streetId: si, chome, district, number, text, anchor: s.anchor, axis: s.axis });
  }
 }
 return out;
}
export function applyStreetName(city: City, stamps: StreetStamp[], at: number, axis: 'x' | 'y', raw: string): { stamps: StreetStamp[]; msg: string; ok: boolean } {
 const n = city.size, x = at%n, y = (at/n)|0;
 if (x < 0 || y < 0 || x >= n || y >= n) return { stamps, msg: zh('这里没有可以命名的街道。'), ok: false };
 const map = streetsOf(city, stamps), street = map.list.find(s => s.axis === axis && s.tiles.includes(at)) ?? streetAt(map, x, y, n);
 if (!street) return { stamps, msg: zh('这里没有可以命名的街道。'), ok: false };
 const name = normalizeStreetName(raw);
 const next = stamps.filter(p => !(p.axis === street.axis && street.tiles.includes(p.at)));
 if (name && name !== street.auto) next.push({ at: street.anchor, axis: street.axis, name });
 return { stamps: next, ok: true, msg: name && name !== street.auto ? zh`这条街改名为「${name}」。` : zh`已恢复自动街名「${street.auto}」。` };
}

export type CityNames = { shops: Map<number, string>; addr: Map<number, Address>; streets: StreetMap };
export function cityNames(city: City, stamps: StreetStamp[] = []): CityNames {
 const streets = streetsOf(city, stamps);
 return { shops: shopNames(city), addr: addresses(city, streets), streets };
}
