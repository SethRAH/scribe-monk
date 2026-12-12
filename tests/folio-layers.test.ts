/**
 * Folio layers (core/folio.ts, core/hide.ts, the blocks' `inFolio.hide`):
 * list order is draw order, the last block on top; each block covers the
 * blocks beneath it with its rect plus anything it draws outside it, and
 * what is under a cover is not drawn. Pure geometry, no clip paths.
 *
 * Covered: byte-identity with main where nothing is hidden (a corpus,
 * tests/fixtures/folio-output-main.json from main's code); the generic cut
 * (cut ends on the cover's edge, lines on an edge kept, dash phase kept,
 * curves and text); the plait's whole-tile hiding (HIDE_MIN_OVERLAP at 0.49
 * and 0.51 mm, no ink inside a hidden tile, visible tiles' gaps unchanged,
 * corner gaps rebuilt, the border tracing holes); the ruling's cuts (no ink
 * inside a cover, segments outside unchanged, a baseline on a cover's edge
 * kept, extenders outside the rect cut); covers including ink outside a
 * rect; swapping two blocks swaps which is hidden; the warnings; the
 * owner's example (a page-filling plait under an offset ruling).
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { plait } from '../src/blocks/plait.ts';
import { ruling } from '../src/blocks/ruling.ts';
import type { BlockType } from '../src/core/block.ts';
import type { PathShape, Seg, Shape } from '../src/core/draw.ts';
import { FOLIO_COPY } from '../src/core/folio-copy.ts';
import { folioLayout, folioWarnings, lookupIn, parseFolio, type Folio, type FolioBlock, type PlacedBlock, type Rect } from '../src/core/folio.ts';
import { clipRect, signedArea2, type Polygon } from '../src/core/geom.ts';
import { cutShapes, insideCover, visibleIntervals, type CoverRect } from '../src/core/hide.ts';
import { PAGE_DEFAULTS, type PageSettings } from '../src/core/page.ts';
import { plaitParams, type PlaitBlockParams } from '../src/core/plait-params.ts';
import { buildGaps, HIDE_MIN_OVERLAP, hiddenTiles, plaitHide, plaitShapes, type PlaitParams, type PlaitStyle } from '../src/core/plait.ts';
import type { RulingParams } from '../src/core/ruling-params.ts';
import { ASC_DESC_DASH, rulingLines } from '../src/core/ruling.ts';
import { folioSvg } from '../src/render/folio-output.ts';
import { folioOutputCorpus } from './fixtures/folio-output-corpus.mjs';
import { mulberry32 } from './fixtures/folio-load-corpus.mjs';

const lookup = lookupIn([plait, ruling] as BlockType<unknown>[]);
const page: PageSettings = { ...PAGE_DEFAULTS, unit: 'mm' };
const R = ruling.defaults();

const folio = (blocks: FolioBlock[]): Folio => ({ margins: { kind: 'canon' }, blocks: blocks.map((b, i) => ({ ...b, id: `b${i + 1}` })) });
const fb = (type: 'plait' | 'ruling', rect: FolioBlock['rect'], params?: unknown, anchor: FolioBlock['anchor'] = 'page'): FolioBlock => {
  const block = type === 'plait' ? plait : ruling;
  return { id: '', type, anchor: rect === 'textblock' ? 'text' : anchor, rect, params: params ?? (block as BlockType<unknown>).resolve(block.defaults()) };
};
/** Did the blocks above hide something of this block (its shapes differ from its own drawing)? */
const layered = (pb: PlacedBlock): boolean =>
  !pb.errors.length && JSON.stringify(pb.shapes) !== JSON.stringify((pb.block.inFolio?.shapes ?? pb.block.shapes)(pb.params, pb.box));
/** cutShapes / plaitHide with null (nothing hidden) read as "the same shapes". */
const cut = (s: readonly Shape[], c: readonly CoverRect[]) => cutShapes(s, c) ?? { shapes: [...s], all: false };
const hideP = (p: PlaitParams, st: PlaitStyle, c: readonly CoverRect[]) => plaitHide(p, st, c) ?? { shapes: plaitShapes(p, st), all: false };
const rulingHide = (p: RulingParams, box: { w: number; h: number }, c: readonly CoverRect[]) => {
  const shapes = ruling.inFolio!.shapes!(p, box);
  return ruling.inFolio!.hide!(p, box, c, shapes) ?? { shapes, all: false };
};

const plaitP = (o: Partial<PlaitBlockParams> = {}): PlaitBlockParams => plait.resolve({ ...plait.resolve(plait.defaults()), sizeBy: 'tile', ...o });

