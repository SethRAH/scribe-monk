/**
 * The ruling block: line geometry (exact positions, how many fit, nothing
 * outside the box, asc/desc toggles never move a baseline), slant and ladder,
 * params (presets, parse, validate), the block contract, and the fill layout
 * (auto = portrait, never scaled to fit, top-aligned).
 */
import { ruling } from '../src/blocks/ruling.ts';
import type { Box } from '../src/core/block.ts';
import type { PathShape, Shape } from '../src/core/draw.ts';
import { fillBox, MARGIN, PAGE_DEFAULTS, PAGE_KEYS, printableArea, type PageOptions } from '../src/core/page.ts';
import { parseRecord, serializeRecord, storageKey } from '../src/core/record.ts';
import {
  applyPreset,
  parseRulingParams,
  presetOf,
  PRESETS,
  RANGES,
  RULING_DEFAULTS,
  validateRuling,
  type RulingParams,
} from '../src/core/ruling-params.ts';
import { clipSegment, ladderBox, LINE_STYLE, MAX_LINES, lineHeight, linePitch, ruledSpan, rulingLines, rulingShapes, slantLines } from '../src/core/ruling.ts';
import { blockLayout, blockPdf, blockSvg, layoutBox } from '../src/render/block-output.ts';
import { normPdf, recorder } from './normalize.ts';

const D = RULING_DEFAULTS;
const EPS = 1e-9;

/** Small seeded LCG so the property runs are reproducible. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32);
}

const points = (s: Shape): [number, number][] =>
  s.kind === 'text' ? [[s.x, s.y]] : s.segs.flatMap((g): [number, number][] => (g.op === 'Z' || g.op === 'C' ? [] : [[g.x, g.y]]));

/** The y of every horizontal segment in a path. */
const horizontalYs = (s: PathShape): number[] => {
  const ys: number[] = [];
  for (let i = 0; i + 1 < s.segs.length; i++) {
    const a = s.segs[i]!;
    const b = s.segs[i + 1]!;
    if (a.op === 'M' && b.op === 'L' && a.y === b.y) ys.push(a.y);
  }
  return ys;
};

