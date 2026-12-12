/**
 * Complementary tests for the folio layers UI (PR #13), beside
 * e2e/folio-layers.spec.ts: moves with 1, 2 and 30 blocks (list = reverse of
 * storage, selection by identity and form values, exactly one save per
 * move); a fixed walk covering every case and a short seeded random walk of
 * moves, adds, deletes and selections against a reference model (list,
 * storage, selection and the drawn SVG); the delete
 * selection rule; a move that changes which ruling snaps (warnings and output,
 * then back byte for byte); hiding following order (then back byte for byte,
 * SVG and PDF); the keyboard; folio files after a reorder and files saved
 * before this PR; storage and output with no moves unchanged from main.
 *
 * Every block is identified by a unique rect x (page mm), which the rect
 * field shows when it is selected. The drawn-output oracle is the branch's
 * own pure code run in Node on what the page stored (folio-layers-helpers).
 * Every test fails on an uncaught page error or a console error.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { FOLIO_COPY as C, FOLIO_UI as UI } from '../src/core/folio-copy.ts';
import { folioLayout, MAX_BLOCKS, serializeFolio } from '../src/core/folio.ts';
import { folioSvg } from '../src/render/folio-output.ts';
import { folioLoadCorpus, mulberry32 } from '../tests/fixtures/folio-load-corpus.mjs';
import { folioOutputCorpus } from '../tests/fixtures/folio-output-corpus.mjs';
import {
  addBtn,
  countWrites,
  down,
  download,
  expectedSvg,
  expectedWarnings,
  expectListMatchesStorage,
  field,
  fo,
  list,
  lookup,
  MM_PAGE,
  nameOf,
  openFile,
  openFolio,
  parsed,
  remove,
  snapIndex,
  stablePdf,
  stored,
  storedBlocks,
  svgOf,
  up,
  watchErrors,
  writes,
  type StoredBlock,
} from './folio-layers-helpers.ts';

let errors: string[] = [];
test.beforeEach(async ({ page }) => {
  errors = [];
  watchErrors(page, errors);
  await countWrites(page);
});
test.afterEach(() => {
  expect(errors).toEqual([]);
});

/** A small ruling at a page rect; 3 mm high draws no lines (cheap), the nib is its form value. */
const rul = (x: number, y: number, nib = 2, w = 20, h = 3) => ({ type: 'ruling', anchor: 'page', rect: { x, y, w, h }, params: { nib } });
const xs = (blocks: StoredBlock[]) => blocks.map((b) => (b.rect === 'textblock' ? NaN : b.rect.x));

/** The selected block is the one with this rect x and nib: its rect field and its own form show them. */
async function expectSelectedIs(page: Page, x: number, nib?: number) {
  await expect(fo(page, 'x')).toHaveValue(String(x));
  if (nib !== undefined) await expect.poll(async () => parseFloat(await field(page, 'nib').inputValue())).toBeCloseTo(nib, 6);
}

/** Click Move up / Move down; exactly one folio write; then the model order (rect x, storage order) and the selection hold. */
async function moveAndCheck(page: Page, which: 'up' | 'down', order: number[], sel: number, nibOf?: (x: number) => number) {
  const i = order.indexOf(sel);
  const j = which === 'up' ? i + 1 : i - 1;
  [order[i], order[j]] = [order[j]!, order[i]!];
  const w0 = await writes(page);
  await (which === 'up' ? up(page) : down(page)).click();
  expect(await writes(page)).toBe(w0 + 1);
  expect(xs(await storedBlocks(page))).toEqual(order);
  await expectListMatchesStorage(page, order.indexOf(sel));
  await expectSelectedIs(page, sel, nibOf?.(sel));
}

// ---------------------------------------------------------------- moves with 1, 2 and 30 blocks

test('one block: both moves disabled; clicking them writes nothing', async ({ page }) => {
  await openFolio(page, { v: 1, blocks: [rul(30, 40)] });
  await expectListMatchesStorage(page, 0);
  await expect(up(page)).toBeDisabled();
  await expect(down(page)).toBeDisabled();
  const w0 = await writes(page);
  await up(page).click({ force: true });
  await down(page).click({ force: true });
  expect(await writes(page)).toBe(w0);
});

