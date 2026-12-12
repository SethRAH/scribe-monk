/**
 * Complementary property and boundary tests for the folio (core/folio.ts,
 * render/folio-output.ts); tests/folio.test.ts has the worked examples.
 * Seeded (mulberry32), so every run is the same.
 *
 * Covered: margins and the text block over every paper and orientation with
 * random equal/custom margins; the footer bound at its edge; rects inside,
 * partly and fully off the page; the ruling's text-block fit and snapping as
 * properties (whole pitches, tiny and huge rects, vs 'extenders'); each
 * placement warning exactly at its boundary; output sanity (one footer, no
 * NaN/Infinity, no clipping, 30 blocks, empty); parseFolio fuzz; and PR #8's
 * ruling bugs (tiny nib hang, overflow NaN) in the folio.
 *
 * Bugs found are written as it.fails with the exact trigger (see "BUG").
 */
import { plait } from '../src/blocks/plait.ts';
import { ruling } from '../src/blocks/ruling.ts';
import type { BlockType } from '../src/core/block.ts';
import type { Shape } from '../src/core/draw.ts';
import { FOLIO_COPY } from '../src/core/folio-copy.ts';
import {
  DEFAULT_MARGIN,
  folioLayout,
  folioSheet,
  folioWarnings,
  lookupIn,
  marginsMm,
  MAX_BLOCKS,
  RECT_LIMIT,
  MIN_BOTTOM,
  NEAR_EDGE,
  parseFolio,
  serializeFolio,
  textBlockRect,
  validateMargins,
  type Folio,
  type FolioBlock,
  type Margins,
  type Rect,
} from '../src/core/folio.ts';
import { footerTop, ORIENTS, PAGE_DEFAULTS, PAPERS, type Paper, type PageSettings } from '../src/core/page.ts';
import type { RulingParams } from '../src/core/ruling-params.ts';
import { linePitch, MAX_LINES, MAX_SLANT_LINES, rulingLines, rulingShapes } from '../src/core/ruling.ts';
import { folioPdf, folioShapes, folioSvg } from '../src/render/folio-output.ts';
import { recorder } from './normalize.ts';

const lookup = lookupIn([plait, ruling] as BlockType<unknown>[]);
const papers = Object.keys(PAPERS) as Paper[];
const page: PageSettings = { ...PAGE_DEFAULTS, unit: 'mm' };
const R = ruling.defaults();
/** A ruling whose ink stays inside its rect (waist and base lines only), so a warning's boundary is the rect's. */
const INSIDE: RulingParams = { ...R, showAsc: false, showDesc: false, slant: false, bounds: false };
const P = plait.resolve(plait.defaults());
const EPS = 1e-9;

function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

let n = 0;
const fb = (type: 'plait' | 'ruling', rect: FolioBlock['rect'] = 'textblock', anchor: FolioBlock['anchor'] = 'page', params?: unknown): FolioBlock => ({
  id: `p${++n}`,
  type,
  anchor,
  rect,
  params: params ?? (type === 'plait' ? P : INSIDE),
});
const folio = (blocks: FolioBlock[], margins: Margins = { kind: 'canon' }): Folio => ({ margins, blocks });
const warn = (blocks: FolioBlock[], margins?: Margins, pg: PageSettings = page) => folioWarnings(folioLayout(folio(blocks, margins), pg, lookup), pg.unit);
/** The ruling without `inFolio.hide`: a lower block that can't hide is drawn whole, and overlaps are warned about. */
const flatLookup = lookupIn([plait, { ...ruling, inFolio: { ...ruling.inFolio, hide: undefined } }] as BlockType<unknown>[]);
const warnFlat = (blocks: FolioBlock[]) => folioWarnings(folioLayout(folio(blocks), page, flatLookup), page.unit);
const name = (i: number, type: 'plait' | 'ruling' = 'ruling') => FOLIO_COPY.name(i, (type === 'plait' ? plait : ruling).tab);
const letter = folioSheet(page);

/** Every number a shape list draws with. */
const numbers = (shapes: Shape[]): number[] =>
  shapes.flatMap((s) =>
    s.kind === 'text'
      ? [s.x, s.y, s.size]
      : [s.style.width ?? 0, ...s.segs.flatMap((g) => (g.op === 'Z' ? [] : g.op === 'C' ? [g.x1, g.y1, g.x2, g.y2, g.x, g.y] : [g.x, g.y]))],
  );

// ------------------------------------------------------------------ 1

