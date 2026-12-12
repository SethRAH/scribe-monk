/**
 * The letter box in the UI, against the production build: its own tab
 * (#/initial: form, stats, no-fit wording with both downloads disabled,
 * reload, two-tab sync) and in the folio (a new box starts at the text
 * block's top-left, Fill text block is off, the Follows note names the
 * ruling by its place in the list and follows reorders and deletes, Free,
 * an anchor change keeps the stored rect). And the owner's example: a
 * page-filling plait, an offset ruling, a letter box at the ruling's
 * top-left: plait tiles under the ruling and the box gone, no ruling line
 * under the box; a hanging box hides whole plait tiles.
 *
 * The oracle for drawn output is the branch's own pure code (parseFolio →
 * folioLayout → folioSvg) on what the page stored. Wording comes from the
 * copy modules. Every test fails on an uncaught page error or a console error.
 *
 * Page settings: mm, Letter, auto (portrait): 215.9 × 279.4 mm.
 */
import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { initial } from '../src/blocks/initial.ts';
import { plait } from '../src/blocks/plait.ts';
import { ruling } from '../src/blocks/ruling.ts';
import type { BlockType } from '../src/core/block.ts';
import { FOLIO_COPY as C, FOLIO_UI as UI } from '../src/core/folio-copy.ts';
import { folioLayout, lookupIn, parseFolio, type FolioLayout, type PlacedBlock, type Rect } from '../src/core/folio.ts';
import { INITIAL_COPY } from '../src/core/initial-copy.ts';
import type { PageSettings } from '../src/core/page.ts';
import type { PlaitBlockParams } from '../src/core/plait-params.ts';
import { folioSvg } from '../src/render/folio-output.ts';

const FOLIO = 'scribe-monk:folio:v1';
const PAGE = 'scribe-monk:page:v1';
const INITIAL = 'scribe-monk:initial:v1';
const MM: PageSettings = { unit: 'mm', paper: 'letter', orient: 'auto', fit: false };
const lookup = lookupIn([plait, ruling, initial] as BlockType<unknown>[]);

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
const add = (page: Page, tab: string) => page.getByRole('button', { name: UI.add(tab), exact: true }).click();
const name = (i: number, tab: string) => C.name(i, tab);
const stored = (page: Page) => page.evaluate((k) => localStorage.getItem(k), FOLIO);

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
}

/** What the branch lays out and draws for the stored folio. */
async function layoutOf(page: Page): Promise<{ L: FolioLayout; svg: string }> {
  const f = parseFolio(JSON.parse((await stored(page))!), lookup).folio;
  const L = folioLayout(f, MM, lookup);
  return { L, svg: folioSvg(f, L, MM, 'file') };
}

async function downloadSvg(page: Page, root: 'folio' | 'tool' = 'folio'): Promise<string> {
  const btn = root === 'folio' ? fo(page, 'dlSvg') : page.locator('#dlSvg');
  const [d] = await Promise.all([page.waitForEvent('download'), btn.click()]);
  return readFile((await d.path())!, 'utf8');
}

type Seg = [number, number, number, number];
/** The straight segments of the SVG's paths with this fill or stroke colour. */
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
const GAPS = '#cdcdcd';
const TILES = '#7a9cc6';
const LINES = '#969696';
/** Is any point of the segments (ends and midpoint) strictly inside the rect, past SVG rounding? */
const anyInside = (segs: Seg[], b: Rect, by = 0.01) =>
  segs.some(([x0, y0, x1, y1]) =>
    [0, 0.5, 1].some((t) => {
      const x = x0 + (x1 - x0) * t;
      const y = y0 + (y1 - y0) * t;
      return x > b.x + by && x < b.x + b.w - by && y > b.y + by && y < b.y + b.h - by;
    }),
  );

/** Type a page rect into the selected block's fields (anchor 'page'). */
async function placeOnPage(page: Page, r: Rect) {
  await fo(page, 'x').fill('0');
  await fo(page, 'anchor').selectOption('page');
  for (const [f, v] of Object.entries(r)) await fo(page, f).fill(String(v));
}
const byType = (L: FolioLayout, t: string): PlacedBlock => L.blocks.find((pb) => pb.block.type === t)!;

// ---------- its own tab ----------

