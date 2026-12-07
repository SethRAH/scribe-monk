/**
 * Complementary cases for the shared page settings (scribe-monk:page:v1);
 * tests/page-prefs.test.ts has the main migration and mirroring cases.
 *
 * Here: garbage and partial shared keys, both keys present, the shared key
 * present with no plait save, visiting the tools in either order, repeated
 * mounts over the whole re-save corpus (the plait record stays byte-identical
 * to main's re-save in every order), and storage that throws.
 * The two-tab storage-event behaviour needs a browser: e2e/page-sync.spec.ts.
 */
import { readFileSync } from 'node:fs';
import { plait } from '../src/blocks/plait.ts';
import { ruling } from '../src/blocks/ruling.ts';
import type { BlockType } from '../src/core/block.ts';
import { PAGE_DEFAULTS, type PageSettings } from '../src/core/page.ts';
import { PAGE_STORAGE_KEY, parseRecord, resolvePagePrefs, serializePagePrefs, serializeRecord } from '../src/core/record.ts';
import { loadPagePrefs, loadRecord, savePagePrefs, saveRecord } from '../src/ui/storage.ts';

const PLAIT = 'scribe-monk:plait:v1';
const RULING = 'scribe-monk:ruling:v1';
const SEEDS = [plait, ruling];

interface Case {
  group: string;
  name: string;
  blob: string | null;
  resaved: string;
  resaved2: string;
}
const corpus = JSON.parse(readFileSync(new URL('./fixtures/resave-corpus.json', import.meta.url), 'utf8')) as { cases: Case[] };
const table = corpus.cases.map((c) => [`${c.group}: ${c.name}`, c] as const);

function fakeStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  const writes: [string, string][] = [];
  const reads: string[] = [];
  const store = {
    getItem: (k: string) => {
      reads.push(k);
      return data.has(k) ? data.get(k)! : null;
    },
    setItem: (k: string, v: string) => {
      writes.push([k, v]);
      data.set(k, String(v));
    },
  };
  return { store, data, writes, reads };
}

/** What the tool page does on mount and on each render (ui/tool-page.ts). */
function mountAndSave<P>(block: BlockType<P>): PageSettings {
  const page = loadPagePrefs(SEEDS);
  const { params } = loadRecord(block);
  savePagePrefs(page);
  saveRecord(block, { page, params });
  return page;
}

const use = (initial: Record<string, string> = {}) => {
  const fake = fakeStorage(initial);
  vi.stubGlobal('localStorage', fake.store);
  return fake;
};

afterEach(() => vi.unstubAllGlobals());

const PLAIT_MM_A4 = '{"v":1,"unit":"mm","paper":"a4","orient":"landscape","fit":true,"tw":20,"th":20,"cols":3,"rows":3,"cord":5}';