describe('margins and the text block, every paper and orientation', () => {
  const sheets = papers.flatMap((paper) => ORIENTS.map((orient) => {
    const { pw, ph } = folioSheet({ paper, orient });
    return { paper, orient, pw, ph };
  }));

  it('property: valid margins are non-negative and the text block sits inside the page, above the footer', () => {
    const rand = mulberry32(1);
    for (let run = 0; run < 2000; run++) {
      // Arrange
      const s = sheets[Math.floor(rand() * sheets.length)]!;
      const m: Margins =
        rand() < 0.2
          ? { kind: 'canon' }
          : rand() < 0.5
            ? { kind: 'equal', m: rand() * 0.6 * s.pw }
            : { kind: 'custom', top: rand() * s.ph * 0.6, bottom: rand() * s.ph * 0.6, inner: rand() * s.pw * 0.6, outer: rand() * s.pw * 0.6 };
      // Act
      const errs = validateMargins(m, s.pw, s.ph, 'mm');
      const mm = marginsMm(m, s.pw, s.ph);
      const tb = textBlockRect(mm, s.pw, s.ph);
      // Assert
      if (errs.length) {
        expect(errs).toHaveLength(1);
        continue;
      }
      for (const v of Object.values(mm)) expect(v).toBeGreaterThanOrEqual(0);
      expect(tb.x).toBeGreaterThanOrEqual(0);
      expect(tb.y).toBeGreaterThanOrEqual(0);
      expect(tb.w).toBeGreaterThan(0);
      expect(tb.h).toBeGreaterThan(0);
      expect(tb.x + tb.w).toBeLessThanOrEqual(s.pw + EPS);
      expect(tb.y + tb.h).toBeLessThanOrEqual(footerTop(s.ph) + EPS);
      expect(mm.bottom).toBeGreaterThanOrEqual(MIN_BOTTOM - EPS);
      // The layout agrees, before any snapping.
      const L = folioLayout(folio([], m), { paper: s.paper, orient: s.orient, unit: 'mm' }, lookup);
      expect(L.errors).toEqual([]);
      expect(L.text).toEqual(tb);
      expect([L.pw, L.ph]).toEqual([s.pw, s.ph]);
    }
  });

  it('property: each error names the first problem: negative or non-finite, then no room, then the footer', () => {
    const rand = mulberry32(2);
    const bad = [-1e-9, -1, -1e308, NaN, Infinity, -Infinity];
    for (let run = 0; run < 500; run++) {
      const s = sheets[Math.floor(rand() * sheets.length)]!;
      const m = { kind: 'custom', top: 30, bottom: 30, inner: 30, outer: 30 } as Record<string, unknown>;
      const key = ['top', 'bottom', 'inner', 'outer'][Math.floor(rand() * 4)]!;
      m[key] = bad[Math.floor(rand() * bad.length)];
      expect(validateMargins(m as Margins, s.pw, s.ph, 'mm'), `${key}=${m[key]}`).toEqual([FOLIO_COPY.marginRange]);
    }
    for (const s of sheets) {
      expect(validateMargins({ kind: 'equal', m: s.pw / 2 }, s.pw, s.ph, 'mm')).toEqual([FOLIO_COPY.noRoom]);
      expect(validateMargins({ kind: 'custom', top: s.ph - MIN_BOTTOM, bottom: MIN_BOTTOM, inner: 0, outer: 0 }, s.pw, s.ph, 'mm')).toEqual([FOLIO_COPY.noRoom]);
      expect(validateMargins({ kind: 'equal', m: 1e308 }, s.pw, s.ph, 'mm')).toEqual([FOLIO_COPY.noRoom]);
      // Canon clears the footer on every paper.
      expect(validateMargins({ kind: 'canon' }, s.pw, s.ph, 'mm')).toEqual([]);
    }
  });

  it('the footer bound, exactly: a bottom margin of MIN_BOTTOM is fine, a hair less is rejected, in either unit', () => {
    for (const s of sheets) {
      const at = (bottom: number) => ({ kind: 'custom', top: 20, bottom, inner: 20, outer: 20 }) as const;
      expect(validateMargins(at(MIN_BOTTOM), s.pw, s.ph, 'mm')).toEqual([]);
      expect(validateMargins(at(MIN_BOTTOM - 1e-6), s.pw, s.ph, 'mm')).toEqual([FOLIO_COPY.bottomOverFooter(MIN_BOTTOM, 'mm')]);
      expect(validateMargins(at(0), s.pw, s.ph, 'in')).toEqual([FOLIO_COPY.bottomOverFooter(MIN_BOTTOM, 'in')]);
    }
    expect(FOLIO_COPY.bottomOverFooter(MIN_BOTTOM, 'in')).toBe(
      'The bottom margin must be at least 0.945 in, so the text block ends above the caption and check bar.',
    );
  });

  it('a folio whose margins have errors still places its blocks but never snaps', () => {
    const L = folioLayout(folio([fb('ruling', 'textblock', 'text', R)], { kind: 'equal', m: 5 }), page, lookup);
    expect(L.errors).toEqual([FOLIO_COPY.bottomOverFooter(MIN_BOTTOM, 'mm')]);
    expect(L.snap).toBeNull();
    expect(L.blocks).toHaveLength(1);
    expect(L.blocks[0]!.rect).toEqual(L.text);
  });

  it('property: block rects inside, partly outside and fully outside the page land where they say; off-page iff not inside', () => {
    const rand = mulberry32(3);
    for (let run = 0; run < 400; run++) {
      const s = sheets[Math.floor(rand() * sheets.length)]!;
      const pg = { ...page, paper: s.paper, orient: s.orient };
      const r: Rect = { x: (rand() * 1.6 - 0.3) * s.pw, y: (rand() * 1.6 - 0.3) * s.ph, w: 1 + rand() * s.pw * 0.5, h: 1 + rand() * 11 };
      const L = folioLayout(folio([fb('ruling', r, 'page')]), pg, lookup); // h < x-height: no lines, so ink = nothing
      expect(L.blocks[0]!.rect).toEqual(r);
      expect(L.blocks[0]!.ink).toBeNull();
      const inside = r.x >= 0 && r.y >= 0 && r.x + r.w <= s.pw && r.y + r.h <= s.ph;
      const w = folioWarnings(L, 'mm');
      expect(w.includes(FOLIO_COPY.offPage(name(0))), JSON.stringify(r)).toBe(!inside);
    }
  });
});

// ------------------------------------------------------------------ 2