test('the Letter box tab: form, stats, reload; saved under its own key', async ({ page }) => {
  await open(page, '#/initial');
  await expect(page.locator('#tools').getByRole('link', { name: INITIAL_COPY.tab })).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('#toolTitle')).toHaveText(INITIAL_COPY.title);
  await expect(page.locator('#preview svg')).toBeVisible();
  // Defaults: 2 lines, square on Uncial with a 3 mm nib: 36 mm, lines 1–2.
  await expect(page.locator('#stats')).toContainText('Box 36 mm × 36 mm');
  await expect(page.locator('#stats')).toContainText('spans lines 1–2');
  await expect(tool(page, 'freeBox')).toBeHidden(); // Free is for a folio only
  await expect(tool(page, 'widthBox')).toBeHidden(); // square
  await tool(page, 'lines').fill('3');
  await expect(page.locator('#stats')).toContainText('spans lines 1–3');
  await tool(page, 'widthMode').selectOption('set');
  await tool(page, 'width').fill('25');
  await expect(page.locator('#stats')).toContainText('Box 25 mm ×');
  await tool(page, 'preset').selectOption('insular');
  await expect(tool(page, 'xNibs')).toHaveValue('3.5');
  const saved = JSON.parse((await page.evaluate((k) => localStorage.getItem(k), INITIAL))!);
  expect(saved).toMatchObject({ v: 1, lines: 3, widthMode: 'set', width: 25, xNibs: 3.5 });
  await page.reload();
  await expect(tool(page, 'lines')).toHaveValue('3');
  await expect(page.locator('#stats')).toContainText('Box 25 mm ×');
  // The download draws the box over its lines: no line inside the box.
  const svg = await downloadSvg(page, 'tool');
  expect(segments(svg, 'stroke', LINES).length).toBeGreaterThan(4);
});

test('the Letter box tab: lines that don’t fit say so, and both downloads are off; a 0 line count is an error, not a crash', async ({ page }) => {
  await open(page, '#/initial');
  await tool(page, 'nib').fill('25');
  await tool(page, 'xNibs').fill('20');
  await tool(page, 'lines').fill('20');
  await expect(page.locator('#stats')).toContainText('The box and its lines don’t fit on the page');
  await expect(page.locator('#dlPdf')).toBeDisabled();
  await expect(page.locator('#dlSvg')).toBeDisabled();
  await tool(page, 'lines').fill('0');
  await expect(page.locator('#err')).toContainText(INITIAL_COPY.wholeRange(INITIAL_COPY.labels.lines, 1, 20));
  await expect(page.locator('#dlSvg')).toBeDisabled();
  await tool(page, 'startLine').fill('-1');
  await expect(page.locator('#err')).toContainText(INITIAL_COPY.labels.startLine);
  await tool(page, 'lines').fill('2');
  await tool(page, 'startLine').fill('1');
  await tool(page, 'nib').fill('3');
  await tool(page, 'xNibs').fill('4');
  await expect(page.locator('#dlSvg')).toBeEnabled();
});

test('the Letter box tab follows another browser tab', async ({ context }) => {
  const a = await context.newPage();
  await open(a, '#/initial');
  const b = await context.newPage();
  await b.goto('./#/initial');
  await expect(tool(b, 'lines')).toHaveValue('2');
  await tool(a, 'lines').fill('4');
  await expect(tool(b, 'lines')).toHaveValue('4');
  await expect(b.locator('#stats')).toContainText('spans lines 1–4');
  await a.locator('#units').getByRole('button', { name: 'in' }).click();
  await expect(b.locator('#stats')).toContainText(' in');
});

// ---------- in a folio ----------

test('a new letter box starts at the text block’s top-left, square on 2 lines; Fill text block is off', async ({ page }) => {
  await open(page, '#/folio');
  await add(page, ruling.tab);
  await add(page, initial.tab);
  await expect(list(page)).toHaveText([name(1, initial.tab), name(0, ruling.tab)]);
  const box = JSON.parse((await stored(page))!).blocks[1];
  expect(box.rect).toEqual(initial.inFolio!.defaultRect!(initial.defaults(), { w: 1000, h: 1000 }));
  expect(box.anchor).toBe('text');
  await expect(fo(page, 'fillText')).toBeDisabled();
  // Why it is off: beside the button, and as its accessible description.
  await expect(fo(page, 'fillTextNote')).toBeVisible();
  await expect(fo(page, 'fillTextNote')).toHaveText(UI.noFillText);
  await expect(fo(page, 'fillText')).toHaveAccessibleDescription(UI.noFillText);
  // Linked by aria-describedby to the note's generated id (not aria-description, a draft).
  const noteId = await fo(page, 'fillTextNote').getAttribute('id');
  expect(noteId).toMatch(/^folio-fill-text-note-\d+$/);
  await expect(fo(page, 'fillText')).toHaveAttribute('aria-describedby', noteId!);
  await expect(fo(page, 'fillText')).not.toHaveAttribute('aria-description');
  await expect(fo(page, 'x')).toHaveValue('0');
  await expect(fo(page, 'placeNote')).toContainText(UI.follows(name(0, ruling.tab)));
  await expect(fo(page, 'rectNote')).toHaveText(UI.looksIn);
  await expect(field(page, 'freeBox')).toBeVisible();
  await expect(fo(page, 'warn')).toBeHidden();
  // Another block: no reason shown, no description.
  await list(page).nth(1).click();
  await expect(fo(page, 'fillTextNote')).toBeHidden();
  await expect(fo(page, 'fillText')).not.toHaveAttribute('aria-describedby');
  await expect(fo(page, 'fillTextNote')).not.toHaveAttribute('id');
  await expect(fo(page, 'fillText')).toHaveAccessibleDescription('');
});

