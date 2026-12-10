import { test } from 'node:test';
import assert from 'node:assert/strict';
import { City, iso } from '../src/core';
import { artKey, drawBuilding, plotLooks, plotMaskOf, type PlotKind, type PlotMask } from '../src/art';
import type { Season } from '../src/seasons';

const SEASONS: Season[] = ['spring', 'summer', 'autumn', 'winter'];
const KINDS: PlotKind[] = ['farm', 'forest'];

function fullPlotMask(kind: PlotKind, w: number, d: number): PlotMask {
  const c = new City(32);
  c.place(kind, 8, 8, 0, 0, { w, d, floors: 1 });
  // Ring of 1×1 same-kind plots covering every perimeter and corner tile around (8,8)..(8+w,8+d).
  for (let j = -1; j <= d; j++) {
    for (let i = -1; i <= w; i++) {
      if (i >= 0 && i < w && j >= 0 && j < d) continue;
      c.place(kind, 8 + i, 8 + j, 1, 0, { w: 1, d: 1, floors: 1 });
    }
  }
  return plotMaskOf(c, c.at(8, 8)!);
}

function strokeCount(art: ReturnType<typeof drawBuilding>): number {
  return art.g.context.instructions.filter(ins => ins.action === 'stroke').length;
}

test('plotMaskOf connects same-kind plots only and ignores non-matching plots, zones, roads, and diagonals', () => {
  for (const kind of KINDS) {
    const other: PlotKind = kind === 'farm' ? 'forest' : 'farm';
    const c = new City(32);
    const p = c.place(kind, 10, 10, 0, 0, { w: 2, d: 2, floors: 1 })!;
    assert.equal(plotMaskOf(c, p), 0, `isolated ${kind} has mask 0`);

    // Empty zoned farm/forestry (zones 8/9), roads, trees, homes, and the opposite plot kind do not connect.
    for (let j = 9; j <= 12; j++) {
      for (let i = 9; i <= 12; i++) {
        c.zones[j * c.size + i] = kind === 'farm' ? 8 : 9;
      }
    }
    c.roads[9 * c.size + 10] = 1;
    c.place(other, 12, 10, 0, 0, { w: 2, d: 2, floors: 1 });
    c.place('home', 10, 12, 0, 0, { w: 2, d: 2, floors: 2 });
    c.place('tree', 9, 10, 1, 0);
    // Diagonal-only same-kind corners without incident edge neighbours do not set corner bits.
    c.place(kind, 9, 9, 0, 0, { w: 1, d: 1, floors: 1 });
    c.place(kind, 12, 9, 0, 0, { w: 1, d: 1, floors: 1 });
    assert.equal(plotMaskOf(c, p), 0, `${kind} does not merge with ${other} or diagonal-only peers`);
  }

  // Non-seamless building surrounded by farms/forests always returns 0.
  const c2 = new City(32);
  const h = c2.place('home', 10, 10, 0, 0, { w: 2, d: 2, floors: 2 })!;
  c2.place('farm', 8, 10, 0, 0, { w: 2, d: 2, floors: 1 });
  c2.place('forest', 12, 10, 0, 0, { w: 2, d: 2, floors: 1 });
  c2.place('farm', 10, 8, 0, 0, { w: 2, d: 2, floors: 1 });
  c2.place('forest', 10, 12, 0, 0, { w: 2, d: 2, floors: 1 });
  assert.equal(plotMaskOf(c2, h), 0);
});

