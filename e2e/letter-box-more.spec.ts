/**
 * Complementary letter box UI tests (PR #17), beside e2e/letter-box.spec.ts:
 * what that spec does not check.
 *
 * - The owner's example, seeded: exact snap to lines 1..k from the ruling's guides, the stored rect unchanged
 *   (in storage and in the fields) while the placed one differs, the whole note text, the placed size read-only,
 *   no ruling line on the outline's edges, the preview's selected outline at the placed rect.
 * - Follows after a reorder and after deletes, down to Free: note, preview outline, SVG and warnings agree each step.
 * - Free: plain labelled, editable x/y/w/h that move the box; off snaps again with the stored rect kept; an anchor
 *   change in both states; persists through a reload.
 * - A hanging box: exactly which plait tiles are gone, and undoing the hang gives the same SVG bytes.
 * - #/initial with hostile counts (0, negative, empty / NaN, fractional, huge start line): errors shown, downloads
 *   off, no page or console errors.
 * - Fill text block: off for the letter box (also one loaded with a 'textblock' rect), on and working for the others.
 * - Two tabs in one context: edits, Free, reorder, delete follow; rapid alternating edits converge without a loop.
 * - Keyboard only: add, Free, fields, reorder, delete; focus never falls to <body>.
 * - Folio files: Follows and Free boxes round-trip (SVG, PDF, storage, form, notes); a file from before PR 2 opens.
 *
 * The oracle is the branch's pure code on what the page stored. Wording comes from the copy modules.
 * Every test fails on an uncaught page error or a console error.
 *
 * Page settings: mm, Letter, auto (portrait): 215.9 × 279.4 mm.
 */
import { readFile } from 'node:fs/promises';
import { expect, test, type BrowserContext, type Locator, type Page } from '@playwright/test';
import { initial } from '../src/blocks/initial.ts';
import { plait } from '../src/blocks/plait.ts';
import { ruling } from '../src/blocks/ruling.ts';
import type { BlockType } from '../src/core/block.ts';
import { FOLIO_COPY as C, FOLIO_UI as UI } from '../src/core/folio-copy.ts';
import { folioLayout, folioWarnings, lookupIn, parseFolio, type FolioLayout, type PlacedBlock, type Rect } from '../src/core/folio.ts';
import { INITIAL_COPY } from '../src/core/initial-copy.ts';
import type { InitialParams } from '../src/core/initial-params.ts';
import type { PageSettings } from '../src/core/page.ts';
import type { PlaitBlockParams } from '../src/core/plait-params.ts';
import type { RulingParams } from '../src/core/ruling-params.ts';
import { folioPreviewSvg, folioSvg } from '../src/render/folio-output.ts';

const FOLIO = 'scribe-monk:folio:v1';
const PAGE = 'scribe-monk:page:v1';
const MM: PageSettings = { unit: 'mm', paper: 'letter', orient: 'auto', fit: false };
const lookup = lookupIn([plait, ruling, initial] as BlockType<unknown>[]);
const TAB: Record<string, string> = { plait: plait.tab, ruling: ruling.tab, initial: initial.tab };
const nm = (i: number, type: string) => C.name(i, TAB[type]!);

let errors: string[] = [];
const watch = (p: Page) => {
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
};
test.beforeEach(({ context }) => {
  errors = [];
  context.on('page', watch);
});
test.afterEach(() => {
  expect(errors).toEqual([]);
});

const tool = (page: Page, f: string) => page.locator(`#blockForm [data-f="${f}"]`);
const fo = (page: Page, f: string) => page.locator(`main[data-shell="folio"] [data-fo="${f}"]`);
const field = (page: Page, f: string) => fo(page, 'blockForm').locator(`[data-f="${f}"]`);
const list = (page: Page) => fo(page, 'list').getByRole('button');
const entry = (page: Page, name: string) => fo(page, 'list').getByRole('button', { name, exact: true });
const addBtn = (page: Page, type: string) => page.getByRole('button', { name: UI.add(TAB[type]!), exact: true });
const stored = (page: Page) => page.evaluate((k) => localStorage.getItem(k), FOLIO);
const storedBlocks = async (page: Page) =>
  (JSON.parse((await stored(page))!) as { blocks: { type: string; anchor: string; rect: unknown; params: Record<string, unknown> }[] }).blocks;

/** Seed page settings (mm) and, when given, the folio; then open `hash` fresh. */
async function open(page: Page, hash: string, folio?: unknown) {
  await page.goto('./');
  await page.evaluate(
    ([fk, f, pk, p]) => {
      localStorage.clear();
      localStorage.setItem(pk, p);
      if (f !== null) localStorage.setItem(fk, f);
    },
    [FOLIO, folio === undefined ? null : JSON.stringify(folio), PAGE, JSON.stringify({ v: 1, ...MM })] as const,
  );
  await page.goto('about:blank');
  await page.goto(`./${hash}`);
  if (hash === '#/folio') await expect(fo(page, 'list')).toBeVisible();
}

/** The branch's layout of what the page stored. */
function layoutOfText(text: string): { L: FolioLayout; svg: string; f: ReturnType<typeof parseFolio>['folio'] } {
  const f = parseFolio(JSON.parse(text), lookup).folio;
  const L = folioLayout(f, MM, lookup);
  return { L, f, svg: folioSvg(f, L, MM, 'file') };
}
const layoutOf = async (page: Page) => layoutOfText((await stored(page))!);
const byType = (L: FolioLayout, t: string, nth = 0): PlacedBlock => L.blocks.filter((pb) => pb.block.type === t)[nth]!;

