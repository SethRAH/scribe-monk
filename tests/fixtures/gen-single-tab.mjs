/**
 * Generates tests/fixtures/single-tab-main.json: what main (00a07ee, before
 * the folio) outputs on the single-block tabs for seeded random saved
 * records, so tests/single-tab-parity.test.ts can check PR #9 left those tabs
 * byte-identical. For each case: the stored blob, main's re-save bytes, the
 * page settings, the SVG file and the recorded jsPDF calls (SHA-256), the
 * caption, filename, stats parts and (plait) too-big warning. Plus
 * resolvePagePrefs / serializePagePrefs over random combinations of stored
 * keys.
 *
 * Never regenerate this from the branch under test: the expected output must
 * come from main's code. Usage (Node 22 needs the flag; 23.6+ doesn't):
 *
 *   git worktree add --detach ../wt-main 00a07ee
 *   (link or install node_modules in ../wt-main)
 *   node --experimental-strip-types tests/fixtures/gen-single-tab.mjs ../wt-main
 */
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [mainDir] = process.argv.slice(2);
if (!mainDir) throw new Error('usage: gen-single-tab.mjs <main worktree>');
const load = (p) => import(pathToFileURL(resolve(mainDir, p)).href);
const { plait } = await load('src/blocks/plait.ts');
const { ruling } = await load('src/blocks/ruling.ts');
const record = await load('src/core/record.ts');
const out = await load('src/render/block-output.ts');

/** mulberry32, as in the other seeded tests. */
function mulberry32(seed) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = mulberry32(20261206);
const pick = (xs) => xs[Math.floor(rand() * xs.length)];
const r = (lo, hi) => +(lo + rand() * (hi - lo)).toFixed(pick([0, 1, 2, 3, 6]));

const page = () => ({ unit: pick(['mm', 'in']), paper: pick(['letter', 'a4', 'legal', 'a3', 'tabloid']), orient: pick(['auto', 'portrait', 'landscape']), fit: rand() < 0.5 });

function plaitBlob() {
  const rec = { v: 1, ...page() };
  if (rand() < 0.5) {
    Object.assign(rec, { tw: r(3, 40), th: r(3, 40), cols: Math.ceil(rand() * 14), rows: Math.ceil(rand() * 14), cord: r(0.2, 6) });
  } else {
    Object.assign(rec, { sizeBy: 'area', areaW: r(20, 400), areaH: r(20, 400), cols: Math.ceil(rand() * 14), rows: Math.ceil(rand() * 14), squareLock: rand() < 0.5 });
  }
  if (rand() < 0.5) Object.assign(rec, { cordMode: 'ratio', cordRatio: r(0.05, 0.95) });
  Object.assign(rec, { shade: pick(['235', '205', '165', 'none']), outline: rand() < 0.5, tiles: rand() < 0.5 });
  if (rand() < 0.15) rec.tw = pick([0, -1, 'x', 1e308, null]); // invalid field: default
  return JSON.stringify(rec);
}

function rulingBlob() {
  const rec = { v: 1, ...page(), nib: r(0.2, 8), xNibs: r(1, 8), ascNibs: r(0.5, 5), descNibs: r(0.5, 5), interlineNibs: r(0, 10) };
  for (const k of ['showAsc', 'showDesc', 'slant', 'bounds', 'ladder']) rec[k] = rand() < 0.5;
  Object.assign(rec, { slantAngle: r(0, 60), slantSpacing: r(1, 40), lineStyle: pick(['thin', 'bold']) });
  if (rand() < 0.15) rec.nib = pick([0, -1, 'x', 1e308, null, 30]);
  return JSON.stringify(rec);
}

/** SVG and PDF output are compared by SHA-256 (of the SVG string, of JSON.stringify(recorded calls)) to keep the fixture small. */
const sha = (s) => createHash('sha256').update(s).digest('hex');

function recorder() {
  const calls = [];
  return new Proxy({ calls }, { get: (t, k) => (k === 'calls' ? t.calls : (...a) => void calls.push([k, ...a])) });
}

function run(block, blob) {
  const saved = record.parseRecord(block, blob);
  const p = saved.params;
  const pg = saved.page;
  const L = out.blockLayout(block, p, pg);
  const box = out.layoutBox(L);
  const rec = recorder();
  out.blockPdf(block, p, pg, (opts) => {
    rec.calls.push(['new', opts]);
    return rec;
  });
  return {
    type: block.type,
    blob,
    resaved: record.serializeRecord(block, saved),
    page: pg,
    errors: block.validate(p, pg.unit),
    svg: sha(out.blockSvg(block, p, box, 'file')),
    pdf: sha(JSON.stringify(rec.calls)),
    caption: block.caption(p, pg.unit, box),
    filename: block.filename(p, pg.unit, 'pdf'),
    stats: block.statsLines(p, L, pg.unit),
    tooBig: block.sizing === 'intrinsic' ? block.tooBig(p, L.availW, L.availH, pg.unit) : null,
  };
}

const cases = [];
cases.push(run(plait, null), run(ruling, null));
for (let i = 0; i < 40; i++) cases.push(run(plait, plaitBlob()));
for (let i = 0; i < 40; i++) cases.push(run(ruling, rulingBlob()));

const prefBlobs = [null, '', '{', '[]', '{"v":2,"unit":"mm"}', '{"v":1}', '{"v":1,"unit":"mm","paper":"a3","orient":"landscape","fit":true}', '{"v":1,"unit":"cm","paper":"a5","orient":"sideways","fit":"yes"}', '{"v":1,"unit":"in","paper":"legal"}'];
const prefs = [];
for (let i = 0; i < 60; i++) {
  const keys = [pick(prefBlobs), pick(prefBlobs), pick(prefBlobs)];
  const resolved = record.resolvePagePrefs(keys[0], [keys[1], keys[2]]);
  prefs.push({ keys, resolved, serialized: record.serializePagePrefs(resolved) });
}

writeFileSync(new URL('./single-tab-main.json', import.meta.url), JSON.stringify({ source: 'main 00a07ee', cases, prefs }) + '\n');
console.log(`${cases.length} cases, ${prefs.length} prefs`);