test('plotMaskOf computes exact perimeter and corner bits across 1×1, 1×2, 2×1, 2×2, L-shape, 4-way, and screenshot topologies', () => {
  for (const kind of KINDS) {
    // 1) Full adjacency on 1×1 and 2×2: all edge and corner bits set.
    assert.equal(fullPlotMask(kind, 1, 1), 0xff);
    assert.equal(fullPlotMask(kind, 2, 2), (1 << 12) - 1);

    // 2) Partial adjacency: 1×2 beside a 1×1 + empty.
    {
      const c = new City(32);
      const tall = c.place(kind, 10, 10, 0, 0, { w: 1, d: 2, floors: 1 })!;
      const small = c.place(kind, 11, 10, 1, 0, { w: 1, d: 1, floors: 1 })!;
      assert.equal(plotMaskOf(c, tall), 1 << 4);
      assert.equal(plotMaskOf(c, small), 1 << 2);
    }

    // 3) 2×1 with partial S neighbour at left half only.
    {
      const c = new City(32);
      const wide = c.place(kind, 10, 10, 0, 0, { w: 2, d: 1, floors: 1 })!;
      c.place(kind, 10, 11, 0, 0, { w: 1, d: 1, floors: 1 });
      assert.equal(plotMaskOf(c, wide), 1 << 2);
    }

    // 4) L-shape of 2×2 plots: inner SE corner stays 0 until 4-way cluster fills it.
    {
      const c = new City(32);
      const nw = c.place(kind, 10, 10, 0, 0, { w: 2, d: 2, floors: 1 })!;
      const ne = c.place(kind, 12, 10, 1, 0, { w: 2, d: 2, floors: 1 })!;
      const sw = c.place(kind, 10, 12, 2, 0, { w: 2, d: 2, floors: 1 })!;
      assert.equal(plotMaskOf(c, nw), (1 << 2) | (1 << 3) | (1 << 6) | (1 << 7));
      assert.equal(plotMaskOf(c, ne), (1 << 4) | (1 << 5));
      assert.equal(plotMaskOf(c, sw), (1 << 0) | (1 << 1));

      const se = c.place(kind, 12, 12, 3, 0, { w: 2, d: 2, floors: 1 })!;
      assert.equal(plotMaskOf(c, nw), (1 << 2) | (1 << 3) | (1 << 6) | (1 << 7) | (1 << 11));
      assert.equal(plotMaskOf(c, se), (1 << 0) | (1 << 1) | (1 << 4) | (1 << 5) | (1 << 8));
    }

    // 5) Screenshot topology: 1×2 + stacked 1×1s + 1×2.
    {
      const c = new City(32);
      const left = c.place(kind, 10, 10, 2, 0, { w: 1, d: 2, floors: 1 })!;
      const topMid = c.place(kind, 11, 10, 2, 1, { w: 1, d: 1, floors: 1 })!;
      const botMid = c.place(kind, 11, 11, 3, 0, { w: 1, d: 1, floors: 1 })!;
      const right = c.place(kind, 12, 10, 3, 0, { w: 1, d: 2, floors: 1 })!;
      assert.equal(plotMaskOf(c, left), (1 << 4) | (1 << 5));
      assert.equal(plotMaskOf(c, topMid), (1 << 1) | (1 << 2) | (1 << 3) | (1 << 6) | (1 << 7));
      assert.equal(plotMaskOf(c, botMid), (1 << 0) | (1 << 2) | (1 << 3) | (1 << 4) | (1 << 5));
      assert.equal(plotMaskOf(c, right), (1 << 2) | (1 << 3));
    }
  }
});

test('artKey keeps legacy key for isolated farm/forest plots, separates masked plots, and ignores plotMask on other kinds', () => {
  for (const kind of KINDS) {
    const base = { kind, w: 2, d: 2, floors: 1, color: 2, variant: 0 } as const;
    assert.equal(artKey(base, 'autumn'), artKey({ ...base, plotMask: 0 }, 'autumn'));
    assert.notEqual(artKey(base, 'autumn'), artKey({ ...base, plotMask: 1 }, 'autumn'));
    assert.notEqual(artKey({ ...base, plotMask: 1 }, 'autumn'), artKey({ ...base, plotMask: 2 }, 'autumn'));
  }

  const nonPlot = { kind: 'home', w: 2, d: 2, floors: 2, color: 1, variant: 0 } as const;
  assert.equal(artKey(nonPlot, 'autumn'), artKey({ ...nonPlot, plotMask: 15 }, 'autumn'));
});