/** Straight segments of the path shapes, [x0, y0, x1, y1] (Z closes). */
function segsOf(shapes: readonly Shape[]): [number, number, number, number][] {
  const out: [number, number, number, number][] = [];
  for (const s of shapes) {
    if (s.kind !== 'path') continue;
    let start: [number, number] | null = null;
    let cur: [number, number] | null = null;
    for (const g of s.segs) {
      if (g.op === 'M') start = cur = [g.x, g.y];
      else if (g.op === 'L') {
        out.push([cur![0], cur![1], g.x, g.y]);
        cur = [g.x, g.y];
      } else if (g.op === 'Z') {
        if (cur![0] !== start![0] || cur![1] !== start![1]) out.push([cur![0], cur![1], start![0], start![1]]);
        cur = start;
      }
    }
  }
  return out;
}

/** Closed polygons of a path's segs. */
const polysOf = (segs: readonly Seg[]): Polygon[] => {
  const out: Polygon[] = [];
  for (const g of segs) {
    if (g.op === 'M') out.push([[g.x, g.y]]);
    else if (g.op === 'L') out[out.length - 1]!.push([g.x, g.y]);
  }
  return out;
};

const areaIn = (polys: readonly Polygon[], x0: number, y0: number, x1: number, y1: number): number =>
  polys.reduce((s, p) => s + Math.abs(signedArea2(clipRect(p, x0, y0, x1, y1))) / 2, 0);

// ------------------------------------------------------------------ byte-identity

describe('nothing hidden: output is byte-identical to main', () => {
  const golden = JSON.parse(readFileSync(new URL('./fixtures/folio-output-main.json', import.meta.url), 'utf8')) as {
    cases: { sha256: string; length: number }[];
  };

  it('a corpus of folios (apart, touching, or overlapping by a sliver): wherever no block is hidden in part, the SVG equals main’s', () => {
    const corpus = folioOutputCorpus();
    expect(golden.cases).toHaveLength(corpus.length);
    let same = 0;
    corpus.forEach(({ page: pg, folio: raw }, n) => {
      const { folio: f } = parseFolio(raw, lookup);
      const L = folioLayout(f, pg, lookup);
      if (L.blocks.some(layered)) return;
      const svg = folioSvg(f, L, pg, 'file');
      expect({ n, sha256: createHash('sha256').update(svg).digest('hex'), length: svg.length }).toEqual({ n, ...golden.cases[n] });
      same++;
    });
    expect(same).toBeGreaterThan(corpus.length * 0.6);
  });

  it('covers that hide nothing give the same shapes: a plait under a sliver, a ruling under a touching block', () => {
    const p = plaitP({ tw: 10, th: 10, cols: 4, rows: 3 });
    const shapes = plait.shapes(p, plait.size(p));
    // Null: nothing hidden, so the folio keeps the shapes it has (nothing rebuilt or compared).
    expect(plait.inFolio!.hide!(p, plait.size(p), [{ x: 39.6, y: 0, w: 20, h: 30 }], shapes)).toBeNull();
    const box = { w: 100, h: 60 };
    const rs = ruling.inFolio!.shapes!(R, box);
    expect(ruling.inFolio!.hide!(R, box, [{ x: 100, y: -20, w: 30, h: 100 }], rs)).toBeNull();
  });
});