async function download(page: Page, f: 'dlSvg' | 'dlPdf' | 'saveFile', root: 'folio' | 'tool' = 'folio') {
  const btn = root === 'folio' ? fo(page, f) : page.locator(`#${f}`);
  const [d] = await Promise.all([page.waitForEvent('download'), btn.click()]);
  return { bytes: await readFile((await d.path())!), name: d.suggestedFilename() };
}
const svgOf = async (page: Page) => (await download(page, 'dlSvg')).bytes.toString('utf8');
/** A PDF's bytes without its timestamps and file id. */
const stablePdf = (b: Buffer) =>
  b
    .toString('latin1')
    .replace(/\/(CreationDate|ModDate) \(D:[^)]*\)/g, '/$1 ()')
    .replace(/\/ID \[[^\]]*\]/g, '/ID []');

type Seg = [number, number, number, number];
/** The straight segments of the SVG's paths with this fill or stroke colour. */
function segments(svg: string, attr: 'fill' | 'stroke', colour: string): Seg[] {
  const out: Seg[] = [];
  for (const m of svg.matchAll(/<path d="([^"]*)" fill="([^"]*)" stroke="([^"]*)"/g)) {
    if ((attr === 'fill' ? m[2] : m[3]) !== colour) continue;
    out.push(...segsOf(m[1]!));
  }
  return out;
}
function segsOf(d: string): Seg[] {
  const out: Seg[] = [];
  let start: [number, number] = [0, 0];
  let cur: [number, number] = [0, 0];
  for (const c of d.matchAll(/([MLZ])(?:(-?[\d.]+) (-?[\d.]+))?/g)) {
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
  return out;
}
const GAPS = '#cdcdcd';
const LINES = '#969696';
const anyInside = (segs: Seg[], b: Rect, by = 0.01) =>
  segs.some(([x0, y0, x1, y1]) =>
    [0, 0.5, 1].some((t) => {
      const x = x0 + (x1 - x0) * t;
      const y = y0 + (y1 - y0) * t;
      return x > b.x + by && x < b.x + b.w - by && y > b.y + by && y < b.y + b.h - by;
    }),
  );

/** The bounding rect of the preview's selected outline (solid, #2f5d50, width 0.6), page mm. */
async function selectedOutline(page: Page): Promise<Rect> {
  const d = await fo(page, 'preview').locator('path[stroke="#2f5d50"][stroke-width="0.6"]').getAttribute('d');
  const pts = segsOf(d!).flatMap(([a, b, c, e]) => [
    [a, b],
    [c, e],
  ]);
  const xs = pts.map((p) => p[0]!);
  const ys = pts.map((p) => p[1]!);
  return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
}
const expectRectClose = (a: Rect, b: Rect, d = 0.002) => {
  for (const k of ['x', 'y', 'w', 'h'] as const) expect(Math.abs(a[k] - b[k]), `${k}: ${a[k]} vs ${b[k]}`).toBeLessThanOrEqual(d);
};
const strip = (html: string) => html.replace(/<[^>]*>/g, '');

/** The note the page should show for this placed block, from the pure layout. */
function expectedNote(L: FolioLayout, pb: PlacedBlock): string {
  const pl = pb.place!;
  const followed = pl.follows !== null ? L.blocks.find((b) => b.index === pl.follows)! : null;
  const head = followed ? UI.follows(C.name(followed.index, followed.block.tab)) : UI.free;
  const stats = pb.errors.length ? [] : initial.inFolio!.statsLines!(pb.params as InitialParams, pb.box, MM.unit);
  return strip([head, ...stats].join(' '));
}

/**
 * The selected letter box agrees everywhere with the pure layout of what is stored: its note, the preview's
 * selected outline (the placed rect), the SVG download (bytes) and the warnings.
 */
async function expectConsistent(page: Page, nth = 0) {
  const text = (await stored(page))!;
  const { L, svg } = layoutOfText(text);
  const pb = byType(L, 'initial', nth);
  await expect(fo(page, 'selName')).toHaveText(C.name(pb.index, initial.tab));
  await expect(fo(page, 'placeNote')).toHaveText(expectedNote(L, pb));
  expectRectClose(await selectedOutline(page), pb.rect);
  expect(await svgOf(page)).toBe(svg);
  const warns = folioWarnings(L, MM.unit);
  if (warns.length) for (const w of warns) await expect(fo(page, 'warn')).toContainText(w);
  else await expect(fo(page, 'warn')).toBeHidden();
  return { L, pb };
}

// ---------- 1. the owner's example ----------

const plaitRect = { x: 10, y: 10, w: 195, h: 235 };
const rulingRect = { x: 90, y: 30, w: 100, h: 100 };
const boxStored = { x: 92, y: 32, w: 10, h: 10 };
const owners = (initialParams: Record<string, unknown> = {}) => ({
  v: 1,
  blocks: [
    { type: 'plait', anchor: 'page', rect: plaitRect, params: { sizeBy: 'tile', tw: 15, th: 15, cols: 13, rows: 15 } },
    { type: 'ruling', anchor: 'page', rect: rulingRect },
    { type: 'initial', anchor: 'page', rect: boxStored, params: initialParams },
  ],
});

test('owner’s example: the box snaps to lines 1..k exactly (k = 2, then 3); the stored rect stays as typed; the note and the preview outline agree', async ({ page }) => {
  // Arrange
  await open(page, '#/folio', owners());
  const rulingOf = (L: FolioLayout) => byType(L, 'ruling');
  const snapCheck = (L: FolioLayout, k: number) => {
    const r = rulingOf(L);
    const g = ruling.inFolio!.guides!(r.params as RulingParams, r.box)!;
    const box = byType(L, 'initial');
    // Top on line 1's waistline, bottom on line k's baseline (page mm), left on the ruled span's start.
    expect(box.rect.y).toBeCloseTo(r.y + g.lines[0]!.waist, 6);
    expect(box.rect.y + box.rect.h).toBeCloseTo(r.y + g.lines[k - 1]!.base, 6);
    expect(box.rect.x).toBeCloseTo(r.x + g.x0, 6);
    expect(box.stored).toEqual(boxStored);
    expect(box.rect).not.toEqual(box.stored);
    return box;
  };

  // Act + Assert: k = 2
  await expect(fo(page, 'selName')).toHaveText(nm(2, 'initial'));
  let { L } = await expectConsistent(page);
  snapCheck(L, 2);
  // The fields show the stored rect (where it looks for lines), not the placed size.
  for (const [f, v] of Object.entries(boxStored)) await expect(fo(page, f)).toHaveValue(String(v));
  await expect(fo(page, 'rectNote')).toHaveText(UI.looksIn);
  // Read-only: the placed size is text in the note, not a field.
  await expect(fo(page, 'placeNote').locator('input, select, textarea, [contenteditable]')).toHaveCount(0);

  // Act: span 3 lines
  await field(page, 'lines').fill('3');
  await expect(fo(page, 'placeNote')).toContainText(UI.follows(nm(1, 'ruling')));

  // Assert
  ({ L } = await expectConsistent(page));
  const box = snapCheck(L, 3);
  expect((await storedBlocks(page))[2]!.rect).toEqual(boxStored);
  for (const [f, v] of Object.entries(boxStored)) await expect(fo(page, f)).toHaveValue(String(v));

  // No ruling line lies along the outline's edges (or inside it, or in the gap).
  const svg = await svgOf(page);
  const p = box.params as InitialParams;
  const gap = p.gapNibs * p.nib;
  const o = { x: box.rect.x, y: box.rect.y, w: box.rect.w - gap, h: box.rect.h };
  const lines = segments(svg, 'stroke', LINES);
  // The outline is drawn in the same grey: tell it apart as the closed rectangle at the outline; every other line
  // segment must not run along an edge.
  const onEdge = (s: Seg) => {
    const [x0, y0, x1, y1] = s;
    const lo = Math.min(x0, x1);
    const hi = Math.max(x0, x1);
    const horizOnEdge = Math.abs(y0 - y1) < 1e-6 && [o.y, o.y + o.h].some((y) => Math.abs(y0 - y) < 0.01) && hi > o.x + 0.01 && lo < o.x + o.w + gap - 0.01;
    const vlo = Math.min(y0, y1);
    const vhi = Math.max(y0, y1);
    const vertOnEdge = Math.abs(x0 - x1) < 1e-6 && [o.x, o.x + o.w].some((x) => Math.abs(x0 - x) < 0.01) && vhi > o.y + 0.01 && vlo < o.y + o.h - 0.01;
    return horizOnEdge || vertOnEdge;
  };
  const outlineSegs = (s: Seg) =>
    // The outline's own four sides: each spans a whole side of it.
    (Math.abs(s[1] - s[3]) < 1e-6 && Math.abs(Math.abs(s[2] - s[0]) - o.w) < 0.02) || (Math.abs(s[0] - s[2]) < 1e-6 && Math.abs(Math.abs(s[3] - s[1]) - o.h) < 0.02);
  expect(lines.filter((s) => onEdge(s) && !outlineSegs(s))).toEqual([]);
  expect(anyInside(lines.filter((s) => !outlineSegs(s)), { ...o, w: o.w + gap })).toBe(false);
});

// ---------- 2. Follows after a reorder and deletes ----------

test('Follows after a reorder and deletes, down to Free: note, preview outline, SVG and warnings agree at every step', async ({ page }) => {
  // Arrange: a text-block ruling, a smaller ruling over it, the box on top over both.
  await open(page, '#/folio', {
    v: 1,
    blocks: [
      { type: 'ruling', anchor: 'text', rect: 'textblock' },
      { type: 'ruling', anchor: 'text', rect: { x: 0, y: 0, w: 80, h: 60 }, params: { nib: 2 } },
      { type: 'initial', anchor: 'text', rect: { x: 2, y: 2, w: 10, h: 10 } },
    ],
  });
  let { pb } = await expectConsistent(page);
  expect(pb.place!.follows).toBe(1);

  // Act: move Ruling 2 above the box.
  await entry(page, nm(1, 'ruling')).click();
  await fo(page, 'moveUp').click();
  await entry(page, nm(1, 'initial')).click();

  // Assert: the box (now Letter box 2) follows Ruling 1; Ruling 3 above it is the overlap warning.
  await expect(fo(page, 'placeNote')).toContainText(UI.follows(nm(0, 'ruling')));
  ({ pb } = await expectConsistent(page));
  expect(pb.place!.follows).toBe(0);
  const followingRuling1 = pb.rect;

  // Act: delete the ruling it follows.
  await entry(page, nm(0, 'ruling')).click();
  await fo(page, 'remove').click();
  await entry(page, nm(0, 'initial')).click();

  // Assert: free at its stored rect (the only ruling is above it): "move it above", the note says Free.
  await expect(fo(page, 'placeNote')).toContainText(UI.free);
  await expect(fo(page, 'warn')).toContainText(C.placeBelow(nm(0, 'initial'), nm(1, 'ruling')));
  ({ pb } = await expectConsistent(page));
  expect(pb.rect).toEqual(pb.stored);
  expect(pb.rect).not.toEqual(followingRuling1);
  await expect(fo(page, 'rectNote')).toHaveText('');

  // Act: delete the last ruling too.
  await entry(page, nm(1, 'ruling')).click();
  await fo(page, 'remove').click();

  // Assert: alone, free, "not over any ruled lines".
  await expect(list(page)).toHaveText([nm(0, 'initial')]);
  await expect(fo(page, 'warn')).toContainText(C.placeFree(nm(0, 'initial')));
  ({ pb } = await expectConsistent(page));
  expect(pb.rect).toEqual(pb.stored);
});

// ---------- 3. Free on and off ----------

test('Free: x/y/w/h keep their plain labels and move the box; off snaps again, the stored rect kept; anchor changes keep it; persists through a reload', async ({ page }) => {
  // Arrange
  await open(page, '#/folio', {
    v: 1,
    blocks: [
      { type: 'ruling', anchor: 'text', rect: 'textblock' },
      { type: 'initial', anchor: 'text', rect: { x: 2, y: 2, w: 30, h: 30 } },
    ],
  });
  const shell = page.locator('main[data-shell="folio"]');
  const byLabel = (k: 'x' | 'y' | 'w' | 'h') => shell.getByLabel(UI.labels[k], { exact: true });
  const following = (await layoutOf(page)).L;
  const placedWhileFollowing = byType(following, 'initial').rect;

  // Act: Free on, then type a new box through the labelled fields.
  await field(page, 'free').check();
  await expect(fo(page, 'placeNote')).toContainText(UI.free);
  const typed = { x: 20, y: 15, w: 25, h: 40 };
  for (const k of ['x', 'y', 'w', 'h'] as const) {
    await expect(byLabel(k)).toBeEditable();
    await byLabel(k).fill(String(typed[k]));
  }

  // Assert: the placed box is exactly the typed box (text-anchored), and everything agrees.
  // (The fields are text-relative: stored to within float noise of what was typed.)
  await expect.poll(async () => ((await storedBlocks(page))[1]!.rect as Rect).h).toBe(typed.h);
  expectRectClose((await storedBlocks(page))[1]!.rect as Rect, typed, 1e-9);
  let { L, pb } = await expectConsistent(page);
  expectRectClose(pb.rect, { x: L.text.x + typed.x, y: L.text.y + typed.y, w: typed.w, h: typed.h }, 1e-9);
  expect(pb.rect).toEqual(pb.stored);
  await expect(fo(page, 'rectNote')).toHaveText('');

  // Act: anchor → page while free: the box stays put (stored rect), the fields show page coordinates.
  await fo(page, 'anchor').selectOption('page');
  await expect.poll(async () => (await storedBlocks(page))[1]!.anchor).toBe('page');
  const afterAnchor = await storedBlocks(page);
  const r = afterAnchor[1]!.rect as Rect;
  expect(r.x).toBeCloseTo(pb.stored.x, 9);
  expect(r.y).toBeCloseTo(pb.stored.y, 9);
  ({ pb } = await expectConsistent(page));
  expectRectClose(pb.rect, { x: L.text.x + typed.x, y: L.text.y + typed.y, w: typed.w, h: typed.h }, 1e-9);

  // Act: reload; Free is kept.
  await page.reload();
  await expect(fo(page, 'list')).toBeVisible();
  await expect(field(page, 'free')).toBeChecked();
  await expect(fo(page, 'placeNote')).toContainText(UI.free);
  expect((await storedBlocks(page))[1]!.params.free).toBe(true);

  // Act: Free off.
  await field(page, 'free').uncheck();

  // Assert: snaps again to the lines under its stored rect; the stored rect is what it was.
  await expect(fo(page, 'placeNote')).toContainText(UI.follows(nm(0, 'ruling')));
  await expect(fo(page, 'rectNote')).toHaveText(UI.looksIn);
  ({ L, pb } = await expectConsistent(page));
  expect(pb.stored).toEqual(r);
  expect(pb.rect).not.toEqual(pb.stored);
  // The lines it sits on come from its start line, not from where its stored rect is: back exactly where it was.
  expect(pb.rect).toEqual(placedWhileFollowing);
  // Following, an anchor change keeps the stored rect, and the preview outline stays on the placed rect.
  await fo(page, 'anchor').selectOption('text');
  await expect.poll(async () => (await storedBlocks(page))[1]!.anchor).toBe('text');
  const back = (await storedBlocks(page))[1]!.rect as Rect;
  expect(back.x).toBeCloseTo(typed.x, 9);
  expect(back.y).toBeCloseTo(typed.y, 9);
  for (const k of ['x', 'y', 'w', 'h'] as const) await expect(byLabel(k)).toHaveValue(String(typed[k]));
  const again = await expectConsistent(page);
  expectRectClose(again.pb.rect, pb.rect, 1e-9);
});

// ---------- 4. a hanging box hides whole tiles; undoing the hang restores the bytes ----------

test('a hanging box: exactly the tiles under a cover by more than 0.5 mm both ways are gone; hang back to 0 gives the same SVG bytes', async ({ page }) => {
  // Arrange
  await open(page, '#/folio', owners());
  const svg0 = await svgOf(page);

  // Act
  await field(page, 'hang').fill('12');
  await expect.poll(async () => (await storedBlocks(page))[2]!.params.hang).toBe(12);

  // Assert: tile by tile.
  const { L } = await expectConsistent(page);
  const svg = await svgOf(page);
  const pl = byType(L, 'plait');
  const p = pl.params as PlaitBlockParams;
  const covers = L.blocks.filter((b) => b.index > pl.index && b.cover).map((b) => b.cover!);
  const gaps = segments(svg, 'fill', GAPS);
  const hidden: string[] = [];
  const shown: string[] = [];
  for (let i = 0; i < p.cols; i++)
    for (let j = 0; j < p.rows; j++) {
      const t = { x: pl.x + i * p.tw, y: pl.y + j * p.th, w: p.tw, h: p.th };
      const under = covers.some((c) => {
        const ox = Math.min(t.x + t.w, c.x + c.w) - Math.max(t.x, c.x);
        const oy = Math.min(t.y + t.h, c.y + c.h) - Math.max(t.y, c.y);
        return ox > 0.5 && oy > 0.5;
      });
      (anyInside(gaps, t) ? shown : hidden).push(`${i},${j}`);
      expect(anyInside(gaps, t), `tile ${i},${j} ${under ? 'under a cover' : 'clear'}`).toBe(!under);
    }
  expect(hidden.length).toBeGreaterThan(0);
  expect(shown.length).toBeGreaterThan(0);
  // More tiles are hidden than without the hang.
  const gaps0 = segments(svg0, 'fill', GAPS);
  const hidden0 = [...Array(p.cols * p.rows).keys()].filter((n) => {
    const t = { x: pl.x + Math.floor(n / p.rows) * p.tw, y: pl.y + (n % p.rows) * p.th, w: p.tw, h: p.th };
    return !anyInside(gaps0, t);
  }).length;
  expect(hidden.length).toBeGreaterThan(hidden0);

  // Act: undo the hang.
  await field(page, 'hang').fill('0');
  await expect.poll(async () => (await storedBlocks(page))[2]!.params.hang).toBe(0);

  // Assert
  expect(await svgOf(page)).toBe(svg0);
});

// ---------- 5. #/initial with hostile counts ----------

test('#/initial: start line and line count of 0, negative, empty (NaN), fractional: errors shown, downloads off, nothing throws; a far start line: no fit', async ({ page }) => {
  // Arrange
  await open(page, '#/initial');
  await expect(page.locator('#dlSvg')).toBeEnabled();
  const cases: [string, string, string][] = [
    ['lines', '0', INITIAL_COPY.labels.lines],
    ['lines', '-3', INITIAL_COPY.labels.lines],
    ['lines', '', INITIAL_COPY.labels.lines],
    ['lines', '2.5', INITIAL_COPY.labels.lines],
    ['lines', '21', INITIAL_COPY.labels.lines],
    ['startLine', '0', INITIAL_COPY.labels.startLine],
    ['startLine', '-2', INITIAL_COPY.labels.startLine],
    ['startLine', '', INITIAL_COPY.labels.startLine],
    ['startLine', '1.5', INITIAL_COPY.labels.startLine],
  ];
  for (const [f, v, label] of cases) {
    // Act
    await tool(page, f).fill(v);

    // Assert
    await expect(page.locator('#err'), `${f} = "${v}"`).toContainText(label);
    await expect(page.locator('#dlSvg')).toBeDisabled();
    await expect(page.locator('#dlPdf')).toBeDisabled();
    await expect(page.locator('#stats')).not.toContainText('NaN');
    await expect(page.locator('#stats')).not.toContainText('undefined');

    // Act: back to valid
    await tool(page, f).fill(f === 'lines' ? '2' : '1');
    await expect(page.locator('#err')).toBeEmpty();
    await expect(page.locator('#dlSvg')).toBeEnabled();
  }
  // A start line far down the page (valid, but its lines don't fit): no fit, downloads off.
  await tool(page, 'startLine').fill('200');
  await expect(page.locator('#stats')).toContainText(strip(INITIAL_COPY.noFit).slice(0, 30));
  await expect(page.locator('#dlSvg')).toBeDisabled();
  await expect(page.locator('#dlPdf')).toBeDisabled();
  await tool(page, 'startLine').fill('1');
  // Valid again: the download draws the box's outline.
  await expect(page.locator('#dlSvg')).toBeEnabled();
  const svg = (await download(page, 'dlSvg', 'tool')).bytes.toString('utf8');
  expect(svg).toMatch(/Z" fill="none" stroke="#969696"/);
});

// ---------- 6. Fill text block ----------

test('Fill text block: off for a letter box (one loaded with a textblock rect too), on and working for a plait and a ruling', async ({ page }) => {
  // Arrange
  await open(page, '#/folio', {
    v: 1,
    blocks: [
      { type: 'plait', anchor: 'text', rect: { x: 0, y: 0, w: 60, h: 60 } },
      { type: 'ruling', anchor: 'text', rect: { x: 10, y: 10, w: 80, h: 80 } },
      { type: 'initial', anchor: 'text', rect: 'textblock' },
    ],
  });
  // Assert: the letter box with a textblock rect: no fill, no crash, it still follows the ruling below.
  await expect(fo(page, 'selName')).toHaveText(nm(2, 'initial'));
  await expect(fo(page, 'fillText')).toBeDisabled();
  // It says why, beside the button and as its description; the placed size is shown once (in the note, not the stats).
  await expect(fo(page, 'fillTextNote')).toHaveText(UI.noFillText);
  await expect(fo(page, 'fillText')).toHaveAccessibleDescription(UI.noFillText);
  const { L: L0, pb: box0 } = await expectConsistent(page);
  const size = strip(initial.inFolio!.statsLines!(box0.params as InitialParams, box0.box, MM.unit)[0]!);
  expect(L0.blocks.length).toBe(3);
  await expect(fo(page, 'placeNote')).toContainText(size);
  await expect(fo(page, 'stats')).not.toContainText(size);

  for (const [i, type] of [
    [1, 'ruling'],
    [0, 'plait'],
  ] as const) {
    // Act
    await entry(page, nm(i, type)).click();
    await expect(fo(page, 'fillText')).toBeEnabled();
    await expect(fo(page, 'fillTextNote')).toBeHidden();
    await expect(fo(page, 'fillText')).not.toHaveAttribute('aria-describedby');
    await expect(fo(page, 'fillText')).toHaveAccessibleDescription('');
    await fo(page, 'fillText').click();

    // Assert
    await expect.poll(async () => (await storedBlocks(page))[i]!.rect).toBe('textblock');
    await expect(fo(page, 'fillText')).toBeDisabled();
    await expect(fo(page, 'rectNote')).toHaveText(UI.fillsText);
  }
  // The letter box's own button stays off after the others changed.
  await entry(page, nm(2, 'initial')).click();
  await expect(fo(page, 'fillText')).toBeDisabled();
});

// ---------- 7. two tabs ----------

/** Count writes to the folio key as window.__folioWrites (every page of the context). */
const countWrites = (ctx: BrowserContext) =>
  ctx.addInitScript((key) => {
    const w = window as unknown as { __folioWrites: number };
    w.__folioWrites = 0;
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function (k: string, v: string) {
      if (k === key) w.__folioWrites++;
      return set.call(this, k, v);
    };
  }, FOLIO);
const writes = (page: Page) => page.evaluate(() => (window as unknown as { __folioWrites: number }).__folioWrites);

test('two tabs: an edit, Free, a reorder and a delete in A show in B (note, form, SVG); rapid alternating edits converge with no loop and no lost block', async ({ context }) => {
  // Arrange
  await countWrites(context);
  const a = await context.newPage();
  await open(a, '#/folio', {
    v: 1,
    blocks: [
      { type: 'ruling', anchor: 'text', rect: 'textblock' },
      { type: 'ruling', anchor: 'text', rect: { x: 0, y: 0, w: 80, h: 60 }, params: { nib: 2 } },
      { type: 'initial', anchor: 'text', rect: { x: 2, y: 2, w: 10, h: 10 } },
    ],
  });
  const b = await context.newPage();
  await b.goto('./#/folio');
  await expect(fo(b, 'selName')).toHaveText(nm(2, 'initial'));
  const bAgrees = async () => {
    const text = (await stored(a))!;
    const { L, svg } = layoutOfText(text);
    const box = byType(L, 'initial');
    await entry(b, C.name(box.index, initial.tab)).click();
    await expect(fo(b, 'placeNote')).toHaveText(expectedNote(L, box));
    await expect(field(b, 'lines')).toHaveValue(String((box.params as InitialParams).lines));
    if ((box.params as InitialParams).free) await expect(field(b, 'free')).toBeChecked();
    else await expect(field(b, 'free')).not.toBeChecked();
    expect(await svgOf(b)).toBe(svg);
  };

  // Act + Assert: an edit
  await field(a, 'lines').fill('3');
  await expect(field(b, 'lines')).toHaveValue('3');
  await bAgrees();
  // Free on
  await field(a, 'free').check();
  await expect(field(b, 'free')).toBeChecked();
  await expect(fo(b, 'placeNote')).toContainText(UI.free);
  await bAgrees();
  await field(a, 'free').uncheck();
  await expect(fo(b, 'placeNote')).toContainText(UI.follows(nm(1, 'ruling')));
  // Reorder: Ruling 2 up above the box: the box follows Ruling 1 in B.
  await entry(a, nm(1, 'ruling')).click();
  await fo(a, 'moveUp').click();
  await expect(list(b)).toHaveText([nm(2, 'ruling'), nm(1, 'initial'), nm(0, 'ruling')]);
  await bAgrees();
  await expect(fo(b, 'placeNote')).toContainText(UI.follows(nm(0, 'ruling')));
  // Delete the followed ruling: free in B too.
  await entry(a, nm(0, 'ruling')).click();
  await fo(a, 'remove').click();
  await expect(list(b)).toHaveText([nm(1, 'ruling'), nm(0, 'initial')]);
  await bAgrees();
  await expect(fo(b, 'placeNote')).toContainText(UI.free);

  // Act: rapid alternating edits in both tabs (the box selected in each).
  await entry(a, nm(0, 'initial')).click();
  await entry(b, nm(0, 'initial')).click();
  for (let n = 0; n < 6; n++) {
    await field(a, 'gapNibs').fill(String(n % 3));
    await field(b, 'hang').fill(String(n + 1));
  }
  const last = { gapNibs: 2, hang: 6 };

  // Assert: both converge on the last edits, both blocks kept, and no write loop.
  await expect.poll(async () => (await storedBlocks(a))[0]!.params).toMatchObject(last);
  await expect(field(a, 'hang')).toHaveValue('6');
  await expect(field(b, 'gapNibs')).toHaveValue('2');
  expect((await storedBlocks(b)).map((x) => x.type)).toEqual(['initial', 'ruling']);
  const settled = [await writes(a), await writes(b)];
  // Let any queued storage events run in both tabs (a few frames, not a fixed sleep): a loop would keep writing.
  const frames = (p: Page) => p.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => r())))));
  await Promise.all([frames(a), frames(b)]);
  await Promise.all([frames(a), frames(b)]);
  expect([await writes(a), await writes(b)]).toEqual(settled);
  expect(await stored(a)).toBe(await stored(b));
});

