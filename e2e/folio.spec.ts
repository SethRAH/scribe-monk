/**
 * Smoke tests for the Folio tab (#/folio) against the production build:
 * its own shell, adding / selecting / deleting blocks, rect fields, the
 * margins, a block's own form filling its rect, the preview outlines, and
 * the SVG and PDF downloads (no outlines). Every test fails on an uncaught
 * page error or a console error.
 */
import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';

const FOLIO = 'scribe-monk:folio:v1';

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

/** A folio shell element, looked up the way folio-page.ts does: by data-fo. */
const fo = (page: Page, f: string) => page.locator(`main[data-shell="folio"] [data-fo="${f}"]`);
/** A field of the selected block's form. */
const field = (page: Page, f: string) => fo(page, 'blockForm').locator(`[data-f="${f}"]`);
const tab = (page: Page, name: string) => page.locator('#tools').getByRole('link', { name });
const list = (page: Page) => fo(page, 'list').getByRole('button');
/** A block's entry in the list, by its name (the list shows the top layer first). */
const entry = (page: Page, name: string) => fo(page, 'list').getByRole('button', { name, exact: true });

async function freshFolio(page: Page) {
  await page.goto('./');
  await page.evaluate(() => localStorage.clear());
  await page.goto('./#/folio');
}

test('the Folio tab: its own shell, add, select, edit, preview, download, reload', async ({ page }) => {
  await freshFolio(page);
  await expect(tab(page, 'Folio')).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('heading', { name: 'Folio' })).toBeVisible();
  // The single-block shell is hidden; the folio's has no ids.
  await expect(page.locator('#blockForm')).toBeHidden();
  await expect(page.locator('#toolTitle')).toBeHidden();
  await expect(page.locator('main[data-shell="folio"] [id]')).toHaveCount(0);

  // Empty: canon margins, the text block outlined, nothing to download.
  await expect(fo(page, 'marginKind').getByRole('button', { name: 'Canon' })).toHaveAttribute('aria-pressed', 'true');
  await expect(fo(page, 'stats')).toHaveText('Page 8.5 in × 11 in · text block 5.667 in × 7.333 in');
  await expect(fo(page, 'preview').locator('svg')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Download SVG' })).toBeDisabled();

  // Add a plait and a ruling; the new block is selected and fills the text block.
  await page.getByRole('button', { name: 'Add plait grid' }).click();
  await page.getByRole('button', { name: 'Add ruling lines' }).click();
  // Top layer first.
  await expect(list(page)).toHaveText(['Ruling lines 2', 'Plait grid 1']);
  await expect(entry(page, 'Ruling lines 2')).toHaveAttribute('aria-current', 'true');
  await expect(fo(page, 'rectNote')).toHaveText('This block fills the text block and moves with the margins. Type a position or size to place it yourself.');
  await expect(field(page, 'nib')).toBeVisible();
  await expect(fo(page, 'blockForm').locator('[id]')).toHaveCount(0);
  const preview = fo(page, 'preview').locator('svg');
  expect(await preview.locator('path').count()).toBeGreaterThan(3);
  await expect(preview.locator('text', { hasText: 'Ruling lines 2' })).toHaveCount(1);
  // The default plait (6 in) is wider than the canon text block on Letter.
  await expect(fo(page, 'warn')).toContainText('Plait grid 1 is larger than its box');

  // Select the plait; give it a rect; its form's fill button fills that rect.
  await entry(page, 'Plait grid 1').click();
  await expect(field(page, 'cols')).toBeVisible();
  await fo(page, 'h').fill('3');
  await expect(fo(page, 'fillText')).toBeEnabled();
  await expect(fo(page, 'rectNote')).toHaveText('');
  await field(page, 'sizeBy').getByRole('button', { name: 'Area' }).click();
  await expect(field(page, 'fillArea')).toHaveText('Fill this block’s box');
  await field(page, 'fillArea').click();
  await expect(field(page, 'areaW')).toHaveValue('5.667');
  await expect(field(page, 'areaH')).toHaveValue('3');
  await expect(fo(page, 'warn')).not.toContainText('larger than its box');

  // A bad rect is an error and is not applied.
  await fo(page, 'w').fill('0');
  await expect(fo(page, 'err')).toContainText('That box can’t be used: width and height must be more than 0');
  await expect(page.getByRole('button', { name: 'Download SVG' })).toBeDisabled();
  await fo(page, 'w').fill('4');
  await expect(fo(page, 'err')).toBeHidden();

  // Margins: equal, in the page unit.
  await fo(page, 'marginKind').getByRole('button', { name: 'Equal' }).click();
  await expect(fo(page, 'm')).toHaveValue('1');
  await fo(page, 'm').fill('0.5');
  // Too small: the text block must end above the footer.
  await expect(fo(page, 'err')).toContainText('The bottom margin must be at least');
  await fo(page, 'm').fill('1.25');
  // The ruling fills the text block, so the text block ends on its last line (snapping).
  await expect(fo(page, 'stats')).toContainText('text block 6 in × 8.031 in · bottom margin grown by 0.469 in');

  // Download SVG: the whole page, true size, no preview outlines.
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download SVG' }).click()]);
  expect(download.suggestedFilename()).toBe('folio-letter-2-blocks.svg');
  const svg = await readFile(await download.path(), 'utf8');
  expect(svg).toContain('width="215.9mm" height="279.4mm"');
  expect(svg).toContain('Folio  ·  Letter  ·  margins 1.25 in  ·  2 blocks');
  expect(svg).not.toContain('Plait grid 1');
  await expect(fo(page, 'status')).toHaveText('Saved folio-letter-2-blocks.svg');

  const [pdf] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download PDF' }).click()]);
  expect(pdf.suggestedFilename()).toBe('folio-letter-2-blocks.pdf');
  expect((await readFile(await pdf.path())).subarray(0, 5).toString('latin1')).toBe('%PDF-');

  // Saved: a reload brings the folio back.
  const saved = JSON.parse((await page.evaluate((k) => localStorage.getItem(k), FOLIO))!);
  expect(saved).toMatchObject({
    v: 1,
    margins: { kind: 'equal', m: 31.75 },
    blocks: [{ type: 'plait', anchor: 'text' }, { type: 'ruling', rect: 'textblock' }],
  });
  const rect = saved.blocks[0].rect as Record<string, number>;
  for (const [k, mm] of Object.entries({ x: 0, y: 0, w: 101.6, h: 76.2 })) expect(rect[k]).toBeCloseTo(mm, 9);
  await page.reload();
  await expect(list(page)).toHaveText(['Ruling lines 2', 'Plait grid 1']);
  await expect(fo(page, 'm')).toHaveValue('1.25');

  // Delete the selected block (the top layer after a reload).
  await fo(page, 'remove').click();
  await expect(list(page)).toHaveText(['Plait grid 1']);
  await expect(list(page).nth(0)).toHaveAttribute('aria-current', 'true');
});