test('drawBuilding renders farm and forest adjacency variants across all seasons with bleed bounds and omitted interior strokes', () => {
  for (const kind of KINDS) {
    const configs: Array<{ name: string; w: number; d: number; variant: number; plotMask: PlotMask }> = [
      { name: 'isolated-2x2-v0', w: 2, d: 2, variant: 0, plotMask: 0 },
      { name: 'isolated-2x2-v1', w: 2, d: 2, variant: 1, plotMask: 0 },
      { name: 'full-2x2-v0', w: 2, d: 2, variant: 0, plotMask: fullPlotMask(kind, 2, 2) },
      { name: 'full-2x2-v1', w: 2, d: 2, variant: 1, plotMask: fullPlotMask(kind, 2, 2) },
      { name: 'partial-1x2', w: 1, d: 2, variant: 0, plotMask: 1 << 4 },
      { name: 'l-shape-nw', w: 2, d: 2, variant: 0, plotMask: (1 << 2) | (1 << 3) | (1 << 6) | (1 << 7) },
      { name: 't-junction-1x1', w: 1, d: 1, variant: 1, plotMask: (1 << 1) | (1 << 2) | (1 << 3) },
    ];

    for (const season of SEASONS) {
      for (const cfg of configs) {
        const art = drawBuilding({
          kind,
          w: cfg.w,
          d: cfg.d,
          floors: 1,
          color: 2,
          variant: cfg.variant,
          plotMask: cfg.plotMask,
        }, season);
        const bb = art.g.getLocalBounds();
        assert.ok(bb.width > 0 && bb.height > 0, `${kind} ${cfg.name} (${season}) has non-empty bounds`);
        art.g.destroy();
        art.glow.destroy();
        for (const f of art.flags) f.destroy();
      }
    }
  }

  // Farm: surrounded 2×2 expands across [0, 2.04] × [0, 2.04] and drops borders + fence.
  const isoFarm = drawBuilding({ kind: 'farm', w: 2, d: 2, floors: 1, color: 2, variant: 0, plotMask: 0 }, 'summer');
  const fullFarm = drawBuilding({ kind: 'farm', w: 2, d: 2, floors: 1, color: 2, variant: 0, plotMask: fullPlotMask('farm', 2, 2) }, 'summer');
  try {
    const isoBounds = isoFarm.g.getLocalBounds();
    const fullBounds = fullFarm.g.getLocalBounds();
    assert.ok(fullBounds.x <= iso(0, 2.04).x + 0.01 && fullBounds.x < isoBounds.x, 'full farm extends left to bleed edge');
    assert.ok(fullBounds.x + fullBounds.width >= iso(2.04, 0).x - 0.01 && fullBounds.x + fullBounds.width > isoBounds.x + isoBounds.width, 'full farm extends right to bleed edge');
    assert.ok(fullBounds.y + fullBounds.height >= iso(2.04, 2.04).y - 0.01 && fullBounds.y + fullBounds.height > isoBounds.y + isoBounds.height, 'full farm extends down to SE bleed corner');
    assert.ok(fullBounds.y >= -0.01 && fullBounds.y <= 0.01, 'full farm starts at y=0 with no fence posts above');
    assert.ok(
      fullFarm.g.context.instructions.length < isoFarm.g.context.instructions.length,
      `surrounded farm drops borders & fence (${fullFarm.g.context.instructions.length} < ${isoFarm.g.context.instructions.length})`,
    );
  } finally {
    isoFarm.g.destroy();
    isoFarm.glow.destroy();
    for (const f of isoFarm.flags) f.destroy();
    fullFarm.g.destroy();
    fullFarm.glow.destroy();
    for (const f of fullFarm.flags) f.destroy();
  }

  // Forest: surrounded 2×2 extends bottom ground corner to SE bleed and drops exactly the 4 outer border strokes.
  const isoForest = drawBuilding({ kind: 'forest', w: 2, d: 2, floors: 1, color: 1, variant: 0, plotMask: 0 }, 'autumn');
  const fullForest = drawBuilding({ kind: 'forest', w: 2, d: 2, floors: 1, color: 1, variant: 0, plotMask: fullPlotMask('forest', 2, 2) }, 'autumn');
  try {
    const isoBounds = isoForest.g.getLocalBounds();
    const fullBounds = fullForest.g.getLocalBounds();
    assert.ok(fullBounds.x <= iso(0, 2.04).x + 0.01 && fullBounds.x < isoBounds.x, 'full forest extends left to bleed edge');
    assert.ok(fullBounds.x + fullBounds.width >= iso(2.04, 0).x - 0.01 && fullBounds.x + fullBounds.width > isoBounds.x + isoBounds.width, 'full forest extends right to bleed edge');
    assert.ok(fullBounds.y + fullBounds.height >= iso(2.04, 2.04).y - 0.01 && fullBounds.y + fullBounds.height > isoBounds.y + isoBounds.height, 'full forest extends down to SE bleed corner');
    assert.equal(
      strokeCount(isoForest) - strokeCount(fullForest),
      4,
      'surrounded forest omits exactly the 4 outer border strokes while keeping trees and logs intact',
    );
  } finally {
    isoForest.g.destroy();
    isoForest.glow.destroy();
    for (const f of isoForest.flags) f.destroy();
    fullForest.g.destroy();
    fullForest.glow.destroy();
    for (const f of fullForest.flags) f.destroy();
  }
});

