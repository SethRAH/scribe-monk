/**
 * Folio layers in the UI (#/folio), against the production build: the block
 * list shows the top layer first (a reversed view: storage and draw order
 * are unchanged); Move up / Move down reorder the selected block (up = a
 * higher layer, drawn later), each disabled at its end of the list; the
 * selection follows the moved block; a move is saved and survives a
 * reload; the snap is re-evaluated. And the owner's example, built through
 * the UI: a plait filling the page under a ruling offset to the top right
 * (plait tiles under the ruling gone, the ruling whole, the rest of the
 * plait drawn), then the ruling moved below the plait (the ruling cut
 * instead). Every test fails on an uncaught page error or a console error.
 *
 * Page settings: mm, Letter, auto (portrait): 215.9 × 279.4 mm.
 */
import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { FOLIO_COPY as C, FOLIO_UI as UI } from '../src/core/folio-copy.ts';

const FOLIO = 'scribe-monk:folio:v1';
const PAGE = 'scribe-monk:page:v1';
const MM = JSON.stringify({ v: 1, unit: 'mm', paper: 'letter', orient: 'auto', fit: false });

let errors: string[] = [];
test.beforeEach(({ page }) => {
  errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
});
test.afterEach(() => {
  expect(errors).toEqual([]);
});

const fo = (page: Page, f: string) => page.locator(`main[data-shell="folio"] [data-fo="${f}"]`);
const field = (page: Page, f: string) => fo(page, 'blockForm').locator(`[data-f="${f}"]`);
const list = (page: Page) => fo(page, 'list').getByRole('button');
const entry = (page: Page, name: string) => fo(page, 'list').getByRole('button', { name, exact: true });
const tab = (page: Page, name: string) => page.locator('#tools').getByRole('link', { name });
const add = (page: Page, what: 'plait grid' | 'ruling lines') => page.getByRole('button', { name: `Add ${what}` }).click();
const up = (page: Page) => fo(page, 'moveUp');
const down = (page: Page) => fo(page, 'moveDown');
const stored = (page: Page) => page.evaluate((k) => localStorage.getItem(k), FOLIO);
const storedJson = async (page: Page) => JSON.parse((await stored(page))!) as { blocks: { type: string; rect: unknown; params: Record<string, unknown> }[] };

async function openFolio(page: Page, folio?: unknown) {
  await page.goto('./');
  await page.evaluate(
    ([fk, f, pk, p]) => {
      localStorage.clear();
      localStorage.setItem(pk, p);
      if (f !== null) localStorage.setItem(fk, f);
    },
    [FOLIO, folio === undefined ? null : JSON.stringify(folio), PAGE, MM] as const,
  );
  await page.goto('about:blank');
  await page.goto('./#/folio');
  await expect(tab(page, 'Folio')).toHaveAttribute('aria-current', 'page');
}

/** A ruling at a page rect (mm); 3 mm high draws no lines. */
const ruling = (x: number, y: number, w = 50, h = 3) => ({ type: 'ruling', anchor: 'page', rect: { x, y, w, h } });

/** The SVG download's text. */
async function downloadSvg(page: Page): Promise<string> {
  const [d] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download SVG' }).click()]);
  return readFile(await d.path(), 'utf8');
}

type Seg = [number, number, number, number];
/** The straight segments of the SVG's paths with this fill or stroke colour (M/L/Z only, as every block draws). */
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

/** Plait gaps (shade 205), plait tile lines and border, ruling lines (thin). */
const GAPS = '#cdcdcd';
const TILES = '#7a9cc6';
const LINES = '#969696';

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
/** Is any point of the segments (ends and midpoints) strictly inside the box (by more than 0.01 mm, past SVG rounding)? */
const anyInside = (segs: Seg[], b: Box) =>
  segs.some(([x0, y0, x1, y1]) =>
    [0, 0.5, 1].some((t) => {
      const x = x0 + (x1 - x0) * t;
      const y = y0 + (y1 - y0) * t;
      return x > b.x + 0.01 && x < b.x + b.w - 0.01 && y > b.y + 0.01 && y < b.y + b.h - 0.01;
    }),
  );

/** Type a page rect into the selected block's fields (anchor 'page'). */
async function placeOnPage(page: Page, r: Box) {
  await fo(page, 'x').fill('0'); // a 'textblock' rect becomes a numeric one (anchored to the text block)…
  await fo(page, 'anchor').selectOption('page'); // …then measured from the page
  for (const [f, v] of Object.entries(r)) await fo(page, f).fill(String(v));
}

