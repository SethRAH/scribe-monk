/**
 * Folio layers, complementary tests (tests/folio-layers.test.ts covers the
 * main behaviours). This file hammers:
 *
 * - stacking every way (plait/ruling over plait/ruling, three deep, random
 *   stacks): a block's drawing depends only on the blocks above it, and the
 *   top block is never altered;
 * - covers: ink outside the rect (an oversize plait, slant lines), covers
 *   taken after the block's own hiding, empty and degenerate rects;
 * - the plait's 0.5 mm rule at every edge and corner of a tile, at 0.49 /
 *   0.50 / 0.51 mm and in inches (exactly 0.5 is not hidden: "more than");
 * - cutShapes: cuts at dash boundaries, mid-dash, mid-gap and at the line's
 *   ends; the visible dash pattern equals the uncut line's; remnants under
 *   EPS dropped; degenerate covers; and properties (kept + hidden rebuild
 *   the line, ink equivalence for dashed lines);
 * - warnings: overlap only when the lower block has no hide, "completely
 *   hidden" at its boundary, identical stacked blocks, no duplicates;
 * - output: byte-identity with main for a second corpus of non-overlapping
 *   folios (SVG and PDF, tests/fixtures/folio-apart-main.json, from main's
 *   code), hidden parts absent from the SVG and PDF, no NaN.
 *
 * Seeded mulberry32 (tests/fixtures/folio-load-corpus.mjs), no new deps.
 * Property loops collect failures and assert once (an expect per point is
 * what made the old property tests time out under parallel runs).
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { plait } from '../src/blocks/plait.ts';
import { ruling } from '../src/blocks/ruling.ts';
import type { BlockType } from '../src/core/block.ts';
import type { PathShape, Seg, Shape } from '../src/core/draw.ts';
import { FOLIO_COPY } from '../src/core/folio-copy.ts';
import { folioLayout, folioWarnings, lookupIn, parseFolio, type BlockLookup, type Folio, type FolioBlock, type FolioLayout, type PlacedBlock, type Rect } from '../src/core/folio.ts';
import { cutShapes, insideCover, type CoverRect } from '../src/core/hide.ts';
import { PAGE_DEFAULTS, type PageSettings } from '../src/core/page.ts';
import { plaitParams, plaitStyle, type PlaitBlockParams } from '../src/core/plait-params.ts';
import { hiddenTiles, plaitHide, plaitShapes, type PlaitParams, type PlaitStyle } from '../src/core/plait.ts';
import type { RulingParams } from '../src/core/ruling-params.ts';
import { rulingLines } from '../src/core/ruling.ts';
import { fromUnit } from '../src/core/units.ts';
import { folioPdf, folioSvg } from '../src/render/folio-output.ts';
import { folioApartCorpus } from './fixtures/folio-apart-corpus.mjs';
import { mulberry32 } from './fixtures/folio-load-corpus.mjs';

// ------------------------------------------------------------------ helpers

const lookup = lookupIn([plait, ruling] as BlockType<unknown>[]);
/** The same blocks, but the named ones can't hide (no `inFolio.hide`): drawn whole, as before layers. */
const withoutHide = (...types: ('plait' | 'ruling')[]): BlockLookup =>
  lookupIn([
    types.includes('plait') ? { ...plait, inFolio: undefined } : plait,
    types.includes('ruling') ? { ...ruling, inFolio: { ...ruling.inFolio, hide: undefined } } : ruling,
  ] as BlockType<unknown>[]);

const page: PageSettings = { ...PAGE_DEFAULTS, unit: 'mm', paper: 'a3', orient: 'portrait' };
const R: RulingParams = ruling.defaults();
/** A ruling whose ink stays inside its rect (no extenders, slant or bounds): its cover is its rect. */
const R_FLAT: RulingParams = { ...R, showAsc: false, showDesc: false, slant: false, bounds: false };

const folio = (blocks: FolioBlock[]): Folio => ({ margins: { kind: 'canon' }, blocks: blocks.map((b, i) => ({ ...b, id: `b${i + 1}` })) });
const plaitP = (o: Partial<PlaitBlockParams> = {}): PlaitBlockParams => plait.resolve({ ...plait.resolve(plait.defaults()), sizeBy: 'tile', ...o });
const pl = (rect: Rect, o: Partial<PlaitBlockParams> = {}): FolioBlock => ({ id: '', type: 'plait', anchor: 'page', rect, params: plaitP(o) });
const ru = (rect: Rect, p: RulingParams = R): FolioBlock => ({ id: '', type: 'ruling', anchor: 'page', rect, params: p });
const lay = (blocks: FolioBlock[], lk: BlockLookup = lookup, pg: PageSettings = page): FolioLayout => folioLayout(folio(blocks), pg, lk);
/** A block's drawing when it is alone on the page (nothing above it). */
const alone = (b: FolioBlock): Shape[] => lay([b]).blocks[0]!.shapes;
/** Did the blocks above hide something of it (its drawing differs from its drawing alone)? */
const layered = (pb: PlacedBlock): boolean => JSON.stringify(pb.shapes) !== JSON.stringify(alone(pb.fb));
/** What the hiders draw: their result, or the drawing as it was when they return null (nothing hidden). */
const plaitAfter = (p: PlaitParams, st: PlaitStyle, covers: CoverRect[]): Shape[] => plaitHide(p, st, covers)?.shapes ?? plaitShapes(p, st);
const cutOr = (shapes: Shape[], covers: CoverRect[]): Shape[] => cutShapes(shapes, covers)?.shapes ?? shapes;
/** The ruling's folio hide on its own folio shapes. */
const rulingHide = (p: RulingParams, box: { w: number; h: number }, covers: CoverRect[]) => ruling.inFolio!.hide!(p, box, covers, ruling.inFolio!.shapes!(p, box));

type Line = [number, number, number, number];

/** Straight segments of the path shapes (Z closes), box mm. */
function segsOf(shapes: readonly Shape[]): Line[] {
  const out: Line[] = [];
  for (const s of shapes) {
    if (s.kind !== 'path') continue;
    let start: [number, number] = [0, 0];
    let cur: [number, number] = [0, 0];
    for (const g of s.segs) {
      if (g.op === 'M') start = cur = [g.x, g.y];
      else if (g.op === 'L') {
        out.push([cur[0], cur[1], g.x, g.y]);
        cur = [g.x, g.y];
      } else if (g.op === 'Z') {
        if (cur[0] !== start[0] || cur[1] !== start[1]) out.push([cur[0], cur[1], start[0], start[1]]);
        cur = start;
      }
    }
  }
  return out;
}

/** Segments of a placed block, page mm. */
const pageSegs = (L: FolioLayout, k: number): Line[] => {
  const pb = L.blocks[k]!;
  return segsOf(pb.shapes).map(([a, b, c, d]) => [a + pb.x, b + pb.y, c + pb.x, d + pb.y]);
};

/** A cover shrunk by `m` on every side (to ignore ink that only touches it, or rounding). */
const shrink = (c: Rect, m: number): CoverRect => ({ x: c.x + m, y: c.y + m, w: c.w - 2 * m, h: c.h - 2 * m });

/** Segments with some of their interior strictly inside one of the covers (sampled). */
const segsInside = (segs: readonly Line[], covers: readonly CoverRect[]): Line[] =>
  segs.filter(([x0, y0, x1, y1]) => [0.01, 0.25, 0.5, 0.75, 0.99].some((t) => covers.some((c) => insideCover(c, x0 + (x1 - x0) * t, y0 + (y1 - y0) * t))));

/** A cover moved into a block's box mm. */
const toBox = (c: Rect, x: number, y: number): CoverRect => ({ x: c.x - x, y: c.y - y, w: c.w, h: c.h });

const unionRect = (a: Rect, b: Rect | null): Rect => {
  if (!b) return a;
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
};

// ------------------------------------------------------------------ 1. stacking

