import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ASPECTS, TIMES, NOTE_MAX, POSTCARD_SCALE, frameRect, postcardLayout, postcardCaption, postcardFileName, cleanNote } from '../src/photo';
import { Ambience } from '../src/ambience';
import { DAY_SECONDS, clockLabel, daylight } from '../src/seasons';

// #83 part 1: photo mode is a look only; postcards are laid out and named here.

const VIEWS = [{ w: 1440, h: 900 }, { w: 1280, h: 800 }, { w: 960, h: 600 }, { w: 390, h: 844 }];

test('every frame keeps its aspect ratio and fits above the photo panel in all four viewports', () => {
 for (const v of VIEWS) for (const a of ASPECTS) {
  const panel = v.w < 500 ? 260 : 150, r = frameRect(v, a, panel);
  assert.ok(r.x >= 16 && r.y >= 16 && r.x+r.w <= v.w-16 && r.y+r.h <= v.h-panel-16, `${a.id} in ${v.w}×${v.h}: ${JSON.stringify(r)}`);
  assert.ok(Math.abs(r.w/r.h-a.w/a.h) < .01, `${a.id} ratio ${r.w/r.h}`);
  assert.ok(r.w >= 100 && r.h >= 100, `${a.id} in ${v.w}×${v.h} is usable`);
 }
 assert.deepEqual(ASPECTS.map(a => a.id), ['16:9', '4:3', '1:1', '9:16']);
});

test('the postcard is the photo at twice the size with an even cream border and a caption band below', () => {
 const f = frameRect({ w: 1440, h: 900 }, ASPECTS[0], 150);
 const w = f.w*POSTCARD_SCALE, h = f.h*POSTCARD_SCALE;
 for (const note of [false, true]) {
  const L = postcardLayout(w, h, note);
  assert.equal(L.photo.w, w); assert.equal(L.photo.h, h);
  assert.equal(L.photo.x, L.border); assert.equal(L.photo.y, L.border); assert.equal(L.width, w+L.border*2);
  assert.ok(L.titleY > L.photo.y+h+L.title, 'title sits below the photo');
  assert.ok(L.height > (note ? L.noteY : L.titleY), 'caption inside the card');
 }
 assert.ok(postcardLayout(w, h, true).height > postcardLayout(w, h, false).height, 'a written line adds a row');
 // A tall 9:16 card keeps readable type.
 const p = frameRect({ w: 390, h: 844 }, ASPECTS[3], 260), Lp = postcardLayout(p.w*2, p.h*2, false);
 assert.ok(Lp.title >= 36 && Lp.sub >= 18, `${Lp.title}/${Lp.sub}`);
});

test('caption and file name keep Chinese and odd characters; only characters file systems refuse become _', () => {
 const c = postcardCaption('梦城·北口 "港"<1>', 0, 12345, '  今天的  银杏  很好看  ');
 assert.equal(c.title, '梦城·北口 "港"<1>');
 assert.equal(c.date, '建城第 1 年 · 9 月 1 日');
 assert.equal(c.pop, '居民 12,345 人');
 assert.equal(c.note, '今天的 银杏 很好看');
 assert.equal(postcardFileName('梦城·北口 "港"<1>', 0), '梦城·北口 _港__1_-明信片-建城第1年·9月1日.png');
 assert.equal(postcardFileName('a/b\\c:d*e?f|g', 400), 'a_b_c_d_e_f_g-明信片-建城第2年·10月11日.png');
 assert.equal(postcardFileName('桔梗町。。 ', 0).startsWith('桔梗町。。-'), true);
 assert.equal(postcardFileName('...', 0).startsWith('梦城-'), true);
 assert.equal([...cleanNote('🌸'.repeat(40))].length, NOTE_MAX, 'emoji counted whole');
});

test('a named district gets a subtitle with its own space above the optional note', () => {
 const caption = postcardCaption('梦城', 0, 300, '晚安', '银杏书院町');
 assert.equal(caption.district, '银杏书院町');
 assert.equal(postcardCaption('梦城', 0, 300, '').district, '');
 const without = postcardLayout(800, 600, true), withDistrict = postcardLayout(800, 600, true, POSTCARD_SCALE, true);
 assert.deepEqual(withDistrict.photo, without.photo);
 assert.ok(withDistrict.titleY < withDistrict.districtY && withDistrict.districtY < withDistrict.noteY);
 assert.ok(withDistrict.height > without.height);
});

test('time presets read as their names and give the light they promise', () => {
 const at = (id: string) => TIMES.find(t => t.id === id)!.t!;
 assert.equal(clockLabel(at('noon')), '12:00');
 assert.equal(daylight(at('noon')).night, 0);
 assert.ok(daylight(at('night')).night > .9);
 assert.ok(daylight(at('dawn')).dusk > .3 && daylight(at('dawn')).night < .1);
 assert.ok(daylight(at('dusk')).dusk > .6 && daylight(at('dusk')).night < .1);
 assert.equal(TIMES[0].t, null, 'the first choice keeps the clock as it is');
});

// Graphics stand-in: every drawing call chains.
const g = (): any => new Proxy({}, { get: () => function (this: any) { return this; } });
const view = { world: { x0: 0, y0: 0, x1: 800, y1: 600 }, screen: { w: 800, h: 600 }, zoom: 1, season: 'autumn' as const, trees: [] };

test('a pose holds time and weather on a stopped clock; release puts the clock and the light back exactly', () => {
 const a = new Ambience(g(), g());
 a.clock = DAY_SECONDS*3.4;
 for (let i = 0; i < 40; i++) a.update(.1, true, view);
 const before = { clock: a.clock, time: a.time, mix: { ...a.mix }, weather: a.weather };
 a.hold(.03, 'rain');
 for (let i = 0; i < 50; i++) a.update(.1, false, view);
 assert.equal(a.time, .03); assert.equal(a.weather, 'rain'); assert.equal(a.mix.rain, 1, 'rain shows at once');
 assert.equal(a.clock, before.clock, 'clock does not run while posed');
 a.hold(.5, null);
 a.update(.1, false, view);
 assert.equal(a.time, .5); assert.equal(a.weather, before.weather, 'null weather is the day\'s own');
 a.release();
 assert.equal(a.posed, false);
 assert.deepEqual({ clock: a.clock, time: a.time, mix: a.mix }, { clock: before.clock, time: before.time, mix: before.mix });
 a.update(.1, false, view);
 assert.equal(a.weather, before.weather);
});

test('photo mode code never edits the city: no edits, no save, no worker calls', () => {
 for (const f of ['src/photo.ts', 'src/photoui.ts']) {
  const src = readFileSync(f, 'utf8');
  assert.doesNotMatch(src, /from '\.\/(sim|edits|save|savefile|saving|simlink|simhost|core)'/, f);
 }
 const main = readFileSync('src/main.ts', 'utf8');
 const wired = main.slice(main.indexOf('wirePhoto({'), main.indexOf("$('#shot').onclick"));
 assert.doesNotMatch(wired, /edit\(|act\(|autoSave|link\.(?!speed)/, 'the photo hooks only pause, look and read');
 // The sim's own season repaint waits while a photo season is shown.
 assert.match(main, /if\(!photoOn\(\)&&seasonOf\(sim\.day\)!==season\)/);
});
