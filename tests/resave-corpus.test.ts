/**
 * Storage re-save equivalence against a wide corpus of stored blobs.
 *
 * tests/fixtures/resave-corpus.json (made by tests/fixtures/gen-resave-corpus.mjs)
 * holds real old v1 saves written by the old code (43e885b, 219d983), sizing-era
 * saves written by main, odd/partial blobs and seeded mutations, each with the
 * bytes main (d03c8c5) re-saves: serializeSettings(parseSettings(blob)), once
 * (`resaved`) and twice (`resaved2`). This branch must write exactly those bytes,
 * through both the pure record functions and the localStorage wrapper the page uses.
 * (tests/block.test.ts covers a handful of the same idea; this is the wide net.)
 */
import { readFileSync } from 'node:fs';
import { plait } from '../src/blocks/plait.ts';
import { PLAIT_DEFAULTS } from '../src/core/plait-params.ts';
import { parseRecord, serializeRecord, storageKey } from '../src/core/record.ts';
import { loadRecord, saveRecord } from '../src/ui/storage.ts';

interface Case {
  group: 'old v1' | 'sizing era' | 'odd' | 'mutation';
  name: string;
  blob: string | null;
  resaved: string;
  resaved2: string;
}
const corpus = JSON.parse(readFileSync(new URL('./fixtures/resave-corpus.json', import.meta.url), 'utf8')) as {
  storageKey: string;
  cases: Case[];
};

/**
 * The one intended change from main's bytes: where main wrote `"areaW":null` /
 * `"areaH":null` (a derived area that overflowed to Infinity, e.g. tile 1e308 ×
 * 200), we write the default area instead. Applied here rather than by
 * regenerating the corpus, because the generator runs main's code and would
 * write the nulls again. Everything else must still match main byte for byte.
 */
const OVERFLOWED = /"(areaW|areaH)":null/g;
const withoutOverflow = (bytes: string): string =>
  bytes.replace(OVERFLOWED, (_m, k: 'areaW' | 'areaH') => `"${k}":${JSON.stringify(PLAIT_DEFAULTS[k])}`);
const cases: Case[] = corpus.cases.map((c) => ({ ...c, resaved: withoutOverflow(c.resaved), resaved2: withoutOverflow(c.resaved2) }));
const table = cases.map((c) => [`${c.group}: ${c.name}`, c] as const);

const resave = (blob: string | null): string => serializeRecord(plait, parseRecord(plait, blob));

/** A Map-backed stand-in for window.localStorage that records every write. */
function fakeStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  const writes: [string, string][] = [];
  const store = {
    getItem: (k: string) => (data.has(k) ? data.get(k)! : null),
    setItem: (k: string, v: string) => {
      writes.push([k, v]);
      data.set(k, String(v));
    },
    removeItem: (k: string) => void data.delete(k),
    clear: () => data.clear(),
    key: (i: number) => [...data.keys()][i] ?? null,
    get length() {
      return data.size;
    },
  };
  return { store, data, writes };
}

describe('re-save corpus', () => {
  it('covers every group, with enough cases to mean something', () => {
    const count = (g: Case['group']) => corpus.cases.filter((c) => c.group === g).length;
    expect(count('old v1')).toBeGreaterThanOrEqual(20);
    expect(count('sizing era')).toBeGreaterThanOrEqual(10);
    expect(count('odd')).toBeGreaterThanOrEqual(40);
    expect(count('mutation')).toBeGreaterThanOrEqual(100);
    // the old saves really are old: no sizing fields
    for (const c of corpus.cases.filter((c) => c.group === 'old v1')) expect(c.blob).not.toMatch(/sizeBy|cordRatio/);
  });

  it('the storage key is unchanged', () => {
    expect(corpus.storageKey).toBe('scribe-monk:plait:v1');
    expect(storageKey(plait)).toBe(corpus.storageKey);
  });

  it.each(table)('%s: load then save writes main’s bytes', (_n, c) => {
    // Arrange: c.blob. Act:
    const out = resave(c.blob);
    // Assert: string equality, not deep equality (key order and number formatting matter).
    expect(out).toBe(c.resaved);
  });

  it.each(table)('%s: load→save→load→save matches main and is stable', (_n, c) => {
    const once = resave(c.blob);
    const twice = resave(once);
    expect(twice).toBe(c.resaved2);
    expect(twice).toBe(once);
  });
});