describe('stacking: a block’s drawing depends only on the blocks above it; the top block is never altered', () => {
  const plaitRect: Rect = { x: 40, y: 40, w: 60, h: 60 };
  const rulingRect: Rect = { x: 70, y: 70, w: 80, h: 50 };
  const P6 = { tw: 10, th: 10, cols: 6, rows: 6 };

  it('plait over ruling: the ruling is cut under the plait’s cover, the plait is drawn as if alone', () => {
    // Arrange
    const blocks = [ru(rulingRect), pl(plaitRect, P6)];
    // Act
    const L = lay(blocks);
    // Assert
    const [low, top] = L.blocks;
    expect(top!.shapes).toEqual(alone(blocks[1]!));
    expect(layered(top!)).toBe(false);
    expect(layered(low!)).toBe(true);
    expect(segsInside(pageSegs(L, 0), [top!.cover!])).toEqual([]);
    expect(segsOf(low!.shapes).length).toBeGreaterThan(0);
  });

  it('ruling over plait: the plait loses the tiles under the ruling’s cover, the ruling is drawn as if alone', () => {
    const blocks = [pl(plaitRect, P6), ru(rulingRect)];
    const L = lay(blocks);
    const [low, top] = L.blocks;
    expect(top!.shapes).toEqual(alone(blocks[1]!));
    const p = plaitP(P6);
    const want = plaitHide(plaitParams(p), plaitStyle(p), [toBox(top!.cover!, low!.x, low!.y)]);
    expect(want).not.toBeNull();
    expect(low!.shapes).toEqual(want!.shapes);
    expect(layered(low!)).toBe(true);
  });

  it('plait over plait: the lower plait loses exactly the tiles the upper one covers by more than 0.5 mm', () => {
    const blocks = [pl(plaitRect, P6), pl({ x: 75, y: 75, w: 30, h: 30 }, { tw: 10, th: 10, cols: 3, rows: 3 })];
    const L = lay(blocks);
    const [low, top] = L.blocks;
    expect(top!.shapes).toEqual(alone(blocks[1]!));
    // The upper plait covers page 75..105: lower tiles 3..5 (x 70..100) by 25, 10, 10 mm — and tile 3 by 5 mm.
    const hid = hiddenTiles(plaitParams(plaitP(P6)), [toBox(top!.cover!, low!.x, low!.y)])!;
    const hiddenIdx = [...hid].flatMap((h, k) => (h ? [k] : []));
    expect(hiddenIdx).toEqual([21, 22, 23, 27, 28, 29, 33, 34, 35]);
  });

  it('ruling over ruling: the lower ruling has no ink inside the upper one’s cover; the upper is unchanged', () => {
    const blocks = [ru(rulingRect, { ...R, slant: true, bounds: true, showAsc: true, showDesc: true }), ru({ x: 100, y: 60, w: 70, h: 40 })];
    const L = lay(blocks);
    expect(L.blocks[1]!.shapes).toEqual(alone(blocks[1]!));
    expect(layered(L.blocks[0]!)).toBe(true);
    expect(segsInside(pageSegs(L, 0), [L.blocks[1]!.cover!])).toEqual([]);
  });

  it('three deep, both orders of the lower two: the top is unchanged, the bottom is hidden by both covers above it', () => {
    const top = ru({ x: 90, y: 90, w: 60, h: 40 }, R_FLAT);
    const mid = pl({ x: 60, y: 60, w: 50, h: 50 }, { tw: 10, th: 10, cols: 5, rows: 5 });
    const bot = ru({ x: 30, y: 30, w: 150, h: 120 }, R_FLAT);
    for (const order of [
      [bot, mid, top],
      [mid, bot, top],
    ]) {
      const L = lay(order);
      expect(L.blocks[2]!.shapes).toEqual(alone(top));
      // The middle block is hidden by the top only (exactly what it gives alone under that one cover).
      expect(L.blocks[1]!.shapes).toEqual(lay([order[1]!, top]).blocks[0]!.shapes);
      // The bottom one: no ink strictly inside either cover above.
      expect(segsInside(pageSegs(L, 0), [L.blocks[1]!.cover!, L.blocks[2]!.cover!])).toEqual([]);
    }
  });

  it('property: in random stacks of 2–5 overlapping blocks, dropping the blocks beneath never changes a block; the top is always as alone; cover = union(rect, ink)', () => {
    // Arrange
    const rand = mulberry32(31337);
    const failures: string[] = [];
    for (let n = 0; n < 60; n++) {
      const k = 2 + Math.floor(rand() * 4);
      const blocks = Array.from({ length: k }, (): FolioBlock => {
        const rect = { x: 20 + Math.round(rand() * 120), y: 20 + Math.round(rand() * 200), w: 20 + Math.round(rand() * 100), h: 15 + Math.round(rand() * 80) };
        if (rand() < 0.5) {
          const tw = 4 + Math.round(rand() * 10);
          return pl(rect, { tw, th: rand() < 0.5 ? tw : 4 + Math.round(rand() * 10), cols: 1 + Math.floor(rand() * 8), rows: 1 + Math.floor(rand() * 8), tiles: rand() < 0.7, outline: rand() < 0.5 });
        }
        return ru(rect, { ...R, showAsc: rand() < 0.5, showDesc: rand() < 0.5, slant: rand() < 0.4, bounds: rand() < 0.4, slantAngle: Math.round(rand() * 30) });
      });
      // Act
      const L = lay(blocks);
      // Assert
      if (JSON.stringify(L.blocks[k - 1]!.shapes) !== JSON.stringify(alone(blocks[k - 1]!))) failures.push(`case ${n}: top altered`);
      for (let m = 0; m < k; m++) {
        const pb = L.blocks[m]!;
        const sub = lay(blocks.slice(m)).blocks[0]!;
        if (JSON.stringify(pb.shapes) !== JSON.stringify(sub.shapes)) failures.push(`case ${n}: block ${m} depends on the blocks beneath it`);
        if (JSON.stringify(pb.cover) !== JSON.stringify(unionRect(pb.rect, pb.ink))) failures.push(`case ${n}: block ${m} cover`);
        // A ruling has no ink strictly inside any cover above it.
        if (pb.fb.type === 'ruling') {
          const above = L.blocks.slice(m + 1).map((q) => q.cover!);
          if (segsInside(pageSegs(L, m), above).length) failures.push(`case ${n}: ruling ${m} ink under a cover`);
        }
      }
    }
    expect(failures).toEqual([]);
  });
});

// ------------------------------------------------------------------ 2. covers

