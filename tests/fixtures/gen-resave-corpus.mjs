/**
 * Generates tests/fixtures/resave-corpus.json: stored blobs and the exact
 * bytes main (d03c8c5, before blocks) re-saves for each, as
 * serializeSettings(parseSettings(blob)), plus main's second round trip.
 *
 * The blobs come from three places:
 *  - real old saves, written by the old code's own serializeSettings
 *    (43e885b = first port, prototype mm defaults; 219d983 = round-inch
 *    defaults, just before the sizing PR #4 merge),
 *  - sizing-era saves written by main itself,
 *  - hand-written odd blobs and seeded random mutations of valid ones.
 *
 * Never regenerate this from the branch under test: the expected bytes must
 * come from main's code. Usage (Node 22 needs the flag; 23.6+ doesn't):
 *
 *   git worktree add --detach ../wt-main d03c8c5
 *   git worktree add --detach ../wt-presizing 219d983
 *   git worktree add --detach ../wt-port 43e885b
 *   node --experimental-strip-types tests/fixtures/gen-resave-corpus.mjs ../wt-main ../wt-presizing ../wt-port
 */
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [mainDir, presizingDir, portDir] = process.argv.slice(2);
if (!portDir) throw new Error('usage: gen-resave-corpus.mjs <main> <presizing> <port>');
const load = (dir) => import(pathToFileURL(resolve(dir, 'src/core/settings.ts')).href);
const main = await load(mainDir);
const presizing = await load(presizingDir);
const port = await load(portDir);

/** @type {{ group: string; name: string; blob: string | null }[]} */
const inputs = [];
const add = (group, name, blob) => inputs.push({ group, name, blob });

// --- old v1 saves: what the old code itself wrote --------------------------------
const oldSave = (mod, patch) => mod.serializeSettings({ ...mod.DEFAULTS, ...patch });
for (const [label, mod] of [
  ['port 43e885b', port],
  ['pre-sizing 219d983', presizing],
]) {
  add('old v1', `${label}: defaults`, oldSave(mod, {}));
  add('old v1', `${label}: mm, A4, portrait, fit`, oldSave(mod, { unit: 'mm', paper: 'a4', orient: 'portrait', fit: true }));
  add('old v1', `${label}: rectangular tile, no shade`, oldSave(mod, { tw: 25, th: 12.5, cols: 6, rows: 3, shade: 'none' }));
  add('old v1', `${label}: zero cord`, oldSave(mod, { cord: 0 }));
  add('old v1', `${label}: cord at 98% of max`, oldSave(mod, { tw: 20, th: 20, cord: 0.98 * 14.142135623730951 }));
  add('old v1', `${label}: cord above 98%`, oldSave(mod, { tw: 20, th: 20, cord: 14 }));
  add('old v1', `${label}: cord at max`, oldSave(mod, { tw: 20, th: 20, cord: 14.142135623730951 }));
  add('old v1', `${label}: cord above max`, oldSave(mod, { tw: 20, th: 20, cord: 30 }));
  add('old v1', `${label}: 1x1 grid`, oldSave(mod, { cols: 1, rows: 1 }));
  add('old v1', `${label}: 200x200 grid`, oldSave(mod, { cols: 200, rows: 200, tw: 1, th: 1, cord: 0.3 }));
  add('old v1', `${label}: tiny tile`, oldSave(mod, { tw: 1e-6, th: 1e-6, cord: 1e-7 }));
  add('old v1', `${label}: huge tile`, oldSave(mod, { tw: 1e6, th: 1e6, cord: 1e5 }));
  add('old v1', `${label}: lights off`, oldSave(mod, { outline: false, tiles: false, shade: '235' }));
  add('old v1', `${label}: tabloid landscape`, oldSave(mod, { paper: 'tabloid', orient: 'landscape', shade: '165' }));
}