test('two blocks: down, up, and the ends; each move is one save, the selection follows by identity and form values', async ({ page }) => {
  await openFolio(page, { v: 1, blocks: [rul(10, 40, 1.5), rul(60, 40, 2.5)] });
  const nib = (x: number) => (x === 10 ? 1.5 : 2.5);
  const order = [10, 60];
  // Load selects the top layer (storage index 1), and writes nothing.
  await expectListMatchesStorage(page, 1);
  await expectSelectedIs(page, 60, 2.5);
  const w0 = await writes(page);
  expect(w0).toBe(0); // loading writes nothing
  await moveAndCheck(page, 'down', order, 60, nib);
  await moveAndCheck(page, 'up', order, 60, nib);
  await moveAndCheck(page, 'down', order, 60, nib);
  // Now select the other one (top) and move it down: selecting writes nothing.
  await list(page).nth(0).click();
  await expectSelectedIs(page, 10, 1.5);
  expect(await writes(page)).toBe(w0 + 3);
  await moveAndCheck(page, 'down', order, 10, nib);
});

test(`${MAX_BLOCKS} blocks: moves at the top, the bottom and the middle; disabled exactly at the ends`, async ({ page }) => {
  test.slow();
  const seed = Array.from({ length: MAX_BLOCKS }, (_, i) => rul(10 + i * 5, 20 + i * 8, 1 + i * 0.05));
  const nib = (x: number) => 1 + ((x - 10) / 5) * 0.05;
  const order = seed.map((b) => b.rect.x);
  await openFolio(page, { v: 1, blocks: seed });
  await expect(list(page)).toHaveCount(MAX_BLOCKS);
  await expectListMatchesStorage(page, MAX_BLOCKS - 1);
  for (const b of await addBtnAll(page)) await expect(b).toBeDisabled(); // at the cap

  // The top layer: down twice, up once.
  const top = order.at(-1)!;
  await moveAndCheck(page, 'down', order, top, nib);
  await moveAndCheck(page, 'down', order, top, nib);
  await moveAndCheck(page, 'up', order, top, nib);
  // The bottom layer: up, then down back to the end (disabled there).
  await list(page).nth(MAX_BLOCKS - 1).click();
  const bottom = order[0]!;
  await expectSelectedIs(page, bottom, nib(bottom));
  await expectListMatchesStorage(page, 0);
  await moveAndCheck(page, 'up', order, bottom, nib);
  await moveAndCheck(page, 'down', order, bottom, nib);
  await expect(down(page)).toBeDisabled();
  // The middle: up and down, the buttons stay enabled.
  await list(page).nth(15).click();
  const mid = order[MAX_BLOCKS - 1 - 15]!;
  await moveAndCheck(page, 'up', order, mid, nib);
  await moveAndCheck(page, 'down', order, mid, nib);
  await moveAndCheck(page, 'down', order, mid, nib);
  // Walk the middle block all the way to the top: Move up is disabled exactly on arrival.
  while (order.indexOf(mid) < MAX_BLOCKS - 1) {
    await expect(up(page)).toBeEnabled();
    await moveAndCheck(page, 'up', order, mid, nib);
  }
  await expect(up(page)).toBeDisabled();
  await expect(down(page)).toBeEnabled();
});
const addBtnAll = async (page: Page) => [addBtn(page, 'plait'), addBtn(page, 'ruling')];

// ---------------------------------------------------------------- walks against a model

/**
 * The SVG download's bytes, read in the page: the walks check the drawn output after every step, and
 * waiting for a real download event each time is what made the walk slow on CI. An init script wraps
 * URL.createObjectURL to keep each blob's text (as a promise), and turns the anchor click for a blob URL
 * into a no-op (no file is written). The download button builds the blob synchronously in its click
 * handler, so right after the click the blob is there and we await its text. Other tests keep using
 * the real download.
 */
type Blobs = { __blobs: Promise<string>[] };
const captureBlobs = (page: Page) =>
  page.addInitScript(() => {
    const w = window as unknown as Blobs;
    w.__blobs = [];
    const create = URL.createObjectURL.bind(URL);
    URL.createObjectURL = (b: Blob | MediaSource) => {
      if (b instanceof Blob) w.__blobs.push(b.text());
      return create(b);
    };
    const click = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function (this: HTMLAnchorElement) {
      if (this.download && this.href.startsWith('blob:')) return;
      click.call(this);
    };
  });