describe('covers: rect plus ink after the block’s own hiding', () => {
  it('a plait wider than its rect (centred across it) covers its overhang: the ruling beneath is cut there too', () => {
    // Plait 80 mm wide in a 20 mm rect at x 90: it draws from 70 to 150.
    const top = pl({ x: 100, y: 50, w: 20, h: 40 }, { tw: 10, th: 10, cols: 8, rows: 4 });
    const L = lay([ru({ x: 40, y: 60, w: 150, h: 20 }, R_FLAT), top]);
    const [low, up] = L.blocks;
    expect(up!.x).toBe(70);
    expect(up!.cover).toEqual({ x: 70, y: 50, w: 80, h: 40 });
    // Baselines at, e.g., x 75 and 145 (overhang, outside the rect) are cut.
    const segs = pageSegs(L, 0);
    for (const x of [75, 145]) expect(segs.some(([x0, y0, x1, y1]) => y0 === y1 && y0 > 60 && y0 < 80 && x0 < x && x1 > x)).toBe(false);
    expect(segsInside(segs, [up!.cover!])).toEqual([]);
    expect(layered(low!)).toBe(true);
  });

  it('slant lines reach above the rect (to the first ascender line) even with the extenders off, and that band covers', () => {
    const slantOnly: RulingParams = { ...R_FLAT, slant: true, slantSpacing: 3 };
    const rect: Rect = { x: 60, y: 100, w: 60, h: 40 };
    const L = lay([pl({ x: 40, y: 60, w: 100, h: 100 }, { tw: 2, th: 2, cols: 50, rows: 50, tiles: false }), ru(rect, slantOnly)]);
    const [low, up] = L.blocks;
    expect(up!.ink!.y).toBeLessThan(rect.y - 2);
    expect(up!.cover!.y).toBe(up!.ink!.y);
    // A plait tile wholly in that band (above the rect, under the slant lines' reach) is hidden.
    const hid = hiddenTiles(plaitParams(low!.params as PlaitBlockParams), [toBox(up!.cover!, low!.x, low!.y)])!;
    const j = Math.floor((up!.ink!.y + 1 - low!.y) / 2);
    const i = (90 - low!.x) / 2; // x 90..92, inside the rect's span
    expect(j * 2 + low!.y + 2).toBeLessThan(rect.y);
    expect(hid[j * 50 + i]).toBe(1);
  });

  it('a cover is taken after the block’s own hiding: when the top hides the middle’s ascender line, the middle covers only its rect', () => {
    // Middle: a ruling with only line 1's ascender line above its rect.
    const midP: RulingParams = { ...R_FLAT, showAsc: true };
    const midRect: Rect = { x: 60, y: 100, w: 60, h: 40 };
    const asc = midRect.y + rulingLines(midP, { w: midRect.w, h: midRect.h }, 'textblock').lines[0]!.asc;
    expect(midRect.y - asc).toBeGreaterThan(4);
    // Top: a ruling too short for any line (draws nothing, covers its rect): a thin strip over that ascender line.
    const strip: Rect = { x: 50, y: asc - 0.5, w: 80, h: 1 };
    const bottom = pl({ x: 40, y: 80, w: 100, h: 80 }, { tw: 1, th: 1, cols: 100, rows: 80, tiles: false, outline: false });
    const L = lay([bottom, ru(midRect, midP), ru(strip, R_FLAT)]);
    const [bot, mid, top] = L.blocks;
    expect(top!.shapes).toEqual([]);
    expect(top!.cover).toEqual(strip);
    expect(layered(mid!)).toBe(true);
    expect(mid!.ink!.y).toBeCloseTo(midRect.y, 9);
    expect(mid!.cover).toEqual(midRect);
    // The bottom plait: hidden by the strip and the middle's rect only, not by the band the ascender line had reached.
    const p = bot!.params as PlaitBlockParams;
    const after = plaitAfter(plaitParams(p), plaitStyle(p), [toBox(strip, bot!.x, bot!.y), toBox(midRect, bot!.x, bot!.y)]);
    expect(bot!.shapes).toEqual(after);
    // A tile in the band between the strip and the rect (y 1 mm above the rect, x 90) stays visible.
    const hid = hiddenTiles(plaitParams(p), [toBox(strip, bot!.x, bot!.y), toBox(mid!.cover!, bot!.x, bot!.y)])!;
    const before = hiddenTiles(plaitParams(p), [toBox(strip, bot!.x, bot!.y), toBox(unionRect(midRect, { x: 60, y: asc, w: 60, h: 1 }), bot!.x, bot!.y)])!;
    const tile = (midRect.y - 2 - bot!.y) * 100 + (90 - bot!.x);
    expect(hid[tile]).toBe(0);
    expect(before[tile]).toBe(1);
  });

  it('a completely hidden block still covers its rect (its ink is gone, its rect is not)', () => {
    // Middle: a plait 30 mm wide in a 60 mm rect; the top covers the plait's grid exactly but not the rect's sides.
    const mid = pl({ x: 60, y: 60, w: 60, h: 30 }, { tw: 10, th: 10, cols: 3, rows: 3 });
    const L = lay([ru({ x: 40, y: 70, w: 100, h: 30 }, R_FLAT), mid, ru({ x: 75, y: 60, w: 30, h: 30 }, R_FLAT)]);
    const [low, m] = L.blocks;
    expect(m!.hidden).toBe(true);
    expect(m!.ink).toBeNull();
    expect(m!.cover).toEqual({ x: 60, y: 60, w: 60, h: 30 });
    // The bottom ruling is cut under the middle's rect sides (x 60..75 and 105..120), not only under the top.
    expect(segsInside(pageSegs(L, 0), [{ x: 60, y: 60, w: 60, h: 30 }])).toEqual([]);
    expect(layered(low!)).toBe(true);
  });

  it('empty and degenerate rects: a ruling too short for a line covers its rect; a rect thinner than 0.5 mm hides no plait tile', () => {
    // Too short for a line: no shapes, no ink, but a cover.
    const tiny = ru({ x: 50, y: 70, w: 40, h: 0.3 }, R);
    const L = lay([ru({ x: 30, y: 40, w: 100, h: 60 }, R_FLAT), tiny]);
    expect(L.blocks[1]!.shapes).toEqual([]);
    expect(L.blocks[1]!.ink).toBeNull();
    expect(L.blocks[1]!.cover).toEqual({ x: 50, y: 70, w: 40, h: 0.3 });
    expect(L.blocks[1]!.errors).toEqual([]);
    // A 0.3 mm strip over a plait (across its rows, inside one column): no tile hidden, no change.
    const plaitBlock = pl({ x: 40, y: 40, w: 50, h: 50 }, { tw: 10, th: 10, cols: 5, rows: 5 });
    const L2 = lay([plaitBlock, ru({ x: 62, y: 30, w: 0.3, h: 80 }, R)]);
    expect(layered(L2.blocks[0]!)).toBe(false);
    expect(L2.blocks[0]!.shapes).toEqual(alone(plaitBlock));
    expect(folioWarnings(L2, 'mm').filter((w) => w.includes('hidden') || w.includes('overlap'))).toEqual([]);
  });

  it('degenerate covers handed straight to the hiders hide nothing and never give NaN', () => {
    const p: PlaitParams = { tw: 10, th: 10, cols: 4, rows: 4, cord: 1 };
    const S: PlaitStyle = { shade: 165, outline: true, tiles: true };
    const lines: Shape[] = [{ kind: 'path', segs: [{ op: 'M', x: 0, y: 5 }, { op: 'L', x: 40, y: 5 }], style: { fill: null, stroke: [0, 0, 0], width: 0.2, dash: [2, 1.5] } }];
    for (const c of [
      { x: 10, y: 0, w: 0, h: 40 },
      { x: 0, y: 5, w: 40, h: 0 },
      { x: 30, y: 30, w: -10, h: -10 },
      { x: NaN, y: 0, w: 10, h: 10 },
      { x: 0, y: 0, w: NaN, h: 10 },
    ]) {
      expect(hiddenTiles(p, [c])).toBeNull();
      // Nothing hidden: null (the caller keeps its shapes as they are).
      expect(plaitHide(p, S, [c])).toBeNull();
      expect(cutShapes(lines, [c])).toBeNull();
    }
  });
});

// ------------------------------------------------------------------ 3. the 0.5 mm rule