// --- sizing-era saves, written by main ------------------------------------------
const mainSave = (patch) => main.serializeSettings(main.parseSettings(JSON.stringify({ v: 1, ...main.DEFAULTS, ...patch })));
const sizing = {
  'tile mode, ratio cord, inches': {},
  'tile mode, fixed cord, mm': { unit: 'mm', cordMode: 'fixed', cord: 4 },
  'area mode, square lock, mm': { unit: 'mm', sizeBy: 'area', areaW: 200, areaH: 150, cols: 7, squareLock: true },
  'area mode, square lock, inches': { sizeBy: 'area', areaW: 6 * 25.4, areaH: 4 * 25.4, cols: 9, squareLock: true },
  'area mode, unlocked': { sizeBy: 'area', areaW: 180, areaH: 120, cols: 9, rows: 4, squareLock: false },
  'area mode, unlocked, fixed cord': { sizeBy: 'area', areaW: 100, areaH: 300, cols: 3, rows: 11, squareLock: false, cordMode: 'fixed', cord: 2.5 },
  'ratio 0': { cordRatio: 0 },
  'ratio 0.98': { cordRatio: 0.98 },
  'ratio 0.98, area mode': { sizeBy: 'area', areaW: 120, areaH: 80, cols: 6, squareLock: false, rows: 4, cordRatio: 0.98 },
  'fixed cord 0': { cordMode: 'fixed', cord: 0 },
  'fixed cord above max': { cordMode: 'fixed', cord: 50 },
  'square lock, area not a multiple': { sizeBy: 'area', areaW: 101, areaH: 37, cols: 7, squareLock: true },
  'area mode, A3 fit': { unit: 'mm', paper: 'a3', fit: true, sizeBy: 'area', areaW: 400, areaH: 280, cols: 12, squareLock: true },
};
for (const [name, patch] of Object.entries(sizing)) add('sizing era', name, mainSave(patch));

// --- odd and partial blobs ------------------------------------------------------
const D = JSON.parse(main.serializeSettings(main.DEFAULTS));
const j = (o) => JSON.stringify(o);
const odd = {
  null: null,
  'empty string': '',
  'whitespace': '   ',
  'not json': '{v:1}',
  'truncated json': j(D).slice(0, 40),
  'json null': 'null',
  'json number 1': '1',
  'json true': 'true',
  'json string': '"{\\"v\\":1}"',
  'json array': '[1,2]',
  'array with v': j(Object.assign([], { v: 1 })),
  'empty object': '{}',
  'only v': '{"v":1}',
  'v as string': j({ ...D, v: '1' }),
  'v 1.0': '{"v":1.0,"cols":3}',
  'v 0': j({ ...D, v: 0 }),
  'v 2': j({ ...D, v: 2 }),
  'v missing (prototype shape)': j({ tw: 20, th: 20, cols: 8, rows: 5, cord: 6, shade: '205', outline: true, tiles: true }),
  'v null': j({ ...D, v: null }),
  'all fields null': j(Object.fromEntries(Object.keys(D).map((k) => [k, k === 'v' ? 1 : null]))),
  'all fields strings': j(Object.fromEntries(Object.entries(D).map(([k, v]) => [k, k === 'v' ? 1 : String(v)]))),
  'numbers as strings': j({ ...D, tw: '20', cols: '4', cordRatio: '0.5' }),
  'NaN/Infinity strings': j({ ...D, tw: 'NaN', th: 'Infinity', cord: '-Infinity', areaW: 'NaN', cordRatio: 'NaN' }),
  'NaN literal (invalid json)': '{"v":1,"tw":NaN}',
  'Infinity via 1e999': '{"v":1,"tw":1e999,"th":-1e999,"cord":1e999,"areaW":1e999,"cordRatio":1e999}',
  'huge numbers': j({ v: 1, tw: 1e308, th: 1e308, cols: 200, rows: 200 }),
  'huge area': j({ v: 1, sizeBy: 'area', areaW: 1e308, areaH: 1e308, cols: 1, squareLock: true }),
  'max safe integer counts': j({ v: 1, cols: Number.MAX_SAFE_INTEGER, rows: 2 ** 53 }),
  'counts out of range': j({ v: 1, cols: 0, rows: 201 }),
  'counts fractional': j({ v: 1, cols: 2.5, rows: -3 }),
  'count 1.0e2': '{"v":1,"cols":1.0e2,"rows":2E1}',
  'tiny numbers': j({ v: 1, tw: Number.MIN_VALUE, th: 5e-324, cord: Number.MIN_VALUE }),
  'negative zero': '{"v":1,"cord":-0,"cordRatio":-0}',
  'negative sizes': j({ ...D, tw: -20, th: -1, areaW: -5, cord: -1, cordRatio: -0.1 }),
  'ratio just above 0.98': j({ ...D, cordRatio: 0.9800000000000001 }),
  'ratio 1': j({ ...D, cordRatio: 1 }),
  'missing sizing fields, cord at exactly 98%': j({ v: 1, tw: 20, th: 20, cord: 0.98 * 14.142135623730951 }),
  'missing sizing fields, area only': j({ v: 1, sizeBy: 'area' }),
  'missing cordMode only': j({ ...D, cordMode: undefined }),
  'missing cordRatio only, fixed': j({ ...D, cordMode: 'fixed', cord: 3, cordRatio: undefined }),
  'missing areaW only': j({ ...D, areaW: undefined, sizeBy: 'area' }),
  'extra unknown fields': j({ ...D, extra: 1, nested: { a: [1, 2] }, folio: true, block: 'plait' }),
  'legacy/prototype keys': j({ ...D, S: { tw: 3 }, plaitGrid: '{}', gap: 3, unitIn: true, version: 1 }),
  '__proto__ key': '{"v":1,"__proto__":{"cols":3},"rows":2}',
  'constructor and toString keys': '{"v":1,"constructor":1,"toString":2,"cols":3}',
  'duplicate keys (last wins)': '{"v":1,"cols":3,"cols":5}',
  'keys reversed': j(Object.fromEntries(Object.entries({ ...D, unit: 'mm', cols: 3 }).reverse())),
  'bool fields as 0/1': j({ ...D, outline: 0, tiles: 1, fit: 1, squareLock: 0 }),
  'enum case': j({ ...D, unit: 'MM', paper: 'A4', orient: 'Landscape', shade: 'None', sizeBy: 'Area', cordMode: 'Fixed' }),
  'shade as number': j({ ...D, shade: 205 }),
  'paper prototype names': j({ ...D, paper: 'Letter' }),
  'nested object fields': j({ ...D, tw: { mm: 20 }, cols: [4] }),
  'unicode and bom': '﻿' + j(D),
  'trailing garbage': j(D) + 'x',
  'deeply nested': '{"v":1,"x":' + '['.repeat(500) + ']'.repeat(500) + '}',
};
for (const [name, blob] of Object.entries(odd)) add('odd', name, blob);