async function capturedSvg(page: Page): Promise<string> {
  const n = await page.evaluate(() => (window as unknown as Blobs).__blobs.length);
  await fo(page, 'dlSvg').click();
  expect(await page.evaluate(() => (window as unknown as Blobs).__blobs.length), 'one blob per SVG click').toBe(n + 1);
  return page.evaluate((i) => (window as unknown as Blobs).__blobs[i]!, n);
}

type WalkOp = { op: 'select'; k: number } | { op: 'up' | 'down' | 'delete' } | { op: 'add'; type: 'plait' | 'ruling' };

/**
 * Run ops against the page and a reference model of the stored blocks (each identified by its rect x).
 * After every op: the stored order, the list (reverse of storage), the selection (list entry, name,
 * rect field, Move up/down enabled exactly away from the ends) and the SVG download (the branch's own
 * code run on what was stored); every user edit is exactly one save, a selection or a disabled move none.
 * Returns the tag of each op as it was run, for the coverage checks.
 */
async function walk(page: Page, ops: WalkOp[] | ((model: readonly unknown[], step: number) => WalkOp), steps = Array.isArray(ops) ? ops.length : 0) {
  type M = { type: 'plait' | 'ruling'; x: number };
  // Blocks overlap on purpose (hiding happens); the SVG oracle handles it.
  const rect = (x: number) => ({ x, y: 10 + ((x * 7) % 150), w: 40, h: 25 });
  let next = 1;
  const model: M[] = [];
  const seed = [];
  for (let k = 0; k < 4; k++) {
    const m: M = { type: k % 2 ? 'plait' : 'ruling', x: next++ };
    model.push(m);
    seed.push({ type: m.type, anchor: 'text', rect: rect(m.x), params: m.type === 'plait' ? { tw: 6, th: 6, cols: 3, rows: 2, cord: 1.5 } : { nib: 2 } });
  }
  await captureBlobs(page);
  await openFolio(page, { v: 1, blocks: seed });
  let sel: number | null = model.at(-1)!.x; // load: the top layer

  const check = async (step: string) => {
    const blocks = await storedBlocks(page);
    expect(blocks.map((b) => [b.type, (b.rect as { x: number }).x]), step).toEqual(model.map((m) => [m.type, m.x]));
    const at = sel === null ? null : model.findIndex((m) => m.x === sel);
    await expectListMatchesStorage(page, at);
    if (sel !== null) await expect(fo(page, 'x'), step).toHaveValue(String(sel));
    if (!model.length) {
      await expect(fo(page, 'dlSvg')).toBeDisabled();
      return;
    }
    const text = (await stored(page))!;
    expect(await capturedSvg(page), step).toBe(expectedSvg(text));
  };
  await check('load');

  const tags: string[] = [];
  for (let step = 0; step < steps; step++) {
    const o = Array.isArray(ops) ? ops[step]! : ops(model, step);
    const i: number = sel === null ? -1 : model.findIndex((m) => m.x === sel);
    const n = model.length;
    const w0 = await writes(page);
    let tag: string;
    if (o.op === 'select') {
      // List position k = storage index n-1-k. Writes nothing.
      await list(page).nth(o.k).click();
      sel = model[n - 1 - o.k]!.x;
      tag = 'select';
      expect(await writes(page)).toBe(w0);
    } else if (o.op === 'up' || o.op === 'down') {
      const j = o.op === 'up' ? i + 1 : i - 1;
      const button = o.op === 'up' ? up(page) : down(page);
      if (i < 0 || j < 0 || j >= n) {
        expect(i, `step ${step}: ${o.op} with nothing selected`).toBeGreaterThanOrEqual(0);
        await expect(button).toBeDisabled();
        await button.click({ force: true });
        expect(await writes(page)).toBe(w0);
        tag = `${o.op} disabled at the ${o.op === 'up' ? 'top' : 'bottom'}`;
      } else {
        await button.click();
        [model[i], model[j]] = [model[j]!, model[i]!];
        expect(await writes(page)).toBe(w0 + 1);
        tag = j === n - 1 ? 'up to the top' : j === 0 ? 'down to the bottom' : `${o.op} in the middle`;
      }
    } else if (o.op === 'add') {
      expect(n, `step ${step}: add at the cap`).toBeLessThan(MAX_BLOCKS);
      const m: M = { type: o.type, x: next++ };
      await addBtn(page, m.type).click();
      model.push(m);
      sel = m.x; // a new block is the top layer and selected
      expect(await writes(page)).toBe(w0 + 1);
      for (const [f, v] of Object.entries(rect(m.x))) await fo(page, f).fill(String(v));
      await fo(page, 'list').click({ position: { x: 1, y: 1 } }); // blur the rect field
      tag = n ? `add ${o.type}` : `add ${o.type} to an empty folio`;
    } else {
      expect(i, `step ${step}: delete with nothing selected`).toBeGreaterThanOrEqual(0);
      await remove(page).click();
      model.splice(i, 1);
      // The layer below (next down the list), else the one above.
      sel = (model[i - 1] ?? model[i])?.x ?? null;
      expect(await writes(page)).toBe(w0 + 1);
      tag = n === 1 ? 'delete the last' : i === n - 1 ? 'delete the top' : i === 0 ? 'delete the bottom' : 'delete in the middle';
    }
    tags.push(tag);
    await check(`step ${step}: ${tag} → ${model.map((m) => m.x).join(',')} sel ${sel}`);
  }
  return tags;
}