describe('plait: the 0.5 mm rule at every tile edge and corner', () => {
  // Tile (2, 1) of a 5 × 4 grid of 10 × 8 mm tiles: x 20..30, y 8..16. All values dyadic-exact near the edges.
  const P: PlaitParams = { tw: 10, th: 8, cols: 5, rows: 4, cord: 1.5 };
  const T = { x0: 20, x1: 30, y0: 8, y1: 16 };
  const idx = 1 * 5 + 2;
  const isHidden = (c: CoverRect): boolean => hiddenTiles(P, [c])?.[idx] === 1;
  /** A cover reaching d mm into the tile from one side, right across it the other way. */
  const fromSide = (side: 'left' | 'right' | 'top' | 'bottom', d: number): CoverRect => {
    if (side === 'left') return { x: T.x0 - 5, y: T.y0 - 1, w: 5 + d, h: 10 };
    if (side === 'right') return { x: T.x1 - d, y: T.y0 - 1, w: 5 + d, h: 10 };
    if (side === 'top') return { x: T.x0 - 1, y: T.y0 - 5, w: 12, h: 5 + d };
    return { x: T.x0 - 1, y: T.y1 - d, w: 12, h: 5 + d };
  };
  /** A cover reaching dx, dy into the tile from one corner. */
  const fromCorner = (corner: 'tl' | 'tr' | 'bl' | 'br', dx: number, dy: number): CoverRect => {
    const x = corner[1] === 'l' ? T.x0 - 5 : T.x1 - dx;
    const y = corner[0] === 't' ? T.y0 - 5 : T.y1 - dy;
    return { x, y, w: 5 + dx, h: 5 + dy };
  };

  for (const side of ['left', 'right', 'top', 'bottom'] as const)
    it(`from the ${side} edge: 0.49 and exactly 0.50 mm don’t hide, 0.51 does`, () => {
      expect(isHidden(fromSide(side, 0.49))).toBe(false);
      expect(isHidden(fromSide(side, 0.5))).toBe(false);
      expect(isHidden(fromSide(side, 0.51))).toBe(true);
    });

  for (const corner of ['tl', 'tr', 'bl', 'br'] as const)
    it(`from the ${corner} corner: both directions must be more than 0.5 mm`, () => {
      expect(isHidden(fromCorner(corner, 0.49, 0.49))).toBe(false);
      expect(isHidden(fromCorner(corner, 0.5, 0.5))).toBe(false);
      expect(isHidden(fromCorner(corner, 0.51, 0.5))).toBe(false);
      expect(isHidden(fromCorner(corner, 0.5, 0.51))).toBe(false);
      expect(isHidden(fromCorner(corner, 0.51, 0.51))).toBe(true);
      // The cover reaches 5 mm into the three neighbours round that corner: at 0.51 all four are hidden,
      // at 0.49 only the diagonal neighbour (5 × 5 mm).
      expect([...hiddenTiles(P, [fromCorner(corner, 0.51, 0.51)])!].filter(Boolean)).toHaveLength(4);
      expect([...hiddenTiles(P, [fromCorner(corner, 0.49, 0.49)])!].filter(Boolean)).toHaveLength(1);
    });

  it('at the grid’s outer edge too: a cover from outside the grid reaching 0.5 / 0.51 mm into the first column', () => {
    expect(hiddenTiles(P, [{ x: -10, y: -10, w: 10.5, h: 100 }])).toBeNull();
    const h = hiddenTiles(P, [{ x: -10, y: -10, w: 10.51, h: 100 }])!;
    expect([0, 5, 10, 15].every((k) => h[k] === 1)).toBe(true);
    expect([...h].filter(Boolean)).toHaveLength(4);
  });

  it('in a folio, in inches: 0.019 in (0.48 mm) doesn’t hide, 0.021 in (0.53 mm) does — the rule is in mm, whatever the unit', () => {
    const inch: PageSettings = { ...page, unit: 'in' };
    // Plait at page (1 in, 1 in) = (25.4, 25.4) mm, 10 mm tiles; an upper ruling right across its rows, reaching into column 1.
    const plaitBlock = pl({ x: 25.4, y: 25.4, w: 30, h: 10 }, { tw: 10, th: 10, cols: 3, rows: 1 });
    const over = (inches: number) => ru({ x: 10, y: 20, w: 25.4 + 10 + fromUnit(inches, 'in') - 10, h: 20 }, R_FLAT);
    for (const pg of [page, inch]) {
      expect(layered(lay([plaitBlock, over(0.019)], lookup, pg).blocks[0]!)).toBe(true); // column 0 hidden
      const hid = (inches: number) => hiddenTiles(plaitParams(plaitP({ tw: 10, th: 10, cols: 3, rows: 1 })), [toBox(lay([plaitBlock, over(inches)], lookup, pg).blocks[1]!.cover!, 25.4, 25.4)])!;
      expect([...hid(0.019)]).toEqual([1, 0, 0]);
      expect([...hid(0.021)]).toEqual([1, 1, 0]);
    }
  });

  // BUG (plan mismatch at the exact threshold, float noise): the plan says a tile is hidden when a cover
  // overlaps it by MORE than 0.5 mm. hiddenTiles compares `ov > HIDE_MIN_OVERLAP` with no tolerance, after
  // folioLayout moves the cover into the plait's box (c.x − pb.x). Typed values that overlap by exactly
  // 0.5 mm on the page can come out 0.5000000000000036 mm in the box and hide the tile; other values give
  // exactly 0.5 and don't. Input: plait rect {x 33.3, y 50, w 30, h 10}, 10 mm tiles, 3 × 1; ruling above it
  // with rect {x 3.3, y 40, w 40.5, h 30} (right edge 43.8 = tile 1's left edge 43.3 + 0.5). Expected: tile 1
  // visible. Actual: hidden. Same for plait x 17.7 / ruling x 5.1 w 23.1, while plait x 20.1 / ruling x 3.3 w 27.3 is not.
  it.fails('a cover reaching exactly 0.5 mm into a tile on the page never hides it, whatever the positions', () => {
    const plaitBlock = pl({ x: 33.3, y: 50, w: 30, h: 10 }, { tw: 10, th: 10, cols: 3, rows: 1 });
    const L = lay([plaitBlock, ru({ x: 3.3, y: 40, w: 40.5, h: 30 }, R_FLAT)]);
    const p = L.blocks[0]!.params as PlaitBlockParams;
    // What the plait draws should be what it draws under the same cover given exactly (box mm: x −30..10.5).
    expect(L.blocks[0]!.shapes).toEqual(plaitAfter(plaitParams(p), plaitStyle(p), [{ x: -30, y: -10, w: 40.5, h: 30 }]));
  });

  it('documented: positions where the exact 0.5 mm survives the move into box mm do not hide the tile', () => {
    const plaitBlock = pl({ x: 20.1, y: 50, w: 30, h: 10 }, { tw: 10, th: 10, cols: 3, rows: 1 });
    const L = lay([plaitBlock, ru({ x: 3.3, y: 40, w: 27.3, h: 30 }, R_FLAT)]);
    const p = L.blocks[0]!.params as PlaitBlockParams;
    expect(L.blocks[0]!.shapes).toEqual(plaitAfter(plaitParams(p), plaitStyle(p), [{ x: -16.8, y: -10, w: 27.3, h: 30 }]));
    expect([...hiddenTiles(plaitParams(p), [{ x: -10, y: -10, w: 20.5, h: 30 }])!]).toEqual([1, 0, 0]);
  });
});

// ------------------------------------------------------------------ 4. cutShapes

/** One straight line as a path. */
const lineShape = (x0: number, y0: number, x1: number, y1: number, dash?: number[]): PathShape => ({
  kind: 'path',
  segs: [
    { op: 'M', x: x0, y: y0 },
    { op: 'L', x: x1, y: y1 },
  ],
  style: { fill: null, stroke: [0, 0, 0], width: 0.2, ...(dash ? { dash } : {}) },
});

/** The "on" stretches of a dash pattern laid from s to e (SVG/PDF repeat an odd list twice). */
function dashOn(s: number, e: number, dash: readonly number[] | undefined): [number, number][] {
  if (!dash?.length) return e - s > 0 ? [[s, e]] : [];
  const cycle = dash.length % 2 ? [...dash, ...dash] : [...dash];
  const out: [number, number][] = [];
  let pos = s;
  for (let k = 0; pos < e; k++) {
    const d = cycle[k % cycle.length]!;
    if (k % 2 === 0 && Math.min(pos + d, e) > pos) out.push([pos, Math.min(pos + d, e)]);
    pos += d;
  }
  return out;
}

/** Merge touching / overlapping intervals (within tol). */
function merge(iv: [number, number][], tol = 1e-9): [number, number][] {
  const s = iv.filter(([a, b]) => b - a > tol).sort((p, q) => p[0] - q[0]);
  const out: [number, number][] = [];
  for (const [a, b] of s) {
    const last = out.at(-1);
    if (last && a <= last[1] + tol) last[1] = Math.max(last[1], b);
    else out.push([a, b]);
  }
  return out;
}

const intersect = (a: [number, number][], b: [number, number][]): [number, number][] =>
  a.flatMap(([a0, a1]) => b.flatMap(([b0, b1]): [number, number][] => (Math.min(a1, b1) > Math.max(a0, b0) ? [[Math.max(a0, b0), Math.min(a1, b1)]] : [])));

const measure = (iv: [number, number][]): number => merge(iv).reduce((s, [a, b]) => s + b - a, 0);

/** The ink of the shapes along the line (x0, y0)→(x1, y1), as distances from its start: each dashed piece laid from its own start. */
function inkAlong(shapes: readonly Shape[], x0: number, y0: number, x1: number, y1: number): [number, number][] {
  const len = Math.hypot(x1 - x0, y1 - y0);
  const along = (x: number, y: number) => ((x - x0) * (x1 - x0) + (y - y0) * (y1 - y0)) / len;
  return merge(
    shapes.flatMap((s) => (s.kind === 'path' ? segsOf([s]).flatMap(([a, b, c, d]) => dashOn(along(a, b), along(c, d), s.style.dash)) : [])),
  );
}