describe('nothing hidden: nothing rebuilt (speed)', () => {
  // A 200 × 200 plait of 1 mm tiles on A3 under a small block that hides no tile (it sits on one tile by a sliver).
  const big = plaitP({ tw: 1, th: 1, cols: 200, rows: 200, cord: 0.3 });
  const a3: PageSettings = { ...page, paper: 'a3' };
  const blocks = [fb('plait', { x: 40, y: 40, w: 200, h: 200 }, big), fb('ruling', { x: 239.6, y: 100, w: 30, h: 30 })];

  it('the folio keeps the very shapes the block drew (one drawing, same array), and the SVG equals the no-hide one', () => {
    // The same arrangement on a 50 × 50 grid: what is checked doesn't depend on the size, and the full-size
    // SVGs (two layouts, two 40 000-tile SVGs) took this past the 5 s timeout under full parallel runs.
    const blocks = [fb('plait', { x: 40, y: 40, w: 50, h: 50 }, plaitP({ tw: 1, th: 1, cols: 50, rows: 50, cord: 0.3 })), fb('ruling', { x: 89.6, y: 60, w: 30, h: 30 })];
    let calls = 0;
    let drawn: Shape[] | null = null;
    const counted = {
      ...plait,
      shapes: (p: PlaitBlockParams, box: { w: number; h: number }) => {
        calls++;
        return (drawn = plait.shapes(p, box));
      },
    };
    const L = folioLayout(folio(blocks), a3, lookupIn([counted, ruling] as BlockType<unknown>[]));
    expect(calls).toBe(1);
    expect(L.blocks[0]!.shapes).toBe(drawn);
    expect(L.blocks[0]!.hidden).toBe(false);
    const flat = lookupIn([{ ...plait, inFolio: undefined }, ruling] as BlockType<unknown>[]);
    const f = folio(blocks);
    expect(folioSvg(f, L, a3, 'file')).toBe(folioSvg(f, folioLayout(f, a3, flat), a3, 'file'));
  });

  it('timing budget: layout with hiding costs little more than without (was ~4× before)', () => {
    const flat = lookupIn([{ ...plait, inFolio: undefined }, ruling] as BlockType<unknown>[]);
    const f = folio(blocks);
    const time = (lk: typeof lookup) => {
      const ts: number[] = [];
      for (let k = 0; k < 3; k++) {
        const t0 = performance.now();
        folioLayout(f, a3, lk);
        ts.push(performance.now() - t0);
      }
      return ts.sort((x, y) => x - y)[1]!;
    };
    folioLayout(f, a3, lookup); // warm up
    const without = time(flat);
    const withHide = time(lookup);
    expect(withHide).toBeLessThan(without * 1.5 + 20);
  }, 60_000);
});

// ------------------------------------------------------------------ generic cut

