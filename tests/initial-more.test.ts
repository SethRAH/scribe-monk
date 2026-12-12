/**
 * Complementary tests for the letter box (PR #16, plan-bot
 * scribe-monk-letter-box.md); tests/initial.test.ts has the worked examples.
 * Seeded (mulberry32), so every run is the same. Wording is imported from
 * FOLIO_COPY / INITIAL_COPY, never written out here.
 *
 * Covered here (beyond initial.test.ts):
 *  1. lines it can't use (ruling with errors, with no line, with fewer than k
 *     lines, in inches): fallback or clamp, the warning, and finite SVG and PDF;
 *  2. start line: hostile raw values straight into the folio (no throw, an
 *     error, stored rect, finite output), and the boundaries n, n + 1, max;
 *  3. hostile params property (300 seeded runs; width and hang at, just under
 *     and over their limits): parse clamps to defaults, the layout stays finite;
 *  4. below its ruling but over another; below two; a ruling above that isn't
 *     over it; a plait above still gets the overlap warning;
 *  5. a ruling between (valid, with errors, with no lines) and a plait between:
 *     which lines it follows, the warning, and the placed rect unchanged;
 *  6. margin changes: a ruling that moves with the text block takes the box
 *     with it; changes that don't move the lines leave the box exactly still;
 *  7. cover edges, exact: lines on the outline's edges and up to EDGE_PAD
 *     outside are cut, lines just past the pad are kept whole; asc/desc tops
 *     and bottoms, interline 0, hang through the bounds line;
 *  8. dash phase: the ink of a cut dashed line equals the uncut line's ink
 *     minus the rect, within 1e-9;
 *  9. two boxes on one ruling, overlapping: both follow it, placing runs bottom
 *     to top, the overlap warning (the lower can't hide), not "hidden";
 * 10. reorder and delete: moved above, deleted, all gone;
 * 11. `stored` is always the user's rect (property, random folios), and the
 *     layout never changes the folio it is given;
 * 12. parse / serialize round trip and byte-identical re-save (property), and
 *     unknown types dropped with the existing note;
 * 13. 200 seeded folios without a letter box: SVG, PDF, re-save and warnings
 *     equal main's (tests/fixtures/folio-noletter-main.json, from 45aad38).
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { initial } from '../src/blocks/initial.ts';
import { plait } from '../src/blocks/plait.ts';
import { ruling } from '../src/blocks/ruling.ts';
import type { BlockType, GuideLine } from '../src/core/block.ts';
import type { Shape } from '../src/core/draw.ts';
import { FOLIO_COPY } from '../src/core/folio-copy.ts';
import {
  folioLayout,
  folioWarnings,
  isRect,
  lookupIn,
  parseFolio,
  RECT_LIMIT,
  serializeFolio,
  type Folio,
  type FolioBlock,
  type FolioLayout,
  type Margins,
  type PlacedBlock,
  type Rect,
} from '../src/core/folio.ts';
import { EPS } from '../src/core/geom.ts';
import { cutShapes } from '../src/core/hide.ts';
import { INITIAL_COPY } from '../src/core/initial-copy.ts';
import { INITIAL_DEFAULTS, parseInitialParams, RANGES, type InitialParams } from '../src/core/initial-params.ts';
import { EDGE_PAD, letterBox } from '../src/core/initial.ts';
import { PAGE_DEFAULTS, type PageSettings } from '../src/core/page.ts';
import type { RulingParams } from '../src/core/ruling-params.ts';
import { ASC_DESC_DASH, LINE_STYLE, linePitch, rulingLines } from '../src/core/ruling.ts';
import { folioPdf, folioSvg } from '../src/render/folio-output.ts';
import { mulberry32 } from './fixtures/folio-load-corpus.mjs';
import { folioNoLetterCorpus } from './fixtures/folio-noletter-corpus.mjs';

const lookup = lookupIn([plait, ruling, initial] as BlockType<unknown>[]);
const page: PageSettings = { ...PAGE_DEFAULTS, unit: 'mm' };
const R = ruling.defaults();
const I = initial.defaults();
const P = plait.resolve(plait.defaults());
const TOL = 1e-9;

type Kind = 'plait' | 'ruling' | 'initial';
const blockOf = (t: Kind) => (t === 'plait' ? plait : t === 'ruling' ? ruling : initial) as BlockType<unknown>;
const fb = (type: Kind, rect: FolioBlock['rect'], params?: unknown, anchor: FolioBlock['anchor'] = 'text'): FolioBlock => ({
  id: '',
  type,
  anchor: rect === 'textblock' ? 'text' : anchor,
  rect,
  params: params ?? blockOf(type).resolve(blockOf(type).defaults()),
});
const folio = (blocks: FolioBlock[], margins: Margins = { kind: 'canon' }): Folio => ({ margins, blocks: blocks.map((b, i) => ({ ...b, id: `b${i + 1}` })) });
const ip = (o: Partial<InitialParams> = {}): InitialParams => ({ ...I, ...o });
const rp = (o: Partial<RulingParams> = {}): RulingParams => ({ ...R, ...o });
const corner: Rect = { x: 2, y: 2, w: 20, h: 20 };
const lay = (f: Folio, pg: Pick<PageSettings, 'paper' | 'orient' | 'unit'> = page, lk = lookup) => folioLayout(f, pg, lk);
const byType = (L: FolioLayout, t: Kind) => L.blocks.filter((pb) => pb.block.type === t);
const box1 = (L: FolioLayout) => byType(L, 'initial')[0]!;
const name = (i: number) => FOLIO_COPY.name(i, initial.tab);
const rname = (i: number) => FOLIO_COPY.name(i, ruling.tab);
const pname = (i: number) => FOLIO_COPY.name(i, plait.tab);
/** The placing warnings about `who` (every placing wording, with `others` as the other blocks' names), plus its own ("who: …"). */
const placingWarnings = (w: readonly string[], who: string, others: readonly string[]) => {
  const exact = new Set([
    FOLIO_COPY.placeFree(who),
    FOLIO_COPY.placeUnfit(who),
    ...others.flatMap((o) => [FOLIO_COPY.placeBelow(who, o), FOLIO_COPY.placeUnusable(who, o), ...others.map((m) => FOLIO_COPY.placeCovered(m, who, o))]),
  ]);
  return w.filter((s) => exact.has(s) || s.startsWith(FOLIO_COPY.blockSays(who, '')));
};

/** The ruling's lines on the page (its text-block fit in its rect). */
const pageLines = (pb: PlacedBlock): GuideLine[] =>
  rulingLines(pb.params as RulingParams, pb.box, 'textblock').lines.map((l) => ({ asc: l.asc + pb.y, waist: l.waist + pb.y, base: l.base + pb.y, desc: l.desc + pb.y }));
/** The letter box's outline on the page (its first path's rectangle). */
const outlineOf = (pb: PlacedBlock): Rect => {
  const s = pb.shapes[0];
  if (!s || s.kind !== 'path') throw new Error('no outline');
  const pts = s.segs.flatMap((g) => (g.op === 'M' || g.op === 'L' ? [[g.x + pb.x, g.y + pb.y]] : []));
  const xs = pts.map((p) => p[0]!);
  const ys = pts.map((p) => p[1]!);
  return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
};