/** The pieces of the line the shapes draw (dash ignored), as distances from its start. */
const extentAlong = (shapes: readonly Shape[], x0: number, y0: number, x1: number, y1: number): [number, number][] => {
  const len = Math.hypot(x1 - x0, y1 - y0);
  const along = (x: number, y: number) => ((x - x0) * (x1 - x0) + (y - y0) * (y1 - y0)) / len;
  return segsOf(shapes).map(([a, b, c, d]) => [along(a, b), along(c, d)].sort((p, q) => p - q) as [number, number]);
};

/** Independently of hide.ts: where the line (0..len) is strictly inside the cover (slab method), as distances. */
function insideAlong(x0: number, y0: number, x1: number, y1: number, c: CoverRect): [number, number] | null {
  const len = Math.hypot(x1 - x0, y1 - y0);
  let lo = 0;
  let hi = 1;
  for (const [a, d, min, max] of [
    [x0, x1 - x0, c.x, c.x + c.w],
    [y0, y1 - y0, c.y, c.y + c.h],
  ] as const) {
    if (d === 0) {
      if (!(a > min && a < max)) return null;
      continue;
    }
    const t0 = (min - a) / d;
    const t1 = (max - a) / d;
    lo = Math.max(lo, Math.min(t0, t1));
    hi = Math.min(hi, Math.max(t0, t1));
  }
  return hi > lo ? [lo * len, hi * len] : null;
}

describe('cutShapes: dashes, ends and remnants', () => {
  const DASH = [2, 1.5]; // period 3.5
  /** Cut a 0..50 dashed line along y 0 with a cover hiding [a, b] of it. */
  const cutAt = (a: number, b: number, dash: number[] = DASH) => ({ shapes: cutOr([lineShape(0, 0, 50, 0, dash)], [{ x: a, y: -1, w: b - a, h: 2 }]) });
  const expectedInk = (a: number, b: number, dash: number[] = DASH) =>
    merge(intersect(dashOn(0, 50, dash), merge([[0, Math.max(0, a)], [Math.min(50, b), 50]])));
  const near = (got: [number, number][], want: [number, number][]) => {
    expect(got).toHaveLength(want.length);
    got.forEach(([a, b], k) => {
      expect(a).toBeCloseTo(want[k]![0], 9);
      expect(b).toBeCloseTo(want[k]![1], 9);
    });
  };

  // Visible piece starting at s (after a cover from −1 to s): on a dash's start, at a dash's end (gap start),
  // mid-dash, mid-gap, on the period boundary, and a hair before/after a boundary.
  for (const [label, s] of [
    ['on a dash start (period boundary)', 7],
    ['on a dash end (gap start)', 9],
    ['mid-dash', 8.25],
    ['mid-gap', 10],
    ['a hair before a period boundary', 7 - 1e-6],
    ['a hair after a period boundary', 7 + 1e-6],
    ['a hair before a dash end', 9 - 1e-6],
  ] as const)
    it(`a cut ${label} (x ${s}): the visible dash pattern equals the uncut line’s`, () => {
      const { shapes } = cutAt(-1, s);
      near(inkAlong(shapes, 0, 0, 50, 0), expectedInk(-1, s));
    });

  it('a cover in the middle: both sides keep the uncut line’s dashes (the first side unchanged, the second phase-kept)', () => {
    for (const [a, b] of [
      [8.25, 20.6],
      [7, 14],
      [9, 10],
      [3.6, 3.7],
    ]) {
      const { shapes } = cutAt(a!, b!);
      near(inkAlong(shapes, 0, 0, 50, 0), expectedInk(a!, b!));
    }
  });

  it('odd dash lists (repeated twice, as SVG and PDF do) keep their phase too', () => {
    const odd = [2, 1, 0.5];
    for (const s of [1.2, 3.3, 4.9, 6.1, 11.75]) near(inkAlong(cutAt(-1, s, odd).shapes, 0, 0, 50, 0), expectedInk(-1, s, odd));
  });

  it('cuts at the line’s ends: a cover ending on its start or starting on its end changes nothing (null: nothing cut)', () => {
    const l = lineShape(0, 0, 50, 0, DASH);
    expect(cutShapes([l], [{ x: -10, y: -1, w: 10, h: 2 }])).toBeNull();
    expect(cutShapes([l], [{ x: 50, y: -1, w: 10, h: 2 }])).toBeNull();
  });

  it('a cover from the start to an inner point, or from an inner point to the end, leaves one piece, dashes as before', () => {
    const fromStart = cutShapes([lineShape(0, 0, 50, 0, DASH)], [{ x: 0, y: -1, w: 20, h: 2 }])!.shapes;
    near(inkAlong(fromStart, 0, 0, 50, 0), expectedInk(0, 20));
    const toEnd = cutShapes([lineShape(0, 0, 50, 0, DASH)], [{ x: 30, y: -1, w: 20, h: 2 }])!.shapes;
    expect(toEnd).toHaveLength(1);
    expect((toEnd[0] as PathShape).style.dash).toEqual(DASH);
    expect(segsOf(toEnd)).toEqual([[0, 0, 30, 0]]);
  });

  it('a cover exactly over the whole line hides it all; zero-length remnants (under EPS) are dropped', () => {
    expect(cutShapes([lineShape(0, 0, 50, 0)], [{ x: 0, y: -1, w: 50, h: 2 }])).toEqual({ shapes: [], all: true });
    // Leaves 1e-12 mm at either end: dropped, not drawn as a zero-length dot.
    expect(cutShapes([lineShape(0, 0, 50, 0)], [{ x: 1e-12, y: -1, w: 50 - 2e-12, h: 2 }])).toEqual({ shapes: [], all: true });
    // Leaves 1e-6 mm: kept (a real, if tiny, piece).
    expect(segsOf(cutShapes([lineShape(0, 0, 50, 0)], [{ x: 1e-6, y: -1, w: 50, h: 2 }])!.shapes)).toHaveLength(1);
  });

  it('a zero-length segment inside a cover is dropped; one outside is left alone (null: nothing cut)', () => {
    const dot = lineShape(5, 5, 5, 5);
    expect(cutShapes([dot], [{ x: 0, y: 0, w: 10, h: 10 }])?.shapes ?? []).toEqual([]);
    expect(cutShapes([dot], [{ x: 20, y: 0, w: 10, h: 10 }])).toBeNull();
  });

  it('a dashed curve is kept whole with its dash, even with every point under a cover', () => {
    const curve: PathShape = { kind: 'path', segs: [{ op: 'M', x: 0, y: 0 }, { op: 'C', x1: 2, y1: 2, x2: 4, y2: 2, x: 6, y: 0 }], style: { fill: null, stroke: [0, 0, 0], width: 0.2, dash: DASH } };
    expect(cutOr([curve], [{ x: -1, y: -1, w: 10, h: 10 }])).toEqual([curve]);
  });

  // Found as a latent bug against 90542b9 (each segment restarted its pattern); fixed in d5b735a, which measures
  // the phase along each subpath. Kept as a regression test.
  it('a dashed polyline (one subpath) keeps its continuous dash pattern on the parts a cover leaves', () => {
    const poly: PathShape = {
      kind: 'path',
      segs: [
        { op: 'M', x: 0, y: 0 },
        { op: 'L', x: 5, y: 0 },
        { op: 'L', x: 5, y: 20 },
      ],
      style: { fill: null, stroke: [0, 0, 0], width: 0.2, dash: DASH },
    };
    const shapes = cutOr([poly], [{ x: 4, y: 10, w: 2, h: 2 }]);
    // Along the second segment (5,0)→(5,20): the original pattern is laid from distance 5 of the polyline.
    const want = merge(intersect(dashOn(0, 25, DASH).map(([a, b]): [number, number] => [a - 5, b - 5]), [[0, 10], [12, 20]]));
    const second = shapes.flatMap((s) => (s.kind === 'path' ? segsOf([s]).filter(([x0, , x1]) => x0 === 5 && x1 === 5).map((l) => ({ l, dash: s.style.dash })) : []));
    const got = merge(second.flatMap(({ l: [, y0, , y1], dash }) => dashOn(y0, y1, dash)));
    expect(got).toEqual(want);
  });
});