describe('rulingLines', () => {
  const p = { nib: 2, xNibs: 4, ascNibs: 1.5, descNibs: 1.5, interlineNibs: 4 };

  it('positions every line exactly from the top of the box', () => {
    expect(lineHeight(p)).toBe(14);
    expect(linePitch(p)).toBe(16);
    const { lines, pitch } = rulingLines(p, { w: 150, h: 100 });
    expect(pitch).toBe(16);
    expect(lines).toHaveLength(6); // desc of line 6 = 80 + 14 = 94 ≤ 100; line 7 would end at 110
    expect(lines[0]).toEqual({ asc: 0, waist: 3, base: 11, desc: 14 });
    expect(lines[5]).toEqual({ asc: 80, waist: 83, base: 91, desc: 94 });
  });

  it('interline is baseline to the next waistline', () => {
    const { lines } = rulingLines(p, { w: 150, h: 100 });
    for (let i = 1; i < lines.length; i++) expect(lines[i]!.waist - lines[i - 1]!.base).toBe(p.nib * p.interlineNibs);
  });

  it('default interline (one x-height) puts baselines two x-heights apart', () => {
    const { pitch } = rulingLines(D, { w: 100, h: 100 });
    expect(pitch).toBe(2 * D.nib * D.xNibs);
  });

  it('a line that exactly fits is ruled; one that does not is left off', () => {
    expect(rulingLines(p, { w: 10, h: 94 }).lines).toHaveLength(6);
    expect(rulingLines(p, { w: 10, h: 93.999 }).lines).toHaveLength(5);
    expect(rulingLines(p, { w: 10, h: 14 }).lines).toHaveLength(1);
    expect(rulingLines(p, { w: 10, h: 13.9 }).lines).toHaveLength(0);
  });

  it('never loops: an infinitely tall box gives at most MAX_LINES lines', () => {
    const { lines } = rulingLines(p, { w: 10, h: Infinity });
    expect(lines).toHaveLength(MAX_LINES);
    expect(lines.every((l) => Object.values(l).every(Number.isFinite))).toBe(true);
  });

  it('no lines for a non-finite or non-positive pitch, or a NaN box', () => {
    for (const q of [{ ...p, nib: 0 }, { ...p, nib: -1 }, { ...p, nib: NaN }, { ...p, interlineNibs: Infinity }, { ...p, xNibs: 0, interlineNibs: 0 }])
      expect(rulingLines(q, { w: 10, h: 100 }).lines).toEqual([]);
    expect(rulingLines(p, { w: 10, h: NaN }).lines).toEqual([]);
    expect(rulingShapes({ ...D, bounds: true }, { w: 100, h: Infinity })).toEqual([]);
    expect(rulingShapes(D, { w: 0, h: 100 })).toEqual([]);
  });

  it('interline 0: zones touch, pitch is one x-height', () => {
    const q = { ...p, interlineNibs: 0 };
    const { lines, pitch } = rulingLines(q, { w: 10, h: 100 });
    expect(pitch).toBe(8);
    expect(lines[1]!.waist).toBe(lines[0]!.base);
    expect(lines).toHaveLength(Math.floor((100 - 14) / 8) + 1);
  });

  it('property: count is the floor fit, every line inside the box, the next one would not fit', () => {
    const rand = rng(20261206);
    for (let run = 0; run < 400; run++) {
      const q = {
        nib: 0.3 + rand() * 10,
        xNibs: 0.5 + rand() * 8,
        ascNibs: 0.1 + rand() * 4,
        descNibs: 0.1 + rand() * 4,
        interlineNibs: rand() * 10,
      };
      const box = { w: 50 + rand() * 300, h: rand() * 400 };
      const { lines, pitch } = rulingLines(q, box);
      const h = lineHeight(q);
      const expected = h > box.h ? 0 : Math.floor((box.h - h) / pitch + 1e-9) + 1;
      expect(lines.length).toBe(expected);
      for (const [i, l] of lines.entries()) {
        expect(l.asc).toBeCloseTo(i * pitch, 9);
        expect(l.asc).toBeGreaterThanOrEqual(0);
        expect(l.desc).toBeLessThanOrEqual(box.h + EPS);
        expect(l.waist - l.asc).toBeCloseTo(q.nib * q.ascNibs, 9);
        expect(l.base - l.waist).toBeCloseTo(q.nib * q.xNibs, 9);
        expect(l.desc - l.base).toBeCloseTo(q.nib * q.descNibs, 9);
      }
      expect(lines.length * pitch + h).toBeGreaterThan(box.h - 1e-6); // the next does not
    }
  });
});