test('the owner’s example: a page-filling plait under an offset ruling, then the ruling moved below it', async ({ page }) => {
  const plaitRect = { x: 10, y: 10, w: 195, h: 235 };
  const rulingRect = { x: 90, y: 30, w: 100, h: 100 };

  await openFolio(page);
  // A plait filling the page: its box, then its form's fill (area mode) fills the box.
  await add(page, 'plait grid');
  await placeOnPage(page, plaitRect);
  await field(page, 'sizeBy').getByRole('button', { name: 'Area' }).click();
  await field(page, 'squareLock').uncheck();
  await field(page, 'cols').fill('13');
  await field(page, 'rows').fill('15');
  await field(page, 'fillArea').click();
  // A ruling offset to the top right, leaving plait along the left and the bottom.
  await add(page, 'ruling lines');
  await placeOnPage(page, rulingRect);
  await expect(list(page)).toHaveText(['Ruling lines 2', 'Plait grid 1']);
  // Layers hide, so no overlap warning (and nothing is completely hidden).
  await expect(fo(page, 'warn')).not.toContainText('overlap');
  await expect(fo(page, 'warn')).not.toContainText('completely hidden');

  const top = await downloadSvg(page);
  const gaps = segments(top, 'fill', GAPS);
  const tiles = segments(top, 'stroke', TILES);
  const lines = segments(top, 'stroke', LINES);
  // The plait tiles under the ruling are gone…
  expect(gaps.length).toBeGreaterThan(50);
  expect(anyInside(gaps, rulingRect)).toBe(false);
  expect(anyInside(tiles, rulingRect)).toBe(false);
  // …the rest of the plait is still drawn: along the left, along the bottom, and the corner beyond both.
  expect(gaps.some(([x, y]) => x < rulingRect.x - 5 && y > rulingRect.y && y < rulingRect.y + rulingRect.h)).toBe(true);
  expect(gaps.some(([x, y]) => y > rulingRect.y + rulingRect.h + 5 && x > rulingRect.x && x < rulingRect.x + rulingRect.w)).toBe(true);
  expect(anyInside(gaps, { x: plaitRect.x, y: plaitRect.y, w: rulingRect.x - plaitRect.x, h: plaitRect.h })).toBe(true);
  // …and the ruling's lines are whole: every across line runs the full width of its rect.
  const across = lines.filter(([, y0, , y1]) => y0 === y1);
  expect(across.length).toBeGreaterThan(5);
  for (const [x0, , x1] of across) expect([x0, x1]).toEqual([rulingRect.x, rulingRect.x + rulingRect.w]);

  // Move the ruling below the plait: the selection follows it; it is now the bottom layer.
  await expect(entry(page, 'Ruling lines 2')).toHaveAttribute('aria-current', 'true');
  await expect(up(page)).toBeDisabled();
  await down(page).click();
  await expect(list(page)).toHaveText(['Plait grid 2', 'Ruling lines 1']);
  await expect(entry(page, 'Ruling lines 1')).toHaveAttribute('aria-current', 'true');
  await expect(fo(page, 'selName')).toHaveText('Ruling lines 1');
  await expect(down(page)).toBeDisabled();
  await expect(up(page)).toBeEnabled();
  await expect(fo(page, 'x')).toHaveValue(String(rulingRect.x));
  expect((await storedJson(page)).blocks.map((b) => b.type)).toEqual(['ruling', 'plait']);

  // The plait covers the whole ruling now: its lines are cut, and the plait under it is back.
  const below = await downloadSvg(page);
  expect(segments(below, 'stroke', LINES)).toEqual([]);
  expect(anyInside(segments(below, 'fill', GAPS), rulingRect)).toBe(true);
  await expect(fo(page, 'warn')).toContainText(C.hidden('Ruling lines 1'));

  // The move survives a reload.
  const saved = await stored(page);
  await page.reload();
  await expect(list(page)).toHaveText(['Plait grid 2', 'Ruling lines 1']);
  expect(await stored(page)).toBe(saved);
  expect(await downloadSvg(page)).toBe(below);
});

