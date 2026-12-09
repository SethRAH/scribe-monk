/**
 * Smoke tests of the built page: it loads, draws the preview, edits work,
 * settings survive a reload, old saves load, and both downloads produce files.
 * Every test fails on an uncaught page error or a console error.
 */
import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';

const KEY = 'scribe-monk:plait:v1';
/** Blobs and main's (d03c8c5) re-saved bytes; see tests/fixtures/gen-resave-corpus.mjs. */
const corpus = JSON.parse(readFileSync(new URL('../tests/fixtures/resave-corpus.json', import.meta.url), 'utf8')) as {
  cases: { group: string; name: string; blob: string | null; resaved: string }[];
};
const corpusCase = (name: string) => corpus.cases.find((c) => c.name === name)!;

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

/** A field of the block's form, looked up the way the form does: by data-f inside its container. */
const field = (page: Page, f: string) => page.locator(`#blockForm [data-f="${f}"]`);
const stored = (page: Page) => page.evaluate((k) => localStorage.getItem(k), KEY);

/**
 * Put a raw plait blob in an otherwise empty localStorage, then load the page:
 * a user arriving from before the shared page settings (scribe-monk:page:v1).
 */
async function loadWith(page: Page, blob: string) {
  await page.goto('./');
  await page.evaluate(([k, v]) => {
    localStorage.clear();
    localStorage.setItem(k!, v!);
  }, [KEY, blob]);
  await page.reload();
}