type Seg = { s: [number, number, number, number]; dash: readonly number[] | undefined };
/** Straight segments of path shapes, moved by (dx, dy), with their style's dash. */
function segsOf(shapes: readonly Shape[], dx = 0, dy = 0): Seg[] {
  const out: Seg[] = [];
  for (const sh of shapes) {
    if (sh.kind !== 'path') continue;
    let start: [number, number] | null = null;
    let cur: [number, number] | null = null;
    for (const g of sh.segs) {
      if (g.op === 'M') start = cur = [g.x + dx, g.y + dy];
      else if (g.op === 'L') {
        out.push({ s: [cur![0], cur![1], g.x + dx, g.y + dy], dash: sh.style.dash });
        cur = [g.x + dx, g.y + dy];
      } else if (g.op === 'Z') {
        if (cur![0] !== start![0] || cur![1] !== start![1]) out.push({ s: [cur![0], cur![1], start![0], start![1]], dash: sh.style.dash });
        cur = start;
      }
    }
  }
  return out;
}
/** Two lists of segments equal within TOL, in order. */
const expectSegs = (got: readonly (readonly number[])[], want: readonly (readonly number[])[], what = '') => {
  expect(got.length, what).toBe(want.length);
  got.forEach((g, i) => g.forEach((v, j) => expect(Math.abs(v - want[i]![j]!), `${what} [${i}][${j}] ${v} vs ${want[i]![j]}`).toBeLessThanOrEqual(TOL)));
};
/**
 * An independent oracle for a cut of axis-aligned segments by one rect: a
 * horizontal (vertical) segment strictly inside the rect's height (width),
 * by more than EPS, loses the part across the rect; everything else is whole.
 */
const cutByRect = (segs: Seg[], r: Rect): [number, number, number, number][] =>
  segs.flatMap(({ s: [x0, y0, x1, y1] }): [number, number, number, number][] => {
    const horiz = y0 === y1;
    const [c, lo, hi, a, b] = horiz ? [y0, r.y, r.y + r.h, r.x, r.x + r.w] : [x0, r.x, r.x + r.w, r.y, r.y + r.h];
    const [s0, s1] = horiz ? [x0, x1] : [y0, y1];
    if (!(c > lo + EPS && c < hi - EPS) || Math.min(s1, b) - Math.max(s0, a) <= 0) return [[x0, y0, x1, y1]];
    const at = (v: number): [number, number] => (horiz ? [v, c] : [c, v]);
    const out: [number, number, number, number][] = [];
    if (a - s0 > EPS) out.push([...at(s0), ...at(a)]);
    if (s1 - b > EPS) out.push([...at(b), ...at(s1)]);
    return out;
  });
const sortSegs = (xs: (readonly number[])[]) => [...xs].sort((p, q) => p[1]! - q[1]! || p[0]! - q[0]! || p[3]! - q[3]! || p[2]! - q[2]!);

/** Horizontal segments at y (within tol). */
const atY = (segs: Seg[], y: number, tol = TOL) => segs.filter(({ s }) => Math.abs(s[1] - y) <= tol && Math.abs(s[3] - y) <= tol);

/** Segments lying along an edge of `o` for some positive length. */
function onEdges(segs: Seg[], o: Rect, tol = 1e-6): [number, number, number, number][] {
  const overlap = (a0: number, a1: number, b0: number, b1: number) => Math.min(Math.max(a0, a1), b1) - Math.max(Math.min(a0, a1), b0) > tol;
  return segs
    .map((g) => g.s)
    .filter(([x0, y0, x1, y1]) => {
      if (Math.abs(y0 - y1) < tol && (Math.abs(y0 - o.y) < tol || Math.abs(y0 - (o.y + o.h)) < tol)) return overlap(x0, x1, o.x, o.x + o.w);
      if (Math.abs(x0 - x1) < tol && (Math.abs(x0 - o.x) < tol || Math.abs(x0 - (o.x + o.w)) < tol)) return overlap(y0, y1, o.y, o.y + o.h);
      return false;
    });
}

/** Every PDF call, raw (numbers as they were passed, NaN included). */
function pdfCalls(f: Folio, L: FolioLayout, pg: PageSettings): unknown[][] {
  const calls: unknown[][] = [];
  const rec = new Proxy({}, { get: (_t, k) => (...a: unknown[]) => void calls.push([k, ...a]) });
  folioPdf(f, L, pg, (opts) => {
    calls.push(['new', opts]);
    return rec as never;
  });
  return calls;
}
/** Every number anywhere in a value (arrays and objects walked). */
const numbersIn = (v: unknown): number[] =>
  typeof v === 'number' ? [v] : Array.isArray(v) ? v.flatMap(numbersIn) : v && typeof v === 'object' ? Object.values(v).flatMap(numbersIn) : [];
/** The SVG and every PDF call hold finite numbers only. */
function expectFiniteOutput(f: Folio, L: FolioLayout, pg: PageSettings = page) {
  const svg = folioSvg(f, L, pg, 'file');
  expect(svg).not.toMatch(/NaN|Infinity|undefined/);
  const nums = numbersIn(pdfCalls(f, L, pg));
  expect(nums.length).toBeGreaterThan(0);
  expect(nums.filter((n) => !Number.isFinite(n))).toEqual([]);
}
/** Every number in a placed block's geometry is finite. */
const finiteBlock = (pb: PlacedBlock) =>
  [pb.rect, pb.stored, { x: pb.x, y: pb.y }, pb.box, pb.ink ?? {}, pb.cover ?? {}, pb.shapes].flatMap(numbersIn).every(Number.isFinite);

// ------------------------------------------------------------------ 1. unusable lines

describe('1. lines it can’t use: fallback or clamp, the warning, finite output', () => {
  it('a ruling with errors (several kinds), or with no line in its rect: stored rect, "unusable" warning, finite SVG and PDF, in mm and inches', () => {
    // Arrange
    const bad: RulingParams[] = [rp({ nib: -1 }), rp({ nib: NaN }), rp({ xNibs: 0 }), rp({ interlineNibs: -5 }), rp({ nib: 25, xNibs: 20 })];
    for (const unit of ['mm', 'in'] as const)
      for (const [k, r] of bad.entries())
        for (const rect of ['textblock', { x: 0, y: 0, w: 60, h: 40 }] as const) {
          const f = folio([fb('ruling', rect, r), fb('initial', corner)]);
          const pg = { ...page, unit };
          // Act
          const L = lay(f, pg);
          const box = box1(L);
          const w = folioWarnings(L, unit);
          // Assert
          expect(box.rect, `${unit} ${k}`).toEqual(box.stored);
          expect(box.place).toEqual({ follows: null, unusable: 0, unfit: false, chosen: false, warnings: [] });
          expect(w).toContain(FOLIO_COPY.placeUnusable(name(1), rname(0)));
          expect(w).not.toContain(FOLIO_COPY.placeFree(name(1)));
          expect(finiteBlock(box)).toBe(true);
          expectFiniteOutput(f, L, pg);
        }
  });

  it('fewer lines than k: the bottom clamps to the last line’s baseline exactly, top on line 1, one "end past" warning, finite output', () => {
    for (const n of [1, 2, 3]) {
      // Arrange: a ruling holding exactly n lines.
      const h = (n - 1) * linePitch(R) + R.nib * R.xNibs;
      const rr = fb('ruling', { x: 0, y: 10, w: 120, h }, rp());
      const f = folio([rr, fb('initial', { x: 2, y: 12, w: 10, h: 10 }, ip({ lines: 5 }))]);
      // Act
      const L = lay(f);
      const box = box1(L);
      const lines = pageLines(byType(L, 'ruling')[0]!);
      const o = outlineOf(box);
      // Assert
      expect(lines.length).toBe(n);
      expect(o.y).toBeCloseTo(lines[0]!.waist + EDGE_PAD - EDGE_PAD, 9);
      expect(Math.abs(o.y - lines[0]!.waist)).toBeLessThanOrEqual(10 * EPS);
      expect(Math.abs(o.y + o.h - lines[n - 1]!.base)).toBeLessThanOrEqual(10 * EPS);
      expect(box.place).toEqual({ follows: 0, unusable: null, unfit: false, chosen: false, warnings: [INITIAL_COPY.endPast(n)] });
      expect(folioWarnings(L, 'mm').filter((w) => w.startsWith(`${name(1)}: `))).toEqual([FOLIO_COPY.blockSays(name(1), INITIAL_COPY.endPast(n))]);
      expectFiniteOutput(f, L);
    }
  });

  it('k lines exactly available: no warning (the boundary of "end past")', () => {
    const h = 2 * linePitch(R) + R.nib * R.xNibs; // 3 lines
    const L = lay(folio([fb('ruling', { x: 0, y: 10, w: 120, h }), fb('initial', { x: 2, y: 12, w: 10, h: 10 }, ip({ lines: 3 }))]));
    expect(box1(L).place).toEqual({ follows: 0, unusable: null, unfit: false, chosen: false, warnings: [] });
    expect(folioWarnings(L, 'mm').filter((w) => w.includes(name(1)))).toEqual([]);
  });
});