/** Every kind of step the walks must cover; asserted, so a change to the sequence can't drop one quietly. */
const ALL_TAGS = [
  'select',
  'up in the middle',
  'up to the top',
  'up disabled at the top',
  'down in the middle',
  'down to the bottom',
  'down disabled at the bottom',
  'add plait',
  'add ruling',
  'add ruling to an empty folio',
  'delete the top',
  'delete in the middle',
  'delete the bottom',
  'delete the last',
];

test('a fixed walk of moves, adds, deletes and selections covers every case and matches a reference model (list, storage, selection, SVG)', async ({ page }) => {
  test.slow();
  const U = { op: 'up' } as const;
  const D = { op: 'down' } as const;
  const X = { op: 'delete' } as const;
  const sel = (k: number) => ({ op: 'select', k }) as const;
  const add = (type: 'plait' | 'ruling') => ({ op: 'add', type }) as const;
  // Storage order (bottom → top) after each op, by rect x; * = selected.
  const tags = await walk(page, [
    U, //           1 2 3 4*   (disabled at the top)
    D, //           1 2 4* 3
    D, //           1 4* 2 3
    D, //           4* 1 2 3   (to the bottom)
    D, //           4* 1 2 3   (disabled at the bottom)
    U, //           1 4* 2 3
    sel(0), //      1 4 2 3*
    D, //           1 4 3* 2
    U, //           1 4 2 3*   (to the top)
    add('plait'), // 1 4 2 3 5*
    add('ruling'), // 1 4 2 3 5 6*
    sel(5), //      1* 4 2 3 5 6
    U, //           4 1* 2 3 5 6
    X, //           4* 2 3 5 6 (in the middle: the layer below)
    X, //           2* 3 5 6   (the bottom: the one above)
    sel(0), //      2 3 5 6*
    X, //           2 3 5*     (the top)
    X, //           2 3*
    X, //           2*
    X, //           (empty)
    add('ruling'), // 7*
  ]);
  expect([...new Set(tags)].sort()).toEqual([...ALL_TAGS].sort());
});

test('a seeded random walk of 20 moves, adds, deletes and selections matches a reference model (list, storage, selection, SVG)', async ({ page }) => {
  test.slow();
  const rand = mulberry32(20261212);
  const tags = await walk(
    page,
    (model) => {
      const r = rand();
      if (!model.length) return { op: 'add', type: rand() < 0.5 ? 'plait' : 'ruling' };
      if (r < 0.25) return { op: 'select', k: Math.floor(rand() * model.length) };
      if (r < 0.5) return { op: 'up' };
      if (r < 0.75) return { op: 'down' };
      if (r < 0.875 && model.length < MAX_BLOCKS) return { op: 'add', type: rand() < 0.5 ? 'plait' : 'ruling' };
      return { op: 'delete' };
    },
    20,
  );
  // This seed's walk reaches every kind of step (the fixed walk covers each case; see ALL_TAGS).
  for (const kind of ['select', 'up ', 'down ', 'add ', 'delete ']) expect(tags.some((t) => t.startsWith(kind)), kind).toBe(true);
});

// ---------------------------------------------------------------- delete selection rule