test('list top layer first; Move up / Move down at the ends, the selection following, saved, after a reload', async ({ page }) => {
  await openFolio(page, { v: 1, blocks: [ruling(30, 40), ruling(30, 100), ruling(30, 160)] });
  await expect(fo(page, 'list')).toBeVisible();
  await expect(page.locator('main[data-shell="folio"]')).toContainText(UI.labels.layersNote);
  await expect(up(page)).toHaveText(UI.labels.moveUp);
  await expect(down(page)).toHaveText(UI.labels.moveDown);
  await expect(list(page)).toHaveText(['Ruling lines 3', 'Ruling lines 2', 'Ruling lines 1']);
  // Loading selects the top layer (first in the list); it can't go higher. Selecting writes nothing.
  const seeded = await stored(page);
  await expect(list(page).nth(0)).toHaveAttribute('aria-current', 'true');
  await expect(up(page)).toBeDisabled();
  await expect(down(page)).toBeEnabled();
  // The bottom layer can't go lower.
  await entry(page, 'Ruling lines 1').click();
  await expect(down(page)).toBeDisabled();
  await expect(up(page)).toBeEnabled();
  expect(await stored(page)).toBe(seeded);

  // The middle one (y 100) up: it becomes the top layer, renamed by its new place, and stays selected.
  await entry(page, 'Ruling lines 2').click();
  await expect(up(page)).toBeEnabled();
  await expect(down(page)).toBeEnabled();
  await up(page).click();
  await expect(list(page).nth(0)).toHaveAttribute('aria-current', 'true');
  await expect(fo(page, 'selName')).toHaveText('Ruling lines 3');
  await expect(fo(page, 'y')).toHaveValue('100');
  await expect(up(page)).toBeDisabled();
  const ys = async () => (await storedJson(page)).blocks.map((b) => (b.rect as Box).y);
  expect(await ys()).toEqual([40, 160, 100]);

  // Down twice: the bottom layer.
  await down(page).click();
  await down(page).click();
  await expect(list(page).nth(2)).toHaveAttribute('aria-current', 'true');
  await expect(fo(page, 'selName')).toHaveText('Ruling lines 1');
  await expect(fo(page, 'y')).toHaveValue('100');
  await expect(down(page)).toBeDisabled();
  expect(await ys()).toEqual([100, 40, 160]);

  // After a reload: the same order; the moved block is where it was put.
  await page.reload();
  await expect(list(page)).toHaveText(['Ruling lines 3', 'Ruling lines 2', 'Ruling lines 1']);
  expect(await ys()).toEqual([100, 40, 160]);
  await entry(page, 'Ruling lines 1').click();
  await expect(fo(page, 'y')).toHaveValue('100');
  await expect(down(page)).toBeDisabled();

  // One block: both off.
  await openFolio(page, { v: 1, blocks: [ruling(30, 40)] });
  await expect(up(page)).toBeDisabled();
  await expect(down(page)).toBeDisabled();
});

test('a move re-evaluates the snap: the first ruling in draw order filling the text block snaps it', async ({ page }) => {
  // Two rulings filling the text block, different nibs, so they end the text block on different lines.
  await openFolio(page, { v: 1, blocks: [{ type: 'ruling', params: { nib: 5 } }, { type: 'ruling', params: { nib: 2 } }] });
  const stats = async () => (await fo(page, 'stats').textContent()) ?? '';
  const before = await stats();
  await expect(fo(page, 'warn')).toContainText(C.severalSnap('Ruling lines 1'));
  // Swap them: the nib-2 ruling is now first in draw order and snaps the text block instead.
  await entry(page, 'Ruling lines 2').click();
  await down(page).click();
  expect((await storedJson(page)).blocks.map((b) => b.params.nib)).toEqual([2, 5]);
  await expect.poll(stats).not.toBe(before);
  // Back again: the same as before.
  await up(page).click();
  await expect.poll(stats).toBe(before);
  expect((await storedJson(page)).blocks.map((b) => b.params.nib)).toEqual([5, 2]);
});