describe('rulingShapes', () => {
  const box: Box = { w: 195.9, h: 245.4 };
  const all: RulingParams = { ...D, showAsc: true, showDesc: true, bounds: true, slant: true, slantAngle: 20, slantSpacing: 7 };

  it('defaults: one solid path of waist and base lines, plus the ladder box', () => {
    const shapes = rulingShapes(D, box) as PathShape[];
    expect(shapes).toHaveLength(2);
    const { lines } = rulingLines(D, box);
    expect(horizontalYs(shapes[1]!)).toEqual(lines.flatMap((l) => [l.waist, l.base]));
    expect(shapes[1]!.style).toEqual(LINE_STYLE.thin);
    expect(shapes[1]!.style.dash).toBeUndefined();
  });

  it('turning the ascender and descender lines on draws them, and moves no baseline or waistline', () => {
    const off = rulingShapes(D, box) as PathShape[];
    const on = rulingShapes({ ...D, showAsc: true, showDesc: true }, box) as PathShape[];
    const { lines } = rulingLines(D, box);
    expect(on.at(-1)).toEqual(off.at(-1));
    const dashed = on.filter((s) => s.style.dash);
    expect(dashed.map(horizontalYs)).toEqual([lines.map((l) => l.asc), lines.map((l) => l.desc)]);
  });

  it('every point of every shape lies inside the box', () => {
    const rand = rng(7);
    const bad: string[] = [];
    for (let run = 0; run < 200; run++) {
      const p: RulingParams = {
        ...all,
        nib: 0.5 + rand() * 8,
        xNibs: 1 + rand() * 6,
        interlineNibs: rand() * 6,
        slantAngle: rand() * 60,
        slantSpacing: 1 + rand() * 30,
        ladder: rand() < 0.5,
        lineStyle: rand() < 0.5 ? 'thin' : 'bold',
      };
      const b = { w: 100 + rand() * 300, h: rand() * 400 };
      // Every point checked; violations collected and asserted once (one expect per
      // coordinate made this time out under full parallel runs).
      for (const s of rulingShapes(p, b))
        for (const [x, y] of points(s)) if (!(x >= -EPS && y >= -EPS && x <= b.w + EPS && y <= b.h + EPS)) bad.push(`run ${run} (${x}, ${y}) in ${b.w}×${b.h}`);
    }
    expect(bad).toEqual([]);
  });

  it('ladder box: blank, 3 nib widths wide, ascender to descender of the first line; lines start one nib after it', () => {
    const { lines } = rulingLines(D, box);
    const lb = ladderBox(D, lines[0]);
    expect(lb).toEqual({ x: 0, y: 0, w: 3 * D.nib, h: lineHeight(D) });
    expect(ruledSpan(D, box)).toEqual({ x0: 4 * D.nib, x1: box.w });
    expect(ruledSpan({ ...D, ladder: false }, box)).toEqual({ x0: 0, x1: box.w });
    expect(ladderBox({ ...D, ladder: false }, lines[0])).toBeNull();
    expect(rulingShapes({ ...D, ladder: false }, box)).toHaveLength(1);
  });

  it('ladder box off: no box, and the lines start at the left edge of the box', () => {
    const shapes = rulingShapes({ ...D, ladder: false }, box) as PathShape[];
    expect(shapes).toHaveLength(1);
    const xs = shapes[0]!.segs.flatMap((g) => (g.op === 'M' ? [g.x] : []));
    expect(new Set(xs)).toEqual(new Set([0]));
  });

  it('ascender and descender dashes are at least 1 mm (visible in thin grey on a laser print)', () => {
    const dashed = (rulingShapes({ ...D, showAsc: true, showDesc: true }, box) as PathShape[]).filter((s) => s.style.dash);
    expect(dashed).toHaveLength(2);
    for (const s of dashed) expect(s.style.dash![0]).toBeGreaterThanOrEqual(1);
  });

  it('no line fits: nothing is drawn', () => {
    expect(rulingShapes(all, { w: 100, h: lineHeight(all) - 0.1 })).toEqual([]);
  });

  it('vertical bounding lines run from the top to the last descender at both ends of the ruled span', () => {
    const p = { ...D, bounds: true };
    const { lines } = rulingLines(p, box);
    const { x0, x1 } = ruledSpan(p, box);
    const bounds = rulingShapes(p, box)[0] as PathShape;
    expect(points(bounds)).toEqual([
      [x0, 0],
      [x0, lines.at(-1)!.desc],
      [x1, 0],
      [x1, lines.at(-1)!.desc],
    ]);
  });

  it('bold style: 0.35 mm black', () => {
    expect((rulingShapes({ ...D, lineStyle: 'bold' }, box)[0] as PathShape).style).toEqual({ fill: null, stroke: [0, 0, 0], width: 0.35 });
    expect(LINE_STYLE.thin).toEqual({ fill: null, stroke: [150, 150, 150], width: 0.12 });
  });
});