test('delete: the top, the middle and the bottom; the selection goes to the layer below, else above; the last leaves nothing selected', async ({ page }) => {
  await openFolio(page, { v: 1, blocks: [rul(10, 20), rul(20, 40), rul(30, 60), rul(40, 80), rul(50, 100)] });
  const order = [10, 20, 30, 40, 50];
  const del = async (x: number, expectSel: number | null) => {
    await list(page).nth(order.length - 1 - order.indexOf(x)).click();
    await expectSelectedIs(page, x);
    const w0 = await writes(page);
    await remove(page).click();
    expect(await writes(page)).toBe(w0 + 1);
    order.splice(order.indexOf(x), 1);
    expect(xs(await storedBlocks(page))).toEqual(order);
    await expectListMatchesStorage(page, expectSel === null ? null : order.indexOf(expectSel));
    if (expectSel !== null) await expectSelectedIs(page, expectSel);
  };
  await del(50, 40); // the top: the layer below
  await del(20, 10); // the middle (list: 40, 30, 20, 10): the layer below
  await del(10, 30); // the bottom: none below, so the one above
  await del(40, 30); // the top again
  await del(30, null); // the last
  await expect(fo(page, 'err')).toHaveText('');
  await expect(fo(page, 'list')).toHaveText(UI.empty);
  await expect(fo(page, 'blockForm')).toBeEmpty();
  await expect(fo(page, 'dlSvg')).toBeDisabled();
  await expect(fo(page, 'dlPdf')).toBeDisabled();
  expect(await stored(page)).toBe(serializeFolio({ margins: { kind: 'canon' }, blocks: [] }));
});

// ---------------------------------------------------------------- the snap follows a move

test('a move changes which ruling snaps: the warning names the new one, the output changes; moving back is byte-identical', async ({ page }) => {
  // A plait in the outer margin (apart from both), then two rulings filling the text block with different nibs.
  const seed = {
    v: 1,
    blocks: [
      { type: 'plait', anchor: 'page', rect: { x: 175, y: 30, w: 20, h: 20 }, params: { sizeBy: 'tile', tw: 5, th: 5, cols: 3, rows: 3, cord: 1.5 } },
      { type: 'ruling', rect: 'textblock', params: { nib: 5 } },
      { type: 'ruling', rect: 'textblock', params: { nib: 2 } },
    ],
  };
  await openFolio(page, seed);
  const canonical = serializeFolio(parsed(JSON.stringify(seed)));
  const warns = () => fo(page, 'warn').locator('div').allTextContents();
  const nibAt = async (i: number | null) => (i === null ? null : (await storedBlocks(page))[i]!.params.nib);

  // Before: the nib-5 ruling (storage 1, "Ruling lines 2") snaps.
  const svg0 = await svgOf(page);
  expect(svg0).toBe(expectedSvg(canonical));
  expect(snapIndex(canonical)).toBe(1);
  await expect.poll(warns).toEqual(expectedWarnings(canonical));
  await expect(fo(page, 'warn')).toContainText(C.severalSnap(nameOf(1, 'ruling')));
  const pdf0 = stablePdf((await download(page, 'dlPdf')).bytes);
  const stats0 = await fo(page, 'stats').textContent();

  // The nib-2 ruling (the top, selected on load) down twice: now first in draw order, it snaps.
  await expect(fo(page, 'x')).toHaveValue('0'); // the selected 'textblock' ruling: its rect is shown from the text block
  await down(page).click();
  await down(page).click();
  const moved = (await stored(page))!;
  expect((await storedBlocks(page)).map((b) => b.params.nib ?? b.type)).toEqual([2, 'plait', 5]);
  expect(snapIndex(moved)).toBe(0);
  expect(await nibAt(snapIndex(moved))).toBe(2);
  await expect.poll(warns).toEqual(expectedWarnings(moved));
  await expect(fo(page, 'warn')).toContainText(C.severalSnap(nameOf(0, 'ruling')));
  await expect(fo(page, 'warn')).not.toContainText(C.severalSnap(nameOf(1, 'ruling')));
  await expect.poll(() => fo(page, 'stats').textContent()).not.toBe(stats0);
  const svg1 = await svgOf(page);
  expect(svg1).not.toBe(svg0);
  expect(svg1).toBe(expectedSvg(moved));

  // Back up twice: storage, SVG, PDF, warnings and stats as before, byte for byte.
  await up(page).click();
  await up(page).click();
  expect(await stored(page)).toBe(canonical);
  expect(await svgOf(page)).toBe(svg0);
  expect(stablePdf((await download(page, 'dlPdf')).bytes)).toBe(pdf0);
  await expect.poll(warns).toEqual(expectedWarnings(canonical));
  await expect(fo(page, 'stats')).toHaveText(stats0!);
});