describe('cutShapes: properties', () => {
  const randomCover = (rand: () => number): CoverRect => ({ x: rand() * 120 - 10, y: rand() * 120 - 10, w: rand() * 50, h: rand() * 50 });
  const randomLine = (rand: () => number): Line => {
    const kind = rand();
    const a = rand() * 100;
    const b = rand() * 100;
    const c = rand() * 100;
    const d = rand() * 100;
    // Horizontal, vertical or any direction.
    return kind < 0.3 ? [a, b, c, b] : kind < 0.6 ? [a, b, a, d] : [a, b, c, d];
  };

  it('solid lines: kept pieces + hidden stretches rebuild the line exactly; kept pieces never reach inside a cover; no NaN', () => {
    const rand = mulberry32(2024);
    const failures: string[] = [];
    for (let n = 0; n < 2000; n++) {
      // Arrange
      const [x0, y0, x1, y1] = randomLine(rand);
      const len = Math.hypot(x1 - x0, y1 - y0);
      if (len < 1e-6) continue;
      const covers = Array.from({ length: 1 + Math.floor(rand() * 4) }, () => randomCover(rand));
      // Act
      const shapes = cutOr([lineShape(x0, y0, x1, y1)], covers);
      // Assert
      const kept = extentAlong(shapes, x0, y0, x1, y1);
      const hid: [number, number][] = [];
      for (const c of covers) {
        const iv = insideAlong(x0, y0, x1, y1, c);
        if (iv) hid.push(iv);
      }
      const total = measure([...kept, ...hid]);
      const overlap = measure(intersect(merge(kept), merge(hid)));
      const sumKept = kept.reduce((s, [a, b]) => s + b - a, 0);
      if (segsOf(shapes).flat().some((v) => !Number.isFinite(v))) failures.push(`${n}: NaN`);
      if (Math.abs(total - len) > 1e-7) failures.push(`${n}: kept + hidden = ${total}, line ${len}`);
      if (overlap > 1e-7) failures.push(`${n}: kept overlaps hidden by ${overlap}`);
      if (sumKept - measure(kept) > 1e-9) failures.push(`${n}: kept pieces overlap each other`);
      if (segsOf(shapes).some(([a, b, c, d]) => Math.hypot(c - a, d - b) <= 1e-9)) failures.push(`${n}: zero-length piece`);
    }
    expect(failures).toEqual([]);
  });

  it('dashed lines: the visible ink equals the uncut line’s ink outside the covers (dash phase kept across every cut)', () => {
    const rand = mulberry32(4048);
    const failures: string[] = [];
    for (let n = 0; n < 1500; n++) {
      const [x0, y0, x1, y1] = randomLine(rand);
      const len = Math.hypot(x1 - x0, y1 - y0);
      if (len < 1e-6) continue;
      const dash = rand() < 0.5 ? [0.5 + rand() * 3, 0.5 + rand() * 3] : [0.5 + rand() * 2, 0.3 + rand() * 2, 0.4 + rand() * 2];
      const covers = Array.from({ length: 1 + Math.floor(rand() * 4) }, () => randomCover(rand));
      const shapes = cutOr([lineShape(x0, y0, x1, y1, dash)], covers);
      const hid = merge(covers.flatMap((c) => { const iv = insideAlong(x0, y0, x1, y1, c); return iv ? [iv] : []; }));
      // Visible = the line minus the hidden stretches.
      const vis: [number, number][] = [];
      let at = 0;
      for (const [a, b] of hid) {
        if (a > at) vis.push([at, a]);
        at = Math.max(at, b);
      }
      if (len > at) vis.push([at, len]);
      const want = merge(intersect(dashOn(0, len, dash), vis));
      const got = inkAlong(shapes, x0, y0, x1, y1);
      // Compare by measure of the symmetric difference (tiny float slivers allowed).
      const diff = measure(got) + measure(want) - 2 * measure(intersect(got, want));
      if (diff > 1e-6) failures.push(`${n}: line ${[x0, y0, x1, y1].join(',')} dash ${dash.join(',')} diff ${diff}`);
    }
    expect(failures).toEqual([]);
  });
});

describe('cutShapes: dashed polylines (one subpath, open or closed)', () => {
  it('property: the visible ink equals the uncut polyline’s, its pattern laid continuously along the subpath', () => {
    const rand = mulberry32(8080);
    const failures: string[] = [];
    for (let n = 0; n < 400; n++) {
      // Arrange: 2–5 segments, sometimes closed (Z), random dash and covers.
      const pts: [number, number][] = Array.from({ length: 3 + Math.floor(rand() * 4) }, () => [rand() * 100, rand() * 100]);
      const closed = rand() < 0.4;
      const verts = closed ? [...pts, pts[0]!] : pts;
      const lens = verts.slice(1).map((q, k) => Math.hypot(q[0] - verts[k]![0], q[1] - verts[k]![1]));
      if (lens.some((l) => l < 1e-3)) continue;
      const cum = lens.reduce<number[]>((acc, l) => [...acc, acc.at(-1)! + l], [0]);
      const total = cum.at(-1)!;
      const dash = rand() < 0.5 ? [0.5 + rand() * 3, 0.5 + rand() * 3] : [0.5 + rand() * 2, 0.3 + rand() * 2, 0.4 + rand() * 2];
      const covers = Array.from({ length: 1 + Math.floor(rand() * 3) }, (): CoverRect => ({ x: rand() * 110 - 10, y: rand() * 110 - 10, w: rand() * 50, h: rand() * 50 }));
      const poly: PathShape = {
        kind: 'path',
        segs: [{ op: 'M', x: pts[0]![0], y: pts[0]![1] }, ...pts.slice(1).map(([x, y]): Seg => ({ op: 'L', x, y })), ...(closed ? [{ op: 'Z' } as Seg] : [])],
        style: { fill: null, stroke: [0, 0, 0], width: 0.2, dash },
      };
      // Act
      const shapes = cutOr([poly], covers);
      // Assert: map every drawn piece back to distances along the polyline.
      const onSeg = (x: number, y: number, k: number) => {
        const [ax, ay] = verts[k]!;
        const [bx, by] = verts[k + 1]!;
        const t = ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / (lens[k]! * lens[k]!);
        return { t, off: Math.hypot(ax + (bx - ax) * t - x, ay + (by - ay) * t - y) };
      };
      const got: [number, number][] = [];
      for (const sh of shapes) {
        if (sh.kind !== 'path') continue;
        // The output is two-point pieces (cut) or the polyline itself (uncut).
        for (const [x0, y0, x1, y1] of segsOf([sh])) {
          let best = -1;
          let bestOff = Infinity;
          for (let k = 0; k < lens.length; k++) {
            const a = onSeg(x0, y0, k);
            const b = onSeg(x1, y1, k);
            const off = Math.max(a.off, b.off, -a.t * lens[k]!, (a.t - 1) * lens[k]!, -b.t * lens[k]!, (b.t - 1) * lens[k]!);
            if (off < bestOff) [best, bestOff] = [k, off];
          }
          const s0 = cum[best]! + onSeg(x0, y0, best).t * lens[best]!;
          const s1 = cum[best]! + onSeg(x1, y1, best).t * lens[best]!;
          if (sh === poly) got.push(...dashOn(0, total, dash));
          else got.push(...dashOn(Math.min(s0, s1), Math.max(s0, s1), sh.style.dash));
        }
        if (sh === poly) break;
      }
      const vis: [number, number][] = [];
      for (let k = 0; k < lens.length; k++) {
        const [ax, ay] = verts[k]!;
        const [bx, by] = verts[k + 1]!;
        const hid = merge(covers.flatMap((c) => { const iv = insideAlong(ax, ay, bx, by, c); return iv ? [iv] : []; }));
        let at = 0;
        for (const [a, b] of hid) {
          if (a > at) vis.push([cum[k]! + at, cum[k]! + a]);
          at = Math.max(at, b);
        }
        if (lens[k]! > at) vis.push([cum[k]! + at, cum[k]! + lens[k]!]);
      }
      const want = merge(intersect(dashOn(0, total, dash), merge(vis)));
      const g = merge(got);
      const diff = measure(g) + measure(want) - 2 * measure(intersect(g, want));
      if (diff > 1e-6) failures.push(`${n}: ${closed ? 'closed' : 'open'} ${JSON.stringify(pts)} dash ${dash.join(',')} diff ${diff}`);
    }
    expect(failures).toEqual([]);
  });
});