test('the owner’s example: page-filling plait, offset ruling, letter box at the ruling’s top-left', async ({ page }) => {
  const plaitRect = { x: 10, y: 10, w: 195, h: 235 };
  const rulingRect = { x: 90, y: 30, w: 100, h: 100 };
  await open(page, '#/folio');
  await add(page, plait.tab);
  await placeOnPage(page, plaitRect);
  await field(page, 'sizeBy').getByRole('button', { name: 'Area' }).click();
  await field(page, 'squareLock').uncheck();
  await field(page, 'cols').fill('13');
  await field(page, 'rows').fill('15');
  await field(page, 'fillArea').click();
  await add(page, ruling.tab);
  await placeOnPage(page, rulingRect);
  await add(page, initial.tab);
  await placeOnPage(page, { x: 92, y: 32, w: 10, h: 10 }); // where it looks for lines: the ruling's top-left
  await expect(list(page)).toHaveText([name(2, initial.tab), name(1, ruling.tab), name(0, plait.tab)]);
  await expect(fo(page, 'placeNote')).toContainText(UI.follows(name(1, ruling.tab)));
  await expect(fo(page, 'warn')).toBeHidden();

  const { L, svg: expected } = await layoutOf(page);
  const svg = await downloadSvg(page);
  expect(svg).toBe(expected);
  const box = byType(L, 'initial');
  expect(box.place!.follows).toBe(1);
  // Sits on the ruling's first lines, at its left edge.
  expect(box.rect.x).toBeCloseTo(rulingRect.x, 6);
  // Plait tiles under the ruling (and so under the box) are gone…
  expect(anyInside(segments(svg, 'fill', GAPS), rulingRect)).toBe(false);
  expect(anyInside(segments(svg, 'stroke', TILES), rulingRect)).toBe(false);
  // …and no ruling line shows under the box or its gap. (The outline, drawn in the same grey, lies on the box's edges;
  // the gap is the ruling's nib, 3 mm, between the outline's right edge and the rect's.)
  const lines = segments(svg, 'stroke', LINES);
  const gap = 3;
  const outline = { ...box.rect, w: box.rect.w - gap };
  expect(anyInside(lines, outline)).toBe(false);
  expect(anyInside(lines, { x: outline.x + outline.w, y: box.rect.y, w: gap, h: box.rect.h })).toBe(false);
  // Lines beside the box are still drawn.
  expect(lines.some(([x0, y0, , y1]) => y0 === y1 && x0 > box.rect.x + box.rect.w - 0.01 && y0 < box.rect.y + box.rect.h)).toBe(true);
  // The placed size is shown read-only beside the note.
  await expect(fo(page, 'placeNote')).toContainText('Box 36 mm × 36 mm');
});

test('a box hanging into a plait hides whole plait tiles', async ({ page }) => {
  const plaitRect = { x: 10, y: 10, w: 195, h: 235 };
  const rulingRect = { x: 90, y: 30, w: 100, h: 100 };
  await open(page, '#/folio', {
    v: 1,
    blocks: [
      { type: 'plait', anchor: 'page', rect: plaitRect, params: { sizeBy: 'tile', tw: 15, th: 15, cols: 13, rows: 15 } },
      { type: 'ruling', anchor: 'page', rect: rulingRect },
      { type: 'initial', anchor: 'page', rect: { x: 92, y: 32, w: 10, h: 10 }, params: { hang: 12 } },
    ],
  });
  await expect(fo(page, 'placeNote')).toContainText(UI.follows(name(1, ruling.tab)));
  const { L, svg: expected } = await layoutOf(page);
  const svg = await downloadSvg(page);
  expect(svg).toBe(expected);
  const box = byType(L, 'initial');
  const pl = byType(L, 'plait');
  const p = pl.params as PlaitBlockParams;
  expect(box.rect.x).toBeLessThan(rulingRect.x - 10); // it hangs out over the plait
  const gaps = segments(svg, 'fill', GAPS);
  // Every tile the box overlaps by more than 0.5 mm both ways is gone whole: no gap inside it.
  let hiddenTiles = 0;
  for (let i = 0; i < p.cols; i++)
    for (let j = 0; j < p.rows; j++) {
      const t = { x: pl.x + i * p.tw, y: pl.y + j * p.th, w: p.tw, h: p.th };
      const ox = Math.min(t.x + t.w, box.rect.x + box.rect.w) - Math.max(t.x, box.rect.x);
      const oy = Math.min(t.y + t.h, box.rect.y + box.rect.h) - Math.max(t.y, box.rect.y);
      if (ox > 0.5 && oy > 0.5) {
        hiddenTiles++;
        expect(anyInside(gaps, t), `tile ${i},${j}`).toBe(false);
      }
    }
  expect(hiddenTiles).toBeGreaterThan(0);
  // The hole is larger than the box: a tile reaching past its left edge is gone too.
  expect(anyInside(gaps, { x: box.rect.x - 1, y: box.rect.y + 1, w: 1, h: 1 }, 0)).toBe(false);
});

