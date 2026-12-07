/**
 * Shared page settings (scribe-monk:page:v1): seeded from an old plait save
 * so nobody's unit or paper changes, then they win; the plait record keeps
 * mirroring them on plait saves (so older code still reads them); the ruling
 * never writes the plait key. Old plait saves still re-save and lay out exactly
 * as main did when the shared key is seeded from them.
 */
import { readFileSync } from 'node:fs';
import { plait } from '../src/blocks/plait.ts';
import { ruling } from '../src/blocks/ruling.ts';
import type { BlockType } from '../src/core/block.ts';
import { PAGE_DEFAULTS } from '../src/core/page.ts';
import { PAGE_STORAGE_KEY, parseRecord, resolvePagePrefs, serializePagePrefs, serializeRecord, storageKey } from '../src/core/record.ts';
import { routeFor, routeHash } from '../src/core/route.ts';
import { blockLayout } from '../src/render/block-output.ts';
import { loadPagePrefs, loadRecord, savePagePrefs, saveRecord } from '../src/ui/storage.ts';

const PLAIT = 'scribe-monk:plait:v1';
const RULING = 'scribe-monk:ruling:v1';
const SEEDS = [plait, ruling];

const corpus = JSON.parse(readFileSync(new URL('./fixtures/resave-corpus.json', import.meta.url), 'utf8')) as {
  cases: { group: string; name: string; blob: string | null; resaved: string }[];
};
const table = corpus.cases.map((c) => [`${c.group}: ${c.name}`, c] as const);

function fakeStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  const writes: [string, string][] = [];
  const store = {
    getItem: (k: string) => (data.has(k) ? data.get(k)! : null),
    setItem: (k: string, v: string) => {
      writes.push([k, v]);
      data.set(k, String(v));
    },
  };
  return { store, data, writes };
}

/** What the tool page does on load and on every render: page prefs, the block's params, save both. */
function mountAndSave<P>(block: BlockType<P>) {
  const page = loadPagePrefs(SEEDS);
  const { params } = loadRecord(block);
  savePagePrefs(page);
  saveRecord(block, { page, params });
  return page;
}

afterEach(() => vi.unstubAllGlobals());

describe('resolvePagePrefs', () => {
  const plaitMmA4 = '{"v":1,"unit":"mm","paper":"a4","orient":"portrait","fit":true,"tw":10}';

  it('no shared key: seeded from the plait save', () => {
    expect(resolvePagePrefs(null, [plaitMmA4, null])).toEqual({ unit: 'mm', paper: 'a4', orient: 'portrait', fit: true });
  });

  it('nothing saved anywhere: the defaults (inches, Letter)', () => {
    expect(resolvePagePrefs(null, [null, null])).toEqual(PAGE_DEFAULTS);
  });

  it('the shared key wins once it exists', () => {
    const shared = serializePagePrefs({ unit: 'in', paper: 'a3', orient: 'auto', fit: false });
    expect(resolvePagePrefs(shared, [plaitMmA4])).toEqual({ unit: 'in', paper: 'a3', orient: 'auto', fit: false });
  });

  it('a shared key that is not a v1 object is ignored; one with a bad field defaults that field', () => {
    expect(resolvePagePrefs('garbage', [plaitMmA4]).paper).toBe('a4');
    expect(resolvePagePrefs('{"v":2,"unit":"in"}', [plaitMmA4]).unit).toBe('mm');
    expect(resolvePagePrefs('{"v":1,"unit":"cm","paper":"a3"}', [plaitMmA4])).toEqual({ ...PAGE_DEFAULTS, paper: 'a3' });
  });

  it('seeds from the first tool record that is a v1 object', () => {
    const rulingMm = '{"v":1,"unit":"mm","paper":"legal"}';
    expect(resolvePagePrefs(null, ['not json', rulingMm]).paper).toBe('legal');
    expect(resolvePagePrefs(null, [plaitMmA4, rulingMm]).paper).toBe('a4');
  });

  it('serializes as { v, unit, paper, orient, fit }', () => {
    expect(serializePagePrefs({ fit: true, orient: 'landscape', paper: 'a4', unit: 'mm' })).toBe(
      '{"v":1,"unit":"mm","paper":"a4","orient":"landscape","fit":true}',
    );
  });
});