// ---------------------------------------------------------------- hiding follows order

type Seg = [number, number, number, number];
/** Straight segments of the SVG's paths with this fill or stroke colour (M/L/Z). */
function segments(svg: string, attr: 'fill' | 'stroke', colour: string): Seg[] {
  const out: Seg[] = [];
  for (const m of svg.matchAll(/<path d="([^"]*)" fill="([^"]*)" stroke="([^"]*)"/g)) {
    if ((attr === 'fill' ? m[2] : m[3]) !== colour) continue;
    let start: [number, number] = [0, 0];
    let cur: [number, number] = [0, 0];
    for (const c of m[1]!.matchAll(/([MLZ])(?:(-?[\d.]+) (-?[\d.]+))?/g)) {
      if (c[1] === 'Z') {
        out.push([...cur, ...start]);
        cur = start;
        continue;
      }
      const p: [number, number] = [+c[2]!, +c[3]!];
      if (c[1] === 'M') start = p;
      else out.push([...cur, ...p]);
      cur = p;
    }
  }
  return out;
}
const inside = (segs: Seg[], b: { x: number; y: number; w: number; h: number }) =>
  segs.filter(([x0, y0, x1, y1]) => {
    const x = (x0 + x1) / 2;
    const y = (y0 + y1) / 2;
    return x > b.x + 0.01 && x < b.x + b.w - 0.01 && y > b.y + 0.01 && y < b.y + b.h - 0.01;
  }).length;
const GAPS = '#cdcdcd';
const LINES = '#969696';

test('hiding follows order: a page-filling plait under an offset ruling, Move down / Move up, then back byte-identical (SVG, PDF, storage)', async ({ page }) => {
  const plaitRect = { x: 10, y: 10, w: 195, h: 235 };
  const rulingRect = { x: 90, y: 30, w: 100, h: 100 };
  const seed = {
    v: 1,
    blocks: [
      { type: 'plait', anchor: 'page', rect: plaitRect, params: { sizeBy: 'area', areaW: 195, areaH: 235, squareLock: false, cols: 13, rows: 15 } },
      { type: 'ruling', anchor: 'page', rect: rulingRect, params: {} },
    ],
  };
  await openFolio(page, seed);
  const canonical = serializeFolio(parsed(JSON.stringify(seed)));
  const svgTop = await svgOf(page);
  expect(svgTop).toBe(expectedSvg(canonical));
  const pdfTop = stablePdf((await download(page, 'dlPdf')).bytes);
  // Ruling on top: no plait gap inside its rect, its lines whole.
  expect(inside(segments(svgTop, 'fill', GAPS), rulingRect)).toBe(0);
  const linesTop = segments(svgTop, 'stroke', LINES);
  expect(linesTop.length).toBeGreaterThan(5);
  await expect(fo(page, 'warn')).not.toContainText(C.hidden(nameOf(0, 'plait')));

  // Move the ruling (selected: the top) down: the plait hides it; the gaps under its rect come back.
  await down(page).click();
  const below = (await stored(page))!;
  const svgBelow = await svgOf(page);
  expect(svgBelow).toBe(expectedSvg(below));
  expect(segments(svgBelow, 'stroke', LINES)).toEqual([]);
  expect(inside(segments(svgBelow, 'fill', GAPS), rulingRect)).toBeGreaterThan(10);
  await expect(fo(page, 'warn')).toContainText(C.hidden(nameOf(0, 'ruling')));
  expect(stablePdf((await download(page, 'dlPdf')).bytes)).not.toBe(pdfTop);

  // And back: byte-identical to before.
  await up(page).click();
  expect(await stored(page)).toBe(canonical);
  expect(await svgOf(page)).toBe(svgTop);
  expect(stablePdf((await download(page, 'dlPdf')).bytes)).toBe(pdfTop);
  await expect(fo(page, 'warn')).not.toContainText(C.hidden(nameOf(0, 'ruling')));
});

