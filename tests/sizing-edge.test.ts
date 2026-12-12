/**
 * Edge-case and seeded property tests for the sizing resolver and the
 * settings migration. They complement tests/sizing.test.ts (which covers the
 * main behaviours) by hammering bounds, extreme/invalid inputs, long random
 * sequences of mode and unit switches, and old/malformed saves.
 *
 * Fuzzing uses the repo's seeded mulberry32 PRNG (as in properties.test.ts)
 * rather than a new dependency, so failures are reproducible from the seed.
 */
import { readFileSync } from 'node:fs';
import { PLAIT_COPY as COPY } from '../src/core/plait-copy.ts';
import { maxCord } from '../src/core/plait.ts';
import { isRatio, isSquare, lockedRows, MAX_COUNT, MAX_RATIO } from '../src/core/sizing.ts';
import { fromUnit, toUnit } from '../src/core/units.ts';
import {
  DEFAULTS,
  fillPrintable,
  parseSettings,
  plaitLayout,
  resolveSettings,
  serializeSettings,
  setCordMode,
  setSizeBy,
  validateSettings,
  type Settings,
} from './plait-settings.ts';

const rng = (seed: number) => () => {
  seed |= 0;
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
type Rand = () => number;
const pick = <T>(r: Rand, xs: readonly T[]): T => xs[Math.floor(r() * xs.length)] as T;

const mm = (over: Partial<Settings>): Settings => resolveSettings({ ...DEFAULTS, unit: 'mm', ...over });
const NUMERIC = ['tw', 'th', 'cols', 'rows', 'cord', 'areaW', 'areaH', 'cordRatio'] as const;
const PARAMS = ['tw', 'th', 'cols', 'rows', 'cord'] as const;
const params = (s: Settings) => Object.fromEntries(PARAMS.map((k) => [k, s[k]]));
/** Relative closeness at the resolver's own drift tolerance. */
const near = (a: number, b: number, tol = 1e-12) => Math.abs(a - b) <= tol * Math.max(Math.abs(a), Math.abs(b));

/** Hostile numeric inputs: what a number field, a bad save or an edge of the range can produce. */
const NASTY = [
  NaN, Infinity, -Infinity, 0, -0, -1, -1e-9, 1e-9, Number.MIN_VALUE, Number.EPSILON, 1e-300, 1e300,
  Number.MAX_VALUE, 0.5, 1, 2.5, 199.5, 200, 201, 1e6,
] as const;

/** A random settings object: each field plausible, extreme or garbage, every mode. */
function randomSettings(r: Rand): Settings {
  const num = (lo: number, hi: number) => (r() < 0.25 ? pick(r, NASTY) : lo + (hi - lo) * r());
  const count = () => (r() < 0.25 ? pick(r, NASTY) : 1 + Math.floor(MAX_COUNT * r()));
  return {
    ...DEFAULTS,
    unit: pick(r, ['mm', 'in'] as const),
    sizeBy: pick(r, ['tile', 'area'] as const),
    squareLock: r() < 0.5,
    cordMode: pick(r, ['ratio', 'fixed'] as const),
    tw: num(0.5, 80),
    th: num(0.5, 80),
    cols: count(),
    rows: count(),
    cord: num(0, 20),
    areaW: num(1, 500),
    areaH: num(1, 500),
    cordRatio: r() < 0.25 ? pick(r, NASTY) : r(),
  };
}

/** A random, valid, resolved settings object (no garbage). */
function validSettings(r: Rand): Settings {
  const tw = 1 + 60 * r();
  const square = r() < 0.5;
  const th = square ? tw : 1 + 60 * r();
  const sizeBy = pick(r, ['tile', 'area'] as const);
  const cordMode = pick(r, ['ratio', 'fixed'] as const);
  const cols = 1 + Math.floor(40 * r());
  const rows = 1 + Math.floor(40 * r());
  const s = mm({
    sizeBy: 'tile',
    tw,
    th,
    cols,
    rows,
    cordMode,
    cordRatio: MAX_RATIO * r(),
    cord: MAX_RATIO * r() * maxCord(tw, th),
    squareLock: square,
  });
  return sizeBy === 'area' ? setSizeBy(s, 'area') : s;
}

// ---------------------------------------------------------------------------

describe('never writes NaN or Infinity back to settings', () => {
  it('random/extreme/garbage inputs in every mode: each numeric field is finite afterwards or untouched', () => {
    const r = rng(2026);
    for (let i = 0; i < 5000; i++) {
      // Arrange
      const input = randomSettings(r);
      // Act
      const out = resolveSettings(input);
      // Assert: a field either kept its input value or became a finite number.
      for (const k of NUMERIC) {
        if (!Object.is(out[k], input[k])) expect(Number.isFinite(out[k]), `${k} ${JSON.stringify(input)}`).toBe(true);
      }
    }
  });

  it('starting from valid settings, any one hostile edit leaves every field finite', () => {
    // Same 400 × 8 × 20 edits; non-finite fields are collected and asserted once
    // (one expect per field made this time out under full parallel runs).
    const r = rng(11);
    const editable = ['tw', 'th', 'cols', 'rows', 'cord', 'areaW', 'areaH', 'cordRatio'] as const;
    const found: string[] = [];
    for (let i = 0; i < 400; i++) {
      const base = validSettings(r);
      for (const k of editable)
        for (const bad of NASTY) {
          const out = resolveSettings({ ...base, [k]: bad });
          for (const f of NUMERIC) if (f !== k && !Number.isFinite(out[f])) found.push(`${k}=${bad} → ${f}`);
        }
    }
    expect(found).toEqual([]);
  });

  it('the mode switches and fill printable never introduce NaN either', () => {
    const r = rng(99);
    for (let i = 0; i < 1500; i++) {
      const input = randomSettings(r);
      const outs = [
        setSizeBy(input, 'area'),
        setSizeBy(input, 'tile'),
        setCordMode(input, 'ratio'),
        setCordMode(input, 'fixed'),
        fillPrintable(input),
      ];
      for (const out of outs)
        for (const k of NUMERIC)
          if (!Object.is(out[k], input[k])) expect(Number.isFinite(out[k]), `${k} ${JSON.stringify(input)}`).toBe(true);
    }
  });

  it('an empty field (parseFloat("") = NaN) in each mode leaves the drawing as it was and reports an error', () => {
    for (const sizeBy of ['tile', 'area'] as const)
      for (const cordMode of ['ratio', 'fixed'] as const)
        for (const squareLock of [true, false]) {
          const base = setSizeBy(mm({ tw: 20, th: 20, cols: 6, rows: 4, cordMode, squareLock }), sizeBy);
          const fields =
            sizeBy === 'tile' ? (['tw', 'th', 'cols', 'rows'] as const) : (['areaW', 'areaH', 'cols', ...(squareLock ? [] : (['rows'] as const))] as const);
          for (const k of [...fields, cordMode === 'ratio' ? ('cordRatio' as const) : ('cord' as const)]) {
            const s = resolveSettings({ ...base, [k]: parseFloat('') });
            const { [k]: _gone, ...rest } = s;
            const { [k]: _was, ...baseRest } = base;
            expect(rest, `${sizeBy}/${cordMode}/${squareLock} ${k}`).toEqual(baseRest);
            expect(validateSettings(s).length, `${sizeBy}/${cordMode} ${k}`).toBeGreaterThan(0);
          }
        }
  });

  it('counts are never written outside 1–200, even for an area of 1 km at 1 tile across', () => {
    const s = mm({ sizeBy: 'area', squareLock: true, areaW: 1, areaH: 1e6, cols: 1 });
    expect(s.rows).toBe(MAX_COUNT);
    expect(mm({ sizeBy: 'area', squareLock: true, areaW: 1e6, areaH: 1, cols: 1 }).rows).toBe(1);
  });

  // BUG (reported): an area so small that area ÷ across underflows to 0 writes tw = th = 0,
  // and area-mode validation never checks the derived tile, so it reports nothing.
  it('a derived tile size of 0 (underflow) is reported, not drawn', () => {
    const s = mm({ sizeBy: 'area', squareLock: true, areaW: 5e-324, areaH: 10, cols: 2 });
    expect(s.tw).toBe(0); // documents the input that triggers it
    expect(validateSettings(s)).toEqual([COPY.areaTileOutOfRange]);
  });

  // BUG (reported, extreme): maxCord(W,H) = 1/√(1/W² + 1/H²) overflows for sides ≳ 1e154 mm,
  // so ratio mode silently keeps a stale cord and validation passes.
  it('ratio mode keeps cord = ratio × maxCord even for absurdly large tiles, and reports the tile', () => {
    const s = mm({ tw: 1e155, th: 1e155, cols: 1, rows: 1, cordMode: 'ratio', cordRatio: 0.5 });
    expect(near(s.cord, 0.5 * (1e155 / Math.SQRT2), 1e-9)).toBe(true);
    expect(validateSettings(s)).toEqual([COPY.tileSizeOutOfRange]);
  });
});

describe('proportional cord: scaling and ratio bounds', () => {
  it('editing one tile side (tile mode) keeps the ratio and recomputes the cord from the new maxCord', () => {
    const r = rng(5);
    for (let i = 0; i < 500; i++) {
      const ratio = MAX_RATIO * r();
      const a = mm({ tw: 1 + 50 * r(), th: 1 + 50 * r(), cordMode: 'ratio', cordRatio: ratio });
      const side = r() < 0.5 ? 'tw' : 'th';
      const b = resolveSettings({ ...a, [side]: 1 + 50 * r() });
      expect(b.cordRatio).toBe(ratio);
      expect(near(b.cord, ratio * maxCord(b.tw, b.th))).toBe(true);
      expect(validateSettings(b)).toEqual([]);
    }
  });

  it('area mode: editing area or across keeps the ratio (lock on and off)', () => {
    const r = rng(6);
    for (let i = 0; i < 500; i++) {
      const ratio = MAX_RATIO * r();
      const squareLock = r() < 0.5;
      const a = mm({ sizeBy: 'area', squareLock, areaW: 50 + 300 * r(), areaH: 50 + 300 * r(), cols: 1 + Math.floor(30 * r()), rows: 3, cordRatio: ratio });
      const edit = pick(r, [{ areaW: 50 + 300 * r() }, { areaH: 50 + 300 * r() }, { cols: 1 + Math.floor(30 * r()) }]);
      const b = resolveSettings({ ...a, ...edit });
      expect(b.cordRatio).toBe(ratio);
      expect(near(b.cord, ratio * maxCord(b.tw, b.th))).toBe(true);
    }
  });

  it.each([
    ['0', 0, true],
    ['-0', -0, true],
    ['98% exactly', 0.98, true],
    ['98 / 100 (what the % field yields)', 98 / 100, true],
    ['just above 98% (next double)', 0.98 + Number.EPSILON, false],
    ['98.0001%', 0.980001, false],
    ['just below 0', -Number.MIN_VALUE, false],
    ['-1e-12', -1e-12, false],
    ['1 (100%)', 1, false],
  ])('ratio %s: valid=%s', (_name, ratio, valid) => {
    // Arrange: a known drawing in ratio mode.
    const base = mm({ tw: 20, th: 30, cordMode: 'ratio', cordRatio: 0.5 });
    // Act
    const s = resolveSettings({ ...base, cordRatio: ratio });
    // Assert
    expect(isRatio(ratio)).toBe(valid);
    if (valid) {
      expect(validateSettings(s)).toEqual([]);
      expect(near(s.cord, ratio * maxCord(20, 30)) || s.cord === 0).toBe(true);
    } else {
      expect(validateSettings(s)).toEqual([COPY.cordRatioRange]);
      expect(s.cord).toBe(base.cord); // the drawing is left as it was
    }
  });

  it('at 98% the gaps are still there (cord < maxCord) for any tile aspect', () => {
    const r = rng(8);
    for (let i = 0; i < 300; i++) {
      const s = mm({ tw: 0.5 + 100 * r(), th: 0.5 + 100 * r(), cordMode: 'ratio', cordRatio: MAX_RATIO });
      expect(s.cord).toBeLessThan(maxCord(s.tw, s.th));
      // The same thickness in fixed mode is valid too, so switching modes at the bound is safe.
      expect(validateSettings(setCordMode(s, 'fixed'))).toEqual([]);
    }
  });

  it('fixed mode: the stored ratio tracks the drawing while it is ≤ 98%, and keeps its last valid value above', () => {
    const f = mm({ tw: 20, th: 20, cord: 5, cordMode: 'fixed' });
    expect(f.cordRatio).toBeCloseTo(5 / maxCord(20, 20), 12);
    // Shrink the tile so the 5 mm cord is ~99% of maxCord: still drawable in fixed mode.
    const tw = (5 / 0.99) * Math.SQRT2;
    const g = resolveSettings({ ...f, tw, th: tw });
    expect(validateSettings(g)).toEqual([]);
    expect(g.cordRatio).toBe(f.cordRatio); // not in step with the drawing (documented, not asserted as wanted)
    // …but switching to proportional uses the live thickness, clamped.
    expect(setCordMode(g, 'ratio').cordRatio).toBe(MAX_RATIO);
  });
});

describe('mode switches and unit toggles do not drift', () => {
  type Op = (s: Settings) => Settings;
  const OPS: Record<string, Op> = {
    tile: (s) => setSizeBy(s, 'tile'),
    area: (s) => setSizeBy(s, 'area'),
    ratio: (s) => setCordMode(s, 'ratio'),
    fixed: (s) => setCordMode(s, 'fixed'),
    in: (s) => resolveSettings({ ...s, unit: 'in' }),
    mm: (s) => resolveSettings({ ...s, unit: 'mm' }),
    reload: (s) => parseSettings(serializeSettings(s)),
  };
  const names = Object.keys(OPS);

  it('random walks of 40 switches/toggles/reloads keep tile size, counts and cord (within 1e-12)', () => {
    const r = rng(314);
    for (let i = 0; i < 300; i++) {
      const start = validSettings(r);
      let s = start;
      const trail: string[] = [];
      for (let j = 0; j < 40; j++) {
        const op = pick(r, names);
        trail.push(op);
        s = OPS[op]!(s);
        for (const k of PARAMS) expect(near(s[k], start[k]), `${k} after ${trail.join(' → ')}`).toBe(true);
        expect(resolveSettings(s)).toEqual(s); // every step lands on a fixed point
      }
    }
  });

  it('in fact, the drawing is bit-for-bit identical after those walks', () => {
    const r = rng(271);
    for (let i = 0; i < 300; i++) {
      const start = validSettings(r);
      let s = start;
      for (let j = 0; j < 40; j++) s = OPS[pick(r, names)]!(s);
      expect(params(s)).toEqual(params(start));
    }
  });

  it('fixed ↔ proportional 100 times keeps the exact thickness', () => {
    const r = rng(17);
    for (let i = 0; i < 100; i++) {
      const start = validSettings(r);
      let s = start;
      for (let j = 0; j < 100; j++) s = setCordMode(setCordMode(s, 'ratio'), 'fixed');
      expect(s.cord).toBe(start.cord);
    }
  });

  it('area → tile with the lock on: the area height becomes the grid height (geometry kept, typed area height not)', () => {
    // Behaviour as built and as the plan describes ("in tile mode they are kept = tw·cols, th·rows").
    const a = mm({ sizeBy: 'area', squareLock: true, areaW: 200, areaH: 150, cols: 7 });
    const back = setSizeBy(setSizeBy(a, 'tile'), 'area');
    expect(params(back)).toEqual(params(a));
    expect(back.areaH).toBeCloseTo(a.th * a.rows, 9);
    expect(back.areaH).not.toBe(150);
  });

  it('a stored derived value within 1e-12 (relative) is kept; beyond it is rewritten (deviation 5)', () => {
    const base = mm({ tw: 10, cols: 4 });
    const within = resolveSettings({ ...base, areaW: 40 * (1 + 5e-13) });
    expect(within.areaW).toBe(40 * (1 + 5e-13));
    const beyond = resolveSettings({ ...base, areaW: 40 * (1 + 5e-12) });
    expect(beyond.areaW).toBe(40);
  });

  it('switching units, repeatedly and in every mode, never rewrites a stored mm value', () => {
    const r = rng(123);
    for (let i = 0; i < 300; i++) {
      const start = validSettings(r);
      let s = start;
      for (let j = 0; j < 50; j++) {
        s = resolveSettings({ ...s, unit: s.unit === 'mm' ? 'in' : 'mm' });
        for (const k of NUMERIC) expect(s[k]).toBe(start[k]);
      }
    }
  });

  it('a unit toggle alone survives a save/reload unchanged', () => {
    const r = rng(124);
    for (let i = 0; i < 200; i++) {
      const s = resolveSettings({ ...validSettings(r), unit: 'in' });
      expect(parseSettings(serializeSettings(s))).toEqual(s);
    }
  });

  it('mm → in → mm conversion of the stored values is exact to float noise (display path)', () => {
    const r = rng(125);
    for (let i = 0; i < 1000; i++) {
      const v = 1e-3 + 1e4 * r();
      expect(near(fromUnit(toUnit(v, 'in'), 'in'), v, 4 * Number.EPSILON)).toBe(true);
    }
  });
});

describe('error messages name what the user can edit', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  /** Every message the validator can produce, by mode, from many broken settings. */
  function messages(sizeBy: 'tile' | 'area', squareLock: boolean, cordMode: 'ratio' | 'fixed'): Set<string> {
    const out = new Set<string>();
    const r = rng(sizeBy.length * 7 + (squareLock ? 1 : 0) + (cordMode === 'ratio' ? 3 : 0));
    for (let i = 0; i < 3000; i++) {
      const s = resolveSettings({ ...randomSettings(r), sizeBy, squareLock, cordMode });
      for (const m of validateSettings(s)) out.add(m);
    }
    return out;
  }

  it.each([true, false])('area mode (square lock %s): no message names the read-only tile size', (squareLock) => {
    for (const cordMode of ['ratio', 'fixed'] as const) {
      const msgs = [...messages('area', squareLock, cordMode)];
      expect(msgs.length).toBeGreaterThan(0);
      for (const m of msgs) {
        expect(m).not.toMatch(/tile width|tile height|Tile width/i);
        expect(m).not.toMatch(/reduce tiles/i);
        if (squareLock) expect(m, 'tiles down is read-only with the lock on').not.toMatch(/down/);
      }
      if (cordMode === 'fixed') expect(msgs.some((m) => m.startsWith('Cord is too thick for these tiles'))).toBe(true);
    }
  });

  it('tile mode: no message mentions the area', () => {
    for (const cordMode of ['ratio', 'fixed'] as const)
      for (const m of messages('tile', true, cordMode)) expect(m).not.toMatch(/area/i);
  });

  it('ratio mode never asks for a thinner cord; fixed mode never mentions the share', () => {
    for (const sizeBy of ['tile', 'area'] as const) {
      for (const m of messages(sizeBy, false, 'ratio')) expect(m).not.toMatch(/thinner|negative/i);
      for (const m of messages(sizeBy, false, 'fixed')) expect(m).not.toMatch(/share/i);
    }
  });

  it('the field and button names quoted in the copy exist on the page', () => {
    const labels = [...html.matchAll(/<span>([^<]+)<\/span>/g)].map((m) => m[1]);
    expect(labels).toEqual(expect.arrayContaining(['Tiles across', 'Tiles down', 'Width', 'Height']));
    expect(html).toMatch(/% of cord \+ gap/); // the % field's label and COPY.cordRatioRange use the same terms
    expect(COPY.cordRatioRange).toContain('% of cord + gap');
    expect(COPY.cordRatioRange).toContain(`${Math.round(MAX_RATIO * 100)}%`);
    expect(html).toMatch(/max="98"/); // slider/field max agree with the message
    const quoted = [...COPY.tooBigArea('1', '1').matchAll(/“([^”]+)”/g)].map((m) => m[1]!);
    expect(quoted).toEqual(['Scale down to fit', 'Fill printable area']);
    for (const q of quoted) expect(html).toContain(q);
    expect(html).toMatch(/<legend>[^<]*Area/i);
  });

  it('area-mode messages point at the area fields, the across count and the cord', () => {
    expect(validateSettings(mm({ sizeBy: 'area', areaW: -1 }))).toEqual([COPY.areaSizePositive]);
    expect(validateSettings(mm({ sizeBy: 'area', squareLock: true, cols: 0 }))).toEqual([COPY.colsRange]);
    expect(validateSettings(mm({ sizeBy: 'area', squareLock: false, rows: 201 }))).toEqual([COPY.countsRange]);
    // A tile mode-only problem (tile size) is not reported in area mode, because the area wins.
    expect(validateSettings(resolveSettings({ ...mm({ sizeBy: 'area' }), tw: -5 }))).toEqual([]);
  });

  it('a tile × count that overflows is out of range, and its area is never Infinity', () => {
    // th alone is drawable here (1/20² + 1/th² > 0), but 5 rows of it overflow.
    const s = parseSettings(JSON.stringify({ v: 1, unit: 'mm', tw: 20, th: 1e308, cols: 8, rows: 5, cord: 1 }));
    expect([s.areaW, s.areaH]).toEqual([160, DEFAULTS.areaH]);
    expect(validateSettings(resolveSettings(s))).toEqual([COPY.tileSizeOutOfRange]);
    const huge = resolveSettings(parseSettings(JSON.stringify({ v: 1, tw: 1e308, th: 1e308, cols: 200, rows: 200 })));
    expect([huge.areaW, huge.areaH]).toEqual([DEFAULTS.areaW, DEFAULTS.areaH]);
    expect(validateSettings(huge)).toContain(COPY.tileSizeOutOfRange);
    // An edit in the form that overflows keeps the previous area.
    expect(resolveSettings({ ...mm({}), th: 1e308, rows: 5 }).areaH).toBe(mm({}).areaH);
  });

  it('an empty or invalid count gives only the counts message, not tile out of range', () => {
    for (const bad of [NaN, 0, 201, 2.5]) {
      for (const k of ['cols', 'rows'] as const) {
        expect(validateSettings(mm({ sizeBy: 'tile', [k]: bad })), `tile ${k}=${bad}`).toEqual([COPY.countsRange]);
        expect(validateSettings(mm({ sizeBy: 'area', squareLock: false, [k]: bad })), `area ${k}=${bad}`).toEqual([COPY.countsRange]);
      }
      expect(validateSettings(mm({ sizeBy: 'area', squareLock: true, cols: bad })), `locked cols=${bad}`).toEqual([COPY.colsRange]);
      // An invalid count next to a huge tile is still only the counts message.
      expect(validateSettings(mm({ sizeBy: 'tile', th: 1e308, rows: bad })), `huge th, rows=${bad}`).toEqual([COPY.countsRange]);
    }
  });
});