test('the Follows note names the ruling by its place in the list, after a reorder and a delete', async ({ page }) => {
  await open(page, '#/folio', {
    v: 1,
    blocks: [
      { type: 'ruling', anchor: 'text', rect: 'textblock' },
      { type: 'ruling', anchor: 'text', rect: { x: 0, y: 0, w: 80, h: 60 }, params: { nib: 2 } },
      { type: 'initial', anchor: 'text', rect: { x: 2, y: 2, w: 10, h: 10 } },
    ],
  });
  await expect(fo(page, 'placeNote')).toContainText(UI.follows(name(1, ruling.tab)));
  // Down a layer: now under ruling 2 (formerly 1 is still below it), it follows the nearest below, ruling 1.
  await fo(page, 'moveDown').click();
  await expect(fo(page, 'selName')).toHaveText(name(1, initial.tab));
  await expect(fo(page, 'placeNote')).toContainText(UI.follows(name(0, ruling.tab)));
  await expect(fo(page, 'warn')).toContainText(C.overlap(name(1, initial.tab), name(2, ruling.tab)));
  // Back up, then delete the ruling it followed: it follows the one left, renumbered.
  await fo(page, 'moveUp').click();
  await expect(fo(page, 'placeNote')).toContainText(UI.follows(name(1, ruling.tab)));
  await entry(page, name(1, ruling.tab)).click();
  await fo(page, 'remove').click();
  await entry(page, name(1, initial.tab)).click();
  await expect(fo(page, 'placeNote')).toContainText(UI.follows(name(0, ruling.tab)));
});

test('Free keeps the box at its own rect, with the plain rect fields; the note says Free', async ({ page }) => {
  await open(page, '#/folio', {
    v: 1,
    blocks: [
      { type: 'ruling', anchor: 'text', rect: 'textblock' },
      { type: 'initial', anchor: 'text', rect: { x: 2, y: 2, w: 30, h: 30 } },
    ],
  });
  await expect(fo(page, 'rectNote')).toHaveText(UI.looksIn);
  await field(page, 'free').check();
  await expect(fo(page, 'placeNote')).toContainText(UI.free);
  await expect(fo(page, 'rectNote')).toHaveText('');
  await expect(fo(page, 'warn')).toBeHidden();
  const { L } = await layoutOf(page);
  const box = byType(L, 'initial');
  expect(box.rect).toEqual(box.stored);
  expect(JSON.parse((await stored(page))!).blocks[1].params.free).toBe(true);
  await field(page, 'free').uncheck();
  await expect(fo(page, 'placeNote')).toContainText(UI.follows(name(0, ruling.tab)));
});

test('changing the anchor keeps the stored rect (not the placed one) where it is on the page', async ({ page }) => {
  const stored0 = { x: 2, y: 3, w: 10, h: 12 };
  await open(page, '#/folio', {
    v: 1,
    blocks: [
      { type: 'ruling', anchor: 'text', rect: 'textblock' },
      { type: 'initial', anchor: 'text', rect: stored0 },
    ],
  });
  const before = byType((await layoutOf(page)).L, 'initial');
  await expect(fo(page, 'w')).toHaveValue('10');
  await fo(page, 'anchor').selectOption('page');
  const after = JSON.parse((await stored(page))!).blocks[1];
  expect(after.anchor).toBe('page');
  expect(after.rect.x).toBeCloseTo(before.stored.x, 9);
  expect(after.rect.y).toBeCloseTo(before.stored.y, 9);
  expect([after.rect.w, after.rect.h]).toEqual([stored0.w, stored0.h]);
  // The fields still show the stored size, and the placed box hasn't moved.
  await expect(fo(page, 'w')).toHaveValue('10');
  await expect(fo(page, 'h')).toHaveValue('12');
  expect(byType((await layoutOf(page)).L, 'initial').rect).toEqual(before.rect);
});