// ---------- 8. keyboard only ----------

/** Tab forward until `target` has focus; focus is never on <body> on the way. */
async function tabTo(page: Page, target: Locator, key: 'Tab' | 'Shift+Tab' = 'Tab', max = 80) {
  for (let n = 0; n < max; n++) {
    if (await target.evaluate((el) => el === document.activeElement)) return;
    const was = await page.evaluate(() => document.activeElement?.outerHTML.slice(0, 120));
    await page.keyboard.press(key);
    expect(await page.evaluate(() => document.activeElement?.tagName), `${key} from ${was}`).not.toBe('BODY');
  }
  throw new Error('never reached by Tab');
}
const focusNotOnBody = async (page: Page) => expect(await page.evaluate(() => document.activeElement === document.body || document.activeElement === null)).toBe(false);

test('keyboard only: add a letter box, toggle Free, edit fields, reorder, delete; focus never falls to body; the note is in the reading order', async ({ page }) => {
  // Arrange
  await open(page, '#/folio', { v: 1, blocks: [{ type: 'ruling', anchor: 'text', rect: 'textblock' }] });
  await page.locator('body').press('Tab');

  // Act: add
  await tabTo(page, addBtn(page, 'initial'));
  await page.keyboard.press('Enter');
  await expect(fo(page, 'status')).toHaveText(UI.added(nm(1, 'initial')));
  await focusNotOnBody(page);
  await expect(fo(page, 'placeNote')).toContainText(UI.follows(nm(0, 'ruling')));

  // Act: Free with Space
  await tabTo(page, field(page, 'free'));
  await page.keyboard.press('Space');
  await expect(fo(page, 'placeNote')).toContainText(UI.free);
  await expect(field(page, 'free')).toBeFocused();

  // Act: edit fields by typing (the form's gap just above Free, then the box's width; Shift+Tab back up to them)
  await tabTo(page, field(page, 'gapNibs'), 'Shift+Tab');
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('2');
  await expect.poll(async () => (await storedBlocks(page))[1]!.params.gapNibs).toBe(2);
  await expect(field(page, 'gapNibs')).toBeFocused();
  await tabTo(page, fo(page, 'w'), 'Shift+Tab');
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('50');
  await expect.poll(async () => ((await storedBlocks(page))[1]!.rect as Rect).w).toBe(50);
  await expect(fo(page, 'w')).toBeFocused();
  // Free: the placed box is the typed one, and the note says so (no mouse here: the downloads would take focus).
  const { L } = await layoutOf(page);
  expect(byType(L, 'initial').rect.w).toBe(50);
  await expect(fo(page, 'placeNote')).toHaveText(expectedNote(L, byType(L, 'initial')));

  // The note sits in the reading order right after the box fields, visible and exposed to assistive tech.
  const order = await page.evaluate(() => {
    const q = (f: string) => document.querySelector(`main[data-shell="folio"] [data-fo="${f}"]`)!;
    const note = q('placeNote') as HTMLElement;
    return {
      afterH: !!(q('h').compareDocumentPosition(note) & Node.DOCUMENT_POSITION_FOLLOWING),
      beforeForm: !!(note.compareDocumentPosition(q('blockForm')) & Node.DOCUMENT_POSITION_FOLLOWING),
      hidden: note.hidden || note.closest('[aria-hidden="true"]') !== null,
    };
  });
  expect(order).toEqual({ afterH: true, beforeForm: true, hidden: false });

  // Act: reorder down to the bottom (Move down disables itself: focus moves to Move up, not body)
  await tabTo(page, fo(page, 'moveDown'));
  await page.keyboard.press('Enter');
  await expect(list(page)).toHaveText([nm(1, 'ruling'), nm(0, 'initial')]);
  await expect(fo(page, 'status')).not.toBeEmpty();
  await expect(fo(page, 'moveUp')).toBeFocused();
  // Free, below a ruling: "move it above", no crash.
  await expect(fo(page, 'warn')).toBeVisible();

  // Act: delete
  await tabTo(page, fo(page, 'remove'));
  await page.keyboard.press('Enter');

  // Assert
  await expect(list(page)).toHaveText([nm(0, 'ruling')]);
  await expect(fo(page, 'status')).toHaveText(UI.deleted(nm(0, 'initial'), nm(0, 'ruling'), 1));
  await expect(entry(page, nm(0, 'ruling'))).toBeFocused();
});