describe('slant lines', () => {
  it('angle 0: vertical lines every `spacing` from x0', () => {
    const segs = slantLines(10, 100, 50, 0, 15);
    expect(segs.map((s) => s[0])).toEqual([10, 25, 40, 55, 70, 85, 100]);
    for (const s of segs) expect(s).toEqual([s[0], 50, s[0], 0]);
  });

  it('clipped to the ruled area, each at the given angle from vertical, leaning right', () => {
    const rand = rng(99);
    for (let run = 0; run < 200; run++) {
      const x0 = rand() * 40;
      const x1 = x0 + 20 + rand() * 200;
      const bottom = 5 + rand() * 250;
      const angle = rand() * 60;
      const spacing = 1 + rand() * 40;
      const segs = slantLines(x0, x1, bottom, angle, spacing);
      expect(segs.length).toBeGreaterThan(0);
      const tan = Math.tan((angle * Math.PI) / 180);
      for (const [ax, ay, bx, by] of segs) {
        for (const [x, y] of [
          [ax, ay],
          [bx, by],
        ] as const) {
          expect(x).toBeGreaterThanOrEqual(x0 - EPS);
          expect(x).toBeLessThanOrEqual(x1 + EPS);
          expect(y).toBeGreaterThanOrEqual(-EPS);
          expect(y).toBeLessThanOrEqual(bottom + EPS);
        }
        expect(ay).toBeGreaterThan(by); // drawn bottom → top
        expect(bx - ax).toBeCloseTo((ay - by) * tan, 6);
      }
    }
  });

  it('none without a ruled area', () => {
    expect(slantLines(0, 100, 0, 10, 5)).toEqual([]);
    expect(slantLines(50, 50, 100, 10, 5)).toEqual([]);
  });

  it('clipSegment: inside, crossing and outside', () => {
    const r = { x0: 0, y0: 0, x1: 10, y1: 10 };
    expect(clipSegment([1, 1], [2, 2], r)).toEqual([1, 1, 2, 2]);
    expect(clipSegment([-5, 5], [15, 5], r)).toEqual([0, 5, 10, 5]);
    expect(clipSegment([11, 0], [20, 10], r)).toBeNull();
  });
});

describe('ruling params', () => {
  it('presets (owner decision): Uncial 4 / 1.5 / 1.5, Insular majuscule 3.5 / 1 / 1', () => {
    expect(PRESETS.uncial).toEqual({ xNibs: 4, ascNibs: 1.5, descNibs: 1.5 });
    expect(PRESETS.insular).toEqual({ xNibs: 3.5, ascNibs: 1, descNibs: 1 });
  });

  it('picking a preset sets its proportions, interline one x-height, upright; and stays editable', () => {
    const p = applyPreset({ ...D, nib: 5, slant: true, interlineNibs: 9, showAsc: true }, 'insular');
    expect(p).toEqual({ ...D, nib: 5, xNibs: 3.5, ascNibs: 1, descNibs: 1, interlineNibs: 3.5, slant: false, showAsc: true });
    expect(presetOf(p)).toBe('insular');
    expect(presetOf({ ...p, xNibs: 3.6 })).toBe('custom');
    expect(presetOf(D)).toBe('uncial');
  });

  it('defaults (owner decisions): baseline + waistline only, thin grey, no slant, ladder box', () => {
    expect(D).toMatchObject({ showAsc: false, showDesc: false, slant: false, lineStyle: 'thin', ladder: true, interlineNibs: D.xNibs });
    expect(validateRuling(D, 'in')).toEqual([]);
  });

  it.each([
    ['nib', 0],
    ['nib', 0.09],
    ['nib', 1e-9],
    ['nib', 26],
    ['xNibs', 0],
    ['ascNibs', 0],
    ['descNibs', -1],
    ['interlineNibs', -0.5],
    ['interlineNibs', 41],
    ['nib', NaN],
  ] as const)('%s = %s is an error', (k, v) => {
    expect(validateRuling({ ...D, [k]: v }, 'mm')).toHaveLength(1);
  });

  it('slant spacing is stored in mm, like every other length', () => {
    expect(RULING_DEFAULTS.slantSpacing).toBe(10);
    expect(parseRulingParams({ slantSpacing: 12.7 }).slantSpacing).toBe(12.7);
  });

  it('slant angle and spacing are checked whether or not slant lines are on', () => {
    const bad = { ...D, slantAngle: 80, slantSpacing: 0.5 };
    expect(validateRuling(bad, 'mm')).toHaveLength(2);
    expect(validateRuling({ ...bad, slant: true }, 'mm')).toHaveLength(2);
    expect(validateRuling({ ...D, slantAngle: NaN }, 'mm')).toHaveLength(1);
    expect(validateRuling({ ...bad, slant: true }, 'in').join(' ')).toMatch(/0\.039 in/);
  });

  it('parse: field by field, anything invalid takes its default', () => {
    expect(parseRulingParams({ nib: 4, xNibs: 'x', ascNibs: 0, lineStyle: 'bold', ladder: 1, slantSpacing: 1e9 })).toEqual({
      ...D,
      nib: 4,
      lineStyle: 'bold',
    });
    for (const [k, r] of Object.entries(RANGES)) {
      expect(parseRulingParams({ [k]: r.max })[k as keyof RulingParams]).toBe(r.max);
      expect(parseRulingParams({ [k]: r.max + 1 })[k as keyof RulingParams]).toBe(D[k as keyof RulingParams]);
    }
  });
});