describe('cutShapes (core/hide.ts)', () => {
  const line = (segs: [number, number, number, number][], dash?: number[]): PathShape => ({
    kind: 'path',
    segs: segs.flatMap(([a, b, c, d]): Seg[] => [
      { op: 'M', x: a, y: b },
      { op: 'L', x: c, y: d },
    ]),
    style: { fill: null, stroke: [0, 0, 0], width: 0.2, ...(dash ? { dash } : {}) },
  });

  it('cuts a line at the cover’s edges exactly; pieces outside unchanged', () => {
    const { shapes, all } = cut([line([[0, 5, 100, 5]])], [{ x: 30, y: 0, w: 20, h: 10 }]);
    expect(all).toBe(false);
    expect(segsOf(shapes)).toEqual([
      [0, 5, 30, 5],
      [50, 5, 100, 5],
    ]);
  });

  it('a line lying on a cover’s edge (within EPS) is kept; one a hair inside is cut', () => {
    const s = [line([[0, 10, 100, 10]])];
    expect(cutShapes(s, [{ x: 30, y: 0, w: 20, h: 10 }])).toBeNull();
    expect(cutShapes(s, [{ x: 30, y: 10, w: 20, h: 10 }])).toBeNull();
    expect(cutShapes(s, [{ x: 30, y: 10 - 1e-9 / 2, w: 20, h: 10 }])).toBeNull();
    expect(segsOf(cut(s, [{ x: 30, y: 0, w: 20, h: 10 + 1e-6 }]).shapes)).toHaveLength(2);
  });

  it('several covers, overlapping each other: one cut per hidden stretch', () => {
    const covers = [
      { x: 10, y: 0, w: 20, h: 10 },
      { x: 25, y: 0, w: 20, h: 10 },
      { x: 70, y: 0, w: 10, h: 10 },
    ];
    expect(visibleIntervals(0, 5, 100, 5, covers)).toEqual([
      [0, 0.1],
      [0.45, 0.7],
      [0.8, 1],
    ]);
    expect(visibleIntervals(0, 5, 100, 5, [{ x: 0, y: 0, w: 100, h: 10 }])).toEqual([]);
  });

  it('a dashed line keeps its dash phase: the partial dash is drawn solid, then dashes restart on the period grid', () => {
    // Dash [2, 1.5], period 3.5 from x = 0. Cover 0..10.7: the piece starts at 10.7, phase 10.7 − 10.5 = 0.2,
    // inside a dash: solid 10.7..12.5, then dashed from 14 (the next period boundary).
    const { shapes } = cut([line([[0, 0, 50, 0]], [...ASC_DESC_DASH])], [{ x: -1, y: -1, w: 11.7, h: 2 }]);
    const dashed = shapes.find((s) => s.kind === 'path' && s.style.dash) as PathShape;
    const solid = shapes.find((s) => s.kind === 'path' && !s.style.dash) as PathShape;
    const near = (segs: number[][], want: number[][]) => segs.forEach((s, m) => s.forEach((v, k) => expect(v).toBeCloseTo(want[m]![k]!, 9)));
    near(segsOf([dashed]), [[14, 0, 50, 0]]);
    near(segsOf([solid]), [[10.7, 0, 12.5, 0]]);
    // Starting in a gap: no solid piece, dashes from the boundary.
    const gap = cut([line([[0, 0, 50, 0]], [2, 1.5])], [{ x: -1, y: -1, w: 13.8, h: 2 }]).shapes;
    expect(gap).toHaveLength(1);
    near(segsOf(gap), [[14, 0, 50, 0]]);
    // Starting on the boundary: one dashed piece.
    const on = cut([line([[0, 0, 50, 0]], [2, 1.5])], [{ x: -1, y: -1, w: 8, h: 2 }]).shapes;
    expect(on).toHaveLength(1);
    near(segsOf(on), [[7, 0, 50, 0]]);
  });

  it('dash phase is carried along a subpath: a cut on the second leg of a dashed polyline keeps the pattern', () => {
    // M(0,0) L(10,0) L(10,20), dash [2, 1.5] (period 3.5). The second leg starts 10 mm along (phase 3: in a gap).
    // Cover y 0..5.5 across the corner: the visible piece starts at (10, 5.5), 15.5 mm along: phase 15.5 − 14 = 1.5,
    // in a dash: solid to 16 (10, 6), then dashed from 17.5 (10, 7.5).
    const poly: PathShape = {
      kind: 'path',
      segs: [
        { op: 'M', x: 0, y: 0 },
        { op: 'L', x: 10, y: 0 },
        { op: 'L', x: 10, y: 20 },
      ],
      style: { fill: null, stroke: [0, 0, 0], width: 0.2, dash: [2, 1.5] },
    };
    const h = cutShapes([poly], [{ x: 5, y: -1, w: 10, h: 6.5 }])!;
    const dashed = segsOf(h.shapes.filter((s) => s.kind === 'path' && s.style.dash));
    const solid = segsOf(h.shapes.filter((s) => s.kind === 'path' && !s.style.dash));
    const near = (got: number[][], want: number[][]) => {
      expect(got).toHaveLength(want.length);
      got.forEach((s, m) => s.forEach((v, k) => expect(v).toBeCloseTo(want[m]![k]!, 9)));
    };
    // First leg: 0..5 visible, from the subpath's start (phase 0): dashed as it was.
    near(dashed, [
      [0, 0, 5, 0],
      [10, 7.5, 10, 20],
    ]);
    near(solid, [[10, 5.5, 10, 6]]);
  });

  it('curves are never cut (kept whole, as the same object), even inside a cover', () => {
    const curve: PathShape = {
      kind: 'path',
      segs: [
        { op: 'M', x: 0, y: 0 },
        { op: 'C', x1: 5, y1: 5, x2: 10, y2: 5, x: 15, y: 0 },
        { op: 'L', x: 30, y: 0 },
      ],
      style: { fill: null, stroke: [0, 0, 0], width: 0.2 },
    };
    expect(cutShapes([curve], [{ x: -10, y: -10, w: 100, h: 100 }])).toBeNull();
  });

  it('text inside a cover is dropped, outside or on its edge kept; a filled path is dropped only when wholly inside one', () => {
    const t = (x: number, y: number): Shape => ({ kind: 'text', x, y, text: 'A', size: 7, color: [0, 0, 0] });
    const c = [{ x: 0, y: 0, w: 10, h: 10 }];
    expect(cut([t(5, 5), t(10, 5), t(15, 5)], c).shapes).toEqual([t(10, 5), t(15, 5)]);
    const fill = (x: number): PathShape => ({ kind: 'path', segs: [{ op: 'M', x, y: 2 }, { op: 'L', x: x + 3, y: 2 }, { op: 'L', x: x + 3, y: 5 }, { op: 'Z' }], style: { fill: [0, 0, 0], stroke: null, width: 0 } });
    expect(cut([fill(2)], c).shapes).toEqual([]);
    expect(cut([fill(8)], c).shapes).toEqual([fill(8)]);
  });

  it('all: something was drawn and nothing is left', () => {
    expect(cut([line([[1, 1, 9, 9]])], [{ x: 0, y: 0, w: 10, h: 10 }])).toEqual({ shapes: [], all: true });
    expect(cutShapes([], [{ x: 0, y: 0, w: 10, h: 10 }])).toBeNull();
    expect(cutShapes([line([[1, 1, 9, 9]])], [])).toBeNull();
  });
});

// ------------------------------------------------------------------ plait

