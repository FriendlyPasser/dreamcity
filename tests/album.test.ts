import test from 'node:test';
import 'fake-indexeddb/auto';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { IDBFactory } from 'fake-indexeddb';
import { City } from '../src/core';
import { newState } from '../src/sim';
import { SaveStore, ALBUM_PREFIX, CITY_PREFIX, type SaveGame } from '../src/save';
import { encodeSaveFile, decodeSaveFile, SAVE_VERSION } from '../src/savefile';
import { ALBUM_MAX, PHOTO_MAX_BYTES, addPhoto, checkAlbum, collageLayout, collageFileName, photoCaption, dataBytes, THUMB, type AlbumPhoto } from '../src/album';
import { MILESTONES } from '../src/progress';
import { MESSAGES } from '../src/i18n/messages';

// #83 part 2: the growth album lives beside each city in IndexedDB, never inside the save.

const jpg = (n = 200) => 'data:image/jpeg;base64,' + 'A'.repeat(n);
const photo = (level: number, day = level*30): AlbumPhoto => ({ level, name: MILESTONES[level]?.name ?? '都会', day, pop: MILESTONES[level]?.pop ?? 9000, season: 'autumn', image: jpg() });
const game = (day: number, name = '桔梗町'): SaveGame => {
 const c = new City(16); c.roads[3] = 1; c.place('home', 5, 5);
 const s = newState(1); s.day = day; s.cityName = name;
 return { city: c.serialize(), sim: s, savedAt: 1_700_000_000_000 + day };
};

test('one picture per milestone, in level order; past the cap the first stays and the oldest of the rest gives way', () => {
 let l: AlbumPhoto[] = [];
 for (const lv of [3, 1, 2, 2]) l = addPhoto(l, photo(lv));
 assert.deepEqual(l.map(p => p.level), [1, 2, 3]);
 const first = addPhoto(l, { ...photo(2), day: 999 });
 assert.equal(first.find(p => p.level === 2)!.day, 60, 'a repeat does not replace the first picture');
 for (let lv = 4; lv < 4+ALBUM_MAX+3; lv++) l = addPhoto(l, photo(lv));
 assert.equal(l.length, ALBUM_MAX);
 assert.equal(l[0].level, 1, 'where the city began is kept');
 assert.equal(l.at(-1)!.level, 4+ALBUM_MAX+2, 'the newest is kept');
 assert.ok(ALBUM_MAX*PHOTO_MAX_BYTES <= 768*1024, 'documented cap: 768 KB per city');
});

test('every milestone name fits the album in Chinese and English', () => {
 for (const [level, m] of MILESTONES.entries()) {
  const zh = photo(level);
  const en = { ...zh, name: MESSAGES[m.name].en };
  assert.deepEqual(checkAlbum([zh]), [zh], m.name);
  assert.deepEqual(checkAlbum([en]), [en], en.name);
 }
});

test('damaged album entries are dropped, never fatal; oversized pictures are refused', () => {
 const big = 'data:image/jpeg;base64,' + 'A'.repeat(Math.ceil((PHOTO_MAX_BYTES+10)*4/3));
 assert.ok(dataBytes(big) > PHOTO_MAX_BYTES);
 const raw = [photo(1), { ...photo(2), image: big }, { ...photo(3), image: 'javascript:alert(1)' }, { ...photo(4), season: 'monsoon' }, null, 7, { ...photo(5), level: -1 }, photo(6)];
 assert.deepEqual(checkAlbum(raw).map(p => p.level), [1, 6]);
 assert.deepEqual(checkAlbum('nope'), []);
 assert.deepEqual(checkAlbum(undefined), []);
});