// ---------------------------------------------------------------- keyboard

const activeFo = (page: Page) => page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset.fo ?? document.activeElement?.tagName ?? null);

/** Tab forward (at most 60 presses) until the focused element is [data-fo=f]. */
async function tabTo(page: Page, f: string) {
  for (let n = 0; n < 60; n++) {
    if ((await activeFo(page)) === f) return;
    await page.keyboard.press('Tab');
  }
  throw new Error(`Tab never reached ${f}`);
}

test('keyboard: Tab reaches Move up / Move down; Enter and Space move; focus stays on the button; the selection is exposed (aria-current)', async ({ page }) => {
  await openFolio(page, { v: 1, blocks: [rul(10, 20), rul(20, 40), rul(30, 60)] });
  const order = [10, 20, 30];
  // Select the bottom entry with the keyboard: focus it, Enter.
  await list(page).nth(2).focus();
  await page.keyboard.press('Enter');
  await expectListMatchesStorage(page, 0);
  // The selection is exposed to assistive tech: exactly one entry has aria-current="true" (no aria-pressed: it is not a toggle).
  await expect(list(page).nth(2)).toHaveAttribute('aria-current', 'true');
  await expect(fo(page, 'list').locator('[aria-current="true"]')).toHaveCount(1);

  await tabTo(page, 'moveUp');
  await page.keyboard.press('Enter');
  [order[0], order[1]] = [order[1]!, order[0]!];
  expect(xs(await storedBlocks(page))).toEqual(order);
  await expectListMatchesStorage(page, 1);
  expect(await activeFo(page)).toBe('moveUp'); // focus stays on the button after a move
  await expect(list(page).nth(1)).toHaveAttribute('aria-current', 'true');

  await tabTo(page, 'moveDown');
  await page.keyboard.press('Space');
  [order[0], order[1]] = [order[1]!, order[0]!];
  expect(xs(await storedBlocks(page))).toEqual(order);
  await expectListMatchesStorage(page, 0);
  // Move down is now disabled (the bottom): focus moves to Move up, not to the body.
  await expect(down(page)).toBeDisabled();
  expect(await activeFo(page)).toBe('moveUp');
  await expectSelectedIs(page, 10);
});

test('keyboard: after a move to the end disables the focused button, focus is not lost to the body', async ({ page }) => {
  // Regression (fixed in 7c0cece): focus used to drop to <body>; it now goes to the other move button.
  await openFolio(page, { v: 1, blocks: [rul(10, 20), rul(20, 40)] });
  await list(page).nth(1).focus();
  await page.keyboard.press('Enter');
  await tabTo(page, 'moveUp');
  await page.keyboard.press('Enter');
  await expect(up(page)).toBeDisabled();
  expect(await activeFo(page)).toBe('moveDown');
  // Space on it: back to the bottom, Move down now disabled, focus on Move up.
  await page.keyboard.press('Space');
  await expect(down(page)).toBeDisabled();
  expect(await activeFo(page)).toBe('moveUp');
  expect(xs(await storedBlocks(page))).toEqual([10, 20]);
});

// ---------------------------------------------------------------- folio files

test('file round trip after a reorder: the fresh page shows the same order, selects the top, same SVG and PDF', async ({ page, browser }) => {
  await openFolio(page, {
    v: 1,
    margins: { kind: 'equal', m: 25 },
    blocks: [
      { type: 'plait', anchor: 'page', rect: { x: 30, y: 30, w: 60, h: 60 }, params: { tw: 10, th: 10, cols: 6, rows: 6, cord: 2 } },
      { type: 'ruling', anchor: 'page', rect: { x: 60, y: 60, w: 100, h: 60 }, params: {} },
      { type: 'ruling', rect: 'textblock', params: { nib: 4 } },
    ],
  });
  // Reorder: the top (textblock ruling) to the bottom; then the plait (now in the middle) up.
  await down(page).click();
  await down(page).click();
  await list(page).nth(1).click();
  await up(page).click();
  const text = (await stored(page))!;
  expect((await storedBlocks(page)).map((b) => b.type)).toEqual(['ruling', 'ruling', 'plait']);
  const file = await download(page, 'saveFile');
  expect(file.bytes.toString('utf8')).toBe(text);
  const listA = await list(page).allTextContents();
  const svgA = await svgOf(page);
  const pdfA = stablePdf((await download(page, 'dlPdf')).bytes);

  const ctx = await browser.newContext();
  const fresh = await ctx.newPage();
  watchErrors(fresh, errors);
  await openFolio(fresh);
  await openFile(fresh, file.name, file.bytes);
  await expect(list(fresh)).toHaveText(listA);
  await expectListMatchesStorage(fresh, 2); // the top layer selected
  expect(await stored(fresh)).toBe(text);
  expect(await svgOf(fresh)).toBe(svgA);
  expect(stablePdf((await download(fresh, 'dlPdf')).bytes)).toBe(pdfA);
  await ctx.close();
});

