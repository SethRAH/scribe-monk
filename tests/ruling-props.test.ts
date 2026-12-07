/**
 * Complementary property tests for the ruling block (tests/ruling.test.ts has
 * the exact-position and contract cases). Seeded, so every run is the same.
 *
 * Covered here: toggles/style/ladder/bounds/slant never move a guide line
 * (random params, every combination), the pitch formula and what it does not
 * depend on, degenerate boxes, presets over random starting params, nib and
 * unit wording, extreme slant angles, and hostile numbers (overflow, NaN,
 * tiny nibs).
 *
 * Plan mismatches recorded as tests of the behaviour as built (see "as built"):
 * the block box runs to the last descender line (plan: "first ruled line top
 * to last baseline"); the ladder box sits inside the block box and pushes the
 * lines right (plan: "a blank ladder box in the margin"); the caption says
 * now "gap N nw", the same word as the filename and the plan's sample caption.
 */
import { ruling } from '../src/blocks/ruling.ts';
import type { Box } from '../src/core/block.ts';
import type { PathShape, Shape } from '../src/core/draw.ts';
import { fillBox, PAPERS, type Paper } from '../src/core/page.ts';
import { withMm } from '../src/core/ruling-copy.ts';
import {
  applyPreset,
  LINE_STYLES,
  parseRulingParams,
  presetOf,
  PRESET_IDS,
  PRESETS,
  RANGES,
  RULING_DEFAULTS,
  validateRuling,
  type RulingParams,
} from '../src/core/ruling-params.ts';
import { LADDER_GAP_NIBS, LADDER_NIBS, lineHeight, linePitch, ruledSpan, rulingLines, rulingShapes, slantLines } from '../src/core/ruling.ts';
import { fromUnit, MM_PER_IN, toUnit } from '../src/core/units.ts';

const D = RULING_DEFAULTS;
const EPS = 1e-9;

/** mulberry32: small seeded PRNG, as in tests/resave-corpus.test.ts. */
function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Random params that validate clean (each numeric field within RANGES). */
function randomParams(rand: () => number): RulingParams {
  const r = (lo: number, hi: number) => lo + rand() * (hi - lo);
  const b = () => rand() < 0.5;
  return {
    nib: r(0.2, 12),
    xNibs: r(0.5, 10),
    ascNibs: r(0.1, 5),
    descNibs: r(0.1, 5),
    interlineNibs: rand() < 0.1 ? 0 : r(0, 12),
    showAsc: b(),
    showDesc: b(),
    slant: b(),
    slantAngle: r(0, RANGES.slantAngle.max),
    slantSpacing: r(RANGES.slantSpacing.min, 40),
    bounds: b(),
    ladder: b(),
    lineStyle: LINE_STYLES[Math.floor(rand() * LINE_STYLES.length)]!,
  };
}

const randomBox = (rand: () => number): Box => ({ w: rand() * 400, h: rand() * 450 });

const points = (s: Shape): [number, number][] =>
  s.kind === 'text' ? [[s.x, s.y]] : s.segs.flatMap((g): [number, number][] => (g.op === 'Z' || g.op === 'C' ? [] : [[g.x, g.y]]));

/** The y of every horizontal M→L segment, per path, in drawing order. */
const horizontalYs = (s: PathShape): number[] => {
  const ys: number[] = [];
  for (let i = 0; i + 1 < s.segs.length; i++) {
    const a = s.segs[i]!;
    const b = s.segs[i + 1]!;
    if (a.op === 'M' && b.op === 'L' && a.y === b.y) ys.push(a.y);
  }
  return ys;
};

/** The solid waist+base path is always drawn last. */
const guidePath = (shapes: Shape[]): PathShape => shapes.at(-1) as PathShape;