// ------------------------------------------------------------------ 2. start line

describe('2. start line', () => {
  it('hostile raw start lines straight into the folio (not parsed): an error, nothing drawn, not placed, no placing warnings, finite output', () => {
    for (const startLine of [0, -1, -0, 1.5, NaN, 1e9, Infinity, -Infinity, '2', null, undefined, RANGES.startLine.max + 1]) {
      // Arrange
      const f = folio([fb('ruling', 'textblock'), fb('initial', corner, { ...I, startLine })]);
      // Act
      const L = lay(f);
      const box = box1(L);
      // Assert
      expect(box.errors, String(startLine)).toEqual([INITIAL_COPY.wholeRange(INITIAL_COPY.labels.startLine, RANGES.startLine.min, RANGES.startLine.max)]);
      expect(box.shapes).toEqual([]);
      expect(box.rect).toEqual(box.stored);
      expect(box.place).toEqual({ follows: null, unusable: null, unfit: false, chosen: false, warnings: [] });
      expect(placingWarnings(folioWarnings(L, 'mm'), name(1), [rname(0)])).toEqual([]);
      // (The check would see one: the same box with a valid start line far past the end is warned.)
      expect(placingWarnings(folioWarnings(lay(folio([fb('ruling', 'textblock'), fb('initial', corner, ip({ startLine: 400 }))])), 'mm'), name(1), [rname(0)])).toHaveLength(1);
      expectFiniteOutput(f, L);
    }
  });

  it('parse: hostile start lines take the default; the max is kept', () => {
    for (const v of [0, -1, 1.5, NaN, Infinity, '2', null, RANGES.startLine.max + 1, RANGES.startLine.max + 0.5]) expect(parseInitialParams({ startLine: v }).startLine).toBe(I.startLine);
    expect(parseInitialParams({ startLine: RANGES.startLine.max }).startLine).toBe(RANGES.startLine.max);
  });

  it('boundaries: start on the last line (no warning), one past it and the max (clamped, "start past"), exact positions', () => {
    // Arrange: a ruling with 4 lines.
    const h = 3 * linePitch(R) + R.nib * R.xNibs;
    const rr = fb('ruling', { x: 0, y: 10, w: 120, h });
    const at = (startLine: number, lines = 1) => {
      const L = lay(folio([rr, fb('initial', { x: 2, y: 12, w: 10, h: 10 }, ip({ startLine, lines }))]));
      return { L, box: box1(L), lines: pageLines(L.blocks[0]!) };
    };
    // Act / Assert
    const last = at(4);
    expect(last.lines.length).toBe(4);
    expect(last.box.place!.warnings).toEqual([]);
    for (const s of [5, 6, RANGES.startLine.max]) {
      const past = at(s);
      expect(past.box.place!.warnings, String(s)).toEqual([INITIAL_COPY.startPast(4)]);
      // Clamped: the same rect as starting on the last line.
      expect(past.box.rect).toEqual(last.box.rect);
    }
    const o = outlineOf(last.box);
    expect(Math.abs(o.y - last.lines[3]!.waist)).toBeLessThanOrEqual(10 * EPS);
    expect(Math.abs(o.y + o.h - last.lines[3]!.base)).toBeLessThanOrEqual(10 * EPS);
    // Start on the last line with k = 2: only "end past".
    expect(at(4, 2).box.place!.warnings).toEqual([INITIAL_COPY.endPast(4)]);
    // Start past and k past: only "start past" (the end is not reported twice).
    expect(at(9, 3).box.place!.warnings).toEqual([INITIAL_COPY.startPast(4)]);
  });
});

// ------------------------------------------------------------------ 3. hostile params

describe('3. hostile params (property, 300 seeded runs)', () => {
  const OMIT = Symbol('omit');
  const near = (v: number) => [v, v - 1e-9, v + 1e-9, v * (1 + Number.EPSILON), -v];
  const JUNK: unknown[] = [OMIT, null, true, 'x', '12', '', [], {}, NaN, Infinity, -Infinity, -1, 0, -0, 1e308, -1e308, 1e-320, 2.5, 3, 20, 21, 500, 501, ...near(RECT_LIMIT), ...near(RANGES.hang.max), 'square', 'set', 'asc', 'desc', 'waist', 'base', 'bold', 'thin'];
  const keys = Object.keys(INITIAL_DEFAULTS) as (keyof InitialParams)[];

  it('width and hang at, just under and over their limits', () => {
    expect(parseInitialParams({ width: RECT_LIMIT }).width).toBe(RECT_LIMIT);
    expect(parseInitialParams({ width: RECT_LIMIT - 1e-9 }).width).toBe(RECT_LIMIT - 1e-9);
    expect(parseInitialParams({ width: RECT_LIMIT + 1e-9 }).width).toBe(I.width);
    expect(parseInitialParams({ width: 0 }).width).toBe(I.width);
    expect(parseInitialParams({ hang: RANGES.hang.max }).hang).toBe(RANGES.hang.max);
    expect(parseInitialParams({ hang: RANGES.hang.max - 1e-9 }).hang).toBe(RANGES.hang.max - 1e-9);
    expect(parseInitialParams({ hang: RANGES.hang.max + 1e-9 }).hang).toBe(I.hang);
    expect(parseInitialParams({ hang: RECT_LIMIT }).hang).toBe(RANGES.hang.max >= RECT_LIMIT ? RECT_LIMIT : I.hang);
    expect(parseInitialParams({ hang: 0 }).hang).toBe(0);
    expect(RANGES.width.max).toBeLessThanOrEqual(RECT_LIMIT);
    expect(RANGES.hang.max).toBeLessThanOrEqual(RECT_LIMIT);
  });

  it('parse never throws and gives valid, finite params; placed over a random ruling the box stays finite, a rect any page could hold, and never hangs', () => {
    const rand = mulberry32(20261212);
    const pick = <T>(xs: readonly T[]): T => xs[Math.floor(rand() * xs.length)]!;
    const failures: string[] = [];
    const t0 = performance.now();
    for (let run = 0; run < 300; run++) {
      // Arrange: each field good, junk or missing.
      const raw: Record<string, unknown> = {};
      for (const k of keys) {
        const v = rand() < 0.5 ? pick(JUNK) : INITIAL_DEFAULTS[k];
        if (v !== OMIT) raw[k] = v;
      }
      const r = rp({ nib: pick([0.5, 1, 3, 10, 25]), xNibs: pick([1, 4, 20]), ascNibs: pick([1, 3, 20]), descNibs: pick([1, 3, 20]), interlineNibs: pick([0, 2, 40]), showAsc: rand() < 0.5, showDesc: rand() < 0.5 });
      const stored = { x: pick([-50, 0, 2, 100]), y: pick([-50, 0, 2, 150]), w: pick([1, 20, RECT_LIMIT]), h: pick([1, 20, RECT_LIMIT]) };
      // Act
      const p = parseInitialParams(raw);
      const parsed = folio([fb('ruling', 'textblock', r), fb('initial', stored, p, pick(['text', 'page']))]);
      const rawFolio = folio([fb('ruling', 'textblock', r), fb('initial', stored, raw)]);
      let L: FolioLayout, LR: FolioLayout;
      try {
        L = lay(parsed);
        LR = lay(rawFolio);
        folioWarnings(L, 'mm');
        folioWarnings(LR, 'mm');
      } catch (e) {
        failures.push(`${run}: threw ${(e as Error).message} ${JSON.stringify(raw)}`);
        continue;
      }
      // Assert
      if (initial.validate(p, 'mm').length) failures.push(`${run}: parsed params invalid ${JSON.stringify(p)}`);
      if (!Object.values(p).every((v) => typeof v !== 'number' || Number.isFinite(v))) failures.push(`${run}: not finite ${JSON.stringify(p)}`);
      if (p.width > RECT_LIMIT || p.hang > RANGES.hang.max) failures.push(`${run}: not clamped ${JSON.stringify(p)}`);
      for (const box of [box1(L), box1(LR)]) {
        if (!finiteBlock(box)) failures.push(`${run}: geometry not finite`);
        if (box.place!.follows === null && JSON.stringify(box.rect) !== JSON.stringify(box.stored)) failures.push(`${run}: free but not at stored`);
        if (box.place!.follows !== null && !isRect(box.rect)) failures.push(`${run}: placed rect fails isRect ${JSON.stringify(box.rect)}`);
      }
      if (run % 10 === 0) {
        const svg = folioSvg(parsed, L, page, 'file') + folioSvg(rawFolio, LR, page, 'file');
        if (/NaN|Infinity/.test(svg)) failures.push(`${run}: SVG not finite`);
      }
    }
    expect(failures).toEqual([]);
    // "Never hangs": 300 runs of two layouts each, well inside the unit-test budget.
    expect(performance.now() - t0).toBeLessThan(4000);
  });
});