describe('ruling text-block fit, as properties', () => {
  const randomParams = (rand: () => number): RulingParams => ({
    ...R,
    nib: 0.1 + rand() * 8,
    xNibs: 0.5 + rand() * 10,
    ascNibs: 0.1 + rand() * 6,
    descNibs: 0.1 + rand() * 6,
    interlineNibs: rand() < 0.1 ? 0 : rand() * 12,
  });

  it("property: line 1's waistline is the rect top, the last baseline inside, lines a pitch apart, and the next line would not fit", () => {
    const rand = mulberry32(4);
    for (let run = 0; run < 1000; run++) {
      const p = randomParams(rand);
      const box = { w: 10 + rand() * 300, h: rand() * 400 };
      const { lines, pitch } = rulingLines(p, box, 'textblock');
      const x = p.nib * p.xNibs;
      if (box.h + EPS < x) {
        expect(lines).toEqual([]);
        expect(ruling.inFolio!.snapHeight!(p, box)).toBeNull();
        continue;
      }
      expect(lines[0]!.waist).toBe(0);
      // Largest error over every line, one expect (toBeCloseTo(…, 9) is |d| < 5e-10).
      const err = Math.max(
        ...lines.flatMap((l, i) => [l.waist - i * pitch, l.base - l.waist - x, l.asc - (l.waist - p.nib * p.ascNibs), l.desc - (l.base + p.nib * p.descNibs)].map(Math.abs)),
      );
      expect(err, JSON.stringify({ p, box })).toBeLessThan(5e-10);
      expect(lines.at(-1)!.base).toBeLessThanOrEqual(box.h + EPS);
      expect(lines.at(-1)!.base + pitch).toBeGreaterThan(box.h - 1e-6);
    }
  });

  it('property: the snapped text block is one x-height plus a whole number of pitches, and keeps every line', () => {
    const rand = mulberry32(5);
    for (let run = 0; run < 300; run++) {
      const p = randomParams(rand);
      const paper = papers[Math.floor(rand() * papers.length)]!;
      const pg = { ...page, paper, orient: ORIENTS[Math.floor(rand() * 3)]! };
      const L0 = folioLayout(folio([]), pg, lookup);
      const L = folioLayout(folio([fb('ruling', 'textblock', 'text', p)]), pg, lookup);
      const before = rulingLines(p, L0.text, 'textblock').lines;
      if (!before.length) {
        expect(L.snap).toBeNull();
        expect(L.text).toEqual(L0.text);
        continue;
      }
      const pitch = linePitch(p);
      const k = (L.text.h - p.nib * p.xNibs) / pitch;
      expect(Math.abs(k - Math.round(k)), `k=${k}`).toBeLessThan(1e-6);
      expect(Math.round(k)).toBe(before.length - 1);
      expect(L.snap!.grew).toBeGreaterThanOrEqual(0);
      expect(L.snap!.grew).toBeLessThan(pitch + 1e-6);
      expect(L.text.h + L.snap!.grew).toBeCloseTo(L0.text.h, 9);
      expect(L.margins.bottom).toBeCloseTo(L0.margins.bottom + L.snap!.grew, 9);
      expect(rulingLines(p, L.text, 'textblock').lines).toHaveLength(before.length);
      expect(L.text.y + L.text.h).toBeLessThanOrEqual(footerTop(L.ph) + EPS);
    }
  });

  it("property: 'textblock' is 'extenders' moved up by the ascender, with at least as many lines, the same pitch", () => {
    const rand = mulberry32(6);
    for (let run = 0; run < 500; run++) {
      const p = randomParams(rand);
      const box = { w: 100, h: rand() * 400 };
      const ext = rulingLines(p, box, 'extenders');
      const tb = rulingLines(p, box, 'textblock');
      expect(tb.pitch).toBe(ext.pitch);
      expect(tb.lines.length).toBeGreaterThanOrEqual(ext.lines.length);
      const asc = p.nib * p.ascNibs;
      const err = Math.max(0, ...ext.lines.flatMap((l, i) => (['asc', 'waist', 'base', 'desc'] as const).map((k) => Math.abs(tb.lines[i]![k] - (l[k] - asc)))));
      expect(err, JSON.stringify({ p, box })).toBeLessThan(5e-10);
    }
  });

  it('tiny rects (shorter than one x-height): no lines, no ink, no snap; the folio is unchanged', () => {
    for (const h of [0, 1e-9, 5, R.nib * R.xNibs - 1e-6]) {
      const box = { w: 100, h };
      expect(rulingLines(R, box, 'textblock').lines).toEqual([]);
      expect(ruling.inFolio!.shapes!(R, box)).toEqual([]);
      expect(ruling.inFolio!.snapHeight!(R, box)).toBeNull();
    }
    // Exactly one x-height: exactly one line, base on the rect bottom.
    expect(rulingLines(R, { w: 100, h: R.nib * R.xNibs }, 'textblock').lines).toHaveLength(1);
    // A text block too short for one line (big nib): no snap.
    const big = { ...R, nib: 25, xNibs: 20 };
    const L = folioLayout(folio([fb('ruling', 'textblock', 'text', big)]), page, lookup);
    expect(L.snap).toBeNull();
    expect(L.blocks[0]!.shapes).toEqual([]);
    expect(folioWarnings(L, 'mm')).toEqual([]);
  });

  it('huge rects: never more than MAX_LINES lines, all finite', () => {
    for (const h of [1e5, 1e9, 1e300, Number.MAX_VALUE]) {
      const { lines } = rulingLines({ ...R, nib: 0.1 }, { w: 100, h }, 'textblock');
      expect(lines.length).toBeLessThanOrEqual(MAX_LINES);
      expect(lines.flatMap((l) => Object.values(l)).filter((v) => !Number.isFinite(v))).toEqual([]);
    }
  });

  describe("PR #8's ruling bugs, in a folio", () => {
    it('a tiny nib (1e-9, 1e-300) never builds more than MAX_LINES lines in text-block fit, even when called unvalidated', () => {
      for (const nib of [1e-9, 1e-300, Number.MIN_VALUE]) {
        const { lines } = rulingLines({ ...R, nib }, { w: 100, h: 400 }, 'textblock');
        expect(lines.length).toBeLessThanOrEqual(MAX_LINES);
      }
    });

    it('a tiny nib placed in a folio is an error and draws nothing; a loaded one falls back to the default', () => {
      const L = folioLayout(folio([fb('ruling', 'textblock', 'text', { ...R, nib: 1e-300 })]), page, lookup);
      expect(L.blocks[0]!.errors.length).toBeGreaterThan(0);
      expect(L.blocks[0]!.shapes).toEqual([]);
      expect(L.snap).toBeNull();
      const parsed = parseFolio({ v: 1, blocks: [{ type: 'ruling', params: { nib: 1e-300 } }] }, lookup).folio;
      expect((parsed.blocks[0]!.params as RulingParams).nib).toBe(R.nib);
    });

    it.each([
      ['interline 1e308', { interlineNibs: 1e308 }],
      ['nib × xNibs overflows (1e155 × 1e155)', { nib: 1e155, xNibs: 1e155 }],
      ['asc 1e308', { ascNibs: 1e308 }],
      ['NaN nib', { nib: NaN }],
    ])('overflow (%s): text-block fit gives no lines and no NaN; the folio draws nothing and does not snap', (_n, over) => {
      const p = { ...R, ...over };
      expect(rulingLines(p, { w: 140, h: 180 }, 'textblock').lines).toEqual([]);
      expect(ruling.inFolio!.shapes!(p, { w: 140, h: 180 })).toEqual([]);
      expect(ruling.inFolio!.snapHeight!(p, { w: 140, h: 180 })).toBeNull();
      const f = folio([fb('ruling', 'textblock', 'text', p)]);
      const L = folioLayout(f, page, lookup);
      expect(L.snap).toBeNull();
      expect(folioSvg(f, L, page, 'file')).not.toMatch(/NaN|Infinity/);
    });
  });
});

