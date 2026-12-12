/**
 * The letter box (blocks/initial.ts, core/initial.ts, core/initial-params.ts)
 * and placing in a folio (`inFolio.guides` / `inFolio.place`, the placement
 * pass in core/folio.ts).
 *
 * Covered: the block contract; its own page (k + 2 lines, the box over
 * lines start..start+k−1, lines under the box and gap cut, nothing on the
 * box's edges, no fit); following a ruling (top on the waistline or
 * ascender line, bottom on the baseline or descender line, within 10·EPS;
 * square and set width; hang; the gap in the ruling's nib widths; the
 * ruling's line style); exact cut shapes (no waistline, baseline or bounds
 * line on the box's edges, dashed ascender keeps its phase); the free
 * fallback (no ruling, ruling with errors or too short, rect too large);
 * clamped start and end lines; hostile params; a letter box below its
 * ruling; a block between hiding the ruling; page-anchored ruling with a
 * margin change; a snapped ruling keeps the box still; two letter boxes on
 * one ruling; reorder and delete pick the next ruling; parse round trip
 * and byte-identical re-save; folios without a letter box unchanged.
 */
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
import { INITIAL_COPY } from '../src/core/initial-copy.ts';
import { INITIAL_DEFAULTS, parseInitialParams, type InitialParams } from '../src/core/initial-params.ts';
import { EDGE_PAD, initialShapes, letterBox, ownPage, sampleLineCount } from '../src/core/initial.ts';
import { PAGE_DEFAULTS, type PageSettings } from '../src/core/page.ts';
import { applyPreset, type RulingParams } from '../src/core/ruling-params.ts';
import { ASC_DESC_DASH, LINE_STYLE, linePitch, rulingLines } from '../src/core/ruling.ts';
import { folioSvg } from '../src/render/folio-output.ts';

const lookup = lookupIn([plait, ruling, initial] as BlockType<unknown>[]);
const page: PageSettings = { ...PAGE_DEFAULTS, unit: 'mm' };
const R = ruling.defaults();
const I = initial.defaults();
const PAD = 10 * EPS;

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
/** A letter box rect near the text block's top-left (text-anchored). */
const corner: Rect = { x: 2, y: 2, w: 20, h: 20 };

const lay = (f: Folio, pg: Pick<PageSettings, 'paper' | 'orient' | 'unit'> = page) => folioLayout(f, pg, lookup);
const byType = (L: FolioLayout, t: Kind) => L.blocks.filter((pb) => pb.block.type === t);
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