describe('a ruling save never contains null', () => {
  it('fuzz: whatever the fields hold, params that validate serialize without null or NaN', () => {
    const rand = rng(424242);
    const odd = [NaN, Infinity, -Infinity, -1, 0, 0.5, 1, 4, 61, 1e9];
    const keys = Object.keys(RANGES) as (keyof typeof RANGES)[];
    let saved = 0;
    for (let run = 0; run < 2000; run++) {
      const p: RulingParams = { ...D, slant: rand() < 0.5 };
      for (const k of keys) if (rand() < 0.3) p[k] = odd[Math.floor(rand() * odd.length)]!;
      if (validateRuling(p, 'mm').length) continue; // the page saves only valid params
      saved++;
      const blob = serializeRecord(ruling, { page: PAGE_DEFAULTS, params: p });
      expect(blob, blob).not.toMatch(/null|NaN/);
    }
    expect(saved).toBeGreaterThan(100);
  });

  it('slant off with a cleared angle is invalid, so it is not saved', () => {
    expect(validateRuling({ ...D, slant: false, slantAngle: NaN }, 'mm')).not.toEqual([]);
  });
});

describe('ruling block contract', () => {
  const p = ruling.resolve(ruling.defaults());
  const box = fillBox(PAGE_DEFAULTS);

  it('is a fill block with its own tab, heading, blurb and hint', () => {
    expect(ruling.sizing).toBe('fill');
    for (const t of [ruling.tab, ruling.title, ruling.blurb, ruling.hint]) expect(t.length).toBeGreaterThan(0);
  });

  it('defaults validate clean, and resolving them changes nothing', () => {
    expect(ruling.validate(p, 'in')).toEqual([]);
    expect(p).toEqual(ruling.defaults());
  });

  it.each([null, undefined, 42, 'str', [], {}])('parse(%j) gives the defaults', (raw) => {
    expect(ruling.resolve(ruling.parse(raw))).toEqual(ruling.defaults());
  });

  it('parse round-trips its own params', () => {
    const q: RulingParams = { ...p, nib: 2.5, xNibs: 3.5, showDesc: true, slant: true, slantAngle: 7, slantSpacing: 12.7, lineStyle: 'bold', bounds: true };
    expect(ruling.resolve(ruling.parse(JSON.parse(JSON.stringify(q))))).toEqual(q);
  });

  it('storage: its own key, default record order (page keys, then params), no record order of its own', () => {
    expect(storageKey(ruling)).toBe('scribe-monk:ruling:v1');
    expect(ruling.recordOrder).toBeUndefined();
    const blob = serializeRecord(ruling, { page: PAGE_DEFAULTS, params: p });
    expect(Object.keys(JSON.parse(blob) as object)).toEqual(['v', ...PAGE_KEYS, ...Object.keys(RULING_DEFAULTS)]);
    expect(parseRecord(ruling, blob)).toEqual({ page: PAGE_DEFAULTS, params: p });
  });

  it('caption and filename', () => {
    const n = rulingLines(p, box).lines.length;
    expect(ruling.caption(p, 'in', box)).toBe(`Ruling  ·  nib 3 mm  ·  x 4 nw (12 mm)  ·  asc 1.5 / desc 1.5  ·  gap 4 nw  ·  ${n} lines`);
    expect(ruling.filename(p, 'in', 'pdf')).toBe('ruling-nib3mm-x4-asc1.5-desc1.5-gap4.pdf');
  });

  it('stats: trusted HTML from numbers only, heights in the page unit with mm in brackets', () => {
    const L = layoutBox(blockLayout(ruling, p, PAGE_DEFAULTS));
    const n = rulingLines(p, box).lines.length;
    expect(ruling.statsLines(p, L, 'in')).toEqual([`<b>${n} lines</b>`, 'x-height <b>0.472 in (12 mm)</b>', 'baseline to baseline 0.945 in (24 mm)']);
    expect(ruling.statsLines(p, L, 'mm')[1]).toBe('x-height <b>12 mm</b>');
    const none = ruling.statsLines({ ...p, nib: 25, xNibs: 20 }, L, 'mm');
    expect(none[0]).toMatch(/^<b>No line fits<\/b>/);
    for (const s of none) expect(s.replace(/<\/?b>/g, '')).not.toMatch(/[<>]/);
  });

  it('SVG: view box is the given box plus the stroke allowance', () => {
    const svg = blockSvg(ruling, p, box, 'file');
    expect(svg).toContain(`viewBox="-0.25 -0.25 ${+(box.w + 0.5).toFixed(3)} ${+(box.h + 0.5).toFixed(3)}"`);
  });
});