describe('settings migration and malformed saves', () => {
  /** A save written before this PR: only the original fields. */
  const oldSave = (o: Partial<Pick<Settings, 'tw' | 'th' | 'cols' | 'rows' | 'cord'>>) => {
    const { sizeBy: _a, areaW: _b, areaH: _c, squareLock: _d, cordMode: _e, cordRatio: _f, ...rest } = DEFAULTS;
    return JSON.stringify({ v: 1, ...rest, unit: 'mm', ...o });
  };

  it('deviation 1: a cord at exactly 98% of max loads proportional and draws unchanged', () => {
    const tw = 19.05, th = 19.05; // a size where (0.98 × max) ÷ max is exactly 0.98 in floats
    const m = maxCord(tw, th);
    const cord = 0.98 * m;
    expect(cord / m).toBe(0.98); // the boundary really is hit
    const s = parseSettings(oldSave({ tw, th, cord }));
    expect(s.cordMode).toBe('ratio');
    expect(s.cordRatio).toBe(0.98);
    expect(s.cord).toBe(cord);
    expect(validateSettings(s)).toEqual([]);
  });

  it('deviation 1, float noise: "98%" that rounds to 0.9800000000000001 still loads proportional, drawing unchanged', () => {
    // At 20 mm, (0.98 × max) ÷ max = 0.9800000000000001; the migration boundary allows for that noise.
    const m = maxCord(20, 20);
    const s = parseSettings(oldSave({ tw: 20, th: 20, cord: 0.98 * m }));
    expect(s.cordMode).toBe('ratio');
    expect(s.cordRatio).toBe(0.98);
    expect(s.cord).toBe(0.98 * m);
    expect(validateSettings(s)).toEqual([]);
  });

  it('deviation 1: a real step above 98% loads in fixed mode, draws unchanged, ratio clamped to 98%', () => {
    const tw = 20, th = 20;
    const m = maxCord(tw, th);
    const cord = 0.98 * m * (1 + 1e-9); // beyond the 1e-12 float-noise allowance
    expect(cord / m).toBeGreaterThan(0.98 + 1e-12);
    const s = parseSettings(oldSave({ tw, th, cord }));
    expect(s.cordMode).toBe('fixed');
    expect(s.cord).toBe(cord);
    expect(s.cordRatio).toBe(0.98);
    expect(validateSettings(s)).toEqual([]);
  });

  it.each([
    ['exactly maxCord', 1],
    ['above maxCord', 1.5],
  ])('deviation 1: a cord %s (already too thick) loads fixed, unchanged, with the too-thick error', (_n, k) => {
    const m = maxCord(10, 10);
    const s = parseSettings(oldSave({ tw: 10, th: 10, cord: k * m }));
    expect(s.cordMode).toBe('fixed');
    expect(s.cord).toBe(k * m);
    expect(validateSettings(s)).toEqual([COPY.cordTooThick(m, 'mm')]);
  });

  it('random pre-PR saves draw exactly as they did and keep area = tile × count', () => {
    const r = rng(1999);
    for (let i = 0; i < 1000; i++) {
      const tw = 0.5 + 80 * r(), th = 0.5 + 80 * r();
      const cols = 1 + Math.floor(MAX_COUNT * r()), rows = 1 + Math.floor(MAX_COUNT * r());
      const cord = 1.2 * r() * maxCord(tw, th);
      const s = parseSettings(oldSave({ tw, th, cols, rows, cord }));
      expect(params(s)).toEqual({ tw, th, cols, rows, cord });
      expect(s.sizeBy).toBe('tile');
      expect([s.areaW, s.areaH]).toEqual([tw * cols, th * rows]);
      expect(s.cordMode).toBe(cord / maxCord(tw, th) <= MAX_RATIO ? 'ratio' : 'fixed');
      expect(isRatio(s.cordRatio)).toBe(true);
    }
  });

  it('migration derives the ratio from the saved cord, not from the defaults', () => {
    const s = parseSettings(oldSave({ tw: 40, th: 40, cord: 2 }));
    expect(s.cordRatio).toBeCloseTo(2 / maxCord(40, 40), 12);
    expect(s.cordRatio).not.toBeCloseTo(DEFAULTS.cordRatio, 6);
  });

  it.each([
    ['__proto__ key', '{"v":1,"__proto__":{"tw":5}}'],
    ['v as string', '{"v":"1","tw":5}'],
    ['v as 1.0 float', '{"v":1.5,"tw":5}'],
    ['truncated JSON', '{"v":1,"tw":5'],
    ['true', 'true'],
    ['nested array', '[{"v":1}]'],
  ])('malformed save (%s) never throws and yields drawable settings', (_n, raw) => {
    const s = parseSettings(raw);
    expect(validateSettings(s)).toEqual([]);
    for (const k of NUMERIC) expect(Number.isFinite(s[k])).toBe(true);
  });

  it('partial v1 saves: present fields win, missing sizing fields follow the saved drawing', () => {
    const s = parseSettings(JSON.stringify({ v: 1, tw: 10, cols: 3, cord: 1 }));
    expect([s.tw, s.th, s.cols, s.rows, s.cord]).toEqual([10, DEFAULTS.th, 3, DEFAULTS.rows, 1]);
    expect(s.areaW).toBe(30);
    expect(s.cordRatio).toBeCloseTo(1 / maxCord(10, DEFAULTS.th), 12);
  });

  it('a save with garbage in every sizing field falls back to values derived from the drawing', () => {
    const good = mm({ tw: 12, th: 18, cols: 5, rows: 6, cordMode: 'fixed', cord: 2 });
    const raw = JSON.stringify({
      v: 1, ...good, sizeBy: 'page', areaW: -1, areaH: 'x', squareLock: 0, cordMode: 'thick', cordRatio: 0.99,
    });
    const s = parseSettings(raw);
    expect(params(s)).toEqual(params(good));
    expect([s.sizeBy, s.areaW, s.areaH, s.squareLock]).toEqual(['tile', 60, 108, DEFAULTS.squareLock]);
    expect(s.cordMode).toBe('ratio'); // missing/invalid mode → proportional, since 2 mm is < 98%
    expect(s.cordRatio).toBeCloseTo(2 / maxCord(12, 18), 12);
  });

  it('random JSON blobs never throw and every numeric field comes back finite', () => {
    const r = rng(4242);
    const junk = [null, true, 'x', [], {}, -1, 0, 1e400, 'NaN', 3.5, 250];
    const keys = [...NUMERIC, 'sizeBy', 'cordMode', 'squareLock', 'unit'];
    for (let i = 0; i < 2000; i++) {
      const o: Record<string, unknown> = { v: 1 };
      for (const k of keys) if (r() < 0.7) o[k] = r() < 0.5 ? pick(r, junk) : 100 * r();
      const s = parseSettings(JSON.stringify(o));
      for (const k of NUMERIC) expect(Number.isFinite(s[k]), `${k} ${JSON.stringify(o)}`).toBe(true);
    }
  });
});