// ------------------------------------------------------------------ 4. below its ruling

describe('4. a letter box below its ruling', () => {
  it('below one ruling but over another: follows the one under it, placed as if the upper weren’t there; not "move it above" (it follows), the overlap warning instead', () => {
    // Arrange
    const lower = fb('ruling', 'textblock');
    const upper = fb('ruling', { x: 0, y: 0, w: 60, h: 60 }, rp({ nib: 2 }));
    // Act
    const L = lay(folio([lower, fb('initial', corner), upper]));
    const ref = lay(folio([lower, fb('initial', corner)]));
    const w = folioWarnings(L, 'mm');
    // Assert
    expect(box1(L).place).toEqual({ follows: 0, unusable: null, unfit: false, chosen: false, warnings: [] });
    expect(box1(L).rect).toEqual(box1(ref).rect);
    // c56caaf: "move it above" only for a free box; one that follows lines lower down gets the overlap warning.
    expect(w).not.toContain(FOLIO_COPY.placeBelow(name(1), rname(2)));
    expect(w).not.toContain(FOLIO_COPY.placeFree(name(1)));
    expect(w).toContain(FOLIO_COPY.overlap(name(1), rname(2)));
  });

  it('below two rulings: one "move it above" for each, free at its stored rect, no "not over" and no overlap warning', () => {
    const L = lay(folio([fb('initial', corner), fb('ruling', 'textblock'), fb('ruling', { x: 0, y: 0, w: 60, h: 60 })]));
    const w = folioWarnings(L, 'mm');
    expect(box1(L).rect).toEqual(box1(L).stored);
    expect(box1(L).place).toEqual({ follows: null, unusable: null, unfit: false, chosen: false, warnings: [] });
    expect(w.filter((s) => s === FOLIO_COPY.placeBelow(name(0), rname(1)) || s === FOLIO_COPY.placeBelow(name(0), rname(2)))).toHaveLength(2);
    expect(w).not.toContain(FOLIO_COPY.placeFree(name(0)));
    expect(w).not.toContain(FOLIO_COPY.overlap(name(0), rname(1)));
    expect(w).not.toContain(FOLIO_COPY.overlap(name(0), rname(2)));
  });

  it('a ruling above that isn’t over its box: no "move it above"; free, "not over a block with lines"', () => {
    const L = lay(folio([fb('initial', corner), fb('ruling', { x: 80, y: 120, w: 40, h: 40 })]));
    const w = folioWarnings(L, 'mm');
    expect(w).not.toContain(FOLIO_COPY.placeBelow(name(0), rname(1)));
    expect(w).toContain(FOLIO_COPY.placeFree(name(0)));
  });

  it('a plait above it (no lines): the overlap warning stays (the letter box can’t hide)', () => {
    const L = lay(folio([fb('ruling', 'textblock'), fb('initial', corner), fb('plait', { x: 0, y: 0, w: 60, h: 60 })]));
    const w = folioWarnings(L, 'mm');
    expect(box1(L).place!.follows).toBe(0);
    expect(w).toContain(FOLIO_COPY.overlap(name(1), pname(2)));
    expect(w.filter((s) => s.includes('above') && s.startsWith(name(1)))).toEqual([]);
  });
});

// ------------------------------------------------------------------ 5. a block between