describe('fill layout (the page resolves orientation; never scaled to fit)', () => {
  const p = ruling.defaults();
  const page = (o: Partial<PageOptions>): PageOptions => ({ paper: 'letter', orient: 'auto', fit: false, ...o });

  it('auto orientation is portrait, on every paper', () => {
    for (const paper of ['letter', 'a4', 'legal', 'a3', 'tabloid'] as const) {
      const L = blockLayout(ruling, p, page({ paper }));
      expect(L.orient).toBe('portrait');
      const a = printableArea(paper, 'portrait');
      expect([L.gw, L.gh]).toEqual([a.availW, a.availH]);
    }
  });

  it('explicit landscape gives the landscape printable area', () => {
    const L = blockLayout(ruling, p, page({ orient: 'landscape' }));
    expect(L.orient).toBe('landscape');
    expect(layoutBox(L)).toEqual(fillBox(page({ orient: 'landscape' })));
    expect(L.gw).toBeGreaterThan(L.gh);
  });

  it('scale to fit is ignored: scale 1, never too big, true size', () => {
    for (const fit of [false, true]) {
      const L = blockLayout(ruling, { ...p, nib: 25, xNibs: 20 }, page({ fit }));
      expect(L.scale).toBe(1);
      expect(L.tooBig).toBe(false);
    }
  });

  it('top-aligned in the printable area, at the margins', () => {
    const L = blockLayout(ruling, p, page({}));
    expect([L.ox, L.oy]).toEqual([MARGIN, MARGIN]);
  });

  it('PDF: lines at their exact page positions, caption from the box, no scale note', () => {
    const rec = recorder();
    blockPdf(ruling, p, { ...PAGE_DEFAULTS, fit: true }, (opts) => {
      rec.calls.push(['new', opts]);
      return rec as never;
    });
    const { drawn } = normPdf(rec.calls as never);
    const texts = drawn.filter((d) => 'text' in d).map((d) => (d as { text: string }).text);
    expect(texts[0]).toBe(ruling.caption(p, 'in', fillBox(PAGE_DEFAULTS)));
    expect(texts[0]).not.toMatch(/SCALED/);
  });
});