test('folio files saved before this PR (main’s serializeFolio output) open unchanged: same bytes saved, top layer selected', async ({ page }) => {
  // Main's own re-serialized folios (tests/fixtures/folio-load-main.json, generated from f932b6b): valid ones with 2+ blocks.
  const golden = JSON.parse(readFileSync(new URL('../tests/fixtures/folio-load-main.json', import.meta.url), 'utf8')) as { cases: { folio: string }[] };
  const old = golden.cases
    .map((c) => c.folio)
    .filter((t) => {
      const f = parsed(t);
      const L = folioLayout(f, MM_PAGE, lookup);
      return f.blocks.length >= 2 && !L.errors.length && L.blocks.every((pb) => !pb.errors.length) && new Set(f.blocks.map((b) => b.type)).size === 2;
    })
    .slice(0, 3);
  expect(old.length).toBe(3);
  for (const [n, text] of old.entries()) {
    await openFolio(page);
    await openFile(page, `old-${n}.json`, text);
    await expectListMatchesStorage(page, parsed(text).blocks.length - 1);
    expect(await stored(page)).toBe(text); // opened = saved; the same bytes main wrote
    expect(await svgOf(page)).toBe(expectedSvg(text));
  }
});

// ---------------------------------------------------------------- no moves: unchanged from main

test('no moves: loading main’s outputs and saved folios through the UI gives main’s bytes (SVG hashes, storage)', async ({ page }) => {
  test.slow();
  // Output: cases of the layers corpus where nothing is hidden in part (as tests/folio-layers.test.ts), drawn by the page.
  const golden = JSON.parse(readFileSync(new URL('../tests/fixtures/folio-output-main.json', import.meta.url), 'utf8')) as { cases: { sha256: string; length: number }[] };
  const corpus = folioOutputCorpus();
  const sha = (s: string) => createHash('sha256').update(s).digest('hex');
  let checked = 0;
  for (const [n, { page: pg, folio: raw }] of corpus.entries()) {
    if (checked >= 8) break;
    const f = parsed(JSON.stringify(raw));
    const L = folioLayout(f, pg, lookup);
    if (L.errors.length || L.blocks.some((pb) => pb.errors.length)) continue;
    const svg = folioSvg(f, L, pg, 'file');
    if (sha(svg) !== golden.cases[n]!.sha256) continue; // a case with something hidden in part: not main's bytes by design
    await openFolio(page, raw, pg);
    const seededText = (await stored(page))!;
    const got = await svgOf(page);
    expect({ n, sha256: sha(got), length: got.length }).toEqual({ n, ...golden.cases[n] });
    expect(await stored(page)).toBe(seededText); // loading wrote nothing
    checked++;
  }
  expect(checked).toBeGreaterThanOrEqual(3);

  // Storage: a no-op move pair (up then down, or down then up) re-saves exactly what main re-saves.
  const loadGolden = JSON.parse(readFileSync(new URL('../tests/fixtures/folio-load-main.json', import.meta.url), 'utf8')) as { cases: { folio: string }[] };
  const texts = folioLoadCorpus();
  let saved = 0;
  for (const [n, text] of texts.entries()) {
    if (saved >= 4) break;
    const want = loadGolden.cases[n]!.folio;
    const f = parsed(want);
    const L = folioLayout(f, MM_PAGE, lookup);
    if (f.blocks.length < 2 || L.errors.length || L.blocks.some((pb) => pb.errors.length)) continue;
    await openFolio(page, text);
    await expect(list(page)).toHaveCount(f.blocks.length);
    await down(page).click();
    await up(page).click();
    expect(await stored(page), `case ${n}`).toBe(want);
    saved++;
  }
  expect(saved).toBe(4);
});