describe('5. a block between it and its ruling', () => {
  const r1 = fb('ruling', 'textblock');
  const lb = fb('initial', corner);
  const ref = () => box1(lay(folio([r1, lb])));

  it('a usable ruling between: it is the nearest, so it is followed (no "covers" warning)', () => {
    const L = lay(folio([r1, fb('ruling', { x: 0, y: 0, w: 60, h: 60 }, rp({ nib: 2 })), lb]));
    expect(box1(L).place!.follows).toBe(1);
    expect(folioWarnings(L, 'mm').filter((s) => s === FOLIO_COPY.placeCovered(rname(1), name(2), rname(0)))).toEqual([]);
    expect(box1(L).rect).not.toEqual(ref().rect);
  });

  it('a ruling with errors between: passed over, the lower ruling is followed, the rect is as without it, and no "covers" warning (it draws nothing)', () => {
    const L = lay(folio([r1, fb('ruling', { x: 0, y: 0, w: 60, h: 60 }, rp({ nib: -1 })), lb]));
    const w = folioWarnings(L, 'mm');
    expect(box1(L).place).toEqual({ follows: 0, unusable: null, unfit: false, chosen: false, warnings: [] });
    expect(box1(L).rect).toEqual(ref().rect);
    expect(w).not.toContain(FOLIO_COPY.placeCovered(rname(1), name(2), rname(0)));
    expect(w).not.toContain(FOLIO_COPY.placeUnusable(name(2), rname(1)));
  });

  it('a ruling with no lines between: passed over (not "unusable"), the lower one followed; "covers" only when its cover hides a line inside the box’s rect', () => {
    // Arrange: rects that can't hold a 25 mm nib's line. Line 1's waistline is on the text block's top, its
    // baseline 12 mm below: a 10 mm cover hides no line inside the box (only the waistline on its edge), 20 mm does.
    for (const [h, covers] of [[10, false], [20, true]] as const) {
      const mid = fb('ruling', { x: 0, y: 0, w: 60, h }, rp({ nib: 25, xNibs: 20 }));
      // Act
      const L = lay(folio([r1, mid, lb]));
      const w = folioWarnings(L, 'mm');
      // Assert
      expect(box1(L).place).toEqual({ follows: 0, unusable: null, unfit: false, chosen: false, warnings: [] });
      expect(box1(L).rect).toEqual(ref().rect);
      expect(w.includes(FOLIO_COPY.placeCovered(rname(1), name(2), rname(0))), `h ${h}`).toBe(covers);
      expect(w).not.toContain(FOLIO_COPY.placeUnusable(name(2), rname(1)));
    }
  });

  it('a plait between: the ruling under is still followed, the placed rect is exactly as without the plait', () => {
    const L = lay(folio([r1, fb('plait', { x: 0, y: 0, w: 60, h: 60 }), lb]));
    expect(box1(L).place!.follows).toBe(0);
    expect(box1(L).rect).toEqual(ref().rect);
    expect(box1(L).shapes).toEqual(ref().shapes);
  });

  it('a block between that isn’t over its box: no "covers" warning even when it hides the ruling elsewhere', () => {
    const small = { ...P, ...plait.resolve(plait.parse({ tw: 6, th: 6, cols: 3, rows: 3, cord: 1 })) };
    const L = lay(folio([r1, fb('plait', { x: 60, y: 0, w: 18, h: 18 }, small), lb]));
    // The plait does hide some of the ruling (elsewhere), so the check isn't vacuous.
    expect(segsOf(L.blocks[0]!.shapes).length).not.toBe(segsOf(lay(folio([r1, lb])).blocks[0]!.shapes).length);
    expect(folioWarnings(L, 'mm')).not.toContain(FOLIO_COPY.placeCovered(pname(1), name(2), rname(0)));
  });
});

// ------------------------------------------------------------------ 6. margins

describe('6. margin changes', () => {
  const pageBox = fb('initial', { x: 25, y: 25, w: 20, h: 20 }, undefined, 'page');

  it('a ruling that moves with the text block (textblock or text-anchored) takes the box with it: the box re-snaps to the moved lines', () => {
    for (const r of [fb('ruling', 'textblock'), fb('ruling', { x: 0, y: 0, w: 120, h: 150 })]) {
      // Arrange / Act
      const A = lay(folio([r, pageBox], { kind: 'equal', m: 20 }));
      const B = lay(folio([r, pageBox], { kind: 'equal', m: 24 }));
      // Assert
      for (const L of [A, B]) {
        const box = box1(L);
        const lines = pageLines(L.blocks[0]!);
        const o = outlineOf(box);
        expect(box.place!.follows).toBe(0);
        expect(box.stored).toEqual({ x: 25, y: 25, w: 20, h: 20 });
        expect(Math.abs(o.y - lines[0]!.waist)).toBeLessThanOrEqual(10 * EPS);
        expect(Math.abs(o.y + o.h - lines[1]!.base)).toBeLessThanOrEqual(10 * EPS);
        expect(Math.abs(o.x - L.text.x)).toBeLessThanOrEqual(10 * EPS);
      }
      expect(box1(B).rect.x - box1(A).rect.x).toBeCloseTo(4, 9);
      expect(box1(B).rect.y - box1(A).rect.y).toBeCloseTo(4, 9);
    }
  });

  it('changes that don’t move the lines leave the box exactly still (toEqual, not close)', () => {
    // Arrange
    const r = fb('ruling', 'textblock');
    const base = box1(lay(folio([r, fb('initial', corner)])));
    const variants: [string, Folio, Pick<PageSettings, 'paper' | 'orient' | 'unit'>][] = [
      ['inches', folio([r, fb('initial', corner)]), { ...page, unit: 'in' }],
      ['a plait elsewhere', folio([r, fb('plait', { x: 80, y: 150, w: 30, h: 30 }), fb('initial', corner)]), page],
      ['ruling slant, asc, desc, bounds, bold', folio([fb('ruling', 'textblock', rp({ slant: true, showAsc: !R.showAsc, showDesc: !R.showDesc, bounds: !R.bounds })), fb('initial', corner)]), page],
      ['a different stored rect over the same first line', folio([r, fb('initial', { x: 5, y: 1, w: 3, h: 3 })]), page],
      ['the box’s own pen', folio([r, fb('initial', corner, ip({ nib: 1.25, xNibs: 7, lineStyle: 'bold' }))]), page],
    ];
    for (const [what, f, pg] of variants) {
      // Act
      const box = box1(lay(f, pg));
      // Assert
      expect(box.rect, what).toEqual(base.rect);
      expect(box.box, what).toEqual(base.box);
    }
    // A change that does move the lines does move the box.
    expect(box1(lay(folio([fb('ruling', 'textblock', rp({ xNibs: 5 })), fb('initial', corner)]))).rect).not.toEqual(base.rect);
  });
});

// ------------------------------------------------------------------ 7. cover edges