// --- seeded random mutations of valid blobs --------------------------------------
function mulberry32(seed) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = mulberry32(0x5c1be);
const pick = (xs) => xs[Math.floor(rand() * xs.length)];
const VALUES = [
  null, true, false, 0, -0, 1, -1, 0.5, 0.98, 0.99, 2, 3, 7, 200, 201, 1.5, 1e-9, 1e9, 1e308, -1e308,
  Number.MIN_VALUE, Number.MAX_SAFE_INTEGER, '', 'x', 'mm', 'in', 'a4', 'letter', 'auto', 'portrait',
  'landscape', 'none', '205', '235', 'tile', 'area', 'ratio', 'fixed', [], {}, [1],
];
const bases = inputs.filter((c) => c.group !== 'odd').map((c) => JSON.parse(c.blob));
const keys = Object.keys(D);
for (let i = 0; i < 120; i++) {
  const o = { ...pick(bases) };
  const n = 1 + Math.floor(rand() * 4);
  const ops = [];
  for (let k = 0; k < n; k++) {
    const key = pick(keys.filter((x) => x !== 'v'));
    const r = rand();
    if (r < 0.2) {
      delete o[key];
      ops.push(`-${key}`);
    } else if (r < 0.5 && typeof o[key] === 'number') {
      o[key] = o[key] * pick([0, -1, 0.5, 2, 10, 1e-3, 1e3, 1 + 1e-12]);
      ops.push(`${key}*`);
    } else {
      o[key] = pick(VALUES);
      ops.push(`${key}=`);
    }
  }
  add('mutation', `#${i} ${ops.join(' ')}`, JSON.stringify(o));
}

// --- expected bytes from main -----------------------------------------------------
const cases = inputs.map(({ group, name, blob }) => {
  const resaved = main.serializeSettings(main.parseSettings(blob));
  const resaved2 = main.serializeSettings(main.parseSettings(resaved));
  return { group, name, blob, resaved, resaved2 };
});
const names = new Set();
for (const c of cases) {
  if (names.has(c.name)) throw new Error(`duplicate case name ${c.name}`);
  names.add(c.name);
}
const out = new URL('./resave-corpus.json', import.meta.url);
writeFileSync(
  out,
  JSON.stringify(
    {
      generatedFrom:
        'tests/fixtures/gen-resave-corpus.mjs; resaved/resaved2 = main d03c8c5 serializeSettings(parseSettings(blob)), once and twice. Old blobs written by 43e885b and 219d983.',
      storageKey: main.STORAGE_KEY,
      cases,
    },
    null,
    2,
  ) + '\n',
);
console.log(`${cases.length} cases -> ${out.pathname}`);
