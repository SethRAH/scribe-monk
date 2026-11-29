import { COPY } from '../src/core/copy.ts';
import { maxCord } from '../src/core/plait.ts';
import { resolveSettings } from '../src/core/sizing.ts';
import { fmt } from '../src/core/units.ts';
import { DEFAULTS, parseSettings, serializeSettings, STORAGE_KEY, validateSettings, type Settings } from '../src/core/settings.ts';

describe('settings (schema v1)', () => {
  it('uses the namespaced key', () => {
    expect(STORAGE_KEY).toBe('scribe-monk:plait:v1');
  });

  it('defaults are inches + Letter with round inch sizes', () => {
    expect(DEFAULTS.unit).toBe('in');
    expect(fmt(DEFAULTS.tw, 'in')).toBe('0.75');
    expect(fmt(DEFAULTS.th, 'in')).toBe('0.75');
    expect(fmt(DEFAULTS.cord, 'in')).toBe('0.25');
    expect(DEFAULTS.paper).toBe('letter');
    expect(validateSettings({ ...DEFAULTS })).toEqual([]);
  });

  it.each([null, '', 'not json', '42', '"str"', '[]', 'null', '{}', '{"v":2,"tw":5}', '{"tw":5}'])(
    'falls back to defaults for %j',
    (raw) => {
      expect(parseSettings(raw)).toEqual(DEFAULTS);
    },
  );

  it('round-trips valid settings', () => {
    const s: Settings = resolveSettings({
      unit: 'mm',
      tw: 12.5,
      th: 30,
      cols: 200,
      rows: 1,
      cord: 0,
      shade: 'none',
      outline: false,
      tiles: false,
      paper: 'tabloid',
      orient: 'landscape',
      fit: true,
      sizeBy: 'tile',
      areaW: 2500,
      areaH: 30,
      squareLock: false,
      cordMode: 'fixed',
      cordRatio: 0,
    });
    expect(parseSettings(serializeSettings(s))).toEqual(s);
    const area: Settings = resolveSettings({ ...s, sizeBy: 'area', areaW: 200, areaH: 150, cols: 7, squareLock: true, cordMode: 'ratio', cordRatio: 0.5 });
    expect(parseSettings(serializeSettings(area))).toEqual(area);
  });

  it.each<[keyof Settings, unknown]>([
    ['unit', 'cm'],
    ['tw', 0],
    ['tw', -3],
    ['tw', '20'],
    ['th', null],
    ['cols', 0],
    ['cols', 201],
    ['cols', 2.5],
    ['rows', '5'],
    ['cord', -1],
    ['cord', null],
    ['shade', 205],
    ['shade', 'pink'],
    ['outline', 'true'],
    ['tiles', 1],
    ['paper', 'b5'],
    ['paper', 'toString'],
    ['orient', 'sideways'],
    ['fit', null],
    ['sizeBy', 'page'],
    ['squareLock', 'yes'],
  ])('invalid %s=%j falls back to its default, keeps the rest', (key, bad) => {
    const good = resolveSettings({ ...DEFAULTS, unit: 'mm' as const, tw: 15, cols: 3, fit: true, cordMode: 'fixed' });
    const raw = JSON.stringify({ v: 1, ...good, [key]: bad });
    expect(parseSettings(raw)).toEqual(resolveSettings({ ...good, [key]: DEFAULTS[key] }));
  });

  it.each<[keyof Settings, unknown]>([
    ['areaW', 0],
    ['areaH', null],
    ['cordRatio', 0.99],
    ['cordRatio', -0.1],
    ['cordMode', 'thick'],
  ])('invalid %s=%j is derived from the saved drawing, not the defaults', (key, bad) => {
    const good = resolveSettings({ ...DEFAULTS, unit: 'mm' as const, tw: 15, th: 10, cols: 3, rows: 4, cord: 3, cordMode: 'fixed' });
    const s = parseSettings(JSON.stringify({ v: 1, ...good, [key]: bad }));
    expect(s).toMatchObject({ tw: 15, th: 10, cols: 3, rows: 4, areaW: 45, areaH: 40 });
    expect(s.cord).toBe(3);
    if (key === 'cordRatio') expect(s.cordRatio).toBeCloseTo(3 / maxCord(15, 10), 12);
  });

  it('ignores unknown fields', () => {
    expect(parseSettings(JSON.stringify({ v: 1, evil: '<script>' }))).toEqual(DEFAULTS);
  });

  it('validation messages match the prototype (tile size, fixed cord)', () => {
    const T = { ...DEFAULTS, cordMode: 'fixed' as const };
    expect(validateSettings({ ...T, tw: 0 })).toEqual(['Tile width and height must be greater than zero.']);
    expect(validateSettings({ ...T, cols: 0 })).toEqual(['Tiles across and down must be whole numbers from 1 to 200.']);
    expect(validateSettings({ ...T, cord: -1 })).toEqual(['Cord thickness can’t be negative.']);
    expect(validateSettings({ ...T, unit: 'mm', tw: 20, th: 20, cord: 100 })).toEqual([
      'Cord is too thick for this tile — the gaps vanish at 14.14 mm.',
    ]);
  });

  it('area mode and ratio mode messages name fields editable there', () => {
    const A = resolveSettings({ ...DEFAULTS, unit: 'mm', sizeBy: 'area', areaW: 200, areaH: 150, cols: 10 });
    expect(validateSettings(A)).toEqual([]);
    expect(validateSettings({ ...A, areaW: NaN })).toEqual([COPY.areaSizePositive]);
    expect(validateSettings({ ...A, cols: 0 })).toEqual([COPY.colsRange]);
    expect(validateSettings({ ...A, squareLock: false, rows: 0 })).toEqual([COPY.countsRange]);
    // rows is derived (read-only) under the square lock, so it never errors there
    expect(validateSettings({ ...A, rows: 0 })).toEqual([]);
    expect(validateSettings({ ...A, cordMode: 'fixed', cord: 100 })).toEqual([COPY.cordTooThickArea(maxCord(20, 20), 'mm')]);
    expect(validateSettings({ ...A, cordRatio: 0.99 })).toEqual([COPY.cordRatioRange]);
    expect(validateSettings({ ...A, cordRatio: 0.98 })).toEqual([]);
    for (const e of [COPY.areaSizePositive, COPY.colsRange, COPY.cordTooThickArea(1, 'mm')]) expect(e).not.toMatch(/tile width|reduce tiles/i);
  });

  it('defaults are proportional cord, tile mode, square lock on', () => {
    expect(DEFAULTS.cordMode).toBe('ratio');
    expect(DEFAULTS.sizeBy).toBe('tile');
    expect(DEFAULTS.squareLock).toBe(true);
    expect(resolveSettings(DEFAULTS)).toEqual(DEFAULTS);
  });
});