// ---------- 10. folio files ----------

const fileFolio = {
  v: 1,
  margins: { kind: 'canon' },
  blocks: [
    { type: 'ruling', anchor: 'text', rect: 'textblock' },
    { type: 'initial', anchor: 'text', rect: { x: 2, y: 2, w: 10, h: 10 }, params: { lines: 3, top: 'asc' } },
    { type: 'ruling', anchor: 'page', rect: { x: 30, y: 180, w: 120, h: 40 }, params: { nib: 2 } },
    { type: 'initial', anchor: 'page', rect: { x: 40, y: 185, w: 20, h: 20 }, params: { free: true, outline: false } },
  ],
};

async function notesAndForms(page: Page) {
  const out: string[] = [];
  for (const [i] of [[1], [3]] as const) {
    await entry(page, nm(i, 'initial')).click();
    await expect(fo(page, 'selName')).toHaveText(nm(i, 'initial'));
    out.push(
      (await fo(page, 'placeNote').textContent())!,
      String(await field(page, 'free').isChecked()),
      await field(page, 'lines').inputValue(),
      String(await field(page, 'outline').isChecked()),
      await fo(page, 'rectNote').innerText(),
      ...(await Promise.all(['x', 'y', 'w', 'h'].map((f) => fo(page, f).inputValue()))),
    );
  }
  return out;
}