test('loads, draws the preview, and downloads the SVG', async ({ page }) => {
  await page.goto('./');

  await expect(page.getByRole('heading', { name: 'Celtic plait grid' })).toBeVisible();
  const preview = page.locator('#preview svg');
  await expect(preview).toBeVisible();
  expect(await preview.locator('path').count()).toBeGreaterThan(0);
  await expect(page.locator('#stats')).toHaveText('Grid 6 in × 3.75 in · page landscape');

  // The block's form is wired: an edit reaches the page's stats line and redraws the preview.
  const before = await preview.getAttribute('viewBox');
  await page.getByLabel('Tiles across').fill('4');
  await expect(page.locator('#stats')).toHaveText('Grid 3 in × 3.75 in · page portrait');
  await expect(preview).not.toHaveAttribute('viewBox', before!);

  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download SVG' }).click()]);
  expect(download.suggestedFilename()).toBe('plait-grid-4x5-0.75x0.75in-cord0.25.svg');
  const svg = await readFile(await download.path(), 'utf8');
  expect(svg).toMatch(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
  expect(svg).toContain('width="76.7mm"');
  await expect(page.locator('#status')).toHaveText('Saved plait-grid-4x5-0.75x0.75in-cord0.25.svg');
});

test('the form is cloned from its template into #blockForm, scoped by data-f with no ids', async ({ page }) => {
  await page.goto('./');
  const form = page.locator('#blockForm');
  for (const f of ['sizeBy', 'tw', 'th', 'cols', 'rows', 'cordMode', 'cordPct', 'shade', 'outline', 'tiles', 'fillArea']) {
    await expect(form.locator(`[data-f="${f}"]`), f).toHaveCount(1);
  }
  await expect(form.locator('[id]')).toHaveCount(0);
  // The template itself stays inert: its fields are not in the live document.
  await expect(page.locator('[data-f="cols"]')).toHaveCount(1);
  await expect(field(page, 'cols')).toHaveValue('8');
  // On its own page the fill button fills the printable area (FormContext.place 'page').
  await expect(field(page, 'fillArea')).toHaveText('Fill printable area');
});

test('mm / inches toggle changes the display, not the drawing', async ({ page }) => {
  await page.goto('./');
  const preview = page.locator('#preview');
  const svgIn = await preview.innerHTML();
  await expect(field(page, 'tw')).toHaveValue('0.75');

  await page.locator('#units button[data-v="mm"]').click();
  await expect(page.locator('#units button[data-v="mm"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(field(page, 'tw')).toHaveValue('19.05');
  await expect(page.locator('#stats')).toHaveText(/^Grid 152\.4 mm × 95\.25 mm/);
  expect(await preview.innerHTML()).toBe(svgIn);

  await page.locator('#units button[data-v="in"]').click();
  await expect(field(page, 'tw')).toHaveValue('0.75');
  await expect(page.locator('#stats')).toHaveText('Grid 6 in × 3.75 in · page landscape');
});

test('settings survive a reload (localStorage round trip)', async ({ page }) => {
  await page.goto('./');
  await page.locator('#units button[data-v="mm"]').click();
  await field(page, 'cols').fill('3');
  await field(page, 'rows').fill('2');
  await page.locator('#paper').selectOption('a4');
  await field(page, 'shade').selectOption('none');
  await expect(page.locator('#stats')).toHaveText(/^Grid 57\.15 mm × 38\.1 mm/);
  const saved = await stored(page);
  expect(JSON.parse(saved!)).toMatchObject({ v: 1, unit: 'mm', cols: 3, rows: 2, paper: 'a4', shade: 'none' });

  await page.reload();
  await expect(page.locator('#stats')).toHaveText(/^Grid 57\.15 mm × 38\.1 mm/);
  await expect(field(page, 'cols')).toHaveValue('3');
  await expect(field(page, 'rows')).toHaveValue('2');
  await expect(page.locator('#paper')).toHaveValue('a4');
  await expect(field(page, 'shade')).toHaveValue('none');
  await expect(page.locator('#units button[data-v="mm"]')).toHaveAttribute('aria-pressed', 'true');
  // Loading and re-rendering rewrote exactly the same bytes.
  expect(await stored(page)).toBe(saved);
});

test('an old v1 save (before the sizing fields) loads, draws, and is re-saved as main would', async ({ page }) => {
  const c = corpusCase('pre-sizing 219d983: rectangular tile, no shade');
  expect(c.blob).not.toContain('sizeBy');
  await loadWith(page, c.blob!);

  await expect(page.locator('#preview svg path').first()).toBeAttached();
  await expect(field(page, 'cols')).toHaveValue('6');
  await expect(field(page, 'rows')).toHaveValue('3');
  await expect(field(page, 'shade')).toHaveValue('none');
  await expect(page.locator('#err')).toBeEmpty();
  await expect(page.locator('#stats')).not.toBeEmpty();
  // The page saves on load: byte-identical to main's serializeSettings(parseSettings(blob)).
  await expect.poll(() => stored(page)).toBe(c.resaved);
});

test('a sizing-era area-mode save loads in area mode', async ({ page }) => {
  const c = corpusCase('area mode, square lock, mm');
  await loadWith(page, c.blob!);
  await expect(field(page, 'sizeBy').locator('button[data-v="area"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(field(page, 'areaBox')).toBeVisible();
  await expect(field(page, 'areaW')).toHaveValue('200');
  await expect(field(page, 'squareLock')).toBeChecked();
  await expect.poll(() => stored(page)).toBe(c.resaved);
});

test('garbage in storage falls back to the defaults', async ({ page }) => {
  await loadWith(page, '{"v":1,"tw":NaN');
  await expect(page.locator('#stats')).toHaveText('Grid 6 in × 3.75 in · page landscape');
  await expect.poll(() => stored(page)).toBe(corpusCase('null').resaved);
});

test('Download PDF produces a non-empty PDF', async ({ page }) => {
  await page.goto('./');
  await field(page, 'cols').fill('4');
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download PDF' }).click()]);
  expect(download.suggestedFilename()).toBe('plait-grid-4x5-0.75x0.75in-cord0.25.pdf');
  const pdf = await readFile(await download.path());
  expect(pdf.subarray(0, 5).toString('latin1')).toBe('%PDF-');
  expect(pdf.length).toBeGreaterThan(1000);
  expect(pdf.subarray(-6).toString('latin1')).toMatch(/%%EOF\s*$/);
  await expect(page.locator('#status')).toHaveText('Saved plait-grid-4x5-0.75x0.75in-cord0.25.pdf');
});

test('a plait with nothing drawn (no shading, outline or tile lines) keeps both downloads enabled, as on main', async ({ page }) => {
  await page.goto('./');
  await field(page, 'shade').selectOption('none');
  await field(page, 'outline').uncheck();
  await field(page, 'tiles').uncheck();
  await expect(page.locator('#preview svg path')).toHaveCount(0);
  await expect(page.locator('#err')).toBeEmpty();
  await expect(page.getByRole('button', { name: 'Download PDF' })).toBeEnabled();
  await expect(page.getByRole('button', { name: 'Download SVG' })).toBeEnabled();
});