describe('rulingLines: positions never depend on what is drawn', () => {
  it('property: every combination of asc/desc/bounds/ladder/slant/style leaves waist and base lines in place', () => {
    const rand = mulberry32(8_2026);
    for (let run = 0; run < 150; run++) {
      // Arrange
      const p = randomParams(rand);
      const box: Box = { w: 60 + rand() * 300, h: 30 + rand() * 400 };
      const { lines } = rulingLines(p, box);
      if (lines.length === 0) continue;
      const expected = lines.flatMap((l) => [l.waist, l.base]);
      for (let mask = 0; mask < 32; mask++) {
        const q: RulingParams = {
          ...p,
          showAsc: !!(mask & 1),
          showDesc: !!(mask & 2),
          bounds: !!(mask & 4),
          ladder: !!(mask & 8),
          slant: !!(mask & 16),
          lineStyle: mask % 3 === 0 ? 'bold' : 'thin',
        };
        // Act
        const ys = horizontalYs(guidePath(rulingShapes(q, box)));
        // Assert
        expect(ys).toEqual(expected);
        expect(rulingLines(q, box).lines).toEqual(lines);
      }
    }
  });

  it('property: asc/desc lines, when shown, sit exactly at the positions rulingLines reports', () => {
    const rand = mulberry32(31);
    for (let run = 0; run < 200; run++) {
      const p = { ...randomParams(rand), showAsc: true, showDesc: true };
      const box: Box = { w: 60 + rand() * 300, h: 30 + rand() * 400 };
      const { lines } = rulingLines(p, box);
      const dashed = (rulingShapes(p, box) as PathShape[]).filter((s) => s.style.dash);
      if (lines.length === 0) expect(dashed).toEqual([]);
      else expect(dashed.map(horizontalYs)).toEqual([lines.map((l) => l.asc), lines.map((l) => l.desc)]);
    }
  });
});

describe('pitch (plan: interline = baseline to the next waistline)', () => {
  it('property: pitch = nib × (x + interline); baseline-to-baseline and waist-to-waist both equal it', () => {
    const rand = mulberry32(4);
    for (let run = 0; run < 300; run++) {
      const p = randomParams(rand);
      const { lines, pitch } = rulingLines(p, { w: 100, h: 2000 });
      expect(pitch).toBeCloseTo(p.nib * (p.xNibs + p.interlineNibs), 9);
      expect(pitch).toBe(linePitch(p));
      for (let i = 1; i < lines.length; i++) {
        expect(lines[i]!.base - lines[i - 1]!.base).toBeCloseTo(pitch, 6);
        expect(lines[i]!.waist - lines[i - 1]!.base).toBeCloseTo(p.nib * p.interlineNibs, 6);
      }
    }
  });

  it('property: ascender and descender depths change the line height but never the pitch', () => {
    const rand = mulberry32(5);
    for (let run = 0; run < 200; run++) {
      const p = randomParams(rand);
      const q = { ...p, ascNibs: 0.1 + rand() * 10, descNibs: 0.1 + rand() * 10 };
      expect(linePitch(q)).toBe(linePitch(p));
      expect(lineHeight(q)).toBeCloseTo(q.nib * (q.ascNibs + q.xNibs + q.descNibs), 9);
    }
  });

  it('property: line count never goes up when the nib grows, nor down when the box grows', () => {
    const rand = mulberry32(6);
    for (let run = 0; run < 300; run++) {
      const p = randomParams(rand);
      const box = randomBox(rand);
      const n = rulingLines(p, box).lines.length;
      expect(rulingLines({ ...p, nib: p.nib * (1 + rand()) }, box).lines.length).toBeLessThanOrEqual(n);
      expect(rulingLines(p, { w: box.w, h: box.h + rand() * 100 }).lines.length).toBeGreaterThanOrEqual(n);
    }
  });

  it('interline 0 with asc/desc overlapping the neighbouring lines is allowed and still positions exactly', () => {
    const p = { nib: 2, xNibs: 3, ascNibs: 5, descNibs: 5, interlineNibs: 0 };
    const { lines, pitch } = rulingLines(p, { w: 10, h: 100 });
    expect(pitch).toBe(6);
    expect(lines[1]!.asc).toBeLessThan(lines[0]!.desc); // zones overlap
    expect(lines[1]!.waist).toBe(lines[0]!.base);
    expect(validateRuling({ ...D, ...p }, 'mm')).toEqual([]);
  });
});

