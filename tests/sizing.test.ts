import { readFileSync } from 'node:fs';
import { plaitCaption } from '../src/core/decorations.ts';
import { printableArea } from '../src/core/page.ts';
import { maxCord, plaitShapes } from '../src/core/plait.ts';
import { DEFAULTS, parseSettings, plaitParams, plaitStyle, serializeSettings, validateSettings, type Settings } from '../src/core/settings.ts';
import { COPY } from '../src/core/copy.ts';
import { COUNT_FIELDS, editField, fieldText, fillPrintable, LENGTH_FIELDS, lockedRows, resolveSettings, setCordMode, setSizeBy } from '../src/core/sizing.ts';
import { downloadName, plaitLayout, plaitSvg } from '../src/render/plait-output.ts';

/** Small seeded PRNG (mulberry32), as in properties.test.ts. */
const rng = (seed: number) => () => {
  seed |= 0;
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

const mm = (over: Partial<Settings>): Settings => resolveSettings({ ...DEFAULTS, unit: 'mm', ...over });
const PARAMS = ['tw', 'th', 'cols', 'rows', 'cord'] as const;
const params = (s: Settings) => Object.fromEntries(PARAMS.map((k) => [k, s[k]]));

describe('resolveSettings', () => {
  it('tile mode: area follows tile size × count', () => {
    const s = mm({ tw: 12, th: 25, cols: 9, rows: 7 });
    expect([s.areaW, s.areaH]).toEqual([108, 175]);
  });

  it('area mode, square lock: tile = width ÷ across, tiles down fit inside the height', () => {
    const s = mm({ sizeBy: 'area', areaW: 200, areaH: 150, cols: 7, squareLock: true });
    expect(s.tw).toBe(200 / 7);
    expect(s.th).toBe(s.tw);
    expect(s.rows).toBe(5); // 5 × 28.57 = 142.9 ≤ 150 < 6 × 28.57
    expect(plaitLayout(s).gw).toBeCloseTo(200, 12);
    expect(plaitLayout(s).gh).toBeLessThanOrEqual(150);
  });

  it('square lock: exact multiples are not lost to float noise; at least 1, at most 200 rows', () => {
    expect(lockedRows(150, 30)).toBe(5);
    expect(lockedRows(0.3 * 10, 0.3)).toBe(10);
    expect(lockedRows(5, 30)).toBe(1);
    expect(lockedRows(1000, 1)).toBe(200);
  });

  it('square lock: the +1e-9 keeps n rows when area height ÷ tile lands just under n', () => {
    // real float cases: 0.0127 × 3 / 0.0127 = 2.9999999999999996, (1121 × 0.0127) × 9 / same = 8.999999999999998
    for (const [tile, n] of [[0.0127, 3], [0.0127, 6], [1121 * 0.0127, 9]] as const) {
      expect(Math.floor((tile * n) / tile)).toBe(n - 1); // the trap
      expect(lockedRows(tile * n, tile)).toBe(n);
    }
    // and through the resolver: area width / across gives the tile
    const s = mm({ sizeBy: 'area', squareLock: true, areaW: 0.0127 * 4, areaH: 0.0127 * 3, cols: 4 });
    expect(s.rows).toBe(3);
  });

  it('a small real change to an input moves the derived values (drift tolerance is only float noise)', () => {
    const a = mm({ sizeBy: 'area', squareLock: false, areaW: 200, areaH: 150, cols: 200, rows: 150, cordRatio: 0.5 });
    const b = resolveSettings({ ...a, areaW: a.areaW + 0.01, areaH: a.areaH + 0.01 });
    expect(b.tw).toBe((200 + 0.01) / 200);
    expect(b.th).toBe((150 + 0.01) / 150);
    expect(b.cord).not.toBe(a.cord);
    const t = mm({ tw: 20, th: 20, cols: 8, rows: 5 });
    expect(resolveSettings({ ...t, tw: 20.0001 }).areaW).toBe(20.0001 * 8);
    const r = mm({ tw: 20, th: 20, cordRatio: 0.5 });
    expect(resolveSettings({ ...r, cordRatio: 0.50001 }).cord).toBe(0.50001 * maxCord(20, 20));
  });

  it('area mode, no lock: tiles divide the area exactly, any aspect', () => {
    const s = mm({ sizeBy: 'area', areaW: 200, areaH: 150, cols: 7, rows: 4, squareLock: false });
    expect([s.tw, s.th, s.rows]).toEqual([200 / 7, 150 / 4, 4]);
  });

  it('never writes NaN: invalid inputs leave the derived values alone', () => {
    const base = mm({ sizeBy: 'area', areaW: 200, areaH: 150, cols: 8 });
    for (const bad of [{ areaW: NaN }, { areaH: NaN }, { cols: NaN }, { cols: 0 }, { cordRatio: NaN }]) {
      const s = resolveSettings({ ...base, ...bad });
      for (const k of PARAMS) if (!(k in bad)) expect(Number.isFinite(s[k])).toBe(true);
      expect(s.tw).toBeGreaterThan(0);
      expect(validateSettings(s).length).toBeGreaterThan(0);
    }
    const t = resolveSettings({ ...mm({}), tw: NaN });
    expect(Number.isFinite(t.areaW) && Number.isFinite(t.cord)).toBe(true);
  });

  it('is idempotent and does not mutate its input', () => {
    const input = { ...DEFAULTS, sizeBy: 'area' as const, areaW: 123.4, areaH: 99, cols: 7 };
    const copy = { ...input };
    const once = resolveSettings(input);
    expect(input).toEqual(copy);
    expect(resolveSettings(once)).toEqual(once);
  });

  it('active mode inputs win when stored values disagree', () => {
    const s = resolveSettings({ ...DEFAULTS, sizeBy: 'tile', tw: 10, cols: 4, areaW: 999 });
    expect(s.areaW).toBe(40);
    const a = resolveSettings({ ...DEFAULTS, sizeBy: 'area', squareLock: false, tw: 1, areaW: 100, cols: 4 });
    expect(a.tw).toBe(25);
  });
});

describe('proportional cord', () => {
  it('cord = ratio × maxCord, so 50% means cord and gap are equal', () => {
    const s = mm({ tw: 30, th: 15, cordMode: 'ratio', cordRatio: 0.5 });
    expect(s.cord).toBeCloseTo(0.5 * maxCord(30, 15), 12);
  });

  it('scaling the tile by k scales the cord by k (tile and area mode)', () => {
    const r = rng(7);
    for (let i = 0; i < 200; i++) {
      const k = 0.2 + 5 * r();
      const ratio = 0.98 * r();
      const tw = 2 + 40 * r();
      const th = 2 + 40 * r();
      const a = mm({ tw, th, cordRatio: ratio });
      const b = resolveSettings({ ...a, tw: k * tw, th: k * th });
      expect(b.cord).toBeCloseTo(k * a.cord, 9);
      const A = mm({ sizeBy: 'area', squareLock: false, areaW: tw * 5, areaH: th * 3, cols: 5, rows: 3, cordRatio: ratio });
      const B = resolveSettings({ ...A, areaW: k * A.areaW, areaH: k * A.areaH });
      expect(B.cord).toBeCloseTo(k * A.cord, 9);
    }
  });

  it('fixed mode keeps the thickness when the tile changes', () => {
    const a = mm({ tw: 20, th: 20, cord: 5, cordMode: 'fixed' });
    expect(resolveSettings({ ...a, tw: 40, th: 40 }).cord).toBe(5);
  });

  it('switching cord mode keeps the thickness', () => {
    const f = mm({ tw: 20, th: 20, cord: 5, cordMode: 'fixed' });
    const r = setCordMode(f, 'ratio');
    expect(r.cord).toBe(5);
    expect(r.cordRatio).toBeCloseTo(5 / maxCord(20, 20), 12);
    expect(setCordMode(r, 'fixed').cord).toBe(5);
  });

  it('switching to proportional clamps a cord above 98% to 98%', () => {
    const f = mm({ tw: 20, th: 20, cord: 0.995 * maxCord(20, 20), cordMode: 'fixed' });
    const r = setCordMode(f, 'ratio');
    expect(r.cordRatio).toBe(0.98);
    expect(validateSettings(r)).toEqual([]);
  });
});

describe('mode switches never change the drawing', () => {
  const r = rng(42);
  const cases: Settings[] = [];
  for (let i = 0; i < 200; i++) {
    const square = r() < 0.5;
    const tw = 1 + 40 * r();
    cases.push(
      mm({
        tw,
        th: square ? tw : 1 + 40 * r(),
        cols: 1 + Math.floor(30 * r()),
        rows: 1 + Math.floor(30 * r()),
        cordMode: r() < 0.5 ? 'ratio' : 'fixed',
        cordRatio: 0.98 * r(),
        cord: 0.5 * r() * tw,
      }),
    );
  }

  it.each([0, 1, 2, 3])('tile → area → tile keeps tile size, counts and cord (batch %i)', (batch) => {
    for (const s of cases.slice(batch * 50, batch * 50 + 50)) {
      const area = setSizeBy(s, 'area');
      expect(params(area)).toEqual(params(s));
      expect(params(setSizeBy(area, 'tile'))).toEqual(params(s));
    }
  });

  it('non-square tiles turn the square lock off on entering area mode; square ones keep it', () => {
    expect(setSizeBy(mm({ tw: 30, th: 15 }), 'area').squareLock).toBe(false);
    expect(setSizeBy(mm({ tw: 20, th: 20 }), 'area').squareLock).toBe(true);
  });

  it('switching units never rewrites stored mm values', () => {
    for (const s of cases.slice(0, 50)) {
      for (const sizeBy of ['tile', 'area'] as const) {
        const a = setSizeBy(s, sizeBy);
        const inch = resolveSettings({ ...a, unit: 'in' });
        expect({ ...inch, unit: a.unit }).toEqual(a);
        expect(resolveSettings({ ...inch, unit: 'mm' })).toEqual(a);
      }
    }
  });
});

describe('old v1 saves (before the sizing fields)', () => {
  const golden = JSON.parse(readFileSync(new URL('./fixtures/prototype-golden.json', import.meta.url), 'utf8')) as {
    cases: Record<string, { settings: Settings }>;
  };

  it.each(Object.entries(golden.cases))('%s draws exactly as before', (_n, c) => {
    const old = c.settings; // a v1 blob with only the original fields
    const s = parseSettings(serializeSettings(old));
    expect(params(s)).toEqual(params(old));
    expect(plaitShapes(plaitParams(s), plaitStyle(s))).toEqual(plaitShapes(plaitParams(old), plaitStyle(old)));
    expect([s.areaW, s.areaH]).toEqual([old.tw * old.cols, old.th * old.rows]);
    expect(s.cordRatio).toBeCloseTo(Math.min(0.98, old.cord / maxCord(old.tw, old.th)), 12);
    // proportional unless the saved cord is beyond the ratio control's 98%
    expect(s.cordMode).toBe(old.cord / maxCord(old.tw, old.th) <= 0.98 ? 'ratio' : 'fixed');
    expect(downloadName(s, 'svg')).not.toMatch(/area/);
  });

  it('a too-thick old save loads in fixed mode and still shows the prototype error, unclamped', () => {
    const old = golden.cases['cord-over-max']!.settings;
    const s = parseSettings(serializeSettings(old));
    expect(s.cordMode).toBe('fixed');
    expect(s.cord).toBe(old.cord);
    expect(validateSettings(s)).toEqual([COPY.cordTooThick(maxCord(old.tw, old.th), old.unit)]);
    // near the max but still drawable: fixed, no error, same cord
    const near = parseSettings(serializeSettings(golden.cases['cord-near-max']!.settings));
    expect([near.cordMode, validateSettings(near)]).toEqual(['fixed', []]);
  });

  it('a save with sizeBy area but no areaW/areaH takes the area from tile size × count', () => {
    const s = parseSettings(JSON.stringify({ v: 1, unit: 'mm', tw: 15, th: 15, cols: 6, rows: 4, cord: 3, sizeBy: 'area' }));
    expect([s.sizeBy, s.areaW, s.areaH, s.tw, s.th, s.rows]).toEqual(['area', 90, 60, 15, 15, 4]);
  });

  it('the old default (no sizing fields) migrates to proportional and draws the same', () => {
    const { sizeBy: _a, areaW: _b, areaH: _c, squareLock: _d, cordMode: _e, cordRatio: _f, ...oldShape } = DEFAULTS;
    const s = parseSettings(JSON.stringify({ v: 1, ...oldShape }));
    expect(s).toEqual(DEFAULTS);
    expect(plaitSvg(s, 'file')).toBe(plaitSvg({ ...DEFAULTS, cordMode: 'fixed' }, 'file'));
  });
});

describe('fill printable area', () => {
  it('auto orientation follows the area shape; then the lock and limits apply', () => {
    const wide = fillPrintable(mm({ sizeBy: 'area', areaW: 300, areaH: 100, cols: 10, paper: 'letter', orient: 'auto' }));
    const land = printableArea('letter', 'landscape');
    expect([wide.areaW, wide.areaH]).toEqual([land.availW, land.availH]);
    expect(wide.tw).toBe(land.availW / 10);
    expect(wide.rows).toBe(lockedRows(land.availH, wide.tw));
    const L = plaitLayout(wide);
    expect(L.orient).toBe('landscape');
    expect(L.tooBig).toBe(false);

    const tall = fillPrintable(mm({ sizeBy: 'area', areaW: 100, areaH: 300, cols: 10, paper: 'a4', orient: 'auto' }));
    expect(plaitLayout(tall).orient).toBe('portrait');
    expect(plaitLayout(tall).tooBig).toBe(false);
  });

  it('a fixed orientation is respected', () => {
    const s = fillPrintable(mm({ sizeBy: 'area', areaW: 300, areaH: 100, cols: 3, paper: 'a4', orient: 'portrait' }));
    expect(s.areaW).toBe(printableArea('a4', 'portrait').availW);
    expect(plaitLayout(s).tooBig).toBe(false);
  });

  it('fits for every paper, orientation and across count', () => {
    for (const paper of ['letter', 'a4', 'legal', 'a3', 'tabloid'] as const)
      for (const orient of ['auto', 'portrait', 'landscape'] as const)
        for (const cols of [1, 2, 3, 4, 7, 50, 200])
          for (const squareLock of [true, false]) {
            const s = fillPrintable(mm({ sizeBy: 'area', areaW: 150, areaH: 100, cols, rows: 5, squareLock, paper, orient }));
            expect(validateSettings(s)).toEqual([]);
            // A square tile wider than the area is tall can't fit (tiles down is at least 1).
            if (!(squareLock && s.tw > s.areaH)) expect(plaitLayout(s).tooBig, `${paper} ${orient} ${cols}`).toBe(false);
            else expect(s.rows).toBe(1);
          }
  });
});

describe('square lock: grid taller than the area', () => {
  it('is drawable (downloads stay enabled); only the usual too-big-for-page warning applies', () => {
    const s = mm({ sizeBy: 'area', areaW: 100, areaH: 30, cols: 2, squareLock: true });
    expect([s.tw, s.rows]).toEqual([50, 1]);
    expect(validateSettings(s)).toEqual([]);
    expect(plaitLayout(s).tooBig).toBe(false);
    const big = mm({ sizeBy: 'area', areaW: 300, areaH: 30, cols: 1, squareLock: true, paper: 'letter', orient: 'auto' });
    expect(validateSettings(big)).toEqual([]);
    expect(plaitLayout(big).tooBig).toBe(true);
  });
});

describe('no-op edits', () => {
  const r = rng(99);
  const states: Settings[] = [];
  for (let i = 0; i < 60; i++) {
    const base = mm({
      tw: 1 + 40 * r(),
      th: 1 + 40 * r(),
      cols: 1 + Math.floor(30 * r()),
      rows: 1 + Math.floor(30 * r()),
      cordMode: r() < 0.5 ? 'ratio' : 'fixed',
      cordRatio: 0.98 * r(),
    });
    states.push({ ...setSizeBy(base, r() < 0.5 ? 'area' : 'tile'), unit: r() < 0.5 ? 'mm' : 'in' });
    states.push(fillPrintable({ ...base, unit: 'in', squareLock: r() < 0.5 }));
  }
  const fields = [...LENGTH_FIELDS, ...COUNT_FIELDS, 'cordPct'] as const;

  it('re-entering the value the form shows leaves stored settings byte-identical', () => {
    for (const s0 of states) {
      const s = resolveSettings(s0);
      const before = serializeSettings(s);
      for (const f of fields) expect(serializeSettings(editField(s, f, fieldText(s, f))), f).toBe(before);
    }
  });

  it('a real edit still applies', () => {
    const s = mm({ tw: 20 });
    expect(editField(s, 'tw', '25').tw).toBe(25);
    expect(editField({ ...s, unit: 'in' }, 'tw', '1').tw).toBe(25.4);
  });
});

describe('area-mode caption and filename', () => {
  it('name the exact area, not the unround tile size', () => {
    const s = mm({ sizeBy: 'area', areaW: 200, areaH: 150, cols: 7, cordMode: 'fixed', cord: 3 });
    expect(downloadName(s, 'pdf')).toBe('plait-grid-7x5-area200x150mm-cord3.pdf');
    expect(plaitCaption(s, 'mm', 1, { w: s.areaW, h: s.areaH })).toBe(
      'Plait grid  ·  area 200 mm × 150 mm  ·  7 × 5 tiles of 28.57 mm × 28.57 mm  ·  cord 3 mm',
    );
  });

  it('tile mode keeps the prototype caption and filename', () => {
    const s = mm({ tw: 20, th: 20, cols: 8, rows: 5, cordMode: 'fixed', cord: 6 });
    expect(downloadName(s, 'svg')).toBe('plait-grid-8x5-20x20mm-cord6.svg');
    expect(plaitCaption(s, 'mm', 1)).toBe('Plait grid  ·  tiles 20 mm × 20 mm  ·  8 × 5 tiles  ·  cord 6 mm');
  });
});