const fieldsIn = (c: City) => {
  const looks = plotLooks(c);
  return (x: number, y: number) => looks.get(c.at(x, y)!.id)!.field;
};

test('plotLooks gives adjacent same-kind plots the oldest plot\'s crop and one mark per field', () => {
  const c = new City(40);
  for (let x = 4; x < 12; x += 2) c.place('farm', x, 4, x, 0, { w: 2, d: 2, floors: 1 });
  c.place('forest', 12, 4, 3, 1, { w: 2, d: 2, floors: 1 });
  const field = fieldsIn(c);
  for (let x = 4; x < 12; x += 2) assert.equal(field(x, 4).color, 4, 'every plot takes the oldest plot\'s crop');
  assert.equal([4, 6, 8, 10].filter(x => field(x, 4).mark).length, 1, 'a 16-tile field has one mark');
  assert.ok(field(4, 4).mark, 'the mark sits on the back-most plot');
  assert.deepEqual(field(12, 4), { color: 3, variant: 1, mark: true }, 'a forest beside farms is its own field');

  for (let x = 4; x < 12; x += 2) c.place('farm', x, 6, 1, 0, { w: 2, d: 2, floors: 1 });
  const bigger = fieldsIn(c);
  assert.equal(bigger(10, 6).color, 4, 'a plot joining a field takes its crop');
  assert.equal([4, 6, 8, 10].flatMap(x => [bigger(x, 4), bigger(x, 6)]).filter(f => f.mark).length, 2, 'a 32-tile field has two marks');
});

test('plotLooks splits a field at a gap or a demolished plot', () => {
  const c = new City(40);
  const ids = [4, 6, 8].map(x => c.place('farm', x, 4, x, 0, { w: 2, d: 2, floors: 1 })!.id);
  c.place('farm', 4, 7, 2, 0, { w: 2, d: 2, floors: 1 });
  let field = fieldsIn(c);
  assert.equal(field(8, 4).color, 4);
  assert.equal(field(4, 7).color, 2, 'a plot across a gap keeps its own crop');
  c.remove(ids[1]);
  field = fieldsIn(c);
  assert.equal(field(4, 4).color, 4, 'the half with the oldest plot keeps its crop');
  assert.equal(field(8, 4).color, 8, 'the other half takes its own oldest plot\'s crop');
  assert.ok(field(8, 4).mark, 'each half gets its own mark');
});

test('a farm plot without the field mark draws less than the one with it, and keys apart', () => {
  const look = { kind: 'farm' as const, w: 2, d: 2, floors: 1, color: 0, variant: 0, plotMask: 0 };
  const marked = drawBuilding({ ...look, field: { color: 0, variant: 0, mark: true } }, 'summer');
  const bare = drawBuilding({ ...look, field: { color: 0, variant: 0, mark: false } }, 'summer');
  assert.ok(bare.g.context.instructions.length < marked.g.context.instructions.length, 'unmarked plot drops the scarecrow');
  assert.notEqual(artKey({ ...look, field: { color: 0, variant: 0, mark: false } }, 'summer'), artKey({ ...look, field: { color: 0, variant: 0, mark: true } }, 'summer'));
  assert.notEqual(artKey({ ...look, field: { color: 3, variant: 0, mark: true } }, 'summer'), artKey({ ...look, field: { color: 0, variant: 0, mark: true } }, 'summer'), 'field crop is part of the key');
});