test('a folio file with a Follows and a Free letter box round-trips into a fresh browser: SVG, PDF, storage, forms and notes', async ({ page, browser }) => {
  // Arrange
  await open(page, '#/folio', fileFolio);
  await expect(fo(page, 'warn')).toBeHidden();
  const saved = await download(page, 'saveFile');
  const svg = await svgOf(page);
  const pdf = stablePdf((await download(page, 'dlPdf')).bytes);
  const before = await notesAndForms(page);
  expect(before[0]).toContain(UI.follows(nm(0, 'ruling')));
  expect(before[9]).toContain(UI.free);

  // Act: a fresh browser opens the file
  const ctx = await browser.newContext({ baseURL: test.info().project.use.baseURL });
  ctx.on('page', watch);
  const fresh = await ctx.newPage();
  await open(fresh, '#/folio');
  await fo(fresh, 'fileInput').setInputFiles({ name: saved.name, mimeType: 'application/json', buffer: saved.bytes });
  await expect(fo(fresh, 'status')).toHaveText(UI.opened(saved.name));

  // Assert
  await expect(list(fresh)).toHaveText(fileFolio.blocks.map((b, i) => nm(i, b.type)).reverse());
  expect(await stored(fresh)).toBe(saved.bytes.toString('utf8'));
  expect(await svgOf(fresh)).toBe(svg);
  expect(stablePdf((await download(fresh, 'dlPdf')).bytes)).toBe(pdf);
  expect(await notesAndForms(fresh)).toEqual(before);
  await ctx.close();
});