// ------------------------------------------------------------------ 5. warnings

describe('warnings: overlap only without hide, completely hidden at its boundary, no duplicates', () => {
  const a = pl({ x: 40, y: 40, w: 40, h: 40 }, { tw: 10, th: 10, cols: 4, rows: 4 });
  const b = ru({ x: 60, y: 60, w: 60, h: 40 }, R_FLAT);
  const overlapMsg = (i: number, ti: string, j: number, tj: string) => FOLIO_COPY.overlap(FOLIO_COPY.name(i, ti), FOLIO_COPY.name(j, tj));
  const overlaps = (L: FolioLayout) => folioWarnings(L, 'mm').filter((w) => w.includes('overlap'));

  it('plait (with hide) under ruling: no overlap warning, even when the ruling can’t hide', () => {
    expect(overlaps(lay([a, b]))).toEqual([]);
    expect(overlaps(lay([a, b], withoutHide('ruling')))).toEqual([]);
  });

  it('a lower block without hide warns, whatever the upper one can do; both with hide: none', () => {
    expect(overlaps(lay([b, a], withoutHide('ruling')))).toEqual([overlapMsg(0, ruling.tab, 1, plait.tab)]);
    expect(overlaps(lay([a, b], withoutHide('plait')))).toEqual([overlapMsg(0, plait.tab, 1, ruling.tab)]);
    expect(overlaps(lay([a, b], withoutHide('plait', 'ruling')))).toEqual([overlapMsg(0, plait.tab, 1, ruling.tab)]);
    expect(overlaps(lay([b, a]))).toEqual([]);
  });

  it('three blocks without hide, all overlapping: one warning per pair, each once', () => {
    const L = lay([a, b, ru({ x: 50, y: 50, w: 50, h: 50 }, R_FLAT)], withoutHide('plait', 'ruling'));
    expect(overlaps(L)).toEqual([overlapMsg(0, plait.tab, 1, ruling.tab), overlapMsg(0, plait.tab, 2, ruling.tab), overlapMsg(1, ruling.tab, 2, ruling.tab)]);
  });

  it('plait completely hidden at the boundary: one column visible by a 0.49 mm overlap → no warning; 0.51 → warning', () => {
    // Plait 30 × 30 at (64, 64); the upper flat ruling covers columns 0, 1 and d mm of column 2 (rows right across).
    const low = pl({ x: 64, y: 64, w: 30, h: 30 }, { tw: 10, th: 10, cols: 3, rows: 3 });
    const up = (d: number) => ru({ x: 60, y: 60, w: 4 + 20 + d, h: 40 }, R_FLAT);
    const L49 = lay([low, up(0.49)]);
    expect(L49.blocks[0]!.hidden).toBe(false);
    expect(layered(L49.blocks[0]!)).toBe(true);
    expect(folioWarnings(L49, 'mm')).not.toContain(FOLIO_COPY.hidden(FOLIO_COPY.name(0, plait.tab)));
    const L51 = lay([low, up(0.51)]);
    expect(L51.blocks[0]!.hidden).toBe(true);
    expect(folioWarnings(L51, 'mm').filter((w) => w === FOLIO_COPY.hidden(FOLIO_COPY.name(0, plait.tab)))).toHaveLength(1);
  });

  it('ruling completely hidden at the boundary: the last baseline a hair below the cover → not hidden; on its edge → not hidden; a hair inside → hidden', () => {
    const box = { w: 60, h: 40 };
    const { lines } = rulingLines(R_FLAT, box, 'textblock');
    const lastBase = lines.at(-1)!.base;
    const hide = (bottom: number) => rulingHide(R_FLAT, box, [{ x: -1, y: -1, w: 62, h: bottom + 1 }]);
    const below = hide(lastBase - 1e-6)!;
    expect(below.all).toBe(false);
    expect(segsOf(below.shapes)).toEqual([[0, lastBase, 60, lastBase]]);
    expect(hide(lastBase)!.all).toBe(false); // a line on a cover's edge is kept
    expect(hide(lastBase + 1e-6)).toEqual({ shapes: [], all: true });
    // One segment visible by its last 0.001 mm: still not hidden.
    const sliver = rulingHide(R_FLAT, box, [{ x: -1, y: -1, w: 60.999, h: 50 }])!;
    expect(sliver.all).toBe(false);
    expect(segsOf(sliver.shapes).every(([x0, , x1]) => x0 === 59.999 && x1 === 60)).toBe(true);
  });

  it('documented: two identical rulings stacked exactly — the lower keeps the lines on the cover’s edge, so it is not reported as hidden', () => {
    // The plan defines "completely hidden" as no ruling segment left; the lines on the upper cover's edge are
    // kept (a line on a cover's edge is kept), drawn exactly over the upper block's own lines.
    const r = ru({ x: 50, y: 50, w: 80, h: 60 }, { ...R, showAsc: true, showDesc: true, bounds: true });
    const L = lay([r, r]);
    const [low, up] = L.blocks;
    expect(low!.hidden).toBe(false);
    expect(folioWarnings(L, 'mm').filter((w) => w.includes('hidden'))).toEqual([]);
    // Everything the lower block still draws lies on the upper cover's edge.
    const c = up!.cover!;
    const onEdge = ([x0, y0, x1, y1]: Line) =>
      (x0 === x1 && (Math.abs(x0 - c.x) < 1e-9 || Math.abs(x0 - c.x - c.w) < 1e-9)) || (y0 === y1 && (Math.abs(y0 - c.y) < 1e-9 || Math.abs(y0 - c.y - c.h) < 1e-9));
    expect(pageSegs(L, 0).length).toBeGreaterThan(0);
    expect(pageSegs(L, 0).every(onEdge)).toBe(true);
  });

  it('two identical plaits stacked exactly: the lower one is completely hidden, warned once', () => {
    const p = pl({ x: 50, y: 50, w: 40, h: 40 }, { tw: 10, th: 10, cols: 4, rows: 4 });
    const L = lay([p, p]);
    expect(L.blocks[0]!.hidden).toBe(true);
    expect(L.blocks[0]!.shapes).toEqual([]);
    expect(folioWarnings(L, 'mm').filter((w) => w.includes('hidden'))).toEqual([FOLIO_COPY.hidden(FOLIO_COPY.name(0, plait.tab))]);
  });

  it('property: random overlapping folios (with and without hide) never repeat a warning', () => {
    const rand = mulberry32(99);
    const failures: string[] = [];
    for (let n = 0; n < 150; n++) {
      const blocks = Array.from({ length: 1 + Math.floor(rand() * 5) }, (): FolioBlock => {
        const rect = { x: Math.round(rand() * 200) - 10, y: Math.round(rand() * 350) - 10, w: 10 + Math.round(rand() * 120), h: 10 + Math.round(rand() * 120) };
        return rand() < 0.5 ? pl(rect, { tw: 5 + Math.round(rand() * 10), th: 5 + Math.round(rand() * 10), cols: 1 + Math.floor(rand() * 6), rows: 1 + Math.floor(rand() * 6) }) : ru(rect, { ...R, showAsc: rand() < 0.5, slant: rand() < 0.3 });
      });
      const lk = [lookup, withoutHide('plait'), withoutHide('ruling'), withoutHide('plait', 'ruling')][n % 4]!;
      const w = folioWarnings(lay(blocks, lk), 'mm');
      if (new Set(w).size !== w.length) failures.push(`${n}: ${JSON.stringify(w)}`);
    }
    expect(failures).toEqual([]);
  });
});

// ------------------------------------------------------------------ 6. output

/** PDF calls as JSON, the way tests/fixtures/gen-folio-apart.mjs records them. */
const pdfJson = (f: Folio, L: FolioLayout, pg: PageSettings): string => {
  const calls: unknown[] = [];
  const rec = new Proxy({}, { get: (_t, k) => (...a: unknown[]) => void calls.push([k, ...a]) });
  folioPdf(f, L, pg, (opts) => {
    calls.push(['new', opts]);
    return rec as never;
  });
  return JSON.stringify(calls);
};