describe('7. cover edges, exact', () => {
  const lines: GuideLine[] = [
    { asc: 10, waist: 19, base: 31, desc: 40 },
    { asc: 46, waist: 55, base: 67, desc: 76 },
    { asc: 82, waist: 91, base: 103, desc: 112 },
  ];
  const lb = letterBox(ip({ lines: 2 }), lines, 30, 3)!;
  const o = lb.outline;
  const right = lb.rect.x + lb.rect.w;
  const hline = (y: number): Shape => ({ kind: 'path', segs: [{ op: 'M', x: 0, y }, { op: 'L', x: 200, y }], style: LINE_STYLE.thin });
  const vline = (x: number): Shape => ({ kind: 'path', segs: [{ op: 'M', x, y: 0 }, { op: 'L', x, y: 150 }], style: LINE_STYLE.thin });

  it('letterBox: the rect is the outline grown by EDGE_PAD (10·EPS), plus the gap on the right', () => {
    expect(EDGE_PAD).toBe(10 * EPS);
    expect(o).toEqual({ x: 30, y: 19, w: 48, h: 48 });
    expect(lb.rect).toEqual({ x: 30 - EDGE_PAD, y: 19 - EDGE_PAD, w: 48 + 3 + 2 * EDGE_PAD, h: 48 + 2 * EDGE_PAD });
  });

  it('a line on an edge, or within the pad outside it, is cut exactly at the rect; one just past the pad is kept whole (same object)', () => {
    // Horizontal: on the top and bottom edges and up to 0.9 pad outside → cut to [0, rect.x] and [right, 200].
    for (const y of [o.y, o.y - 0.5 * EDGE_PAD, o.y - 0.9 * EDGE_PAD, o.y + o.h, o.y + o.h + 0.5 * EDGE_PAD, o.y + o.h + 0.9 * EDGE_PAD]) {
      const cut = cutShapes([hline(y)], [lb.rect])!;
      expect(cut, `y ${y}`).not.toBeNull();
      expectSegs(segsOf(cut.shapes).map(({ s }) => s), [
        [0, y, lb.rect.x, y],
        [right, y, 200, y],
      ], `y ${y}`);
    }
    // Just past the pad (2 pads, 1e-6 mm, 0.001 mm) and on the rect's own edges: kept whole.
    for (const y of [o.y - 2 * EDGE_PAD, o.y - 1e-6, o.y - 1e-3, o.y + o.h + 2 * EDGE_PAD, o.y + o.h + 1e-6, lb.rect.y, lb.rect.y + lb.rect.h]) {
      const s = hline(y);
      expect(cutShapes([s], [lb.rect]), `y ${y}`).toBeNull();
    }
    // Vertical: on the left edge, on the outline's right edge (inside the gap), within the pad left → cut to above / below.
    for (const x of [o.x, o.x - 0.5 * EDGE_PAD, o.x + o.w, o.x + o.w + lb.gap]) {
      const cut = cutShapes([vline(x)], [lb.rect])!;
      expect(cut, `x ${x}`).not.toBeNull();
      expectSegs(segsOf(cut.shapes).map(({ s }) => s), [
        [x, 0, x, lb.rect.y],
        [x, lb.rect.y + lb.rect.h, x, 150],
      ], `x ${x}`);
    }
    for (const x of [o.x - 2 * EDGE_PAD, o.x - 1e-6, right + EDGE_PAD, right]) expect(cutShapes([vline(x)], [lb.rect]), `x ${x}`).toBeNull();
  });

  it('in a folio (asc/desc and waist/base tops and bottoms, interline 0 so lines coincide on the edges, bounds, hangs): exact cut shapes, no line on any outline edge, lines outside whole', () => {
    const cases: [Partial<InitialParams>, Partial<RulingParams>][] = [
      [{ top: 'asc', bottom: 'desc' }, { interlineNibs: 0 }],
      [{}, { interlineNibs: 0 }],
      [{ lines: 3 }, { interlineNibs: 0, ascNibs: 2, descNibs: 2 }],
      [{ top: 'asc', bottom: 'desc', lines: 1 }, {}],
      [{ hang: 5 }, {}],
      [{ widthMode: 'set', width: 13.3, gapNibs: 0 }, { interlineNibs: 0 }],
    ];
    for (const [lp, rr] of cases) {
      // Arrange
      const r = rp({ showAsc: true, showDesc: true, bounds: true, slant: false, ...rr });
      const what = JSON.stringify([lp, rr]);
      const whole = lay(folio([fb('ruling', 'textblock', r)])).blocks[0]!;
      // Act
      const L = lay(folio([fb('ruling', 'textblock', r), fb('initial', corner, ip(lp))]));
      const rule = L.blocks[0]!;
      const box = box1(L);
      const o = outlineOf(box);
      // Assert: the ruling's dashed pieces aside (section 8), exactly the oracle's cut of the uncut lines.
      const dashedYs = segsOf(whole.shapes, whole.x, whole.y).filter(({ dash }) => dash).map(({ s }) => s[1]);
      const solid = (xs: Seg[]) => xs.filter(({ s }) => !(s[1] === s[3] && dashedYs.some((y) => Math.abs(y - s[1]) <= TOL)));
      const got = sortSegs(solid(segsOf(rule.shapes, rule.x, rule.y)).map(({ s }) => s));
      const want = sortSegs(cutByRect(solid(segsOf(whole.shapes, whole.x, whole.y)), box.rect));
      expectSegs(got, want, what);
      expect(onEdges(segsOf(rule.shapes, rule.x, rule.y), o), what).toEqual([]);
      // Some line did lie along an edge (so the check isn't vacuous): one of the uncut lines is on the top or bottom edge.
      expect(onEdges(segsOf(whole.shapes, whole.x, whole.y), o).length, what).toBeGreaterThan(0);
    }
  });

  it('in a folio with a hang: the bounds line runs through the box and is cut at the rect; no line on any outline edge', () => {
    const L = lay(folio([fb('ruling', 'textblock', rp({ bounds: true })), fb('initial', corner, ip({ hang: 7.5 }))]));
    const rule = L.blocks[0]!;
    const box = box1(L);
    const segs = segsOf(rule.shapes, rule.x, rule.y);
    const o = outlineOf(box);
    expect(Math.abs(o.x - (L.text.x - 7.5))).toBeLessThanOrEqual(10 * EPS);
    expect(onEdges(segs, o)).toEqual([]);
    const ls = pageLines(rule);
    const left = segs.filter(({ s }) => Math.abs(s[0] - L.text.x) < TOL && Math.abs(s[2] - L.text.x) < TOL);
    expect(left.map(({ s }) => [s[1], s[3]])).toEqual([
      [ls[0]!.asc, box.rect.y],
      [box.rect.y + box.rect.h, ls.at(-1)!.desc],
    ]);
  });
});

// ------------------------------------------------------------------ 8. dash phase

describe('8. the dashed lines cut by the box keep their dash phase', () => {
  const cycle = [...ASC_DESC_DASH];
  const period = cycle[0]! + cycle[1]!;
  /** The inked intervals of a dashed run [a, b] whose pattern starts at `from`. */
  const dashInk = (a: number, b: number, from: number): [number, number][] => {
    const out: [number, number][] = [];
    for (let p = from + Math.floor((a - from) / period) * period; p < b; p += period) {
      const s = Math.max(p, a);
      const e = Math.min(p + cycle[0]!, b);
      if (e - s > 1e-12) out.push([s, e]);
    }
    return out;
  };
  const merge = (xs: [number, number][]): [number, number][] => {
    const s = [...xs].sort((p, q) => p[0] - q[0]);
    const out: [number, number][] = [];
    for (const iv of s) {
      const last = out.at(-1);
      if (last && iv[0] <= last[1] + 1e-9) last[1] = Math.max(last[1], iv[1]);
      else out.push([...iv]);
    }
    return out;
  };
  /** Ink of the dashed horizontal pieces at y (each piece's pattern restarts at its own start; solid pieces all ink). */
  const inkAt = (segs: Seg[], y: number) =>
    merge(atY(segs, y).flatMap(({ s, dash }) => (dash ? dashInk(Math.min(s[0], s[2]), Math.max(s[0], s[2]), Math.min(s[0], s[2])) : [[Math.min(s[0], s[2]), Math.max(s[0], s[2])] as [number, number]])));
  const minus = (ink: [number, number][], a: number, b: number): [number, number][] =>
    ink.flatMap(([s, e]): [number, number][] => [
      ...(Math.min(e, a) - s > 1e-12 ? [[s, Math.min(e, a)] as [number, number]] : []),
      ...(e - Math.max(s, b) > 1e-12 ? [[Math.max(s, b), e] as [number, number]] : []),
    ]);

  it('ascender and descender lines through the box: the ink left equals the uncut line’s ink minus the rect, within 1e-9', () => {
    for (const lp of [{}, { hang: 4.3 }, { widthMode: 'set' as const, width: 23.7 }, { gapNibs: 1.7 }, { startLine: 2, lines: 3 }]) {
      // Arrange
      const r = rp({ showAsc: true, showDesc: true, slant: false, bounds: false });
      const p = ip(lp);
      const rect = { ...corner, y: corner.y + (p.startLine - 1) * linePitch(R) };
      const cut = lay(folio([fb('ruling', 'textblock', r), fb('initial', rect, p)]));
      const whole = lay(folio([fb('ruling', 'textblock', r)]));
      const box = box1(cut);
      const ls = pageLines(cut.blocks[0]!);
      const cutSegs = segsOf(cut.blocks[0]!.shapes, cut.blocks[0]!.x, cut.blocks[0]!.y);
      const wholeSegs = segsOf(whole.blocks[0]!.shapes, whole.blocks[0]!.x, whole.blocks[0]!.y);
      // Lines whose asc or desc runs through the box's interior.
      const ys = ls.flatMap((l) => [l.asc, l.desc]).filter((y) => y > box.rect.y + 1e-6 && y < box.rect.y + box.rect.h - 1e-6);
      expect(ys.length, JSON.stringify(lp)).toBeGreaterThan(0);
      for (const y of ys) {
        // Act
        const got = inkAt(cutSegs, y);
        const want = merge(minus(inkAt(wholeSegs, y), box.rect.x, box.rect.x + box.rect.w));
        // Assert
        expect(got.length, `${JSON.stringify(lp)} y ${y}`).toBe(want.length);
        got.forEach(([s, e], i) => {
          expect(Math.abs(s - want[i]![0])).toBeLessThanOrEqual(TOL);
          expect(Math.abs(e - want[i]![1])).toBeLessThanOrEqual(TOL);
        });
      }
    }
  });
});