describe('degenerate boxes', () => {
  const all: RulingParams = { ...D, showAsc: true, showDesc: true, bounds: true, slant: true, slantAngle: 30, slantSpacing: 5, ladder: true };

  it.each([
    ['zero', { w: 0, h: 0 }],
    ['zero width, tall', { w: 0, h: 500 }],
    ['zero height, wide', { w: 500, h: 0 }],
    ['negative height', { w: 100, h: -50 }],
    ['negative width', { w: -100, h: 300 }],
    ['NaN height', { w: 100, h: NaN }],
    ['tiny', { w: 1e-12, h: 1e-12 }],
  ])('%s box: no throw, no NaN, nothing outside', (_n, box) => {
    // Act
    const { lines, pitch } = rulingLines(all, box);
    const shapes = rulingShapes(all, box);
    // Assert
    expect(Number.isFinite(pitch)).toBe(true);
    for (const l of lines) for (const v of Object.values(l)) expect(Number.isFinite(v)).toBe(true);
    for (const s of shapes)
      for (const [x, y] of points(s)) {
        expect(Number.isNaN(x) || Number.isNaN(y), JSON.stringify(s)).toBe(false);
        expect(y).toBeGreaterThanOrEqual(-EPS);
        expect(y).toBeLessThanOrEqual(Math.max(0, box.h) + EPS);
      }
  });

  /**
   * Was a BUG, fixed (low: only reachable by calling rulingShapes with an unchecked box, e.g.
   * from the future composer): a NaN box width gives NaN x coordinates
   * (ruledSpan: Math.min(x0, NaN)), which the SVG writes as "NaN" and jsPDF
   * rejects. Trigger: rulingShapes({ ...RULING_DEFAULTS, bounds: true }, { w: NaN, h: 300 }).
   */
  it('fixed: NaN box width never puts NaN into the shapes', () => {
    const shapes = rulingShapes({ ...D, bounds: true }, { w: NaN, h: 300 });
    for (const s of shapes) for (const [x, y] of points(s)) expect(Number.isNaN(x) || Number.isNaN(y)).toBe(false);
  });

  it('box exactly one line tall, and anything shorter than line + pitch: one line', () => {
    const h = lineHeight(D);
    const pitch = linePitch(D);
    for (const bh of [h, h + 0.001, h + pitch / 2, h + pitch - 1e-6]) expect(rulingLines(D, { w: 100, h: bh }).lines, String(bh)).toHaveLength(1);
    expect(rulingLines(D, { w: 100, h: h + pitch }).lines).toHaveLength(2);
  });

  it('box taller than one pitch but shorter than one line: nothing', () => {
    // asc+x+desc > x+interline when interline is small
    const p = { ...D, interlineNibs: 0.5 };
    expect(linePitch(p)).toBeLessThan(lineHeight(p));
    expect(rulingLines(p, { w: 100, h: (linePitch(p) + lineHeight(p)) / 2 }).lines).toEqual([]);
    expect(rulingShapes(p, { w: 100, h: (linePitch(p) + lineHeight(p)) / 2 })).toEqual([]);
  });

  it('box narrower than the ladder box: the ladder box is left off and lines stay inside', () => {
    const w = D.nib * LADDER_NIBS - 0.01;
    const shapes = rulingShapes({ ...D, bounds: true }, { w, h: 100 });
    for (const s of shapes) for (const [x] of points(s)) expect(x).toBeLessThanOrEqual(w + EPS);
    expect(ruledSpan(D, { w, h: 100 })).toEqual({ x0: w, x1: w });
  });

  it('property: random boxes, including ones smaller than a line, keep every point inside [0, box]', () => {
    const rand = mulberry32(77);
    for (let run = 0; run < 400; run++) {
      const p = randomParams(rand);
      const box = rand() < 0.3 ? { w: rand() * 20, h: rand() * lineHeight(p) * 1.5 } : randomBox(rand);
      for (const s of rulingShapes(p, box))
        for (const [x, y] of points(s)) {
          expect(x).toBeGreaterThanOrEqual(-EPS);
          expect(y).toBeGreaterThanOrEqual(-EPS);
          expect(x).toBeLessThanOrEqual(box.w + 1e-6);
          expect(y).toBeLessThanOrEqual(box.h + 1e-6);
        }
    }
  });
});

describe('as built vs plan', () => {
  it('as built: the ruled area runs to the last descender line (plan said "first ruled line top to last baseline")', () => {
    // A box that reaches the second line's baseline but not its descender gets one line.
    const p = { ...D, showDesc: false };
    const first = rulingLines(p, { w: 100, h: 1000 }).lines;
    const box = { w: 100, h: first[1]!.base + 0.01 };
    expect(rulingLines(p, box).lines).toHaveLength(1);
    // and the bounding lines stop at the descender even when descender lines are hidden
    const bounds = rulingShapes({ ...p, bounds: true, ladder: false }, { w: 100, h: 1000 })[0] as PathShape;
    const last = rulingLines(p, { w: 100, h: 1000 }).lines.at(-1)!;
    expect(Math.max(...points(bounds).map(([, y]) => y))).toBe(last.desc);
  });

  it('as built: the ladder box is inside the block box and the lines start after it (plan: "in the margin")', () => {
    const box = { w: 150, h: 100 };
    const { x0 } = ruledSpan(D, box);
    expect(x0).toBe(D.nib * (LADDER_NIBS + LADDER_GAP_NIBS));
    const ys = guidePath(rulingShapes(D, box));
    expect(points(ys).every(([x]) => x >= x0)).toBe(true);
  });

  it('caption and filename both say "gap"', () => {
    const box = fillBox({ paper: 'letter', orient: 'auto', fit: false });
    expect(ruling.caption(D, 'mm', box)).toMatch(/gap 4 nw/);
    expect(ruling.caption(D, 'mm', box)).not.toMatch(/interline/);
    expect(ruling.filename(D, 'mm', 'svg')).toMatch(/-gap4\./);
  });
});