describe('plait: whole tiles hidden', () => {
  const P: PlaitParams = { tw: 10, th: 8, cols: 5, rows: 4, cord: 1.5 };
  const S: PlaitStyle = { shade: 165, outline: true, tiles: true };

  it(`a tile is hidden when a cover overlaps it by more than ${HIDE_MIN_OVERLAP} mm in both directions: 0.49 no, 0.51 yes`, () => {
    const hid = (c: CoverRect) => hiddenTiles(P, [c]);
    // Cover reaching 0.49 / 0.51 mm into tile (2, 1) from its top-left corner (x 20, y 8).
    expect(hid({ x: 0, y: 0, w: 20.49, h: 8.49 })?.[1 * 5 + 2] ?? 0).toBe(0);
    expect(hid({ x: 0, y: 0, w: 20.51, h: 8.51 })![1 * 5 + 2]).toBe(1);
    // Enough one way, a sliver the other: not hidden.
    expect(hid({ x: 0, y: 0, w: 20.51, h: 8.49 })?.[1 * 5 + 2] ?? 0).toBe(0);
    expect(hid({ x: 0, y: 0, w: 20.49, h: 8.51 })?.[1 * 5 + 2] ?? 0).toBe(0);
    // From the other side too.
    expect(hid({ x: 29.51, y: 15.51, w: 10, h: 10 })?.[1 * 5 + 2] ?? 0).toBe(0);
    expect(hid({ x: 29.49, y: 15.49, w: 10, h: 10 })![1 * 5 + 2]).toBe(1);
    // Touching edges hide nothing at all.
    expect(hid({ x: 50, y: 0, w: 10, h: 10 })).toBeNull();
    expect(hid({ x: 20.49, y: 0, w: 0, h: 32 })).toBeNull();
  });

  it('a tile narrower than the threshold is still hidden by a cover right across it', () => {
    const tiny: PlaitParams = { tw: 0.4, th: 0.4, cols: 3, rows: 3, cord: 0.1 };
    expect(hiddenTiles(tiny, [{ x: 0, y: 0, w: 0.4, h: 0.4 }])![0]).toBe(1);
  });

  it('random covers: no drawn point inside a hidden tile; each visible tile’s gaps cover the same area as today', () => {
    // Every point and tile of every run is checked; failures are collected and asserted once
    // (an expect per point took this near the 5 s timeout under full parallel runs).
    const rand = mulberry32(42);
    const bad: string[] = [];
    for (let n = 0; n < 150; n++) {
      const p: PlaitParams = { tw: 3 + rand() * 12, th: 3 + rand() * 12, cols: 1 + Math.floor(rand() * 7), rows: 1 + Math.floor(rand() * 7), cord: 0 };
      p.cord = rand() * 0.9 * Math.min(p.tw, p.th) * 0.7;
      const gw = p.tw * p.cols;
      const gh = p.th * p.rows;
      const covers = Array.from({ length: 1 + Math.floor(rand() * 3) }, () => ({ x: (rand() - 0.2) * gw, y: (rand() - 0.2) * gh, w: rand() * gw * 0.6, h: rand() * gh * 0.6 }));
      const { shapes, all } = hideP(p, S, covers);
      const hidden = hiddenTiles(p, covers);
      if (!hidden) {
        expect(shapes).toEqual(plaitShapes(p, S));
        continue;
      }
      expect(all).toBe(hidden.every((h) => h === 1));
      const inHidden = (x: number, y: number) => {
        const i = Math.floor(x / p.tw);
        const j = Math.floor(y / p.th);
        return (
          i >= 0 && j >= 0 && i < p.cols && j < p.rows && hidden[j * p.cols + i] === 1 &&
          x > i * p.tw + 1e-7 && x < (i + 1) * p.tw - 1e-7 && y > j * p.th + 1e-7 && y < (j + 1) * p.th - 1e-7
        );
      };
      for (const [x0, y0, x1, y1] of segsOf(shapes))
        for (const t of [0, 0.25, 0.5, 0.75, 1]) if (inHidden(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t)) bad.push(`run ${n}: ink in a hidden tile`);
      const gapPath = shapes.find((s) => s.kind === 'path' && s.style.fill) as PathShape | undefined;
      const now = gapPath ? polysOf(gapPath.segs) : [];
      const before = buildGaps(p);
      for (let j = 0; j < p.rows; j++)
        for (let i = 0; i < p.cols; i++) {
          const r = [i * p.tw, j * p.th, (i + 1) * p.tw, (j + 1) * p.th] as const;
          const want = hidden[j * p.cols + i] ? 0 : areaIn(before, ...r);
          const got = areaIn(now, ...r);
          if (!(Math.abs(got - want) < 5e-7)) bad.push(`run ${n}: tile ${i},${j} gap area ${got}, want ${want}`);
        }
    }
    expect(bad).toEqual([]);
  });

  it('corner gaps are rebuilt from their visible quadrants: 3 → a pentagon, 2 diagonal → two triangles, never a bow-tie', () => {
    const p: PlaitParams = { tw: 10, th: 10, cols: 2, rows: 2, cord: 1 };
    const fillOnly: PlaitStyle = { shade: 165, outline: false, tiles: false };
    const gapsAfter = (covers: CoverRect[]) => polysOf((hideP(p, fillOnly, covers).shapes[0] as PathShape).segs);
    // Hide the top-left tile: the centre corner (10, 10) keeps three quadrants.
    const one = gapsAfter([{ x: 0, y: 0, w: 10, h: 10 }]);
    const centre = one.filter((g) => g.some(([x, y]) => x === 10 && y === 10));
    expect(centre).toHaveLength(1);
    expect(centre[0]).toHaveLength(5);
    // Hide top-left and bottom-right: two triangles meeting only at the centre.
    const diag = gapsAfter([
      { x: 0, y: 0, w: 10, h: 10 },
      { x: 10, y: 10, w: 10, h: 10 },
    ]);
    const tris = diag.filter((g) => g.some(([x, y]) => x === 10 && y === 10));
    expect(tris.map((t) => t.length)).toEqual([3, 3]);
    // Same winding as the whole rhombi.
    const sign = Math.sign(signedArea2(buildGaps(p)[0]!));
    for (const g of [...one, ...diag]) expect(Math.sign(signedArea2(g))).toBe(sign);
  });

  it('tile lines run only between visible tiles; the border frames the hole (outer ring + hole ring), corners only', () => {
    const p: PlaitParams = { tw: 10, th: 10, cols: 3, rows: 3, cord: 1 };
    const { shapes } = hideP(p, { shade: null, outline: false, tiles: true }, [{ x: 10, y: 10, w: 10, h: 10 }]);
    const [lines, border] = shapes as PathShape[];
    expect(lines!.style.dash).toEqual([1, 1]);
    expect(segsOf([lines!]).sort()).toEqual(
      [
        [10, 0, 10, 10],
        [10, 20, 10, 30],
        [20, 0, 20, 10],
        [20, 20, 20, 30],
        [0, 10, 10, 10],
        [20, 10, 30, 10],
        [0, 20, 10, 20],
        [20, 20, 30, 20],
      ].sort(),
    );
    const rings = polysOf(border!.segs);
    expect(rings.map((r) => r.length).sort()).toEqual([4, 4]);
    expect(rings.flat().every(([x, y]) => [0, 10, 20, 30].includes(x) && [0, 10, 20, 30].includes(y))).toBe(true);
    // Two tiles touching only at a corner: two separate square rings.
    const pinch = hideP({ ...p, cols: 2, rows: 2 }, { shade: null, outline: false, tiles: true }, [
      { x: 10, y: 0, w: 10, h: 10 },
      { x: 0, y: 10, w: 10, h: 10 },
    ]).shapes;
    expect(polysOf((pinch.at(-1) as PathShape).segs).map((r) => r.length)).toEqual([4, 4]);
  });

  it('every tile hidden: nothing drawn, all', () => {
    expect(plaitHide(P, S, [{ x: -1, y: -1, w: 100, h: 100 }])).toEqual({ shapes: [], all: true });
  });
});