/** Straight segments stroked in an SVG document (each stroked path's d: M/L/Z), page mm. */
function svgSegs(svg: string, fills = false): Line[] {
  const segs: Seg[] = [];
  // Stroked paths only (lines; the plait's gaps without an outline are fill only), or every inked path with `fills`.
  const re = fills ? /<path d="([^"]*)" fill="(?!none" stroke="none")/g : /<path d="([^"]*)" fill="[^"]*" stroke="(?!none")/g;
  for (const [, d] of svg.matchAll(re))
    for (const [, op, nums] of d!.matchAll(/([MLZC])([^MLZC]*)/g)) {
      const v = nums!.trim() ? nums!.trim().split(/\s+/).map(Number) : [];
      if (op === 'Z') segs.push({ op: 'Z' });
      else if (op === 'C') segs.push({ op: 'C', x1: v[0]!, y1: v[1]!, x2: v[2]!, y2: v[3]!, x: v[4]!, y: v[5]! });
      else segs.push({ op: op as 'M' | 'L', x: v[0]!, y: v[1]! });
    }
  return segsOf([{ kind: 'path', segs, style: { fill: null, stroke: null, width: 0 } }]);
}

/** Straight segments stroked into the PDF (moveTo / lineTo / close of paths ended by stroke or fillStroke), page mm. */
function pdfSegs(json: string, fills = false): Line[] {
  const out: Line[] = [];
  let segs: Seg[] = [];
  for (const [op, ...a] of JSON.parse(json) as [string, ...number[]][]) {
    if (op === 'moveTo') segs.push({ op: 'M', x: a[0]!, y: a[1]! });
    else if (op === 'lineTo') segs.push({ op: 'L', x: a[0]!, y: a[1]! });
    else if (op === 'close') segs.push({ op: 'Z' });
    else if (op === 'stroke' || op === 'fillStroke' || op === 'fill') {
      if (fills || op !== 'fill') out.push(...segsOf([{ kind: 'path', segs, style: { fill: null, stroke: null, width: 0 } }]));
      segs = [];
    }
  }
  return out;
}

describe('output: byte-identical where nothing is hidden; hidden parts absent from SVG and PDF', () => {
  it('a second corpus of non-overlapping folios (2-D grid, page/text anchors, all margins, oversize plaits, slant lines): SVG and PDF equal main’s', () => {
    // Arrange
    const golden = JSON.parse(readFileSync(new URL('./fixtures/folio-apart-main.json', import.meta.url), 'utf8')) as {
      generatedFrom: string;
      cases: { svg: string; svgLength: number; pdf: string; pdfLength: number }[];
    };
    const corpus = folioApartCorpus();
    expect(golden.generatedFrom).toBe('ec79fa6');
    expect(golden.cases).toHaveLength(corpus.length);
    const sha = (s: string) => createHash('sha256').update(s).digest('hex');
    const got = corpus.map(({ page: pg, folio: raw }) => {
      // Act
      const { folio: f } = parseFolio(raw, lookup);
      const L = folioLayout(f, pg, lookup);
      const svg = folioSvg(f, L, pg, 'file');
      const pdf = pdfJson(f, L, pg);
      return { layered: L.blocks.some((pb) => pb.hidden || layered(pb)), svg: sha(svg), svgLength: svg.length, pdf: sha(pdf), pdfLength: pdf.length };
    });
    // Assert: nothing in this corpus is hidden, and every case is byte-identical with main.
    expect(got.filter((g) => g.layered)).toEqual([]);
    expect(got.map(({ layered: _l, ...rest }) => rest)).toEqual(golden.cases);
  });

  it('a ruling under a plait: the cut parts are not in the SVG or the PDF (absent, not painted over)', () => {
    const blocks = [ru({ x: 40, y: 60, w: 120, h: 60 }, { ...R, showAsc: true, showDesc: true, slant: true, bounds: true }), pl({ x: 70, y: 70, w: 40, h: 40 }, { tw: 10, th: 10, cols: 4, rows: 4, shade: 'none', tiles: false, outline: false })];
    const f = folio(blocks);
    const L = folioLayout(f, page, lookup);
    const cover = L.blocks[1]!.cover!;
    // The plait has no shade, outline or tile lines: every stroked segment on the page is the ruling's.
    const svg = svgSegs(folioSvg(f, L, page, 'file'));
    const pdf = pdfSegs(pdfJson(f, L, page));
    // SVG rounds to 3 dp: shrink the cover by a hair more than that.
    expect(segsInside(svg, [shrink(cover, 0.002)])).toEqual([]);
    expect(segsInside(pdf, [cover])).toEqual([]);
    // The same folio with a ruling that can't hide does draw there: the check would see it.
    const flat = folioLayout(f, page, withoutHide('ruling'));
    expect(segsInside(pdfSegs(pdfJson(f, flat, page)), [cover]).length).toBeGreaterThan(0);
  });

  it('a plait under a ruling: nothing of a hidden tile is in the SVG or the PDF', () => {
    const blocks = [pl({ x: 40, y: 40, w: 60, h: 60 }, { tw: 10, th: 10, cols: 6, rows: 6 }), ru({ x: 70, y: 70, w: 60, h: 50 }, { ...R_FLAT, showAsc: true })];
    const f = folio(blocks);
    const L = folioLayout(f, page, lookup);
    const [low, up] = L.blocks;
    const hid = hiddenTiles(plaitParams(low!.params as PlaitBlockParams), [toBox(up!.cover!, low!.x, low!.y)])!;
    const hiddenRects: CoverRect[] = [...hid].flatMap((h, k) => (h ? [{ x: low!.x + (k % 6) * 10, y: low!.y + Math.floor(k / 6) * 10, w: 10, h: 10 }] : []));
    expect(hiddenRects.length).toBeGreaterThan(0);
    // The ruling draws only inside its own cover: leave its segments out by keeping only those outside it.
    const plaitOnly = (segs: Line[]) => segs.filter((s) => !segsInside([s], [shrink(up!.cover!, -0.01)]).length);
    // Fills included: the gap polygons too.
    expect(segsInside(plaitOnly(pdfSegs(pdfJson(f, L, page), true)), hiddenRects.map((r) => shrink(r, 1e-6)))).toEqual([]);
    expect(segsInside(plaitOnly(svgSegs(folioSvg(f, L, page, 'file'), true)), hiddenRects.map((r) => shrink(r, 0.002)))).toEqual([]);
    // …and the check would see them: drawn whole, the plait has gap edges inside those tiles.
    const whole = folioLayout(f, page, withoutHide('plait'));
    expect(segsInside(plaitOnly(pdfSegs(pdfJson(f, whole, page), true)), hiddenRects.map((r) => shrink(r, 1e-6))).length).toBeGreaterThan(0);
    // Fewer path points than the plait drawn whole.
    expect(pdfJson(f, L, page).length).toBeLessThan(pdfJson(f, folioLayout(f, page, withoutHide('plait')), page).length);
  });

  it('property: random overlapping folios never put NaN or Infinity into the SVG or the PDF', () => {
    const rand = mulberry32(777);
    const failures: string[] = [];
    for (let n = 0; n < 40; n++) {
      const blocks = Array.from({ length: 2 + Math.floor(rand() * 4) }, (): FolioBlock => {
        const rect = { x: Math.round(rand() * 150), y: Math.round(rand() * 250), w: 5 + rand() * 120, h: 5 + rand() * 120 };
        return rand() < 0.5
          ? pl(rect, { tw: 3 + rand() * 12, th: 3 + rand() * 12, cols: 1 + Math.floor(rand() * 8), rows: 1 + Math.floor(rand() * 8) })
          : ru(rect, { ...R, showAsc: rand() < 0.5, showDesc: rand() < 0.5, slant: rand() < 0.5, bounds: rand() < 0.5, slantAngle: rand() * 40 });
      });
      const f = folio(blocks);
      const L = folioLayout(f, page, lookup);
      const svg = folioSvg(f, L, page, 'file');
      const pdf = pdfJson(f, L, page);
      if (/NaN|Infinity/.test(svg)) failures.push(`${n}: svg`);
      if (/NaN|Infinity|null/.test(pdf.replace(/"fill":null|"stroke":null/g, ''))) failures.push(`${n}: pdf`);
      if (L.blocks.some((pb) => pb.cover && !Object.values(pb.cover).every(Number.isFinite))) failures.push(`${n}: cover`);
    }
    expect(failures).toEqual([]);
  });
});