describe('presets', () => {
  it('property: any starting params + a preset give the documented heights, interline one x-height, slant off, rest untouched', () => {
    const rand = mulberry32(12);
    for (let run = 0; run < 100; run++) {
      const start = randomParams(rand);
      for (const id of PRESET_IDS) {
        const p = applyPreset(start, id);
        expect({ xNibs: p.xNibs, ascNibs: p.ascNibs, descNibs: p.descNibs }).toEqual(PRESETS[id]);
        expect(p.interlineNibs).toBe(PRESETS[id].xNibs);
        expect(p.slant).toBe(false);
        expect(presetOf(p)).toBe(id);
        const { xNibs: _x, ascNibs: _a, descNibs: _d, interlineNibs: _i, slant: _s, ...rest } = p;
        const { xNibs: _x2, ascNibs: _a2, descNibs: _d2, interlineNibs: _i2, slant: _s2, ...restStart } = start;
        expect(rest).toEqual(restStart);
        // Interline one x-height: baselines two x-heights apart.
        expect(linePitch(p)).toBeCloseTo(2 * p.nib * p.xNibs, 9);
        expect(validateRuling(p, 'mm')).toEqual([]);
      }
    }
  });

  it('documented values in mm for a 3 mm nib: Uncial x 12, asc/desc 4.5, pitch 24; Insular x 10.5, asc/desc 3, pitch 21', () => {
    const u = applyPreset({ ...D, nib: 3 }, 'uncial');
    const i = applyPreset({ ...D, nib: 3 }, 'insular');
    expect(rulingLines(u, { w: 100, h: 100 }).lines[0]).toEqual({ asc: 0, waist: 4.5, base: 16.5, desc: 21 });
    expect(linePitch(u)).toBe(24);
    expect(rulingLines(i, { w: 100, h: 100 }).lines[0]).toEqual({ asc: 0, waist: 3, base: 13.5, desc: 16.5 });
    expect(linePitch(i)).toBe(21);
  });

  it('presetOf: interline, nib and toggles do not make a preset custom; any height does', () => {
    expect(presetOf({ ...D, interlineNibs: 9, nib: 7, showAsc: true, slant: true })).toBe('uncial');
    for (const k of ['xNibs', 'ascNibs', 'descNibs'] as const) expect(presetOf({ ...D, [k]: D[k] + 0.01 })).toBe('custom');
  });
});