// ------------------------------------------------------------------ 3

describe('each warning fires exactly at its boundary', () => {
  const { pw, ph } = letter;
  const box = (x: number, y: number, w = 40, h = 10): Rect => ({ x, y, w, h }); // h 10 < x-height: no lines

  it('overlap (lower block without hide): touching edges or corners is not overlap; 1 mm (or 1e-6 mm) is', () => {
    const a = box(50, 50);
    expect(warnFlat([fb('ruling', a), fb('ruling', box(90, 50))])).toEqual([]);
    expect(warnFlat([fb('ruling', a), fb('ruling', box(50, 60))])).toEqual([]);
    expect(warnFlat([fb('ruling', a), fb('ruling', box(90, 60))])).toEqual([]);
    expect(warnFlat([fb('ruling', a), fb('ruling', box(10, 50))])).toEqual([]);
    expect(warnFlat([fb('ruling', a), fb('ruling', box(89, 50))])).toEqual([FOLIO_COPY.overlap(name(0), name(1))]);
    expect(warnFlat([fb('ruling', a), fb('ruling', box(50, 59))])).toEqual([FOLIO_COPY.overlap(name(0), name(1))]);
    expect(warnFlat([fb('ruling', a), fb('ruling', box(90 - 1e-6, 50))])).toEqual([FOLIO_COPY.overlap(name(0), name(1))]);
    // Contained, and each pair once, in order.
    expect(warnFlat([fb('ruling', box(40, 40, 100, 100)), fb('ruling', box(50, 50)), fb('ruling', box(60, 70))])).toEqual([
      FOLIO_COPY.overlap(name(0), name(1)),
      FOLIO_COPY.overlap(name(0), name(2)),
    ]);
  });

  it('overlap is measured on the ink too: extenders hanging out of a rect overlap the block above', () => {
    const p = { ...R, showAsc: true };
    const a = box(50, 50, 100, 30);
    const b = box(50, 80, 100, 30); // touching a's bottom; b's ascender line hangs above its top
    expect(warnFlat([fb('ruling', a), fb('ruling', b, 'page', INSIDE)])).toEqual([]);
    expect(warnFlat([fb('ruling', a), fb('ruling', b, 'page', p)])).toEqual([FOLIO_COPY.overlap(name(0), name(1))]);
    // A lower block that hides (the real ruling) is meant to be overlapped: no warning.
    expect(warn([fb('ruling', a), fb('ruling', b, 'page', p)])).toEqual([]);
  });

  it('off the page: on the edge is not off (only near it); a hair over is, on each side; off page is not also "near"', () => {
    const near = FOLIO_COPY.nearEdge(name(0), '5 mm');
    const off = FOLIO_COPY.offPage(name(0));
    expect(warn([fb('ruling', box(0, 100))])).toEqual([near]);
    expect(warn([fb('ruling', box(-1e-6, 100))])).toEqual([off]);
    expect(warn([fb('ruling', box(pw - 40, 100))])).toEqual([near]);
    expect(warn([fb('ruling', box(pw - 40 + 1e-6, 100))])).toEqual([off]);
    expect(warn([fb('ruling', box(100, 0))])).toEqual([near]);
    expect(warn([fb('ruling', box(100, -1e-6))])).toEqual([off]);
    expect(warn([fb('ruling', box(100, ph - 10))])).toEqual([near, FOLIO_COPY.overFooter(name(0))]);
    expect(warn([fb('ruling', box(100, ph - 10 + 1e-6))])).toEqual([off, FOLIO_COPY.overFooter(name(0))]);
    expect(warn([fb('ruling', box(-1000, -1000))])).toEqual([off]); // fully off
  });

  it(`near the edge: exactly ${NEAR_EDGE} mm in is fine, any closer warns, on each side`, () => {
    const near = [FOLIO_COPY.nearEdge(name(0), '5 mm')];
    expect(warn([fb('ruling', box(NEAR_EDGE, 100))])).toEqual([]);
    expect(warn([fb('ruling', box(NEAR_EDGE - 1e-6, 100))])).toEqual(near);
    expect(warn([fb('ruling', box(pw - NEAR_EDGE - 40, 100))])).toEqual([]);
    expect(warn([fb('ruling', box(pw - NEAR_EDGE - 40 + 1e-6, 100))])).toEqual(near);
    expect(warn([fb('ruling', box(100, NEAR_EDGE))])).toEqual([]);
    expect(warn([fb('ruling', box(100, NEAR_EDGE - 1e-6))])).toEqual(near);
    expect(folioWarnings(folioLayout(folio([fb('ruling', box(1, 100))]), { ...page, unit: 'in' }, lookup), 'in')).toEqual([
      FOLIO_COPY.nearEdge(name(0), '0.197 in'),
    ]);
  });

  it('over the footer: ending on its top is fine, a hair below warns', () => {
    const top = footerTop(ph);
    expect(warn([fb('ruling', box(100, top - 10))])).toEqual([]);
    expect(warn([fb('ruling', box(100, top - 10 + 1e-6))])).toEqual([FOLIO_COPY.overFooter(name(0))]);
    // A 'text' rect running down past the text block into the footer.
    expect(warn([fb('ruling', { x: 0, y: 0, w: 40, h: 1000 }, 'text', { ...R, nib: 25, xNibs: 20 })])).toContain(FOLIO_COPY.overFooter(name(0)));
  });

  it('a plait larger than its rect, at the boundary: the exact size is fine, a hair smaller warns (width or height)', () => {
    const s = plait.size(P);
    const at = (w: number, h: number) => warn([fb('plait', { x: 20, y: 20, w, h }, 'page')]);
    const larger = (w: number, h: number) => FOLIO_COPY.largerThanBox(name(0, 'plait'), `${+w.toFixed(1)} mm`, `${+h.toFixed(1)} mm`);
    expect(at(s.w, s.h).filter((x) => x.includes('larger'))).toEqual([]);
    expect(at(s.w - 1e-6, s.h).filter((x) => x.includes('larger'))).toHaveLength(1);
    expect(at(s.w, s.h - 1e-6).filter((x) => x.includes('larger'))).toHaveLength(1);
    expect(at(50, 40)[0]).toBe(larger(50, 40));
    // A fill block is never "larger than its box".
    expect(warn([fb('ruling', box(20, 20, 1, 1), 'page', R)]).filter((x) => x.includes('larger'))).toEqual([]);
  });

  it('several snapping: once for two or three rulings filling the text block, naming the first; never for one, for a numeric rect, or for a plait', () => {
    const tb = (params: unknown = R) => fb('ruling', 'textblock', 'text', params);
    const several = FOLIO_COPY.severalSnap(name(0));
    expect(warn([tb()])).toEqual([]);
    expect(warn([tb(), tb()]).filter((x) => x === several)).toHaveLength(1);
    expect(warn([tb(), tb(), tb()]).filter((x) => x.startsWith('More than one'))).toEqual([several]);
    expect(warn([tb(), fb('ruling', box(20, 20), 'text')]).filter((x) => x.startsWith('More than one'))).toEqual([]);
    expect(warn([fb('plait', 'textblock', 'text'), tb()]).filter((x) => x.startsWith('More than one'))).toEqual([]);
    // Naming the first in draw order, wherever it is in the list.
    expect(warn([fb('plait', box(20, 20), 'page'), tb(), tb()])).toContain(FOLIO_COPY.severalSnap(name(1)));
  });

  /**
   * Fixed in the review follow-up; was BUG (low; plan: "several ruling blocks filling the text block: snap to
   * the first in draw order, with a warning naming it"): when the first
   * ruling filling the text block cannot snap (it has errors, or no line
   * fits), folioLayout gives up — L.snap is null and the text block is not
   * snapped at all, even though a later ruling filling it could — yet the
   * warning still says the text block "ends on Block 1's lines".
   * Exact trigger (Letter, canon):
   *   blocks: [{type:'ruling', rect:'textblock', params:{...defaults, nib:25, xNibs:20}},
   *            {type:'ruling', rect:'textblock', params: defaults}]
   *   → L.snap === null, warnings include "…the text block ends on Block 1 (Ruling lines)’s lines."
   * (Same with params {nib: -1} for block 1.)
   */
  it('fixed: the several-snapping warning names a block the text block really snapped to', () => {
    for (const first of [{ ...R, nib: 25, xNibs: 20 }, { ...R, nib: -1 }]) {
      const L = folioLayout(folio([fb('ruling', 'textblock', 'text', first), fb('ruling', 'textblock', 'text', R)]), page, lookup);
      const w = folioWarnings(L, 'mm').find((x) => x.startsWith('More than one'));
      expect(L.snap, 'the text block snapped').not.toBeNull();
      expect(w).toBe(FOLIO_COPY.severalSnap(name(L.snap!.index)));
    }
  });
});

