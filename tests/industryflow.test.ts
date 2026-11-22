import test from 'node:test';
import assert from 'node:assert/strict';
import { industryNumber, industryRows, type IndustryRow } from '../src/industry';
import { industryFlow, type FlowKey } from '../src/industryflow';
import { noChain } from '../src/goods';
import { industryDistrict } from '../src/balance';
import { analyze, step } from '../src/sim';

function row(overrides: Partial<IndustryRow> = {}): IndustryRow {
 const stats = { ...noChain(), raw: 116, rawIn: 601, local: 717, proc: 717, imported: 40, sold: 757, want: 757, fed: 1 };
 return { ...industryRows({ food: { stats }, daily: { stats }, appl: { stats } })[0], ...overrides };
}
const near = (a: number, b: number) => assert.ok(Math.abs(a-b) < 1e-7, `${a} ≠ ${b}`);

test('flow amounts conserve the confirmed example; ribbons share a scale with the specified 3px visibility floor', () => {
 for (const width of [326, 850, 1050]) {
  const r = row(), g = industryFlow(r, width), band = (k: FlowKey) => g.bands.find(b => b.key === k)!;
  near(r.rawLocal+band('rawIn').amount, band('local').amount+band('rawOut').amount);
  near(band('local').amount, band('stock').amount+band('exported').amount);
  near(band('stock').amount+band('imported').amount, band('sold').amount);
  near(band('sold').amount+band('gap').amount, r.want);
  for (const b of g.bands) near(b.width, b.amount ? Math.max(3, b.amount*g.scale) : 0);
  near(band('stock').amount*g.scale+band('imported').amount*g.scale, band('sold').width);
  assert.equal(band('imported').width, 3, '40 units is just below 3px at this scale');
  assert.equal(band('imported').from, 'import'); assert.equal(band('imported').to, 'sell');
  assert.match(band('imported').title, /进口成品.*40 份/);
  assert.match(band('rawIn').title, /城外运进作物 601 份/);
 }
});

test('above the visibility floor, combined ribbon widths equal their inputs and outputs', () => {
 const r = row({ imported:100, sold:817, want:817 }), g=industryFlow(r,850);
 const b=(k: FlowKey)=>g.bands.find(b=>b.key===k)!;
 near(b('stock').width+b('imported').width,b('sold').width);
 near(b('rawIn').width/b('imported').width,601/100);
});

test('exports split from raw and processing; the pink unmet segment completes residents’ demand', () => {
 const r = row({ rawLocal: 400, rawIn: 100, local: 400, rawOut: 100, exported: 120, imported: 20, sold: 300, want: 400 });
 const g = industryFlow(r, 850), b = (k: FlowKey) => g.bands.find(b => b.key === k)!;
 assert.equal(b('rawOut').from, 'raw'); assert.equal(b('exported').from, 'proc');
 assert.equal(b('rawOut').to, 'export'); assert.equal(b('exported').to, 'export');
 assert.equal(b('gap').kind, 'gap'); assert.equal(b('gap').amount, 100);
 near(b('stock').amount+b('exported').amount, r.local);
 near(b('sold').amount+b('gap').amount, r.want);
 near(b('stock').width+b('exported').width, b('local').width);
 assert.ok(g.nodes.find(n => n.stage === 'export')!.visible);
});

test('the imported-goods route stays outside the raw and processing stations', () => {
 for (const width of [326, 850]) {
  const g = industryFlow(row(), width), path = g.bands.find(b => b.key === 'imported')!;
  const numbers = path.d.match(/-?[\d.]+/g)!.map(Number);
  let [x,y] = numbers;
  for (let i = 2; i < numbers.length; i += 6) {
   const [a,b,c,d,ex,ey] = numbers.slice(i,i+6);
   for (let t = .02; t < 1; t += .02) {
    const u = 1-t, px = u**3*x+3*u*u*t*a+3*u*t*t*c+t**3*ex, py = u**3*y+3*u*u*t*b+3*u*t*t*d+t**3*ey;
    for (const n of g.nodes.filter(n => n.stage === 'raw' || n.stage === 'proc'))
     assert.ok(px <= n.x || px >= n.x+n.width || py-path.width/2 >= n.y+n.height, 'ribbon clears the station, including its thickness');
   }
   x=ex;y=ey;
  }
 }
});

test('zero flows disappear; absent import/export lanes consume no height, even in an empty or free-build city', () => {
 assert.equal(industryNumber(0), '0'); assert.equal(industryNumber(.45056), '0.45');
 const stats = noChain(), r = industryRows({ food: { stats }, daily: { stats }, appl: { stats } })[0];
 const empty = industryFlow(r, 326), busy = industryFlow(row({ exported: 50 }), 326);
 assert.ok(empty.bands.every(b => b.amount === 0 && b.width === 0));
 assert.equal(empty.nodes.find(n => n.stage === 'export')!.visible, false);
 assert.ok(empty.height < busy.height);
 const blocked = industryFlow({ ...r, short: 'out' }, 326);
 assert.equal(blocked.nodes.find(n => n.stage === 'export')!.visible, true);
});

test('real importing, exporting and cut-off districts expose the exact daily totals, including unused capacity', () => {
 for (const plan of ['imports', 'self', 'cutNoWood'] as const) {
  const { city, sim } = industryDistrict(plan);
  for (let i=0;i<4;i++) step(city,sim);
  const a = analyze(city,sim);
  const rows = industryRows({ food: { bal:a.food, stats:sim.food }, daily:{bal:a.daily,stats:sim.daily},appl:{bal:a.appl,stats:sim.appl} });
  for (const r of rows) {
   const stats = sim[r.id];
   assert.deepEqual([r.rawLocal,r.rawIn,r.rawOut,r.local,r.proc,r.imported,r.exported,r.sold,r.want], [stats.raw,stats.rawIn,stats.rawOut,stats.local,stats.proc,stats.imported,stats.exported,stats.sold,stats.want]);
   const g=industryFlow(r,850);
   near(g.bands.find(b=>b.key==='stock')!.amount, Math.max(0,stats.local-stats.exported));
   near(g.bands.find(b=>b.key==='gap')!.amount, Math.max(0,stats.want-stats.sold));
  }
 }
});

test('large amounts stay finite; small nodes leave continuous bands visible with a 36px short-window cap', () => {
 for (const width of [326,850,1050]) for (const cap of [36,52]) {
  const r = row({ imported: 1e7, sold: 1e7+717, want: 1e7+717 });
  const g = industryFlow(r,width,cap), main=g.nodes.filter(n=>n.stage!=='export');
  main.forEach((n,i)=>{ assert.ok(n.x>=0 && n.x+n.width<=width+.01); near(n.width,32); near(n.height,32); if(i) assert.ok(n.x-main[i-1].x-main[i-1].width>=40); });
  const gap=g.bands.find(b=>b.key==='gap')!;
  assert.ok(gap.d.startsWith(`M ${main[4].x+16-Math.min(60,(width-32)/4*.6)}`));
  assert.ok(g.bands.every(b=>Number.isFinite(b.width) && b.width<=cap+.01 && !/NaN|Infinity/.test(b.d)));
  const scaled=industryFlow({...r, imported:r.imported*2, sold:r.sold*2, want:r.want*2},width,cap);
  near(scaled.bands.find(b=>b.key==='sold')!.width,g.bands.find(b=>b.key==='sold')!.width);
 }
});