test('selection in screen order: load, file open and a sync past the end select the top layer; delete selects the layer below, else above; deleting the last selects nothing', async ({ page, context }) => {
  const selected = () => fo(page, 'list').locator('button[aria-current="true"]');

  // Load: the top layer (first entry).
  await openFolio(page, { v: 1, blocks: [ruling(30, 40), ruling(30, 100), ruling(30, 160)] });
  await expect(selected()).toHaveCount(1);
  await expect(list(page).nth(0)).toHaveAttribute('aria-current', 'true');
  await expect(fo(page, 'selName')).toHaveText('Ruling lines 3');

  // File open (a folio with blocks asks first): the top layer of the opened folio.
  await entry(page, 'Ruling lines 1').click();
  page.once('dialog', (d) => void d.accept());
  const file = { v: 1, blocks: [ruling(30, 50), ruling(30, 110), ruling(30, 170), ruling(30, 200)] };
  await fo(page, 'fileInput').setInputFiles({ name: 'four.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(file)) });
  await expect(list(page)).toHaveText(['Ruling lines 4', 'Ruling lines 3', 'Ruling lines 2', 'Ruling lines 1']);
  await expect(selected()).toHaveCount(1);
  await expect(list(page).nth(0)).toHaveAttribute('aria-current', 'true');
  await expect(fo(page, 'y')).toHaveValue('200');

  // A sync from another tab that leaves the selection past the end: the top layer.
  await expect(list(page).nth(0)).toHaveAttribute('aria-current', 'true'); // draw index 3
  const other = await context.newPage();
  await other.goto('./#/folio');
  await expect(list(other)).toHaveCount(4);
  await entry(other, 'Ruling lines 1').click();
  await fo(other, 'remove').click(); // other tab: 3 blocks left, saved
  await expect(list(page)).toHaveCount(3);
  await expect(selected()).toHaveCount(1);
  await expect(list(page).nth(0)).toHaveAttribute('aria-current', 'true');
  await expect(fo(page, 'selName')).toHaveText('Ruling lines 3');
  await other.close();

  // Delete in the middle: the next entry down the list (the layer below).
  await entry(page, 'Ruling lines 2').click(); // y 170
  await fo(page, 'remove').click();
  await expect(list(page)).toHaveText(['Ruling lines 2', 'Ruling lines 1']);
  await expect(entry(page, 'Ruling lines 1')).toHaveAttribute('aria-current', 'true');
  await expect(fo(page, 'y')).toHaveValue('110');

  // Delete the bottom one: there is none below, so the one above.
  await fo(page, 'remove').click();
  await expect(list(page)).toHaveText(['Ruling lines 1']);
  await expect(entry(page, 'Ruling lines 1')).toHaveAttribute('aria-current', 'true');
  await expect(fo(page, 'y')).toHaveValue('200');

  // Delete the last block: nothing selected, no selection panel, no form.
  await fo(page, 'remove').click();
  await expect(list(page)).toHaveCount(0);
  await expect(fo(page, 'list')).toHaveText(UI.empty);
  await expect(fo(page, 'selected')).toBeHidden();
  await expect(fo(page, 'blockForm').locator('*')).toHaveCount(0);
  expect((await storedJson(page)).blocks).toEqual([]);
});

test('a sync into a folio with nothing selected selects the top layer (not the bottom one)', async ({ page, context }) => {
  // Tab A: an empty folio, so nothing is selected.
  await openFolio(page, { v: 1, blocks: [] });
  await expect(fo(page, 'list')).toHaveText(UI.empty);
  await expect(fo(page, 'selected')).toBeHidden();
  // Tab B writes two blocks in one save (one storage event in A).
  const b = await context.newPage();
  await b.goto('./#/folio');
  await b.evaluate((k) => localStorage.setItem(k, JSON.stringify({ v: 1, blocks: [{ type: 'ruling' }, { type: 'plait' }] })), FOLIO);
  // Tab A follows and selects the top layer.
  await expect(list(page)).toHaveText(['Plait grid 2', 'Ruling lines 1']);
  await expect(list(page).nth(0)).toHaveAttribute('aria-current', 'true');
  await expect(fo(page, 'selName')).toHaveText('Plait grid 2');
  await expect(field(page, 'cols')).toBeVisible();
  await b.close();
});

test('keyboard: a move button that disables itself at an end hands focus to the other one', async ({ page }) => {
  await openFolio(page, { v: 1, blocks: [ruling(30, 40), ruling(30, 100), ruling(30, 160)] });
  await entry(page, 'Ruling lines 2').click();
  // Up from the middle: now the top layer; Move up is off, so focus moves to Move down (not to the page body).
  await up(page).focus();
  await page.keyboard.press('Enter');
  await expect(fo(page, 'selName')).toHaveText('Ruling lines 3');
  await expect(up(page)).toBeDisabled();
  await expect(down(page)).toBeFocused();
  // The keyboard keeps working from there: down twice, to the bottom; then focus is on Move up.
  await page.keyboard.press('Enter');
  await expect(fo(page, 'selName')).toHaveText('Ruling lines 2');
  await expect(down(page)).toBeFocused(); // not at an end: focus stays put
  await page.keyboard.press('Enter');
  await expect(fo(page, 'selName')).toHaveText('Ruling lines 1');
  await expect(down(page)).toBeDisabled();
  await expect(up(page)).toBeFocused();
  expect((await storedJson(page)).blocks.map((bl) => (bl.rect as Box).y)).toEqual([100, 40, 160]);
});