// ------------------------------------------------------------------ 4

describe('folio output sanity', () => {
  const rand = mulberry32(7);

  const randomFolio = (count: number): { f: Folio; pg: PageSettings } => {
    const paper = papers[Math.floor(rand() * papers.length)]!;
    const pg: PageSettings = { ...page, paper, unit: rand() < 0.5 ? 'mm' : 'in', orient: ORIENTS[Math.floor(rand() * 3)]! };
    const blocks = Array.from({ length: count }, (): FolioBlock => {
      const type = rand() < 0.4 ? 'plait' : 'ruling';
      const rect: FolioBlock['rect'] = rand() < 0.2 ? 'textblock' : { x: rand() * 200 - 20, y: rand() * 250 - 20, w: 5 + rand() * 150, h: 5 + rand() * 150 };
      const params =
        type === 'plait'
          ? plait.resolve(plait.parse({ tw: 3 + rand() * 20, th: 3 + rand() * 20, cols: 1 + Math.floor(rand() * 8), rows: 1 + Math.floor(rand() * 8) }))
          : { ...R, nib: 0.5 + rand() * 5, showAsc: rand() < 0.5, showDesc: rand() < 0.5, slant: rand() < 0.5, bounds: rand() < 0.5, ladder: rand() < 0.5 };
      return fb(type, rect, rand() < 0.5 ? 'text' : 'page', params);
    });
    const margins: Margins = rand() < 0.5 ? { kind: 'canon' } : { kind: 'equal', m: 25 + rand() * 20 };
    return { f: folio(blocks, margins), pg };
  };

  const pdfCalls = (f: Folio, pg: PageSettings) => {
    const L = folioLayout(f, pg, lookup);
    const rec = recorder();
    folioPdf(f, L, pg, (opts) => {
      rec.calls.push(['new', opts]);
      return rec as never;
    });
    return rec.calls;
  };

  const check = (f: Folio, pg: PageSettings) => {
    const L = folioLayout(f, pg, lookup);
    const svg = folioSvg(f, L, pg, 'file');
    const calls = pdfCalls(f, pg);
    const caption = `Folio  ·  ${pg.paper === 'a4' ? 'A4' : pg.paper === 'a3' ? 'A3' : pg.paper[0]!.toUpperCase() + pg.paper.slice(1)}`;
    const bar = pg.unit === 'in' ? '2 in check bar (print at 100%)' : '50 mm check bar (print at 100%)';
    // One footer: one caption, one check-bar label, in both outputs.
    expect(svg.split('check bar (print at 100%)').length - 1).toBe(1);
    expect(svg.split('Folio  ·  ').length - 1).toBe(1);
    expect(svg).toContain(caption);
    const texts = calls.filter((c) => c[0] === 'text').map((c) => c[1] as string);
    expect(texts.filter((t) => t.startsWith('Folio  ·  '))).toHaveLength(1);
    expect(texts.filter((t) => t === bar)).toHaveLength(1);
    expect(texts.at(-2)).toMatch(/^Folio {2}· {2}/);
    // Nothing non-finite, nothing clipped.
    expect(svg).not.toMatch(/NaN|Infinity/);
    expect(svg).not.toMatch(/clip/i);
    expect(JSON.stringify(calls)).not.toMatch(/null|NaN|Infinity/);
    expect(calls.filter((c) => /clip/i.test(c[0]))).toEqual([]);
    // One expect for the whole list: an expect per number was most of this suite's time.
    expect(numbers(folioShapes(f, L, pg)).filter((v) => !Number.isFinite(v))).toEqual([]);
    // Exactly one document page.
    expect(calls.filter((c) => c[0] === 'new' || c[0] === 'addPage')).toHaveLength(1);
    return { L, svg };
  };

  it('property: random folios (1–12 blocks, every paper, either unit) output one footer, finite numbers, no clipping', () => {
    for (let run = 0; run < 120; run++) {
      const { f, pg } = randomFolio(1 + Math.floor(rand() * 12));
      check(f, pg);
    }
  });

  it(`a ${MAX_BLOCKS}-block folio`, () => {
    const { f, pg } = randomFolio(MAX_BLOCKS);
    const { L, svg } = check(f, pg);
    expect(L.blocks).toHaveLength(MAX_BLOCKS);
    expect(svg).toContain(`${MAX_BLOCKS} blocks`);
  });

  it('an empty folio: just the white sheet and the footer', () => {
    const f = folio([]);
    const { L, svg } = check(f, page);
    expect(L.blocks).toEqual([]);
    expect(folioShapes(f, L, page).map((s) => s.kind)).toEqual(['text', 'path', 'text']);
    expect(svg).toContain('Folio  ·  Letter  ·  canon margins  ·  0 blocks');
    expect(svg.match(/<path/g)).toHaveLength(1);
  });

  it('blocks are not clipped: ascenders above the text block and a block hanging off the page are drawn in full', () => {
    const f = folio([fb('ruling', 'textblock', 'text', { ...R, showAsc: true }), fb('ruling', { x: -20, y: 40, w: 60, h: 30 }, 'page', R)]);
    const L = folioLayout(f, page, lookup);
    const shapes = folioShapes(f, L, page);
    const ys = numbers(shapes.slice(0, -3).filter((s) => s.kind === 'path'));
    expect(Math.min(...ys)).toBeLessThan(L.text.y);
    const xs = shapes.flatMap((s) => (s.kind === 'path' ? s.segs.flatMap((g) => ('x' in g ? [g.x] : [])) : []));
    expect(Math.min(...xs)).toBe(-20);
    expect(folioSvg(f, L, page, 'file')).toContain('M-20 ');
  });

  /**
   * Fixed in the review follow-up; was BUG (medium: a loaded folio file is untrusted; parseFolio accepts any
   * finite rect): a rect near the top of the double range overflows when the
   * folio adds its position to its size, and the SVG/PDF get Infinity and NaN
   * coordinates (transform: 0 × Infinity = NaN).
   * Exact trigger:
   *   parseFolio({v:1, blocks:[{type:'ruling', anchor:'page', rect:{x:1e308, y:0, w:1e308, h:100}}]})
   *   → folioSvg contains d="M1e+308 0LInfinity NaN…"
   */
  it('fixed: a huge rect from a loaded file never puts NaN or Infinity in the output', () => {
    const { folio: f } = parseFolio({ v: 1, blocks: [{ type: 'ruling', anchor: 'page', rect: { x: 1e308, y: 0, w: 1e308, h: 100 } }] }, lookup);
    const L = folioLayout(f, page, lookup);
    expect(folioSvg(f, L, page, 'file')).not.toMatch(/NaN|Infinity/);
  });
});