// ------------------------------------------------------------------ 9. two boxes

describe('9. two letter boxes on one ruling', () => {
  /** The letter box with its `place` wrapped to record the order it is called in. */
  const spying = () => {
    const calls: number[] = [];
    const place = initial.inFolio!.place!;
    const spy = { ...initial, inFolio: { ...initial.inFolio, place: (p: InitialParams, stored: Rect, g: Parameters<typeof place>[2]) => (calls.push(stored.x), place(p, stored, g)) } };
    return { calls, lk: lookupIn([plait, ruling, spy] as BlockType<unknown>[]) };
  };

  it('overlapping: each follows the ruling on its own (the other box has no lines), the overlap warning, not "hidden"', () => {
    // Arrange
    const a = fb('initial', corner, ip({ lines: 2 }));
    const b = fb('initial', { x: 6, y: 4, w: 20, h: 20 }, ip({ lines: 3, gapNibs: 2 }));
    const f = folio([fb('ruling', 'textblock'), a, b]);
    // Act
    const L = lay(f);
    const [A, B] = byType(L, 'initial');
    const w = folioWarnings(L, 'mm');
    // Assert: each is placed as it would be alone.
    expect([A!.place!.follows, B!.place!.follows]).toEqual([0, 0]);
    expect(A!.rect).toEqual(box1(lay(folio([fb('ruling', 'textblock'), a]))).rect);
    expect(B!.rect).toEqual(box1(lay(folio([fb('ruling', 'textblock'), b]))).rect);
    expect(A!.hidden).toBe(false);
    expect(w).toContain(FOLIO_COPY.overlap(name(1), name(2)));
    expect(w).not.toContain(FOLIO_COPY.placeBelow(name(1), name(2)));
    expect(w.filter((s) => s === FOLIO_COPY.placeFree(name(1)) || s === FOLIO_COPY.placeFree(name(2)))).toEqual([]);
    expectFiniteOutput(f, L);
  });

  it('placing runs bottom to top (list order), once per box', () => {
    const { calls, lk } = spying();
    const xs = [3, 7, 11];
    lay(folio([fb('ruling', 'textblock'), ...xs.map((x) => fb('initial', { x, y: 2, w: 20, h: 20 }))]), page, lk);
    const tx = lay(folio([])).text.x;
    expect(calls.map((x) => +(x - tx).toFixed(9))).toEqual(xs);
  });

  it('apart, one clamped: the warning is on that box alone', () => {
    // Arrange: a ruling with 3 lines; box A on line 1, box B asking for line 9.
    const h = 2 * linePitch(R) + R.nib * R.xNibs;
    const L = lay(folio([fb('ruling', { x: 0, y: 10, w: 150, h }), fb('initial', { x: 2, y: 12, w: 10, h: 10 }), fb('initial', { x: 100, y: 12, w: 10, h: 10 }, ip({ startLine: 9 }))]));
    const w = folioWarnings(L, 'mm');
    expect(w.filter((s) => s.startsWith(`${name(1)}: `))).toEqual([]);
    expect(w.filter((s) => s.startsWith(`${name(2)}: `))).toEqual([FOLIO_COPY.blockSays(name(2), INITIAL_COPY.startPast(3))]);
  });
});

// ------------------------------------------------------------------ 10. reorder and delete

describe('10. reorder and delete', () => {
  const r1 = fb('ruling', 'textblock');
  const r2 = fb('ruling', { x: 0, y: 30, w: 80, h: 60 }, rp({ nib: 2 }));
  const lb = fb('initial', { x: 2, y: 32, w: 10, h: 10 });
  const rectOf = (blocks: FolioBlock[]) => box1(lay(folio(blocks))).rect;

  it('the ruling it followed moved above it: the next ruling below is followed (no "move it above": it follows; the overlap warning)', () => {
    const L = lay(folio([r1, lb, r2]));
    expect(box1(L).place!.follows).toBe(0);
    expect(box1(L).rect).toEqual(rectOf([r1, lb]));
    expect(folioWarnings(L, 'mm')).not.toContain(FOLIO_COPY.placeBelow(name(1), rname(2)));
    expect(folioWarnings(L, 'mm')).toContain(FOLIO_COPY.overlap(name(1), rname(2)));
  });

  it('both moved above: free at its stored rect, "move it above" each', () => {
    const L = lay(folio([lb, r1, r2]));
    expect(box1(L).rect).toEqual(box1(L).stored);
    expect(box1(L).place!.follows).toBeNull();
    const w = folioWarnings(L, 'mm');
    expect(w).toContain(FOLIO_COPY.placeBelow(name(0), rname(1)));
    expect(w).toContain(FOLIO_COPY.placeBelow(name(0), rname(2)));
  });

  it('the ruling it followed deleted: the next one; all deleted: free with "not over"', () => {
    expect(rectOf([r1, r2, lb])).not.toEqual(rectOf([r1, lb]));
    const L = lay(folio([r1, lb]));
    expect(box1(L).place!.follows).toBe(0);
    const none = lay(folio([lb]));
    expect(box1(none).rect).toEqual(box1(none).stored);
    expect(folioWarnings(none, 'mm')).toContain(FOLIO_COPY.placeFree(name(0)));
  });
});

// ------------------------------------------------------------------ random folios

/** A random folio with plaits, rulings and letter boxes (valid params), page/text anchors, all margin kinds. */
function randomFolio(rand: () => number, withLetter = true): Folio {
  const pick = <T>(xs: readonly T[]): T => xs[Math.floor(rand() * xs.length)]!;
  const num = (lo: number, hi: number) => Math.round((lo + rand() * (hi - lo)) * 100) / 100;
  const int = (lo: number, hi: number) => lo + Math.floor(rand() * (hi - lo + 1));
  const margins: Margins = pick([{ kind: 'canon' }, { kind: 'equal', m: num(12, 30) }, { kind: 'custom', top: num(10, 30), bottom: num(25, 45), inner: num(10, 30), outer: num(10, 30) }] as Margins[]);
  const blocks = Array.from({ length: int(1, 6) }, (): FolioBlock => {
    const type: Kind = withLetter ? pick(['plait', 'ruling', 'initial', 'initial'] as const) : pick(['plait', 'ruling'] as const);
    const anchor = pick(['text', 'page'] as const);
    const rect = type !== 'initial' && rand() < 0.3 ? 'textblock' : { x: num(-10, 120), y: num(-10, 180), w: num(5, 120), h: num(5, 150) };
    const params =
      type === 'plait'
        ? plait.resolve(plait.parse({ tw: num(4, 12), th: num(4, 12), cols: int(1, 5), rows: int(1, 5), cord: num(0.3, 1.5) }))
        : type === 'ruling'
          ? rp({ nib: num(1, 4), xNibs: int(3, 5), interlineNibs: int(0, 3), showAsc: rand() < 0.5, showDesc: rand() < 0.5, bounds: rand() < 0.5 })
          : ip({ lines: int(1, 5), startLine: int(1, 8), top: pick(['waist', 'asc'] as const), bottom: pick(['base', 'desc'] as const), widthMode: pick(['square', 'set'] as const), width: num(5, 60), hang: num(0, 20), gapNibs: num(0, 3), outline: rand() < 0.8 });
    return fb(type, rect, params, anchor);
  });
  return folio(blocks, margins);
}