describe('the shared key: garbage, partial, both present', () => {
  it.each([
    ['not JSON', '{v:1'],
    ['JSON null', 'null'],
    ['a number', '1'],
    ['an array', '[1,"mm"]'],
    ['v as a string', '{"v":"1","unit":"in","paper":"letter"}'],
    ['v 2', '{"v":2,"unit":"in","paper":"letter"}'],
    ['v 0', '{"v":0,"unit":"in"}'],
    ['empty string', ''],
  ])('shared key that is not a v1 object (%s): ignored, seeded from the plait save', (_n, shared) => {
    expect(resolvePagePrefs(shared, [PLAIT_MM_A4, null])).toEqual({ unit: 'mm', paper: 'a4', orient: 'landscape', fit: true });
  });

  it('a partial shared key wins whole: missing fields take the defaults, not the plait save’s (plan: page:v1 wins once it exists)', () => {
    expect(resolvePagePrefs('{"v":1,"paper":"a3"}', [PLAIT_MM_A4])).toEqual({ ...PAGE_DEFAULTS, paper: 'a3' });
    expect(resolvePagePrefs('{"v":1}', [PLAIT_MM_A4])).toEqual(PAGE_DEFAULTS);
  });

  it.each([
    ['unit', { unit: 'cm' }],
    ['unit null', { unit: null }],
    ['paper', { paper: 'A4' }],
    ['paper from Object.prototype', { paper: 'toString' }],
    ['orient', { orient: 'sideways' }],
    ['fit as string', { fit: 'true' }],
    ['fit as number', { fit: 1 }],
  ])('a bad %s in the shared key takes that field’s default only', (_n, bad) => {
    const shared = JSON.stringify({ v: 1, unit: 'mm', paper: 'a4', orient: 'landscape', fit: true, ...bad });
    const out = resolvePagePrefs(shared, []);
    const key = Object.keys(bad)[0] as keyof PageSettings;
    expect(out[key]).toBe(PAGE_DEFAULTS[key]);
    const rest = { unit: 'mm', paper: 'a4', orient: 'landscape', fit: true } as PageSettings;
    for (const k of Object.keys(rest) as (keyof PageSettings)[]) if (k !== key) expect(out[k]).toBe(rest[k]);
  });

  it('extra keys in the shared key are dropped on the next save', () => {
    const fake = use({ [PAGE_STORAGE_KEY]: '{"v":1,"unit":"mm","paper":"a4","orient":"auto","fit":false,"evil":"<b>","tw":99}' });
    mountAndSave(ruling);
    expect(fake.data.get(PAGE_STORAGE_KEY)).toBe('{"v":1,"unit":"mm","paper":"a4","orient":"auto","fit":false}');
  });

  it('both keys present: the shared key wins on load, on every mount, in both tools', () => {
    const shared = '{"v":1,"unit":"in","paper":"legal","orient":"portrait","fit":false}';
    const fake = use({ [PLAIT]: PLAIT_MM_A4, [PAGE_STORAGE_KEY]: shared });
    for (const block of [ruling, plait, ruling, plait] as BlockType<unknown>[]) {
      expect(mountAndSave(block)).toEqual({ unit: 'in', paper: 'legal', orient: 'portrait', fit: false });
      expect(fake.data.get(PAGE_STORAGE_KEY)).toBe(shared);
    }
  });

  it('shared key present, no plait save: the plait’s first save is its defaults with the shared page fields', () => {
    const shared = '{"v":1,"unit":"mm","paper":"a3","orient":"landscape","fit":true}';
    const fake = use({ [PAGE_STORAGE_KEY]: shared });
    mountAndSave(plait);
    const defaultsResaved = corpus.cases.find((c) => c.blob === null)!.resaved;
    const expected = { ...(JSON.parse(defaultsResaved) as object), unit: 'mm', paper: 'a3', orient: 'landscape', fit: true };
    expect(fake.data.get(PLAIT)).toBe(JSON.stringify(expected));
  });

  it('shared key present, no plait save: the ruling never creates the plait key', () => {
    const fake = use({ [PAGE_STORAGE_KEY]: '{"v":1,"unit":"mm","paper":"a3","orient":"auto","fit":false}' });
    mountAndSave(ruling);
    mountAndSave(ruling);
    expect(fake.data.has(PLAIT)).toBe(false);
    expect(fake.writes.every(([k]) => k !== PLAIT)).toBe(true);
  });

  it('seeding falls through a garbage plait save to the ruling’s own record', () => {
    const fake = use({ [PLAIT]: 'not json', [RULING]: '{"v":1,"unit":"mm","paper":"tabloid","nib":2}' });
    expect(mountAndSave(ruling)).toMatchObject({ unit: 'mm', paper: 'tabloid' });
    expect(fake.data.get(PLAIT)).toBe('not json'); // left alone
  });

  it('seeding takes one record whole: a sparse plait save beats a fuller ruling save field by field (as built)', () => {
    // The plait record is a v1 object, so it is the seed; its missing fields take the defaults.
    expect(resolvePagePrefs(null, ['{"v":1,"unit":"mm"}', '{"v":1,"unit":"in","paper":"a4"}'])).toEqual({ ...PAGE_DEFAULTS, unit: 'mm' });
  });

  it('the prototype’s own key and other projects’ keys are never read', () => {
    const fake = use({ plaitGrid: '{"unit":"mm","paper":"a4"}', 'other:page': '{"v":1,"unit":"mm"}' });
    expect(mountAndSave(ruling)).toEqual(PAGE_DEFAULTS);
    expect(fake.reads.every((k) => k.startsWith('scribe-monk:'))).toBe(true);
  });

  it('storage that throws: defaults, and saving does not throw', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('SecurityError');
      },
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
    });
    expect(loadPagePrefs(SEEDS)).toEqual(PAGE_DEFAULTS);
    expect(() => savePagePrefs(PAGE_DEFAULTS)).not.toThrow();
  });

  it('localStorage missing entirely (ReferenceError on access): defaults, no throw', () => {
    vi.stubGlobal('localStorage', undefined);
    expect(loadPagePrefs(SEEDS)).toEqual(PAGE_DEFAULTS);
    expect(() => mountAndSave(ruling)).not.toThrow();
  });
});

describe('re-save corpus through the page-prefs split, in every visiting order', () => {
  it.each(table)('%s: seeded shared key = the plait record’s own page fields', (_n, c) => {
    const fake = use(c.blob === null ? {} : { [PLAIT]: c.blob });
    mountAndSave(ruling);
    expect(fake.data.get(PAGE_STORAGE_KEY)).toBe(serializePagePrefs(parseRecord(plait, c.blob).page));
    // the ruling visit never touches the plait key
    if (c.blob === null) expect(fake.data.has(PLAIT)).toBe(false);
    else expect(fake.data.get(PLAIT)).toBe(c.blob);
  });

  it.each(table)('%s: ruling first, then plait: the plait key gets main’s bytes', (_n, c) => {
    const fake = use(c.blob === null ? {} : { [PLAIT]: c.blob });
    mountAndSave(ruling);
    mountAndSave(plait);
    expect(fake.data.get(PLAIT)).toBe(c.resaved);
  });

  it.each(table)('%s: plait mounted again once the shared key exists: still main’s bytes, stable', (_n, c) => {
    const fake = use(c.blob === null ? {} : { [PLAIT]: c.blob });
    mountAndSave(plait);
    mountAndSave(plait);
    mountAndSave(ruling);
    mountAndSave(plait);
    expect(fake.data.get(PLAIT)).toBe(c.resaved2);
    expect(fake.data.get(PLAIT)).toBe(c.resaved);
  });

  it('the corpus re-save oracle is the record functions’ output (sanity link to resave-corpus.test.ts)', () => {
    for (const c of corpus.cases) expect(serializeRecord(plait, parseRecord(plait, c.blob)), c.name).toBe(c.resaved);
  });
});