// ------------------------------------------------------------------ ruling

describe('ruling: lines cut completely under a cover', () => {
  const box = { w: 120, h: 80 };
  const P: RulingParams = { ...R, showAsc: true, showDesc: true, slant: true, bounds: true };

  it('random covers: no ink strictly inside a cover; segments no cover touches are unchanged', () => {
    const rand = mulberry32(7);
    const before = ruling.inFolio!.shapes!(P, box);
    const segs0 = segsOf(before);
    for (let n = 0; n < 200; n++) {
      const covers = Array.from({ length: 1 + Math.floor(rand() * 3) }, () => ({ x: rand() * 130 - 10, y: rand() * 100 - 15, w: rand() * 60, h: rand() * 40 }));
      const { shapes } = rulingHide(P, box, covers);
      const after = segsOf(shapes);
      for (const [x0, y0, x1, y1] of after)
        for (const t of [0.01, 0.5, 0.99]) expect(covers.some((c) => insideCover(c, x0 + (x1 - x0) * t, y0 + (y1 - y0) * t))).toBe(false);
      const key = (s: number[]) => s.join(',');
      const kept = new Set(after.map(key));
      for (const s of segs0) if (!visibleIntervals(...s, covers)) expect(kept.has(key(s))).toBe(true);
    }
  });

  it('a baseline on a cover’s bottom edge is kept (a later letter box snapped to line k); the waistline above is cut', () => {
    const { lines } = rulingLines(P, box, 'textblock');
    const k = lines[2]!;
    const cover = { x: 0, y: -20, w: 30, h: k.base + 20 };
    const after = segsOf(rulingHide(P, box, [cover]).shapes);
    expect(after.some(([x0, y0, , y1]) => y0 === k.base && y1 === k.base && x0 <= 0)).toBe(true);
    expect(after.some(([x0, y0, , y1]) => y0 === k.waist && y1 === k.waist && x0 < 30)).toBe(false);
    expect(after.some(([x0, y0]) => y0 === k.waist && x0 === 30)).toBe(true);
  });
});