test('a folio file from before PR 2 (letter boxes with no `free` field, PR 1’s format) opens: they follow, Free off; a re-save adds free: false only', async ({ page }) => {
  // Arrange: the file as PR 1 wrote it, ids and all.
  const old = {
    v: 1,
    margins: { kind: 'canon' },
    blocks: [
      { id: 'b1', type: 'ruling', anchor: 'text', rect: 'textblock', params: ruling.defaults() },
      {
        id: 'b2',
        type: 'initial',
        anchor: 'text',
        rect: { x: 2, y: 2, w: 10, h: 10 },
        params: Object.fromEntries(Object.entries(initial.defaults() as unknown as Record<string, unknown>).filter(([k]) => k !== 'free')),
      },
    ],
  };
  expect(JSON.stringify(old)).not.toContain('"free"');
  await open(page, '#/folio');

  // Act
  await fo(page, 'fileInput').setInputFiles({ name: 'old.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(old)) });

  // Assert
  await expect(fo(page, 'status')).toHaveText(UI.opened('old.json'));
  await expect(fo(page, 'selName')).toHaveText(nm(1, 'initial'));
  await expect(field(page, 'free')).not.toBeChecked();
  await expect(fo(page, 'placeNote')).toContainText(UI.follows(nm(0, 'ruling')));
  await expectConsistent(page);
  const re = await storedBlocks(page);
  expect(re[1]!.params).toEqual({ ...old.blocks[1]!.params, free: false });
  // The drawing is what the pure code draws for the old file itself.
  expect(await svgOf(page)).toBe(layoutOfText(JSON.stringify(old)).svg);
});

// ---------- preview helper sanity: the preview equals the pure preview for a letter box folio ----------

test('the preview is the pure preview for the selected letter box (outlines included)', async ({ page }) => {
  // Arrange
  await open(page, '#/folio', owners({ hang: 5 }));
  // Act
  const ds = await fo(page, 'preview').locator('path').evaluateAll((els) => els.map((e) => e.getAttribute('d')));
  // Assert
  const { L, f } = await layoutOf(page);
  const expected = [...folioPreviewSvg(f, L, MM, byType(L, 'initial').index).matchAll(/<path d="([^"]*)"/g)].map((m) => m[1]);
  expect(ds).toEqual(expected);
});
