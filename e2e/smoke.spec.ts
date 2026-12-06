/** Smoke test of the built page: it loads, draws the preview, edits work and the SVG downloads. */
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';

test('loads, draws the preview, and downloads the SVG', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('./');

  await expect(page.getByRole('heading', { name: 'Celtic Plait Grid' })).toBeVisible();
  const preview = page.locator('#preview svg');
  await expect(preview).toBeVisible();
  expect(await preview.locator('path').count()).toBeGreaterThan(0);
  await expect(page.locator('#stats')).toHaveText('Grid 6 in × 3.75 in · page landscape');

  // The block's form is wired: an edit reaches the page's stats line.
  await page.getByLabel('Tiles across').fill('4');
  await expect(page.locator('#stats')).toHaveText('Grid 3 in × 3.75 in · page portrait');

  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download SVG' }).click()]);
  expect(download.suggestedFilename()).toBe('plait-grid-4x5-0.75x0.75in-cord0.25.svg');
  const svg = await readFile(await download.path(), 'utf8');
  expect(svg).toMatch(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
  expect(svg).toContain('width="76.7mm"');
  await expect(page.locator('#status')).toHaveText('Saved plait-grid-4x5-0.75x0.75in-cord0.25.svg');

  expect(errors).toEqual([]);
});