// ------------------------------------------------------------------ folio layers

describe('folio: covers, order and warnings', () => {
  it('the owner’s example: a page-filling plait under a ruling offset to the top right', () => {
    const p = plaitP({ tw: 12, th: 12, cols: 14, rows: 18 });
    const r: Rect = { x: 80, y: 30, w: 100, h: 100 };
    const L = folioLayout(folio([fb('plait', { x: 10, y: 10, w: 196, h: 230 }, p), fb('ruling', r)]), page, lookup);
    const [pl, ru] = L.blocks;
    expect(layered(ru!)).toBe(false);
    expect(layered(pl!)).toBe(true);
    // No plait ink strictly inside the ruling's cover.
    for (const [x0, y0, x1, y1] of segsOf(pl!.shapes))
      for (const t of [0.01, 0.5, 0.99]) expect(insideCover(ru!.cover!, pl!.x + x0 + (x1 - x0) * t, pl!.y + y0 + (y1 - y0) * t)).toBe(false);
    // The plait still shows along the left and bottom: its ink reaches its own corners.
    expect(pl!.ink!.x).toBeCloseTo(pl!.x, 9);
    expect(pl!.ink!.y + pl!.ink!.h).toBeCloseTo(pl!.y + 216, 9);
    expect(folioWarnings(L, 'mm').filter((w) => w.includes('overlap') || w.includes('hidden'))).toEqual([]);
  });

  it('a cover is the rect plus ink outside it: a ruling’s ascenders above its rect hide plait tiles under them', () => {
    const p = plaitP({ tw: 10, th: 10, cols: 10, rows: 10 });
    const showAsc = { ...R, showAsc: true };
    // Ruling rect starts at the plait's row 3; its first ascender line hangs above it into row 2.
    const L = folioLayout(folio([fb('plait', { x: 50, y: 40, w: 100, h: 100 }, p), fb('ruling', { x: 50, y: 70, w: 100, h: 50 }, showAsc)]), page, lookup);
    const [pl, ru] = L.blocks;
    expect(ru!.ink!.y).toBeLessThan(ru!.rect.y);
    expect(ru!.cover).toEqual({ x: ru!.rect.x, y: ru!.ink!.y, w: ru!.rect.w, h: ru!.rect.y + ru!.rect.h - ru!.ink!.y });
    const covers = [{ x: ru!.cover!.x - pl!.x, y: ru!.cover!.y - pl!.y, w: ru!.cover!.w, h: ru!.cover!.h }];
    const hid = hiddenTiles(plaitParams(p), covers)!;
    expect(hid[2 * 10 + 0]).toBe(1); // row 2: under the ascenders only
  });

  it('a lower ruling’s extenders outside its rect are cut too (covers meet its ink, not just its box)', () => {
    const showAsc = { ...R, showAsc: true };
    const low: Rect = { x: 40, y: 80, w: 100, h: 60 };
    const L = folioLayout(folio([fb('ruling', low, showAsc), fb('plait', { x: 30, y: 40, w: 120, h: 100 }, plaitP({ tw: 12, th: 12, cols: 10, rows: 5 }))]), page, lookup);
    const [ru, pl] = L.blocks;
    // The plait covers 40..100 down the page; the ruling's first ascender line (above y 80) is under it.
    expect(rulingLines(showAsc, { w: low.w, h: low.h }, 'textblock').lines[0]!.asc).toBeLessThan(0);
    for (const [x0, y0, x1, y1] of segsOf(ru!.shapes))
      for (const t of [0.01, 0.5, 0.99]) expect(insideCover(pl!.cover!, ru!.x + x0 + (x1 - x0) * t, ru!.y + y0 + (y1 - y0) * t)).toBe(false);
  });

  it('swapping two overlapping blocks swaps which is hidden', () => {
    const p = plaitP({ tw: 10, th: 10, cols: 6, rows: 6 });
    const a = fb('plait', { x: 40, y: 40, w: 60, h: 60 }, p);
    const b = fb('ruling', { x: 70, y: 70, w: 60, h: 60 });
    const L1 = folioLayout(folio([a, b]), page, lookup);
    const L2 = folioLayout(folio([b, a]), page, lookup);
    expect(L1.blocks.map(layered)).toEqual([true, false]);
    expect(L2.blocks.map(layered)).toEqual([true, false]);
    expect(L1.blocks[1]!.shapes).toEqual(ruling.inFolio!.shapes!(R, { w: 60, h: 60 }));
    expect(L2.blocks[1]!.shapes).toEqual(plait.shapes(p, plait.size(p)));
  });

  it('completely hidden: a warning naming the block (every tile hidden / no ruling segment left), and no overlap warning', () => {
    const p = plaitP({ tw: 10, th: 10, cols: 3, rows: 3 });
    const L = folioLayout(folio([fb('plait', { x: 60, y: 60, w: 30, h: 30 }, p), fb('ruling', { x: 50, y: 50, w: 60, h: 60 })]), page, lookup);
    expect(L.blocks[0]!.hidden).toBe(true);
    expect(L.blocks[0]!.shapes).toEqual([]);
    expect(L.blocks[0]!.cover).toEqual(L.blocks[0]!.rect);
    expect(folioWarnings(L, 'mm')).toEqual([FOLIO_COPY.hidden(FOLIO_COPY.name(0, plait.tab))]);
    const L2 = folioLayout(folio([fb('ruling', { x: 60, y: 60, w: 40, h: 30 }, { ...R, showAsc: false, showDesc: false }), fb('plait', { x: 40, y: 40, w: 100, h: 100 }, plaitP({ tw: 10, th: 10, cols: 10, rows: 10 }))]), page, lookup);
    expect(L2.blocks[0]!.hidden).toBe(true);
    expect(folioWarnings(L2, 'mm')).toContain(FOLIO_COPY.hidden(FOLIO_COPY.name(0, ruling.tab)));
  });

  it('a block with errors gives no cover; one without hide is drawn whole, with the overlap warning', () => {
    const bad = { ...R, nib: -1 };
    const p = plaitP({ tw: 10, th: 10, cols: 4, rows: 4 });
    const L = folioLayout(folio([fb('plait', { x: 40, y: 40, w: 40, h: 40 }, p), fb('ruling', { x: 40, y: 40, w: 40, h: 40 }, bad)]), page, lookup);
    expect(L.blocks[1]!.cover).toBeNull();
    expect(layered(L.blocks[0]!)).toBe(false);
    const flat = lookupIn([{ ...plait, inFolio: undefined }, ruling] as BlockType<unknown>[]);
    const L2 = folioLayout(folio([fb('plait', { x: 40, y: 40, w: 40, h: 40 }, p), fb('ruling', { x: 60, y: 60, w: 40, h: 40 })]), page, flat);
    expect(L2.blocks[0]!.shapes).toEqual(plait.shapes(p, plait.size(p)));
    expect(folioWarnings(L2, 'mm')).toContain(FOLIO_COPY.overlap(FOLIO_COPY.name(0, plait.tab), FOLIO_COPY.name(1, ruling.tab)));
  });

  it('off page and near the edge are measured on the ink left after hiding', () => {
    // A plait wider than its rect, centred across it, hangs off the page's left edge; a block above hides that part.
    const p = plaitP({ tw: 10, th: 10, cols: 4, rows: 2 });
    const blocks = [fb('plait', { x: 10, y: 100, w: 10, h: 20 }, p), fb('ruling', { x: -10, y: 99, w: 18, h: 22 }, { ...R, showAsc: false, showDesc: false })];
    const L = folioLayout(folio(blocks), page, lookup);
    expect(L.blocks[0]!.x).toBe(-5);
    expect(L.blocks[0]!.ink!.x).toBeCloseTo(15, 9); // columns at −5..5 and 5..15 hidden
    const name = FOLIO_COPY.name(0, plait.tab);
    expect(folioWarnings(L, 'mm').filter((w) => w.startsWith(name + ' ') && !w.includes('larger'))).toEqual([]);
    const flat = lookupIn([{ ...plait, inFolio: undefined }, ruling] as BlockType<unknown>[]);
    expect(folioWarnings(folioLayout(folio(blocks), page, flat), 'mm')).toContain(FOLIO_COPY.offPage(name));
  });
});