describe('nib and units', () => {
  it('the nib is always mm: caption and filename are the same whatever the page unit', () => {
    const rand = mulberry32(21);
    for (let run = 0; run < 100; run++) {
      const p = randomParams(rand);
      const box = randomBox(rand);
      expect(ruling.caption(p, 'in', box)).toBe(ruling.caption(p, 'mm', box));
      expect(ruling.filename(p, 'in', 'pdf')).toBe(ruling.filename(p, 'mm', 'pdf'));
      expect(ruling.caption(p, 'in', box)).toContain(`nib ${+p.nib.toFixed(2)} mm`);
    }
  });

  it('property: heights shown in inches read back to the mm value (3 dp in), with the mm in brackets', () => {
    const rand = mulberry32(22);
    for (let run = 0; run < 300; run++) {
      const mm = rand() * 300;
      const s = withMm(mm, 'in');
      const m = /^([\d.]+) in \(([\d.]+) mm\)$/.exec(s);
      expect(m, s).not.toBeNull();
      expect(fromUnit(Number(m![1]), 'in')).toBeCloseTo(mm, 1); // ±0.0005 in = ±0.0127 mm
      expect(Math.abs(fromUnit(Number(m![1]), 'in') - mm)).toBeLessThanOrEqual(0.0005 * MM_PER_IN + 1e-9);
      expect(Math.abs(Number(m![2]) - mm)).toBeLessThanOrEqual(0.005 + 1e-9);
      expect(withMm(mm, 'mm')).toBe(`${+mm.toFixed(2)} mm`);
    }
  });

  it('property: stats x-height and pitch are nib × nib widths, in either unit', () => {
    const rand = mulberry32(23);
    for (let run = 0; run < 100; run++) {
      const p = randomParams(rand);
      const L = { gw: 196, gh: 245 } as Parameters<typeof ruling.statsLines>[1];
      for (const unit of ['mm', 'in'] as const) {
        const [, x, pitch] = ruling.statsLines(p, L, unit);
        expect(x).toBe(`x-height <b>${withMm(p.nib * p.xNibs, unit)}</b>`);
        expect(pitch).toBe(`baseline to baseline ${withMm(linePitch(p), unit)}`);
      }
    }
  });

  it('mm ↔ in round trip over the slant-spacing range, and the range error names both ends in the page unit', () => {
    const rand = mulberry32(24);
    for (let run = 0; run < 200; run++) {
      const mm = RANGES.slantSpacing.min + rand() * (RANGES.slantSpacing.max - RANGES.slantSpacing.min);
      expect(fromUnit(toUnit(mm, 'in'), 'in')).toBeCloseTo(mm, 9);
    }
    const errIn = validateRuling({ ...D, slant: true, slantSpacing: 0 }, 'in').join(' ');
    expect(errIn).toContain('0.039 in');
    expect(errIn).toContain('19.685 in');
    const errMm = validateRuling({ ...D, slant: true, slantSpacing: 0 }, 'mm').join(' ');
    expect(errMm).toContain('1 mm');
    expect(errMm).toContain('500 mm');
  });
});

describe('slant angle extremes', () => {
  it.each([0, 1e-9, 30, 59.999, 60])('angle %s (allowed): validates, lines clipped to the ruled area, finite', (angle) => {
    const p = { ...D, slant: true, slantAngle: angle, slantSpacing: 5 };
    expect(validateRuling(p, 'mm')).toEqual([]);
    const box = { w: 150, h: 200 };
    const { x0, x1 } = ruledSpan(p, box);
    const bottom = rulingLines(p, box).lines.at(-1)!.desc;
    const segs = slantLines(x0, x1, bottom, angle, 5);
    expect(segs.length).toBeGreaterThan(0);
    for (const s of segs) {
      for (const v of s) expect(Number.isFinite(v)).toBe(true);
      expect(Math.min(s[0], s[2])).toBeGreaterThanOrEqual(x0 - EPS);
      expect(Math.max(s[0], s[2])).toBeLessThanOrEqual(x1 + EPS);
    }
  });

  it.each([-1, -0.001, 60.001, 89.9, 90, 180, Infinity, NaN])('angle %s is refused by validate (slant on) and by parse', (angle) => {
    expect(validateRuling({ ...D, slant: true, slantAngle: angle }, 'mm')).toHaveLength(1);
    expect(parseRulingParams({ slantAngle: angle }).slantAngle).toBe(D.slantAngle);
  });

  it('near 90° passed straight to slantLines (not reachable through the block): clipped, finite, bounded count', () => {
    for (const angle of [80, 89, 89.9]) {
      const segs = slantLines(0, 100, 50, angle, 10);
      const lean = 50 * Math.tan((angle * Math.PI) / 180);
      expect(segs.length).toBeLessThanOrEqual(Math.ceil((100 + lean) / 10) + 2);
      for (const [ax, ay, bx, by] of segs) {
        for (const v of [ax, ay, bx, by]) expect(Number.isFinite(v)).toBe(true);
        expect(Math.min(ax, bx)).toBeGreaterThanOrEqual(-EPS);
        expect(Math.max(ax, bx)).toBeLessThanOrEqual(100 + EPS);
        expect(Math.min(ay, by)).toBeGreaterThanOrEqual(-EPS);
        expect(Math.max(ay, by)).toBeLessThanOrEqual(50 + EPS);
      }
    }
  });
});