/** Straight segments of path shapes, moved by (dx, dy), with their style's dash. */
function segsOf(shapes: readonly Shape[], dx = 0, dy = 0): { s: [number, number, number, number]; dash: readonly number[] | undefined }[] {
  const out: { s: [number, number, number, number]; dash: readonly number[] | undefined }[] = [];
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

/** Segments lying along an edge of `o` for some positive length (horizontal at its top or bottom, vertical at its left or right). */
function onEdges(segs: { s: [number, number, number, number] }[], o: Rect, tol = 1e-6): [number, number, number, number][] {
  const overlap = (a0: number, a1: number, b0: number, b1: number) => Math.min(Math.max(a0, a1), b1) - Math.max(Math.min(a0, a1), b0) > tol;
  return segs
    .map((g) => g.s)
    .filter(([x0, y0, x1, y1]) => {
      if (Math.abs(y0 - y1) < tol && (Math.abs(y0 - o.y) < tol || Math.abs(y0 - (o.y + o.h)) < tol)) return overlap(x0, x1, o.x, o.x + o.w);
      if (Math.abs(x0 - x1) < tol && (Math.abs(x0 - o.x) < tol || Math.abs(x0 - (o.x + o.w)) < tol)) return overlap(y0, y1, o.y, o.y + o.h);
      return false;
    });
}

/** Does any segment pass strictly inside the rect? */
const anyInside = (segs: { s: [number, number, number, number] }[], r: Rect, tol = 1e-6) =>
  segs.some(({ s: [x0, y0, x1, y1] }) => {
    const mx = (x0 + x1) / 2;
    const my = (y0 + y1) / 2;
    return mx > r.x + tol && mx < r.x + r.w - tol && my > r.y + tol && my < r.y + r.h - tol;
  });

// ---------- the block contract ----------

describe('letter box block contract', () => {
  it('defaults validate clean and resolve to themselves; owner defaults', () => {
    expect(initial.validate(I, 'mm')).toEqual([]);
    expect(initial.validate(I, 'in')).toEqual([]);
    expect(initial.resolve(I)).toEqual(I);
    expect(I).toMatchObject({ lines: 2, startLine: 1, top: 'waist', bottom: 'base', widthMode: 'square', hang: 0, gapNibs: 1, outline: true });
    expect(initial.type).toBe('initial');
    expect(initial.tab).toBe('Letter box');
    expect(initial.sizing).toBe('fill');
    expect(initial.recordOrder).toBeUndefined();
  });

  it('parse of garbage gives defaults, field by field; never throws', () => {
    for (const raw of [undefined, null, 3, 'x', [], [1, 2], { lines: 'two' }]) expect(initial.parse(raw)).toEqual(I);
    expect(initial.parse({ lines: 4, top: 'asc', gapNibs: 'x', nib: 0 })).toEqual({ ...I, lines: 4, top: 'asc' });
  });

  it('parse round trip', () => {
    const p = ip({ lines: 3, startLine: 2, top: 'asc', bottom: 'desc', widthMode: 'set', width: 31.5, hang: 4, gapNibs: 2.5, outline: false, nib: 2, xNibs: 3.5, ascNibs: 1, descNibs: 1, interlineNibs: 3, lineStyle: 'bold' });
    expect(initial.validate(p, 'mm')).toEqual([]);
    expect(initial.parse(JSON.parse(JSON.stringify(p)))).toEqual(p);
  });

  it('hostile params are refused by parse and named by validate', () => {
    const hostile: Record<string, unknown[]> = {
      lines: [0, 1.5, 21, -1, NaN, Infinity, '2', null],
      startLine: [0, 2.5, 2001, NaN, 1e300],
      top: ['base', '', 0],
      bottom: ['waist', null],
      widthMode: ['round'],
      width: [0, -1, RECT_LIMIT + 1, NaN, Infinity],
      hang: [-1, 101, NaN],
      gapNibs: [-0.1, 11, NaN],
      outline: ['yes', 1],
      nib: [0, 26, NaN],
      xNibs: [0, 21],
      ascNibs: [0],
      descNibs: [0],
      interlineNibs: [-1, 41],
      lineStyle: ['dotted'],
    };
    for (const [k, vs] of Object.entries(hostile))
      for (const v of vs) {
        expect(parseInitialParams({ ...I, [k]: v }), `${k} = ${String(v)}`).toEqual(I);
        expect(initial.validate({ ...I, [k]: v } as InitialParams, 'mm').length, `${k} = ${String(v)}`).toBeGreaterThan(0);
      }
    expect(parseInitialParams({ ...I, width: RECT_LIMIT }).width).toBe(RECT_LIMIT);
    // Start line 1..2000 (as the plan; the ruling never draws more than MAX_LINES = 2000).
    expect(parseInitialParams({ ...I, startLine: 2000 }).startLine).toBe(2000);
    expect(initial.validate({ ...I, startLine: 2000 }, 'mm')).toEqual([]);
  });

  it('shapes stay inside [0, box]; caption and filename', () => {
    for (const p of [I, ip({ hang: 10, lines: 3 }), ip({ top: 'asc', bottom: 'desc', startLine: 2 }), ip({ widthMode: 'set', width: 60, gapNibs: 3 })])
      for (const box of [{ w: 190, h: 260 }, { w: 120, h: 200 }]) {
        const shapes = initial.shapes(p, box);
        expect(shapes.length).toBeGreaterThan(0);
        for (const { s } of segsOf(shapes))
          for (const [x, y] of [s.slice(0, 2), s.slice(2)] as [number, number][]) {
            expect(x).toBeGreaterThanOrEqual(-1e-9);
            expect(y).toBeGreaterThanOrEqual(-1e-9);
            expect(x).toBeLessThanOrEqual(box.w + 1e-9);
            expect(y).toBeLessThanOrEqual(box.h + 1e-9);
          }
      }
    expect(initial.caption(I, 'mm', { w: 190, h: 260 })).toBe('Letter box  ·  36 mm × 36 mm  ·  lines 1–2  ·  nib 3 mm  ·  x 4 nw');
    expect(initial.filename(I, 'mm', 'svg')).toBe('letter-box-2-lines-nib3mm.svg');
    expect(initial.statsLines(I, { w: 190, h: 260 }, 'mm')).toEqual(['Box <b>36 mm × 36 mm</b>', 'spans lines 1–2', 'gap 3 mm to its right', 'nib 3 mm']);
  });
});

// ---------- its own page ----------

describe('letter box: its own page', () => {
  const box = { w: 190, h: 260 };

  it('k + 2 lines (start + k + 1), whole lines inside the box; the box over lines start..start+k−1', () => {
    for (const p of [I, ip({ lines: 3 }), ip({ startLine: 3, lines: 1 }), ip({ top: 'asc', bottom: 'desc' })]) {
      const pg = ownPage(p, box)!;
      expect(pg.lines.length).toBe(sampleLineCount(p));
      expect(sampleLineCount(p)).toBe(p.startLine + p.lines + 1);
      expect(pg.lines).toEqual(rulingLines(p, box).lines.slice(0, sampleLineCount(p)));
      const first = pg.lines[p.startLine - 1]!;
      const last = pg.lines[p.startLine + p.lines - 2]!;
      const o = pg.box.outline;
      expect(o.x).toBe(0);
      expect(o.y).toBe(p.top === 'asc' ? first.asc : first.waist);
      expect(o.y + o.h).toBeCloseTo(p.bottom === 'desc' ? last.desc : last.base, 9);
      expect(o.w).toBe(o.h);
    }
  });

  it('exact shapes (defaults): lines under the box and gap cut at its rect, nothing on its edges, outline last', () => {
    const shapes = initialShapes(I, box);
    const pg = ownPage(I, box)!;
    const o = pg.box.outline;
    const gap = I.gapNibs * I.nib;
    expect(o).toEqual({ x: 0, y: 4.5, w: 36, h: 36 });
    // Lines: 4 (waist + base each); the first two lines' waistlines and baselines start past the box and gap.
    const segs = segsOf(shapes.slice(0, -1));
    const lines = pg.lines;
    const expected: [number, number, number, number][] = lines.flatMap((l, i) => {
      const from = i < 2 ? o.w + gap + PAD : 0;
      return [
        [from, l.waist, box.w, l.waist],
        [from, l.base, box.w, l.base],
      ] as [number, number, number, number][];
    });
    expect(segs.length).toBe(expected.length);
    segs.forEach(({ s }, i) => s.forEach((v, j) => expect(v).toBeCloseTo(expected[i]![j]!, 9)));
    expect(onEdges(segs, o)).toEqual([]);
    expect(anyInside(segs, { ...o, w: o.w + gap })).toBe(false);
    expect(shapes.at(-1)).toEqual({ kind: 'path', segs: [
      { op: 'M', x: 0, y: 4.5 }, { op: 'L', x: 36, y: 4.5 }, { op: 'L', x: 36, y: 40.5 }, { op: 'L', x: 0, y: 40.5 }, { op: 'Z' },
    ], style: LINE_STYLE.thin });
  });

  it('a hang moves the lines right, so the box stays at the left; blank outline draws no box', () => {
    const p = ip({ hang: 8 });
    const shapes = initialShapes(p, box);
    expect(ownPage(p, box)!.box.outline.x).toBe(0);
    const segs = segsOf(shapes.slice(0, -1));
    expect(Math.min(...segs.map(({ s }) => Math.min(s[0], s[2])))).toBeCloseTo(8, 9);
    const blank = initialShapes(ip({ outline: false }), box);
    expect(blank).toEqual(initialShapes(I, box).slice(0, -1));
  });

  it('ascender / descender lines are drawn (dashed) when the box sits on them', () => {
    const shapes = initialShapes(ip({ top: 'asc', bottom: 'desc' }), box);
    expect(shapes.filter((s) => s.kind === 'path' && s.style.dash === ASC_DESC_DASH).length).toBeGreaterThanOrEqual(2);
    const o = ownPage(ip({ top: 'asc', bottom: 'desc' }), box)!.box.outline;
    expect(onEdges(segsOf(shapes.slice(0, -1)), o)).toEqual([]);
  });

  it('no fit: no shapes (so the page disables both downloads), and the stats say plainly that the lines don’t fit on the page', () => {
    expect(INITIAL_COPY.noFit).toMatch(/don’t fit on the page/);
    expect(INITIAL_COPY.noFit).toMatch(/nothing to download/);
    for (const [p, b] of [
      [ip({ nib: 25, xNibs: 20, lines: 20 }), box],
      [I, { w: 10, h: 260 }],
      [I, { w: 190, h: 20 }],
      [I, { w: NaN, h: 260 }],
    ] as const) {
      // Empty shapes from a fill block are what the tool page reads to disable PDF and SVG (tool-page.ts); the tab's own check is PR 2.
      expect(initial.shapes(p, b)).toEqual([]);
      expect(initial.statsLines(p, b, 'mm')).toEqual([INITIAL_COPY.noFit]);
      expect(initial.statsLines(p, b, 'mm')[0]).toContain('don’t fit on the page');
    }
  });
});

// ---------- following a ruling in a folio ----------

describe('letter box in a folio: following a ruling', () => {
  const placed = (lb: Partial<InitialParams> = {}, r: Partial<RulingParams> = {}, rect: Rect = corner) => {
    const L = lay(folio([fb('ruling', 'textblock', rp(r)), fb('initial', rect, ip(lb))]));
    return { L, rule: byType(L, 'ruling')[0]!, box: byType(L, 'initial')[0]! };
  };

  it('the ruling gives its text-block lines and span as guides', () => {
    const g = ruling.inFolio!.guides!(R, { w: 140, h: 180 })!;
    expect(g.lines).toEqual(rulingLines(R, { w: 140, h: 180 }, 'textblock').lines);
    expect([g.x0, g.x1, g.nib, g.lineStyle]).toEqual([0, 140, R.nib, R.lineStyle]);
    expect(ruling.inFolio!.guides!(rp({ nib: 25, xNibs: 20 }), { w: 140, h: 50 })).toBeNull();
  });

  it('defaults: top on line 1’s waistline, bottom on line 2’s baseline, square, at the lines’ left, within 10·EPS', () => {
    const { L, rule, box } = placed();
    const lines = pageLines(rule);
    const o = outlineOf(box);
    expect(box.place).toEqual({ follows: 0, unusable: null, unfit: false, chosen: false, warnings: [] });
    expect(Math.abs(o.y - lines[0]!.waist)).toBeLessThanOrEqual(PAD);
    expect(Math.abs(o.y + o.h - lines[1]!.base)).toBeLessThanOrEqual(PAD);
    expect(Math.abs(o.x - L.text.x)).toBeLessThanOrEqual(PAD);
    expect(o.w).toBeCloseTo(o.h, 9);
    // The rect is the outline grown by the pad, plus the gap (1 nib width of the ruling).
    expect(box.rect.x).toBeCloseTo(o.x - EDGE_PAD, 12);
    expect(box.rect.w).toBeCloseTo(o.w + R.nib + 2 * EDGE_PAD, 9);
    expect(box.stored).toEqual({ x: L.text.x + corner.x, y: L.text.y + corner.y, w: corner.w, h: corner.h });
    expect(folioWarnings(L, 'mm')).toEqual([]);
  });

  it('k lines from a start line; ascender and descender options; set width; hang', () => {
    for (const lb of [
      { lines: 1 },
      { lines: 3 },
      { startLine: 2, lines: 2 },
      { top: 'asc' as const },
      { bottom: 'desc' as const },
      { top: 'asc' as const, bottom: 'desc' as const, lines: 4 },
      { widthMode: 'set' as const, width: 37 },
      { hang: 6.5 },
    ]) {
      const { L, rule, box } = placed(lb, {}, { x: 2, y: 2 + (((lb.startLine ?? 1) - 1) * linePitch(R)), w: 20, h: 20 });
      const p = ip(lb);
      const lines = pageLines(rule);
      const first = lines[p.startLine - 1]!;
      const last = lines[p.startLine + p.lines - 2]!;
      const o = outlineOf(box);
      expect(Math.abs(o.y - (p.top === 'asc' ? first.asc : first.waist)), JSON.stringify(lb)).toBeLessThanOrEqual(PAD);
      expect(Math.abs(o.y + o.h - (p.bottom === 'desc' ? last.desc : last.base))).toBeLessThanOrEqual(PAD);
      expect(o.w).toBeCloseTo(p.widthMode === 'square' ? o.h : p.width, 9);
      expect(Math.abs(o.x - (L.text.x - p.hang))).toBeLessThanOrEqual(PAD);
    }
  });

  it('the gap is in nib widths of the ruling it follows, and the outline takes its line style', () => {
    const { box } = placed({ gapNibs: 2, nib: 1 }, { nib: 2, lineStyle: 'bold' });
    expect(box.rect.w - 2 * EDGE_PAD - outlineOf(box).w).toBeCloseTo(4, 9);
    expect((box.shapes[0] as { style: unknown }).style).toEqual(LINE_STYLE.bold);
    expect((box.params as InitialParams).nib).toBe(2);
  });

  it('exact cut shapes: no waistline, baseline or bounds line on the box’s edges; lines end at the rect', () => {
    const { L, rule, box } = placed({}, { bounds: true });
    const o = outlineOf(box);
    const segs = segsOf(rule.shapes, rule.x, rule.y);
    expect(onEdges(segs, o)).toEqual([]);
    expect(anyInside(segs, box.rect)).toBe(false);
    const lines = pageLines(rule);
    const right = box.rect.x + box.rect.w;
    // Lines 1 and 2 (waist, base): from the rect's right edge to the text block's right; line 1's waist and line 2's base
    // lay on the box's top and bottom edges and are only right of it.
    for (const y of [lines[0]!.waist, lines[0]!.base, lines[1]!.waist, lines[1]!.base]) {
      const on = segs.filter(({ s }) => s[1] === y && s[3] === y);
      expect(on.length, `y ${y}`).toBe(1);
      expect(on[0]!.s[0]).toBeCloseTo(right, 9);
      expect(on[0]!.s[2]).toBeCloseTo(L.text.x + L.text.w, 9);
    }
    // The left bounds line: above the box, and below it, nothing alongside.
    const left = segs.filter(({ s }) => Math.abs(s[0] - L.text.x) < 1e-9 && Math.abs(s[2] - L.text.x) < 1e-9);
    expect(left.map(({ s }) => [s[1], s[3]])).toEqual([
      [lines[0]!.asc, box.rect.y],
      [box.rect.y + box.rect.h, lines.at(-1)!.desc],
    ]);
    // Line 3 on is whole.
    const l3 = segs.filter(({ s }) => s[1] === lines[2]!.waist);
    expect(l3.map(({ s }) => s)).toEqual([[L.text.x, lines[2]!.waist, L.text.x + L.text.w, lines[2]!.waist]]);
  });

  it('a dashed ascender line cut by the box keeps its dash phase', () => {
    const { rule, box } = placed({ startLine: 1, lines: 2 }, { showAsc: true }, corner);
    const lines = pageLines(rule);
    const y = lines[1]!.asc; // inside the box
    const period = ASC_DESC_DASH[0] + ASC_DESC_DASH[1];
    const start = rule.x;
    const pieces = segsOf(rule.shapes, rule.x, rule.y).filter(({ s }) => Math.abs(s[1] - y) < 1e-9 && Math.abs(s[3] - y) < 1e-9);
    expect(pieces.length).toBeGreaterThan(0);
    const right = box.rect.x + box.rect.w;
    for (const { s, dash } of pieces) {
      expect(s[0]).toBeGreaterThanOrEqual(right - 1e-9);
      if (dash) {
        // Dashed pieces restart on a period boundary measured from the line's start.
        const off = (s[0] - start) / period;
        expect(Math.abs(off - Math.round(off))).toBeLessThan(1e-6);
      } else {
        // A solid piece lies within one "on" part of the original pattern.
        const ph = (s[0] - start) % period;
        expect(ph + (s[2] - s[0])).toBeLessThanOrEqual(ASC_DESC_DASH[0] + 1e-9);
      }
    }
  });

  it('two letter boxes on one ruling each follow it', () => {
    const L = lay(folio([fb('ruling', 'textblock'), fb('initial', corner), fb('initial', { x: 2, y: 2 + 3 * linePitch(R), w: 20, h: 20 }, ip({ startLine: 4 }))]));
    const [a, b] = byType(L, 'initial');
    expect([a!.place!.follows, b!.place!.follows]).toEqual([0, 0]);
    const lines = pageLines(byType(L, 'ruling')[0]!);
    expect(Math.abs(outlineOf(b!).y - lines[3]!.waist)).toBeLessThanOrEqual(PAD);
    expect(folioWarnings(L, 'mm')).toEqual([]);
  });

  it('follows the nearest ruling below that lies under its stored rect; reorder and delete pick the next', () => {
    const small = rp({ nib: 2 });
    const r1 = fb('ruling', 'textblock');
    const r2 = fb('ruling', { x: 0, y: 30, w: 80, h: 60 }, small);
    const lb = fb('initial', { x: 2, y: 32, w: 10, h: 10 });
    expect(byType(lay(folio([r1, r2, lb])), 'initial')[0]!.place!.follows).toBe(1);
    expect(byType(lay(folio([r2, r1, lb])), 'initial')[0]!.place!.follows).toBe(1);
    expect(byType(lay(folio([r1, lb])), 'initial')[0]!.place!.follows).toBe(0);
    // A ruling not under the stored rect is passed over.
    expect(byType(lay(folio([r1, fb('ruling', { x: 100, y: 100, w: 20, h: 20 }), lb])), 'initial')[0]!.place!.follows).toBe(0);
  });
});

// ---------- free boxes and warnings ----------

describe('letter box in a folio: free, clamped and warned', () => {
  const name = (i: number) => FOLIO_COPY.name(i, initial.tab);
  const rname = (i: number) => FOLIO_COPY.name(i, ruling.tab);

  it('no ruling under it: a free box at its stored rect, outlined in its own style, with its own gap', () => {
    for (const blocks of [[fb('initial', corner)], [fb('plait', 'textblock'), fb('initial', corner)], [fb('ruling', { x: 100, y: 100, w: 30, h: 30 }), fb('initial', corner)]]) {
      const L = lay(folio(blocks));
      const box = byType(L, 'initial')[0]!;
      expect(box.rect).toEqual(box.stored);
      expect(box.place).toEqual({ follows: null, unusable: null, unfit: false, chosen: false, warnings: [] });
      const o = outlineOf(box);
      expect(o.x).toBeCloseTo(box.stored.x, 6);
      expect(o.w).toBeCloseTo(corner.w - I.gapNibs * I.nib, 6);
      expect(folioWarnings(L, 'mm')).toContain(FOLIO_COPY.placeFree(name(blocks.length - 1)));
    }
  });

  it('a ruling with errors, or too short for one line, is passed over with a warning naming it', () => {
    for (const r of [rp({ nib: -1 }), rp({ nib: 25, xNibs: 20 })]) {
      const L = lay(folio([fb('ruling', { x: 0, y: 0, w: 60, h: 40 }, r), fb('initial', corner)]));
      const box = byType(L, 'initial')[0]!;
      expect(box.rect).toEqual(box.stored);
      expect(box.place!.unusable).toBe(0);
      expect(folioWarnings(L, 'mm')).toContain(FOLIO_COPY.placeUnusable(name(1), rname(0)));
      expect(folioWarnings(L, 'mm')).not.toContain(FOLIO_COPY.placeFree(name(1)));
    }
    // A usable ruling further down still wins (no warning).
    const L = lay(folio([fb('ruling', 'textblock'), fb('ruling', { x: 0, y: 0, w: 60, h: 40 }, rp({ nib: -1 })), fb('initial', corner)]));
    expect(byType(L, 'initial')[0]!.place).toMatchObject({ follows: 0, unusable: null });
  });

  it('start line past the last line: clamped to it, with a warning; end past the last line likewise', () => {
    const r = fb('ruling', { x: 0, y: 0, w: 100, h: 3 * linePitch(R) });
    const n = rulingLines(R, { w: 100, h: 3 * linePitch(R) }, 'textblock').lines.length;
    let L = lay(folio([r, fb('initial', corner, ip({ startLine: 9 }))]));
    let box = byType(L, 'initial')[0]!;
    const lines = pageLines(byType(L, 'ruling')[0]!);
    expect(Math.abs(outlineOf(box).y - lines[n - 1]!.waist)).toBeLessThanOrEqual(PAD);
    expect(Math.abs(outlineOf(box).y + outlineOf(box).h - lines[n - 1]!.base)).toBeLessThanOrEqual(PAD);
    expect(folioWarnings(L, 'mm')).toContain(FOLIO_COPY.blockSays(name(1), INITIAL_COPY.startPast(n)));
    L = lay(folio([r, fb('initial', corner, ip({ startLine: n, lines: 3 }))]));
    box = byType(L, 'initial')[0]!;
    expect(Math.abs(outlineOf(box).y + outlineOf(box).h - lines[n - 1]!.base)).toBeLessThanOrEqual(PAD);
    expect(folioWarnings(L, 'mm')).toContain(FOLIO_COPY.blockSays(name(1), INITIAL_COPY.endPast(n)));
  });

  it('a rect no page could hold (hostile but valid params): a free box at the stored rect, with a warning', () => {
    const L = lay(folio([fb('ruling', 'textblock', rp({ nib: 25, xNibs: 1, ascNibs: 1, descNibs: 1 })), fb('initial', corner, ip({ widthMode: 'set', width: RECT_LIMIT, gapNibs: 10 }))]));
    const box = byType(L, 'initial')[0]!;
    expect(box.rect).toEqual(box.stored);
    expect(box.place).toMatchObject({ unfit: true, follows: null });
    expect(folioWarnings(L, 'mm')).toContain(FOLIO_COPY.placeUnfit(name(1)));
  });

  it('a letter box with errors draws nothing and is not placed', () => {
    const L = lay(folio([fb('ruling', 'textblock'), fb('initial', corner, ip({ lines: 0 }))]));
    const box = byType(L, 'initial')[0]!;
    expect(box.errors.length).toBe(1);
    expect(box.shapes).toEqual([]);
    expect(box.rect).toEqual(box.stored);
    expect(box.place).toEqual({ follows: null, unusable: null, unfit: false, chosen: false, warnings: [] });
  });

  it('below its ruling: "move it above", not the overlap warning', () => {
    const L = lay(folio([fb('initial', corner), fb('ruling', 'textblock')]));
    const w = folioWarnings(L, 'mm');
    expect(w).toContain(FOLIO_COPY.placeBelow(name(0), rname(1)));
    expect(w).not.toContain(FOLIO_COPY.overlap(name(0), rname(1)));
    expect(w).not.toContain(FOLIO_COPY.placeFree(name(0)));
  });

  it('a block between it and its ruling that covers the lines there is warned about', () => {
    const plaitName = FOLIO_COPY.name(1, plait.tab);
    const L = lay(folio([fb('ruling', 'textblock'), fb('plait', { x: 0, y: 0, w: 60, h: 60 }), fb('initial', corner)]));
    expect(byType(L, 'initial')[0]!.place!.follows).toBe(0);
    expect(folioWarnings(L, 'mm')).toContain(FOLIO_COPY.placeCovered(plaitName, name(2), rname(0)));
    // Elsewhere on the page: no warning.
    const far = lay(folio([fb('ruling', 'textblock'), fb('plait', { x: 80, y: 120, w: 30, h: 30 }), fb('initial', corner)]));
    expect(folioWarnings(far, 'mm')).not.toContain(FOLIO_COPY.placeCovered(plaitName, name(2), rname(0)));
  });

  it('a block between that overlaps the box only where the ruling has no lines is not warned about', () => {
    // The box hangs into the margin; a ruling there (not under its stored rect) overlaps that part only.
    const mid = fb('ruling', { x: -11, y: 0, w: 8, h: 30 });
    const L = lay(folio([fb('ruling', 'textblock'), mid, fb('initial', corner, ip({ hang: 10 }))]));
    const box = byType(L, 'initial')[0]!;
    expect(box.place!.follows).toBe(0);
    expect(L.blocks[1]!.cover!.x + L.blocks[1]!.cover!.w).toBeGreaterThan(box.rect.x);
    expect(folioWarnings(L, 'mm')).not.toContain(FOLIO_COPY.placeCovered(FOLIO_COPY.name(1, ruling.tab), name(2), rname(0)));
    // Moved over the lines beside it, the same block is warned about.
    const over2 = lay(folio([fb('ruling', 'textblock'), fb('plait', { x: 4, y: 0, w: 8, h: 60 }), fb('initial', corner)]));
    expect(folioWarnings(over2, 'mm')).toContain(FOLIO_COPY.placeCovered(FOLIO_COPY.name(1, plait.tab), name(2), rname(0)));
  });

  it('following a ruling lower down: no "move it above" for another ruling over it (the overlap warning instead)', () => {
    const L = lay(folio([fb('ruling', 'textblock'), fb('initial', corner), fb('ruling', { x: 0, y: 0, w: 60, h: 60 })]));
    expect(byType(L, 'initial')[0]!.place!.follows).toBe(0);
    const w = folioWarnings(L, 'mm');
    expect(w).not.toContain(FOLIO_COPY.placeBelow(name(1), rname(2)));
    expect(w).toContain(FOLIO_COPY.overlap(name(1), rname(2)));
  });

  it('a page-anchored ruling: a margin change moves the stored rect, the box stays on the same lines', () => {
    const r = fb('ruling', { x: 20, y: 30, w: 150, h: 180 }, undefined, 'page');
    const lb = fb('initial', { x: 0, y: 0, w: 10, h: 10 }, undefined, 'page');
    const A = byType(lay(folio([r, { ...lb, rect: { x: 22, y: 32, w: 10, h: 10 } }], { kind: 'canon' })), 'initial')[0]!;
    const textLb = fb('initial', { x: 2, y: 2, w: 10, h: 10 });
    const B = byType(lay(folio([r, textLb], { kind: 'equal', m: 20 })), 'initial')[0]!;
    const C = byType(lay(folio([r, textLb], { kind: 'equal', m: 30 })), 'initial')[0]!;
    expect(B.stored).not.toEqual(C.stored);
    expect(B.rect).toEqual(A.rect);
    expect(C.rect).toEqual(A.rect);
  });

  it('a snapped ruling keeps the box still', () => {
    const snapped = lay(folio([fb('ruling', 'textblock'), fb('initial', corner)]));
    expect(snapped.snap).not.toBeNull();
    const unsnapped = lay(folio([fb('ruling', { x: 0, y: 0, w: snapped.text.w, h: snapped.text.h + snapped.snap!.grew }), fb('initial', corner)]));
    expect(byType(snapped, 'initial')[0]!.rect).toEqual(byType(unsnapped, 'initial')[0]!.rect);
  });

  it('the letter box’s cover hides the ruling under it (rect plus gap), and the folio draws it on top', () => {
    const L = lay(folio([fb('ruling', 'textblock'), fb('initial', corner)]));
    const box = byType(L, 'initial')[0]!;
    expect(box.cover).toEqual(box.rect);
    expect(anyInside(segsOf(byType(L, 'ruling')[0]!.shapes, L.blocks[0]!.x, L.blocks[0]!.y), box.rect)).toBe(false);
    expect(folioSvg(folio([fb('ruling', 'textblock'), fb('initial', corner)]), L, page, 'file')).toMatch(/<path/);
  });
});

// ---------- saving, loading, and folios without a letter box ----------

describe('letter box: saving and loading; folios without one unchanged', () => {
  it('parse round trip and byte-identical re-save', () => {
    const f = folio([fb('ruling', 'textblock'), fb('initial', corner, ip({ lines: 3, top: 'asc', hang: 2.5 })), fb('initial', { x: 50, y: 60, w: 30, h: 30 }, ip({ outline: false }), 'page')]);
    const json = serializeFolio(f);
    const { folio: back, notes } = parseFolio(JSON.parse(json), lookup);
    expect(notes).toEqual([]);
    expect(back).toEqual(f);
    expect(serializeFolio(back)).toBe(json);
    // Storage keeps the user's rect and the params, never the placed ones.
    expect(JSON.parse(json).blocks[1].rect).toEqual(corner);
    expect(JSON.parse(json).blocks[1].params).toEqual(ip({ lines: 3, top: 'asc', hang: 2.5 }));
  });

  it('an older site (no letter box) drops it with its usual note; hostile params fall back to defaults', () => {
    const json = JSON.parse(serializeFolio(folio([fb('ruling', 'textblock'), fb('initial', corner)])));
    const old = parseFolio(json, lookupIn([plait, ruling] as BlockType<unknown>[]));
    expect(old.folio.blocks.map((b) => b.type)).toEqual(['ruling']);
    expect(old.notes).toEqual([FOLIO_COPY.unknownDropped(1)]);
    json.blocks[1].params = { lines: 1e9, startLine: -3, width: 1e308, hang: 'x', gapNibs: NaN };
    expect(parseFolio(json, lookup).folio.blocks[1]!.params).toEqual(I);
  });

  it('without a block that places itself, every rect is the stored rect and nothing is placed', () => {
    const f = folio([fb('plait', 'textblock'), fb('ruling', { x: 10, y: 10, w: 80, h: 80 }), fb('ruling', 'textblock')]);
    const L = lay(f);
    for (const pb of L.blocks) {
      expect(pb.rect).toEqual(pb.stored);
      expect(pb.place).toBeNull();
    }
  });

  it('letterBox: no lines, or unusable lines, give null', () => {
    expect(letterBox(I, [], 0, 3)).toBeNull();
    expect(letterBox(I, [{ asc: 0, waist: NaN, base: 1, desc: 2 }], 0, 3)).toBeNull();
    expect(letterBox(I, [{ asc: 0, waist: 1, base: 1, desc: 2 }], 0, 3)).toBeNull();
  });

  it('INITIAL_DEFAULTS is frozen in shape (the form and storage rely on its keys)', () => {
    expect(Object.keys(INITIAL_DEFAULTS)).toEqual([
      'lines', 'startLine', 'top', 'bottom', 'widthMode', 'width', 'hang', 'gapNibs', 'outline', 'free',
      'nib', 'xNibs', 'ascNibs', 'descNibs', 'interlineNibs', 'lineStyle',
    ]);
  });
});

// ---------- PR 2: Free, the default rect, unvalidated params ----------

describe('letter box: Free, its default rect, and unvalidated params', () => {
  it('Free: a box over ruled lines stays at its stored rect, with no placing warning; the format keeps it', () => {
    const L = lay(folio([fb('ruling', 'textblock'), fb('initial', corner, ip({ free: true }))]));
    const box = byType(L, 'initial')[0]!;
    expect(box.rect).toEqual(box.stored);
    expect(box.place).toEqual({ follows: null, unusable: null, unfit: false, chosen: true, warnings: [] });
    expect(folioWarnings(L, 'mm')).toEqual([]);
    expect(parseInitialParams(JSON.parse(JSON.stringify(ip({ free: true })))).free).toBe(true);
    expect(parseInitialParams({ ...I, free: 'yes' }).free).toBe(false);
    // Free under a ruling: the ordinary overlap warning, not "move it above".
    const below = folioWarnings(lay(folio([fb('initial', corner, ip({ free: true })), fb('ruling', 'textblock')])), 'mm');
    expect(below).toContain(FOLIO_COPY.overlap(FOLIO_COPY.name(0, initial.tab), FOLIO_COPY.name(1, ruling.tab)));
    expect(below.some((w) => w.includes('above'))).toBe(false);
  });

  it('the default rect: text-anchored at (0, 0), as big as its own default lines (square box plus gap)', () => {
    const r = initial.inFolio!.defaultRect!(I, { w: 140, h: 180 });
    expect(r).toEqual({ x: 0, y: 0, w: 36 + 3, h: 36 });
    // Over a ruling filling the text block, it follows it at once and lands on lines 1–2.
    const L = lay(folio([fb('ruling', 'textblock'), fb('initial', r)]));
    expect(byType(L, 'initial')[0]!.place!.follows).toBe(0);
  });

  it('unvalidated line counts and start lines never throw from shapes, caption or stats', () => {
    for (const o of [{ lines: 0 }, { lines: -2 }, { startLine: 0 }, { startLine: -1 }, { lines: 1.5 }, { startLine: NaN }]) {
      const p = ip(o);
      expect(() => initial.shapes(p, { w: 190, h: 260 })).not.toThrow();
      expect(() => initial.statsLines(p, { w: 190, h: 260 }, 'mm')).not.toThrow();
      expect(() => initial.caption(p, 'mm', { w: 190, h: 260 })).not.toThrow();
      expect(initial.shapes(p, { w: 190, h: 260 })).toEqual([]);
      expect(letterBox(p, [{ asc: 0, waist: 1, base: 5, desc: 6 }], 0, 3)).toBeNull();
    }
  });
});

describe('letter box: default rect clamp and presets', () => {
  it('the default rect never exceeds the text block it is given', () => {
    expect(initial.inFolio!.defaultRect!(I, { w: 20, h: 10 })).toEqual({ x: 0, y: 0, w: 20, h: 10 });
    expect(initial.inFolio!.defaultRect!(I, { w: 500, h: 500 })).toEqual({ x: 0, y: 0, w: 39, h: 36 });
  });

  it('applyPreset works on the letter box’s params (no slant key added) as on the ruling’s (slant turned off)', () => {
    const p = applyPreset(I, 'insular');
    expect(p).toEqual({ ...I, xNibs: 3.5, ascNibs: 1, descNibs: 1, interlineNibs: 3.5 });
    expect('slant' in p).toBe(false);
    expect(Object.keys(p)).toEqual(Object.keys(I));
    const r = applyPreset({ ...ruling.defaults(), slant: true }, 'uncial');
    expect(r.slant).toBe(false);
    expect(Object.keys(r)).toEqual(Object.keys(ruling.defaults()));
  });
});