test('IndexedDB: pictures add per city, survive a reopen, and go with the city when it is deleted', async () => {
 const f = new IDBFactory(), a = new SaveStore(() => f);
 await a.putCity('c1', game(10)); await a.putCity('c2', game(20, '百合坂'));
 await a.addAlbumPhoto('c1', photo(1)); await a.addAlbumPhoto('c1', photo(2)); await a.addAlbumPhoto('c2', photo(1));
 await a.addAlbumPhoto('c1', { ...photo(1), day: 500 });
 const b = new SaveStore(() => f);
 assert.deepEqual((await b.getAlbum('c1')).map(p => [p.level, p.day]), [[1, 30], [2, 60]]);
 assert.equal((await b.getAlbum('c2')).length, 1);
 assert.deepEqual(await b.getAlbum('nobody'), []);
 // Saving the city again (auto-save, switching) never touches its album, and the album never enters the save.
 await b.putCity('c1', game(11));
 assert.equal((await b.getAlbum('c1')).length, 2);
 assert.equal('album' in (await b.getCity('c1'))!, false);
 await b.deleteCity('c1');
 assert.deepEqual(await b.getAlbum('c1'), []);
 assert.equal(await b.getCity('c1'), undefined);
 assert.equal((await b.getAlbum('c2')).length, 1, 'other cities keep theirs');
 // Nothing left behind under the deleted city's keys.
 const keys = await new Promise<IDBValidKey[]>(ok => { const r = f.open('dreamcity', 1); r.onsuccess = () => { const q = r.result.transaction('saves').objectStore('saves').getAllKeys(); q.onsuccess = () => { ok(q.result); r.result.close(); }; }; });
 assert.ok(!keys.includes(ALBUM_PREFIX+'c1') && !keys.includes(CITY_PREFIX+'c1'), String(keys));
 await b.putAlbum('c3', [photo(2), photo(1)]);
 assert.deepEqual((await b.getAlbum('c3')).map(p => p.level), [1, 2]);
 await b.putAlbum('c3', []);
 assert.deepEqual(await b.getAlbum('c3'), []);
});

test('city files: without the album nothing changes; with it, it rides beside the save and comes back checked', () => {
 const g = game(42);
 const plain = encodeSaveFile(g);
 assert.equal(encodeSaveFile(g, []), plain, 'an empty album adds nothing');
 assert.equal('album' in decodeSaveFile(plain), false);
 const withAlbum = encodeSaveFile(g, [photo(1), photo(2)]);
 const back = decodeSaveFile(withAlbum);
 assert.deepEqual(back.album!.map(p => p.level), [1, 2]);
 assert.deepEqual(back.sim, decodeSaveFile(plain).sim, 'the save content is the same either way');
 assert.equal(JSON.parse(withAlbum).version, SAVE_VERSION, 'no version bump: the album sits outside the versioned content');
 // A damaged album in a file is dropped, the city still loads.
 const bad = JSON.parse(withAlbum); bad.album = [{ level: 'x' }];
 assert.equal('album' in decodeSaveFile(JSON.stringify(bad)), false);
});

test('captions, collage sheet and its file name', () => {
 assert.deepEqual(photoCaption({ name: '小村', day: 0, pop: 1234 }), { title: '小村', line: '建城第 1 年 · 9 月 1 日 · 居民 1,234 人' });
 for (const n of [1, 3, 4, 5, 9]) {
  const L = collageLayout(n), last = L.at(n-1);
  assert.equal(L.cols, Math.min(4, n));
  assert.ok(last.x+THUMB.w <= L.width && last.y+THUMB.h+L.cell.cap <= L.height, `${n} pictures fit`);
 }
 assert.equal(collageFileName('梦城/北口"港"'), '梦城_北口_港_-成长相册.png');
});

test('the album never changes the simulation: no sim, edit or worker imports, and the camera is put back', () => {
 for (const f of ['src/album.ts', 'src/albumui.ts']) assert.doesNotMatch(readFileSync(f, 'utf8'), /from '\.\/(sim|edits|simlink|simhost|core)'/, f);
 const main = readFileSync('src/main.ts', 'utf8'), shot = main.slice(main.indexOf('function albumShot'), main.indexOf('wireAlbum({'));
 assert.doesNotMatch(shot, /edit\(|act\(|link\./);
 assert.match(shot, /renderAlbumImage\(/);
 assert.match(readFileSync('src/albumui.ts', 'utf8'), /finally\{setCamera\(camera\);/);
});