describe('hostile numbers', () => {
  it.each([
    ['nib 1e308', { nib: 1e308 }],
    ['nib × xNibs overflows (1e155 × 1e155)', { nib: 1e155, xNibs: 1e155 }],
    ['asc 1e308', { ascNibs: 1e308 }],
    ['all 1e200', { nib: 1e200, xNibs: 1e200, ascNibs: 1e200, descNibs: 1e200, interlineNibs: 1e200 }],
    ['negative interline bigger than x', { interlineNibs: -10 }],
    ['NaN nib', { nib: NaN }],
    ['Infinity x', { xNibs: Infinity }],
  ])('rulingLines with %s: no lines, nothing NaN in the lines', (_n, over) => {
    const p = { ...D, ...over };
    const { lines } = rulingLines(p, { w: 200, h: 250 });
    expect(lines).toEqual([]);
    expect(rulingShapes(p, { w: 200, h: 250 })).toEqual([]);
  });

  /**
   * Was a BUG, fixed (low: rulingLines is exported for the composer and initial-letter box,
   * which may not validate; through the block interlineNibs ≤ 40): when the
   * pitch overflows to Infinity but one line still fits, line 0's top is
   * 0 × Infinity = NaN, so rulingLines returns a line whose four positions are
   * all NaN. Trigger: rulingLines({ nib: 3, xNibs: 4, ascNibs: 1.5, descNibs: 1.5,
   * interlineNibs: 1e308 }, { w: 200, h: 250 }) → [{ asc: NaN, waist: NaN, base: NaN, desc: NaN }].
   */
  it('fixed: an overflowing pitch (interline 1e308) never yields NaN positions', () => {
    const { lines } = rulingLines({ ...D, interlineNibs: 1e308 }, { w: 200, h: 250 });
    for (const l of lines) for (const v of Object.values(l)) expect(Number.isFinite(v)).toBe(true);
  });

  it('hostile values never get through validate or parse', () => {
    for (const v of [1e308, -1e308, 1e155, Infinity, -Infinity, NaN, -0.0001, '3', null, true, [], {}]) {
      for (const k of ['nib', 'xNibs', 'ascNibs', 'descNibs', 'interlineNibs'] as const) {
        const parsed = parseRulingParams({ [k]: v });
        expect(parsed[k], `${k}=${String(v)}`).toBe(D[k]);
        if (typeof v === 'number') expect(validateRuling({ ...D, [k]: v }, 'mm'), `${k}=${v}`).toHaveLength(1);
      }
    }
  });

  it('a saved __proto__ key is not read as params', () => {
    const p = parseRulingParams(JSON.parse('{"__proto__":{"nib":7,"lineStyle":"bold"}}'));
    expect(p).toEqual(D);
  });

  it('the largest valid params: finite output, no line fits on any paper, stats say so', () => {
    const p: RulingParams = { ...D, nib: RANGES.nib.max, xNibs: RANGES.xNibs.max, ascNibs: RANGES.ascNibs.max, descNibs: RANGES.descNibs.max, interlineNibs: RANGES.interlineNibs.max };
    expect(validateRuling(p, 'mm')).toEqual([]);
    for (const paper of Object.keys(PAPERS) as Paper[]) {
      const box = fillBox({ paper, orient: 'landscape', fit: false });
      const { lines, pitch } = rulingLines(p, box);
      expect(lines).toEqual([]);
      expect(Number.isFinite(pitch)).toBe(true);
      expect(ruling.caption(p, 'mm', box)).toMatch(/·\s+0 lines$/);
    }
  });

  /**
   * Was a BUG, fixed (min nib 0.1 mm + MAX_LINES cap): the nib had no lower bound beyond "> 0" (RANGES.nib minExclusive 0),
   * and neither do xNibs (> 0) or interlineNibs (≥ 0). rulingLines builds one
   * object per line with no cap, so a valid-but-tiny nib asks for an
   * astronomical number of lines: the page hangs (and runs out of memory)
   * building them and the SVG. Reachable by typing into the nib field or from
   * a saved record. Exact triggers:
   *   type 0.000000001 into "Nib width, mm" on #/ruling
   *   localStorage['scribe-monk:ruling:v1'] = '{"v":1,"nib":1e-300}'  then load #/ruling
   * (Not called here: it would hang the test. The count is computed instead.)
   */
  it('fixed: params that validate clean never ask for more than 10 000 lines on the largest paper', () => {
    const box = fillBox({ paper: 'tabloid', orient: 'portrait', fit: false });
    for (const nib of [1e-9, 1e-300]) {
      const p = { ...D, nib };
      expect(parseRulingParams({ nib }).nib).toBe(D.nib); // a saved record falls back to the default
      expect(validateRuling(p, 'mm')).toHaveLength(1); // typed, it is an error
      if (validateRuling(p, 'mm').length) continue;
      const count = Math.floor((box.h - lineHeight(p)) / linePitch(p)) + 1;
      expect(count, `nib ${nib} mm → ${count} lines`).toBeLessThanOrEqual(10_000);
    }
  });
});