describe('migration from a plait-only save', () => {
  it.each(table)('%s: the plait page re-saves main’s bytes and lays out the same', (_n, c) => {
    const fake = fakeStorage(c.blob === null ? {} : { [PLAIT]: c.blob });
    vi.stubGlobal('localStorage', fake.store);
    const page = mountAndSave(plait);
    expect(fake.data.get(PLAIT)).toBe(c.resaved);
    // The seeded page settings are the plait record's own, so the drawing is unchanged.
    const own = parseRecord(plait, c.blob);
    expect(page).toEqual(own.page);
    expect(blockLayout(plait, own.params, page)).toEqual(blockLayout(plait, own.params, own.page));
    expect(resolvePagePrefs(fake.data.get(PAGE_STORAGE_KEY)!, [])).toEqual(own.page);
  });

  it('an old save’s unit and paper carry over to the ruling tab', () => {
    const fake = fakeStorage({ [PLAIT]: '{"v":1,"unit":"mm","paper":"a4","tw":20,"th":20,"cols":3,"rows":3,"cord":5}' });
    vi.stubGlobal('localStorage', fake.store);
    const page = mountAndSave(ruling);
    expect(page).toMatchObject({ unit: 'mm', paper: 'a4' });
    expect(fake.data.get(PAGE_STORAGE_KEY)).toBe('{"v":1,"unit":"mm","paper":"a4","orient":"auto","fit":false}');
  });
});

describe('the plait key mirrors the shared settings on plait saves only', () => {
  // Deliberate change from step 1's re-save test: once page:v1 exists, the plait
  // record is re-saved with the shared page fields, not its own.
  it('plait save: page fields come from the shared key, in the plait’s record order', () => {
    const c = corpus.cases.find((x) => x.name === 'area mode, square lock, mm')!;
    const shared = '{"v":1,"unit":"in","paper":"a3","orient":"landscape","fit":true}';
    const fake = fakeStorage({ [PLAIT]: c.blob!, [PAGE_STORAGE_KEY]: shared });
    vi.stubGlobal('localStorage', fake.store);
    mountAndSave(plait);
    const expected = { ...(JSON.parse(c.resaved) as object), unit: 'in', paper: 'a3', orient: 'landscape', fit: true };
    expect(fake.data.get(PLAIT)).toBe(JSON.stringify(expected));
    expect(Object.keys(JSON.parse(fake.data.get(PLAIT)!) as object)).toEqual(Object.keys(JSON.parse(c.resaved) as object));
    expect(fake.data.get(PAGE_STORAGE_KEY)).toBe(shared);
  });

  it('ruling save: writes the shared key and its own record, never the plait key', () => {
    const plaitBlob = '{"v":1,"unit":"mm","paper":"a4","tw":20}';
    const fake = fakeStorage({ [PLAIT]: plaitBlob, [PAGE_STORAGE_KEY]: '{"v":1,"unit":"in","paper":"letter","orient":"auto","fit":false}' });
    vi.stubGlobal('localStorage', fake.store);
    mountAndSave(ruling);
    expect(fake.writes.map(([k]) => k)).toEqual([PAGE_STORAGE_KEY, RULING]);
    expect(fake.data.get(PLAIT)).toBe(plaitBlob);
    expect(fake.data.get(RULING)).toBe(serializeRecord(ruling, { page: { ...PAGE_DEFAULTS }, params: ruling.defaults() }));
  });

  it('once page:v1 exists it is the only source: a tool record’s own page fields are never read back, on either tab', () => {
    const shared = '{"v":1,"unit":"in","paper":"letter","orient":"auto","fit":false}';
    const rulingMm = serializeRecord(ruling, { page: { unit: 'mm', paper: 'a4', orient: 'landscape', fit: true }, params: ruling.defaults() });
    const plaitMm = '{"v":1,"unit":"mm","paper":"a3","tw":20}';
    const fake = fakeStorage({ [PAGE_STORAGE_KEY]: shared, [RULING]: rulingMm, [PLAIT]: plaitMm });
    vi.stubGlobal('localStorage', fake.store);
    const expected = { unit: 'in', paper: 'letter', orient: 'auto', fit: false };
    expect(mountAndSave(ruling)).toEqual(expected);
    expect(mountAndSave(plait)).toEqual(expected);
    // Both records now mirror page:v1 (for rollback); page:v1 itself is unchanged.
    expect(JSON.parse(fake.data.get(RULING)!)).toMatchObject(expected);
    expect(JSON.parse(fake.data.get(PLAIT)!)).toMatchObject(expected);
    expect(fake.data.get(PAGE_STORAGE_KEY)).toBe(shared);
  });

  it('each tool keeps its own params', () => {
    const fake = fakeStorage();
    vi.stubGlobal('localStorage', fake.store);
    saveRecord(ruling, { page: PAGE_DEFAULTS, params: { ...ruling.defaults(), nib: 2 } });
    mountAndSave(plait);
    expect(loadRecord(ruling).params.nib).toBe(2);
    expect(storageKey(plait)).toBe(PLAIT);
  });
});

describe('routes', () => {
  const types = ['plait', 'ruling'];
  it.each([
    ['', 'plait'],
    ['#/plait', 'plait'],
    ['#/ruling', 'ruling'],
    ['#/nope', 'plait'],
    ['#ruling', 'plait'],
    ['#/ruling/x', 'plait'],
    ['#/', 'plait'],
  ])('%j → %s', (hash, type) => {
    expect(routeFor(hash, types)).toBe(type);
  });

  it('routeHash is what routeFor reads', () => {
    for (const t of types) expect(routeFor(routeHash(t), types)).toBe(t);
  });
});