// ------------------------------------------------------------------ 5

describe('parseFolio fuzz', () => {
  const rand = mulberry32(8);
  const atoms: unknown[] = [null, true, false, 0, -0, 1, -1, 0.5, 1e155, -1e155, 1e308, -1e308, 'NaN', 'Infinity', '1e308', '', 'x', 'ruling', 'plait', 'textblock', 'page', 'text', 'canon', 'equal', 'custom', [], {}];
  const pickAtom = () => atoms[Math.floor(rand() * atoms.length)];
  const randomValue = (depth: number): unknown => {
    const r = rand();
    if (depth <= 0 || r < 0.5) return pickAtom();
    if (r < 0.7) return Array.from({ length: Math.floor(rand() * 4) }, () => randomValue(depth - 1));
    const keys = ['v', 'type', 'rect', 'anchor', 'params', 'margins', 'kind', 'm', 'top', 'bottom', 'inner', 'outer', 'x', 'y', 'w', 'h', 'id', 'nib', 'tw', 'cols', '__proto__', 'blocks'];
    const o: Record<string, unknown> = {};
    for (let i = 0; i < 1 + Math.floor(rand() * 5); i++) o[keys[Math.floor(rand() * keys.length)]!] = randomValue(depth - 1);
    return o;
  };
  /** A plausible folio with random corruption. */
  const randomFolioJson = (): unknown => {
    const blocks = Array.from({ length: Math.floor(rand() * 40) }, () => {
      const b: Record<string, unknown> = { type: rand() < 0.45 ? 'ruling' : rand() < 0.8 ? 'plait' : pickAtom(), anchor: rand() < 0.8 ? (rand() < 0.5 ? 'text' : 'page') : pickAtom() };
      b.rect = rand() < 0.3 ? 'textblock' : rand() < 0.7 ? { x: rand() * 100, y: rand() * 100, w: 1 + rand() * 100, h: 1 + rand() * 100 } : randomValue(2);
      if (rand() < 0.3 && typeof b.rect === 'object' && b.rect !== null) (b.rect as Record<string, unknown>)[['x', 'y', 'w', 'h'][Math.floor(rand() * 4)]!] = pickAtom();
      b.params = rand() < 0.5 ? {} : randomValue(2);
      if (rand() < 0.5) b.id = rand() < 0.5 ? 'b1' : pickAtom();
      return rand() < 0.1 ? pickAtom() : b;
    });
    const margins = rand() < 0.7 ? { kind: ['canon', 'equal', 'custom', 'x'][Math.floor(rand() * 4)], m: pickAtom(), top: pickAtom(), bottom: 30, inner: pickAtom(), outer: 20 } : randomValue(2);
    return { v: rand() < 0.9 ? 1 : pickAtom(), margins, blocks };
  };

  /**
   * The problems with a parsed folio, [] when valid. Plain checks gathered into one
   * expect (an expect per field per block was most of this test's time).
   */
  const problems = (f: Folio): string[] => {
    const out: string[] = [];
    if (f.blocks.length > MAX_BLOCKS) out.push(`${f.blocks.length} blocks`);
    f.blocks.forEach((b, i) => {
      if (b.id !== `b${i + 1}`) out.push(`${i}: id ${b.id}`);
      if (b.type !== 'plait' && b.type !== 'ruling') out.push(`${i}: type ${String(b.type)}`);
      if (b.anchor !== 'text' && b.anchor !== 'page') out.push(`${i}: anchor ${String(b.anchor)}`);
      if (b.rect !== 'textblock') {
        if (Object.keys(b.rect).join() !== 'x,y,w,h') out.push(`${i}: rect keys ${Object.keys(b.rect).join()}`);
        if (!Object.values(b.rect).every(Number.isFinite)) out.push(`${i}: rect not finite ${JSON.stringify(b.rect)}`);
        if (!(b.rect.w > 0 && b.rect.h > 0)) out.push(`${i}: rect size ${JSON.stringify(b.rect)}`);
      }
    });
    const m = f.margins as Record<string, unknown>;
    for (const [k, v] of Object.entries(m)) if (k !== 'kind' && !(Number.isFinite(v) && (v as number) >= 0)) out.push(`margin ${k} ${String(v)}`);
    return out;
  };
  const valid = (f: Folio) => {
    expect(problems(f)).toEqual([]);
    // Params are the block's own parse + resolve (they may still fail its validate, as on its own tab: the folio then draws nothing for it).
    expect(f.blocks.map((b) => lookup(b.type)!.resolve(lookup(b.type)!.parse(b.params)))).toEqual(f.blocks.map((b) => b.params));
  };

  it('property: never throws on garbage, always gives a valid folio, and serialize(parse(x)) is stable after one round', () => {
    for (let run = 0; run < 1500; run++) {
      // Arrange
      const raw = run % 3 === 0 ? randomValue(4) : randomFolioJson();
      const rawJson = JSON.stringify(raw); // the failure message, built once
      // Act
      let once: ReturnType<typeof parseFolio> | undefined;
      expect(() => (once = parseFolio(raw, lookup)), rawJson).not.toThrow();
      // Assert
      valid(once!.folio);
      for (const note of once!.notes) expect(typeof note).toBe('string');
      const s1 = serializeFolio(once!.folio);
      const twice = parseFolio(JSON.parse(s1), lookup);
      expect(twice.notes).toEqual([]);
      expect(serializeFolio(twice.folio), rawJson).toBe(s1);
      // (Objects can differ only by -0 → 0, which JSON writes as 0.)
      expect(JSON.parse(JSON.stringify(twice.folio))).toEqual(JSON.parse(JSON.stringify(once!.folio)));
      // And it lays out and warns without throwing. Layout draws every block (the plait's
      // gaps), so it was ~70% of this test's time: every 4th folio of the structured kind
      // (run % 3 !== 0; the other kind rarely has blocks) is laid out, ~500 folios.
      if (run % 4 === 1) {
        const L = folioLayout(once!.folio, page, lookup);
        expect(() => folioWarnings(L, 'mm'), rawJson).not.toThrow();
      }
    }
  });

  it('wrong types at the top level and in each field', () => {
    for (const raw of [{ v: 1, blocks: 'x' }, { v: 1, blocks: {} }, { v: 1, blocks: null }, { v: 1, margins: 'canon' }, { v: 1, margins: [] }, { v: [1] }, { v: 1.0000001 }])
      expect(parseFolio(raw, lookup).folio.blocks).toEqual([]);
    const { folio: f } = parseFolio({ v: 1, blocks: [{ type: 'ruling', anchor: 7, rect: [1, 2, 3, 4], params: [] }, { type: ['ruling'] }] }, lookup);
    expect(f.blocks).toEqual([{ id: 'b1', type: 'ruling', anchor: 'text', rect: 'textblock', params: R }]);
  });

  it('partial records: a block with only a type is the defaults filling the text block', () => {
    const { folio: f, notes } = parseFolio({ v: 1, blocks: [{ type: 'plait' }, { type: 'ruling' }] }, lookup);
    expect(notes).toEqual([]);
    expect(f).toEqual({
      margins: { kind: 'canon' },
      blocks: [
        { id: 'b1', type: 'plait', anchor: 'text', rect: 'textblock', params: P },
        { id: 'b2', type: 'ruling', anchor: 'text', rect: 'textblock', params: R },
      ],
    });
    expect(parseFolio({ v: 1, margins: { kind: 'equal' } }, lookup).folio.margins).toEqual({ kind: 'equal', m: DEFAULT_MARGIN });
    expect(parseFolio({ v: 1, blocks: [{ type: 'ruling', rect: { x: 1, y: 2, w: 3 } }] }, lookup).folio.blocks[0]!.rect).toBe('textblock');
  });

  it(`over ${MAX_BLOCKS} blocks: the first ${MAX_BLOCKS} known ones kept in order, unknowns before them dropped and counted`, () => {
    const items = [{ type: 'dragon' }, ...Array.from({ length: 35 }, (_x, i) => ({ type: 'ruling', params: { nib: 1 + i / 10 } }))];
    const { folio: f, notes } = parseFolio({ v: 1, blocks: items }, lookup);
    expect(f.blocks.map((b) => (b.params as RulingParams).nib)).toEqual(Array.from({ length: MAX_BLOCKS }, (_x, i) => 1 + i / 10));
    expect(notes).toEqual([FOLIO_COPY.unknownDropped(1), FOLIO_COPY.tooMany(MAX_BLOCKS)]);
    // Exactly MAX_BLOCKS: no note.
    expect(parseFolio({ v: 1, blocks: Array.from({ length: MAX_BLOCKS }, () => ({ type: 'plait' })) }, lookup).notes).toEqual([]);
  });

  it('duplicate, missing and hostile ids are regenerated: unique, in order', () => {
    const { folio: f } = parseFolio(
      { v: 1, blocks: [{ type: 'ruling', id: 'b2' }, { type: 'ruling', id: 'b2' }, { type: 'plait' }, { type: 'ruling', id: '<img src=x onerror=alert(1)>' }, { type: 'ruling', id: { toString: 1 } }] },
      lookup,
    );
    expect(f.blocks.map((b) => b.id)).toEqual(['b1', 'b2', 'b3', 'b4', 'b5']);
  });

  it('huge numbers: rects beyond the largest paper, NaN strings and JSON overflow (1e400) fall back; huge margins are kept (an error on the page)', () => {
    const parsed = (rect: unknown, margins: unknown = { kind: 'equal', m: 30 }) => parseFolio(JSON.parse(JSON.stringify({ v: 1, margins, blocks: [{ type: 'ruling', rect }] })), lookup).folio;
    expect(parsed({ x: 1e155, y: -1e155, w: 1e155, h: 1e308 }).blocks[0]!.rect).toBe('textblock');
    expect(parsed({ x: -RECT_LIMIT, y: RECT_LIMIT, w: RECT_LIMIT, h: RECT_LIMIT }).blocks[0]!.rect).toEqual({ x: -RECT_LIMIT, y: RECT_LIMIT, w: RECT_LIMIT, h: RECT_LIMIT });
    expect(parsed({ x: 'NaN', y: 0, w: 10, h: 10 }).blocks[0]!.rect).toBe('textblock');
    expect(parsed({ x: 0, y: 0, w: 'Infinity', h: 10 }).blocks[0]!.rect).toBe('textblock');
    expect(parsed({ x: 0, y: 0, w: -1e308, h: 10 }).blocks[0]!.rect).toBe('textblock');
    expect(parsed('textblock', { kind: 'equal', m: 'NaN' }).margins).toEqual({ kind: 'equal', m: DEFAULT_MARGIN });
    expect(parsed('textblock', { kind: 'equal', m: 1e308 }).margins).toEqual({ kind: 'equal', m: 1e308 });
    const overflow = parseFolio(JSON.parse('{"v":1,"margins":{"kind":"equal","m":1e400},"blocks":[{"type":"ruling","rect":{"x":0,"y":0,"w":1e400,"h":5},"params":{"nib":1e400}}]}'), lookup).folio;
    expect(overflow.margins).toEqual({ kind: 'equal', m: DEFAULT_MARGIN });
    expect(overflow.blocks[0]!.rect).toBe('textblock');
    expect((overflow.blocks[0]!.params as RulingParams).nib).toBe(R.nib);
    // Kept huge margins are an error on the page, never NaN output.
    const f = parsed({ x: 1e155, y: 1e155, w: 1e155, h: 1e155 }, { kind: 'custom', top: 1e308, bottom: 1e308, inner: 1e308, outer: 1e308 });
    expect(f.blocks[0]!.rect).toBe('textblock');
    const L = folioLayout(f, page, lookup);
    expect(L.errors).toEqual([FOLIO_COPY.noRoom]);
    expect(folioSvg(f, L, page, 'file')).not.toMatch(/NaN|Infinity/);
  });

  it("a __proto__ key never becomes a block's params or the margins", () => {
    const { folio: f } = parseFolio(JSON.parse('{"v":1,"__proto__":{"blocks":[{"type":"ruling"}]},"margins":{"__proto__":{"kind":"equal","m":5}},"blocks":[{"type":"ruling","params":{"__proto__":{"nib":9}}}]}'), lookup);
    expect(f.margins).toEqual({ kind: 'canon' });
    expect(f.blocks).toEqual([{ id: 'b1', type: 'ruling', anchor: 'text', rect: 'textblock', params: R }]);
  });

  /**
   * Fixed in the review follow-up; was BUG (medium: a loaded folio file is untrusted, and the plan caps a file
   * at 30 blocks precisely to bound its cost): parseFolio accepts any finite
   * rect size, and a ruling's slant lines are drawn every `slantSpacing` mm
   * across the rect's full width, uncapped (slantLines has no MAX like
   * rulingLines' MAX_LINES). A 1e6 mm rect already builds ~2 million path
   * segments (~0.6 s); 1e9 mm asks for ~2e9 and hangs or runs out of memory.
   * Exact trigger:
   *   parseFolio({v:1, blocks:[{type:'ruling', anchor:'page', rect:{x:0, y:0, w:1e9, h:100}, params:{slant:true, slantSpacing:1}}]})
   *   then folioLayout(…)  → hangs in slantLines.
   * (Not run here: it would hang. The segment count is computed instead.)
   */
  it('fixed: a loaded folio never asks a ruling for more than 100 000 slant lines', () => {
    const { folio: f } = parseFolio({ v: 1, blocks: [{ type: 'ruling', anchor: 'page', rect: { x: 0, y: 0, w: 1e9, h: 100 }, params: { slant: true, slantSpacing: 1 } }] }, lookup);
    const b = f.blocks[0]!;
    const p = b.params as RulingParams;
    const w = b.rect === 'textblock' ? 0 : b.rect.w;
    expect(p.slant).toBe(true);
    expect(Math.floor(w / p.slantSpacing)).toBeLessThanOrEqual(100_000);
  });

  it('slant lines are capped for unchecked callers: a 1e5 mm or 1e9 mm box, wide or tall, draws at most MAX_SLANT_LINES', () => {
    for (const box of [{ w: 1e5, h: 100 }, { w: 1e9, h: 100 }, { w: 100, h: 1e9 }, { w: 1e9, h: 1e9 }]) {
      const t = performance.now();
      const shapes = rulingShapes({ ...R, slant: true, slantSpacing: 1, slantAngle: 60, ladder: false }, box, 'extenders');
      expect(performance.now() - t).toBeLessThan(500);
      const slant = shapes[0]!;
      expect(slant.kind === 'path' ? slant.segs.length : 0).toBeLessThanOrEqual(2 * MAX_SLANT_LINES);
    }
  });
});