test('switching tabs swaps the shells; the single-block tabs are unchanged', async ({ page }) => {
  await freshFolio(page);
  await page.getByRole('button', { name: 'Add ruling lines' }).click();
  await tab(page, 'Plait grid').click();
  await expect(page.getByRole('heading', { name: 'Celtic plait grid' })).toBeVisible();
  await expect(page.locator('main[data-shell="folio"]')).toBeHidden();
  await expect(fo(page, 'blockForm').locator('*')).toHaveCount(0);
  await expect(page.locator('#stats')).toHaveText('Grid 6 in × 3.75 in · page landscape');
  // Page settings are shared: a unit change on the plait shows on the folio.
  await page.locator('#units').getByRole('button', { name: 'mm' }).click();
  await tab(page, 'Folio').click();
  await expect(page.getByRole('heading', { name: 'Celtic plait grid' })).toBeHidden();
  await expect(fo(page, 'units').getByRole('button', { name: 'mm' })).toHaveAttribute('aria-pressed', 'true');
  await expect(fo(page, 'stats')).toContainText('Page 215.9 mm × 279.4 mm');
  await expect(list(page)).toHaveText(['Ruling lines 1']);
});

test('anchor: switching to the page keeps the block where it is', async ({ page }) => {
  await freshFolio(page);
  await page.getByRole('button', { name: 'Add plait grid' }).click();
  await fo(page, 'units').getByRole('button', { name: 'mm' }).click();
  await fo(page, 'x').fill('10');
  await fo(page, 'x').blur(); // a field being typed in is never rewritten
  await expect(fo(page, 'anchor')).toBeEnabled();
  await fo(page, 'anchor').selectOption('page');
  // Canon inner margin on Letter: 215.9 / 9 = 23.99 mm.
  await expect(fo(page, 'x')).toHaveValue('33.99');
  await fo(page, 'fillText').click();
  await expect(fo(page, 'anchor')).toBeDisabled();
  await expect(fo(page, 'anchor')).toHaveValue('text');
  await expect(fo(page, 'x')).toHaveValue('0');

  // Editing a text-block box makes it a numeric box measured from the text block: it stays where it was.
  await fo(page, 'w').fill('100');
  await expect(fo(page, 'x')).toHaveValue('0');
  await expect(fo(page, 'y')).toHaveValue('0');
  const saved = JSON.parse((await page.evaluate((k) => localStorage.getItem(k), FOLIO))!);
  expect(saved.blocks[0].anchor).toBe('text');
  expect(saved.blocks[0].rect.x).toBe(0);
  expect(saved.blocks[0].rect.w).toBe(100);
});

test("a saved 'page' anchor on a text-block box is read as 'text', so an edit doesn't move the box", async ({ page }) => {
  await page.goto('./');
  await page.evaluate((k) => {
    localStorage.clear();
    localStorage.setItem(k, JSON.stringify({ v: 1, margins: { kind: 'canon' }, blocks: [{ type: 'ruling', anchor: 'page', rect: 'textblock', params: {} }] }));
  }, FOLIO);
  await page.goto('./#/folio');
  await fo(page, 'units').getByRole('button', { name: 'mm' }).click();
  await expect(fo(page, 'anchor')).toHaveValue('text');
  await fo(page, 'h').fill('100');
  await expect(fo(page, 'warn')).not.toContainText('edge');
  const saved = JSON.parse((await page.evaluate((k) => localStorage.getItem(k), FOLIO))!);
  expect(saved.blocks[0]).toMatchObject({ anchor: 'text', rect: { x: 0, y: 0, h: 100 } });
});

test('a rect error clears once the rect fields show the folio again (e.g. after a margin change)', async ({ page }) => {
  await freshFolio(page);
  await page.getByRole('button', { name: 'Add ruling lines' }).click();
  await fo(page, 'w').fill('0');
  await expect(fo(page, 'err')).toContainText('That box can’t be used: width and height must be more than 0');
  await fo(page, 'marginKind').getByRole('button', { name: 'Equal' }).click();
  await expect(fo(page, 'w')).toHaveValue('6.5');
  await expect(fo(page, 'err')).toBeHidden();
  await expect(page.getByRole('button', { name: 'Download SVG' })).toBeEnabled();
  const saved = JSON.parse((await page.evaluate((k) => localStorage.getItem(k), FOLIO))!);
  expect(saved.margins).toEqual({ kind: 'equal', m: 25.4 });
});