describe('re-save through the page’s localStorage wrapper', () => {
  afterEach(() => vi.unstubAllGlobals());

  it.each(table)('%s: loadRecord then saveRecord writes main’s bytes under the same key', (_n, c) => {
    // Arrange
    const key = 'scribe-monk:plait:v1';
    const fake = fakeStorage(c.blob === null ? {} : { [key]: c.blob, plaitGrid: '{"tw":3}' });
    vi.stubGlobal('localStorage', fake.store);
    // Act
    saveRecord(plait, loadRecord(plait));
    // Assert: exactly one write, to the old key, with main's bytes; nothing else touched.
    expect(fake.writes).toEqual([[key, c.resaved]]);
    if (c.blob !== null) expect(fake.data.get('plaitGrid')).toBe('{"tw":3}');
  });

  it('storage that throws falls back to defaults and does not throw on save', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('SecurityError');
      },
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
    });
    const saved = loadRecord(plait);
    expect(serializeRecord(plait, saved)).toBe(corpus.cases.find((c) => c.blob === null)!.resaved);
    expect(() => saveRecord(plait, saved)).not.toThrow();
  });

  it('the prototype’s own key (plaitGrid) is not read', () => {
    const fake = fakeStorage({ plaitGrid: JSON.stringify({ tw: 30, th: 30, cols: 3, rows: 3, cord: 5 }) });
    vi.stubGlobal('localStorage', fake.store);
    expect(serializeRecord(plait, loadRecord(plait))).toBe(corpus.cases.find((c) => c.blob === null)!.resaved);
  });
});

describe('re-save never writes non-numbers for numeric fields', () => {
  /**
   * Main (d03c8c5) wrote `null` for areaW/areaH when the saved tile size × count
   * overflowed to Infinity (e.g. tw 1e308 × 200 cols), breaking the "never write
   * NaN or non-finite values" rule. Fixed here: the area falls back to the default.
   * Trigger: {"v":1,"tw":1e308,"th":1e308,"cols":200,"rows":200}
   */
  it('no re-saved blob contains null', () => {
    for (const c of cases) {
      expect(c.resaved, `${c.group}: ${c.name}`).not.toMatch(/:null[,}]/);
      expect(resave(c.blob), `${c.group}: ${c.name}`).not.toMatch(/:null[,}]/);
    }
  });

  it('the only change from main is the overflowing derived areas, in exactly these cases', () => {
    const changed = corpus.cases.filter((c) => withoutOverflow(c.resaved) !== c.resaved).map((c) => `${c.group}: ${c.name}`);
    expect(changed).toEqual(['odd: huge numbers', 'mutation: #19 th= fit=']);
    for (const c of corpus.cases.filter((c) => /:null[,}]/.test(c.resaved))) {
      const rec = JSON.parse(c.resaved) as Record<string, unknown>;
      const nullKeys = Object.keys(rec).filter((k) => rec[k] === null);
      expect(nullKeys.every((k) => k === 'areaW' || k === 'areaH'), c.name).toBe(true);
    }
  });
});

describe('seeded fuzz (no oracle: branch-only invariants)', () => {
  function mulberry32(seed: number) {
    return () => {
      seed |= 0;
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const VALUES: unknown[] = [
    null, true, false, 0, -0, 1, -1, 0.25, 0.98, 0.981, 1, 2, 9, 199, 200, 201, 2.5, 1e-12, 1e12, 1e300, -1e300,
    '', 'mm', 'in', 'a3', 'legal', 'auto', 'landscape', 'none', '165', 'tile', 'area', 'ratio', 'fixed', [], {},
  ];
  const valid = corpus.cases.filter((c) => c.group === 'old v1' || c.group === 'sizing era').map((c) => JSON.parse(c.resaved) as Record<string, unknown>);
  const keys = Object.keys(valid[0]!).filter((k) => k !== 'v');
  const order = ['v', ...plait.recordOrder!];

  it('600 mutated blobs: parse never throws, save is idempotent, keys are always the record order', () => {
    const rand = mulberry32(20261206);
    const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(rand() * xs.length)]!;
    for (let i = 0; i < 600; i++) {
      const o: Record<string, unknown> = { ...pick(valid) };
      for (let k = 1 + Math.floor(rand() * 5); k > 0; k--) {
        const key = pick(keys);
        if (rand() < 0.25) delete o[key];
        else o[key] = pick(VALUES);
      }
      const blob = JSON.stringify(o);
      const once = resave(blob);
      expect(resave(once), blob).toBe(once);
      expect(Object.keys(JSON.parse(once) as object), blob).toEqual(order);
      expect(once, blob).not.toMatch(/NaN/);
    }
  });
});