describe('square lock boundaries (deviations 2 and 3)', () => {
  it.each([
    ['exactly square', 1, true],
    ['off by 1e-13 (float noise)', 1 + 1e-13, true],
    ['off by 1e-11 (really not square)', 1 + 1e-11, false],
    ['1% off', 1.01, false],
  ])('entering area mode with a tile %s keeps the lock: %s', (_n, k, kept) => {
    const s = mm({ tw: 20, th: 20 * k, squareLock: true });
    expect(isSquare(s.tw, s.th)).toBe(kept);
    const a = setSizeBy(s, 'area');
    expect(a.squareLock).toBe(kept);
    expect(params(a)).toEqual(params(s)); // either way the drawing is unchanged
  });

  it('entering area mode with the lock off and square tiles leaves it off', () => {
    expect(setSizeBy(mm({ tw: 20, th: 20, squareLock: false }), 'area').squareLock).toBe(false);
  });

  it('re-entering tile mode does not touch the lock', () => {
    const a = setSizeBy(mm({ tw: 30, th: 15, squareLock: true }), 'area');
    expect(setSizeBy(a, 'tile').squareLock).toBe(false);
  });

  it('deviation 3: tile exactly equal to the area height gives 1 row and a grid exactly the area height', () => {
    const s = mm({ sizeBy: 'area', squareLock: true, areaW: 100, areaH: 25, cols: 4 });
    expect(s.tw).toBe(25);
    expect(s.rows).toBe(1);
    expect(s.th * s.rows).toBe(s.areaH);
  });

  it('deviation 3: a square tile a hair wider than the area is tall still gives 1 row; the grid is taller than the area', () => {
    const s = mm({ sizeBy: 'area', squareLock: true, areaW: 100, areaH: 25 * (1 - 1e-6), cols: 4 });
    expect(s.rows).toBe(1);
    expect(s.th * s.rows).toBeGreaterThan(s.areaH);
    expect(validateSettings(s)).toEqual([]);
  });

  it('exact multiples of the tile height are not lost to float noise, for many sizes', () => {
    const r = rng(77);
    for (let i = 0; i < 2000; i++) {
      const tile = 0.1 + 60 * r();
      const n = 1 + Math.floor(MAX_COUNT * r());
      expect(lockedRows(tile * n, tile)).toBe(n);
      // and a visibly shorter area drops a row (if there is one to drop)
      if (n > 1) expect(lockedRows(tile * n * (1 - 1e-6), tile)).toBe(n - 1);
    }
  });

  it('with the lock on, the grid never exceeds the area height by more than float noise unless it is a single row', () => {
    const r = rng(78);
    for (let i = 0; i < 2000; i++) {
      const s = mm({ sizeBy: 'area', squareLock: true, areaW: 1 + 500 * r(), areaH: 1 + 500 * r(), cols: 1 + Math.floor(MAX_COUNT * r()) });
      const gh = s.th * s.rows;
      if (s.rows > 1) expect(gh).toBeLessThanOrEqual(s.areaH * (1 + 1e-9));
      else if (s.tw <= s.areaH) expect(gh).toBeLessThanOrEqual(s.areaH * (1 + 1e-9));
    }
  });

  it('fill printable: only the single-row case can overflow the page, for random across counts and papers', () => {
    const r = rng(79);
    for (let i = 0; i < 1500; i++) {
      const s = fillPrintable(
        mm({
          sizeBy: 'area',
          squareLock: r() < 0.5,
          areaW: 10 + 400 * r(),
          areaH: 10 + 400 * r(),
          cols: 1 + Math.floor(MAX_COUNT * r()),
          rows: 1 + Math.floor(MAX_COUNT * r()),
          paper: pick(r, ['letter', 'a4', 'legal', 'a3', 'tabloid'] as const),
          orient: pick(r, ['auto', 'portrait', 'landscape'] as const),
        }),
      );
      expect(validateSettings(s)).toEqual([]);
      if (plaitLayout(s).tooBig) {
        expect(s.squareLock).toBe(true);
        expect(s.rows).toBe(1);
        expect(s.tw).toBeGreaterThan(s.areaH);
      }
    }
  });
});