// ------------------------------------------------------------------ 11. stored

describe('11. PlacedBlock.stored is always the user’s rect', () => {
  it('across 150 random folios: stored is fb.rect made absolute; only a placed box’s rect differs; the folio isn’t changed', () => {
    const rand = mulberry32(20261214);
    const failures: string[] = [];
    let placedSome = 0;
    for (let n = 0; n < 150; n++) {
      // Arrange
      const f = randomFolio(rand);
      const before = serializeFolio(f);
      const clone = structuredClone(f);
      const pg = { ...page, unit: rand() < 0.5 ? ('mm' as const) : ('in' as const) };
      // Act
      const L = lay(f, pg);
      // Assert
      for (const pb of L.blocks) {
        const r = pb.fb.rect;
        const want = r === 'textblock' ? L.text : pb.fb.anchor === 'text' ? { x: L.text.x + r.x, y: L.text.y + r.y, w: r.w, h: r.h } : r;
        if (JSON.stringify(pb.stored) !== JSON.stringify(want)) failures.push(`${n}/${pb.index}: stored ${JSON.stringify(pb.stored)} ≠ ${JSON.stringify(want)}`);
        if ((!pb.place || pb.place.follows === null) && JSON.stringify(pb.rect) !== JSON.stringify(pb.stored)) failures.push(`${n}/${pb.index}: not placed but rect ≠ stored`);
        if (pb.place?.follows != null) placedSome++;
        if (pb.block.type !== 'initial' && pb.place !== null) failures.push(`${n}/${pb.index}: place on a block without place`);
      }
      if (serializeFolio(f) !== before) failures.push(`${n}: folio changed`);
      expect(f).toEqual(clone);
    }
    expect(failures).toEqual([]);
    expect(placedSome).toBeGreaterThan(20);
  });
});

// ------------------------------------------------------------------ 12. round trip

describe('12. saving and loading folios with letter boxes', () => {
  it('120 random folios: parse(serialize) is the folio, re-save byte-identical, no notes', () => {
    const rand = mulberry32(20261215);
    for (let n = 0; n < 120; n++) {
      // Arrange
      const f = randomFolio(rand);
      const json = serializeFolio(f);
      // Act
      const { folio: back, notes } = parseFolio(JSON.parse(json), lookup);
      // Assert
      expect(notes, String(n)).toEqual([]);
      expect(back.blocks.map(({ id: _i, ...b }) => b)).toEqual(f.blocks.map(({ id: _i, ...b }) => b));
      expect(serializeFolio(back)).toBe(json);
    }
  });

  it('unknown types around letter boxes are dropped with the existing note; an older site drops the letter boxes the same way', () => {
    const rand = mulberry32(20261216);
    for (let n = 0; n < 60; n++) {
      // Arrange: some blocks renamed to types no version knows.
      const f = randomFolio(rand);
      const raw = JSON.parse(serializeFolio(f)) as { blocks: { type: string }[] };
      const unknown = ['initial2', 'Initial', 'letterbox', 'initial ', ''];
      let renamed = 0;
      raw.blocks.forEach((b) => {
        if (rand() < 0.3) {
          b.type = unknown[Math.floor(rand() * unknown.length)]!;
          renamed++;
        }
      });
      const kept = raw.blocks.filter((b) => ['plait', 'ruling', 'initial'].includes(b.type)).map((b) => b.type);
      // Act
      const now = parseFolio(raw, lookup);
      const old = parseFolio(raw, lookupIn([plait, ruling] as BlockType<unknown>[]));
      // Assert
      expect(now.folio.blocks.map((b) => b.type)).toEqual(kept);
      expect(now.notes).toEqual(renamed ? [FOLIO_COPY.unknownDropped(renamed)] : []);
      const oldDropped = renamed + kept.filter((t) => t === 'initial').length;
      expect(old.folio.blocks.map((b) => b.type)).toEqual(kept.filter((t) => t !== 'initial'));
      expect(old.notes).toEqual(oldDropped ? [FOLIO_COPY.unknownDropped(oldDropped)] : []);
    }
  });
});

// ------------------------------------------------------------------ 13. byte identity

describe('13. folios without a letter box: the same bytes as main', () => {
  /** PDF calls as JSON, the way tests/fixtures/gen-folio-noletter.mjs records them. */
  const pdfJson = (f: Folio, L: FolioLayout, pg: PageSettings) => JSON.stringify(pdfCalls(f, L, pg));
  /** Warnings as tokens (each FOLIO_COPY function returns its key and arguments), as the generator records them. */
  const tokenWarnings = (L: FolioLayout, unit: PageSettings['unit']): string => {
    const copy = FOLIO_COPY as unknown as Record<string, unknown>;
    const saved = { ...copy };
    for (const [k, v] of Object.entries(saved)) if (typeof v === 'function') copy[k] = (...a: unknown[]) => JSON.stringify([k, ...a]);
    try {
      return JSON.stringify(folioWarnings(L, unit));
    } finally {
      Object.assign(copy, saved);
    }
  };

  it('200 seeded folios (overlapping plaits and rulings, snapping, errors): SVG, PDF, re-save and warnings equal main’s (45aad38)', () => {
    // Arrange
    const golden = JSON.parse(readFileSync(new URL('./fixtures/folio-noletter-main.json', import.meta.url), 'utf8')) as {
      generatedFrom: string;
      cases: { svg: string; svgLength: number; pdf: string; pdfLength: number; store: string; warn: string; warnings: number }[];
    };
    const corpus = folioNoLetterCorpus();
    expect(golden.generatedFrom).toBe('45aad38');
    expect(golden.cases).toHaveLength(corpus.length);
    const sha = (s: string) => createHash('sha256').update(s).digest('hex');
    let hidden = 0;
    let errors = 0;
    let snapped = 0;
    // Act
    const got = corpus.map(({ page: pg, folio: raw }) => {
      const { folio: f } = parseFolio(raw, lookup);
      const L = folioLayout(f, pg, lookup);
      hidden += L.blocks.filter((pb) => pb.hidden || pb.cover && pb.shapes.length && pb.block.inFolio?.hide).length ? 1 : 0;
      errors += L.blocks.some((pb) => pb.errors.length) ? 1 : 0;
      snapped += L.snap ? 1 : 0;
      for (const pb of L.blocks) {
        expect(pb.rect).toEqual(pb.stored);
        expect(pb.place).toBeNull();
      }
      const svg = folioSvg(f, L, pg, 'file');
      const pdf = pdfJson(f, L, pg);
      const warn = tokenWarnings(L, pg.unit);
      return { svg: sha(svg), svgLength: svg.length, pdf: sha(pdf), pdfLength: pdf.length, store: sha(serializeFolio(f)), warn: sha(warn), warnings: (JSON.parse(warn) as unknown[]).length };
    });
    // Assert: the corpus exercises layers, errors and snapping, and every case is byte-identical with main.
    expect(hidden).toBeGreaterThan(20);
    expect(errors).toBeGreaterThan(10);
    expect(snapped).toBeGreaterThan(10);
    expect(got).toEqual(golden.cases);
  });
});
