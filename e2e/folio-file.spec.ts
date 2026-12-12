/**
 * Folio files: "Save folio file" downloads the folio as JSON; "Open folio
 * file" reads one back through the same parse as storage. A file saved in one
 * browser opens in a fresh one to the same preview and the same stored
 * folio. A file that is too big or isn't JSON shows a note and changes
 * nothing. Every test fails on an uncaught page error or a console error.
 */
import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { FOLIO_UI } from '../src/core/folio-copy.ts';

const FOLIO = 'scribe-monk:folio:v1';

let errors: string[] = [];
const watch = (page: Page) => {
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
};
test.beforeEach(({ page }) => {
  errors = [];
  watch(page);
});
test.afterEach(() => {
  expect(errors).toEqual([]);
});

const fo = (page: Page, f: string) => page.locator(`main[data-shell="folio"] [data-fo="${f}"]`);
const field = (page: Page, f: string) => fo(page, 'blockForm').locator(`[data-f="${f}"]`);
const list = (page: Page) => fo(page, 'list').getByRole('button');
/** A block's entry in the list, by its name (the list shows the top layer first). */
const entry = (page: Page, name: string) => fo(page, 'list').getByRole('button', { name, exact: true });
const stored = (page: Page) => page.evaluate((k) => localStorage.getItem(k), FOLIO);
const preview = (page: Page) => fo(page, 'preview').innerHTML();

async function freshFolio(page: Page) {
  await page.goto('./');
  await page.evaluate(() => localStorage.clear());
  await page.goto('about:blank');
  await page.goto('./#/folio');
  await expect(fo(page, 'list')).toBeVisible();
}

/** Open a file through the folio's file input, as the "Open folio file" button does. */
const open = (page: Page, name: string, body: string | Buffer, mimeType = 'application/json') =>
  fo(page, 'fileInput').setInputFiles({ name, mimeType, buffer: typeof body === 'string' ? Buffer.from(body) : body });

test('save a folio with two blocks, then open the file in a fresh browser: same preview, same stored folio', async ({ page, browser }) => {
  await freshFolio(page);
  await page.getByRole('button', { name: 'Add ruling lines' }).click();
  await page.getByRole('button', { name: 'Add plait grid' }).click();
  await fo(page, 'marginKind').getByRole('button', { name: 'Equal' }).click();
  await fo(page, 'x').fill('0.5');
  await fo(page, 'w').fill('4');
  await fo(page, 'h').fill('3');
  await field(page, 'cols').fill('5');
  await entry(page, 'Ruling lines 1').click();
  await field(page, 'nib').fill('2.5');
  await entry(page, 'Plait grid 2').click(); // the top layer: what a fresh load or an open selects
  await fo(page, 'list').click({ position: { x: 1, y: 1 } }); // blur

  const before = { stored: await stored(page), preview: await preview(page), list: await list(page).allTextContents() };
  expect(JSON.parse(before.stored!).blocks).toHaveLength(2);

  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Save folio file' }).click()]);
  expect(download.suggestedFilename()).toBe('folio-letter-2-blocks.json');
  const text = await readFile(await download.path(), 'utf8');
  expect(text).toBe(before.stored); // the file is exactly what storage holds
  await expect(fo(page, 'status')).toHaveText('Saved folio-letter-2-blocks.json');

  // A fresh browser: empty storage, the same default page settings.
  const ctx = await browser.newContext();
  const fresh = await ctx.newPage();
  watch(fresh);
  await freshFolio(fresh);
  await expect(fo(fresh, 'list')).toHaveText('No blocks yet. Add one below.');
  await open(fresh, 'my folio.json', text);
  await expect(fo(fresh, 'status')).toHaveText('Opened my folio.json. It uses the paper, orientation and units set here.');
  await expect(list(fresh)).toHaveText(before.list);
  await expect(list(fresh).nth(0)).toHaveAttribute('aria-current', 'true');
  await expect(field(fresh, 'cols')).toHaveValue('5');
  expect(await preview(fresh)).toBe(before.preview);
  await entry(fresh, 'Ruling lines 1').click();
  await expect(field(fresh, 'nib')).toHaveValue('2.5');
  await entry(fresh, 'Plait grid 2').click();
  // Opening is an edit: it is saved, byte for byte.
  expect(await stored(fresh)).toBe(before.stored);
  await fresh.reload();
  await expect(list(fresh)).toHaveText(before.list);
  expect(await preview(fresh)).toBe(before.preview);
  await ctx.close();
});

test('an oversize file or a file that is not JSON shows a note and changes nothing', async ({ page }) => {
  await freshFolio(page);
  await page.getByRole('button', { name: 'Add ruling lines' }).click();
  await fo(page, 'h').fill('3');
  await fo(page, 'list').click({ position: { x: 1, y: 1 } });
  const before = { stored: await stored(page), preview: await preview(page), list: await list(page).allTextContents() };
  expect(before.stored).not.toBeNull();
  const unchanged = async () => {
    await expect(list(page)).toHaveText(before.list);
    expect(await stored(page)).toBe(before.stored);
    expect(await preview(page)).toBe(before.preview);
    await expect(fo(page, 'h')).toHaveValue('3');
  };

  // Over 256 KB (even a valid folio): refused before it is read.
  const big = JSON.stringify({ v: 1, blocks: [], pad: 'x'.repeat(256 * 1024) });
  await open(page, 'big.json', big);
  await expect(fo(page, 'status')).toHaveText('That file is too big to be a folio file (over 256 KB), so it wasn’t opened. Nothing changed.');
  await unchanged();

  // Not JSON.
  await open(page, 'notes.json', 'Ruling lines, 3 mm nib\n');
  await expect(fo(page, 'status')).toHaveText('That file isn’t a folio file, or it’s damaged, so it wasn’t opened. Nothing changed. Choose a file made with “Save folio file”.');
  await unchanged();

  // JSON, but not a folio.
  await open(page, 'other.json', '{"v":1,"unit":"mm","paper":"a4"}'.replace('"v":1,', '"v":2,'));
  await expect(fo(page, 'status')).toHaveText('That file isn’t a folio file, or it was saved by a newer version of this site, so it wasn’t opened. Nothing changed. Choose a file made with “Save folio file”.');
  await unchanged();

  // A v1 file with no blocks list (here a ruling tab's saved record): not a folio, so the page is not emptied.
  await page.goto('./#/ruling');
  await expect(page.locator('#blockForm [data-f="nib"]')).toBeVisible();
  const record = await page.evaluate(() => localStorage.getItem('scribe-monk:ruling:v1'));
  await page.goto('./#/folio');
  await expect(list(page)).toHaveText(before.list);
  await open(page, 'ruling.json', record!);
  await expect(fo(page, 'status')).toHaveText('That file isn’t a folio file, or it was saved by a newer version of this site, so it wasn’t opened. Nothing changed. Choose a file made with “Save folio file”.');
  await unchanged();

  // Hostile text in a note is shown as text, never as HTML. (The page has a block: accept the replace question.)
  page.once('dialog', (d) => void d.accept());
  await open(page, '<img src=x onerror=alert(1)>.json', '{"v":1,"blocks":[{"type":"dragon"}]}');
  await expect(fo(page, 'status')).toHaveText('Opened <img src=x onerror=alert(1)>.json. It uses the paper, orientation and units set here. Skipped 1 block of a kind this version doesn’t know.');
  await expect(page.locator('main[data-shell="folio"] img')).toHaveCount(0);
  await expect(fo(page, 'list')).toHaveText('No blocks yet. Add one below.');
});

test('opening a file over a folio with blocks asks first: dismiss changes nothing, accept replaces', async ({ page }) => {
  await freshFolio(page);
  await page.getByRole('button', { name: 'Add ruling lines' }).click();
  await page.getByRole('button', { name: 'Add plait grid' }).click();
  // The add's announcement is set a moment later: wait for it, so the snapshot below is the settled status.
  await expect(fo(page, 'status')).toHaveText(FOLIO_UI.added('Plait grid 2'));
  await fo(page, 'list').click({ position: { x: 1, y: 1 } });
  const before = { stored: await stored(page), preview: await preview(page), list: await list(page).allTextContents(), status: await fo(page, 'status').textContent() };
  const file = JSON.stringify({ v: 1, margins: { kind: 'canon' }, blocks: [{ type: 'ruling', anchor: 'page', rect: { x: 30, y: 40, w: 50, h: 3 } }] });

  // Dismiss: page, storage and status are as they were.
  const asked: string[] = [];
  page.once('dialog', (d) => {
    asked.push(`${d.type()}: ${d.message()}`);
    void d.dismiss();
  });
  await open(page, 'other.json', file);
  await expect.poll(() => asked).toEqual(['confirm: Replace the 2 blocks on this page with the folio in other.json? This can’t be undone.']);
  await expect(list(page)).toHaveText(before.list);
  expect(await stored(page)).toBe(before.stored);
  expect(await preview(page)).toBe(before.preview);
  await expect(fo(page, 'status')).toHaveText(before.status ?? '');

  // Accept: replaced and saved.
  page.once('dialog', (d) => {
    asked.push(d.message());
    void d.accept();
  });
  await open(page, 'other.json', file);
  await expect(list(page)).toHaveText(['Ruling lines 1']);
  expect(asked).toHaveLength(2);
  await expect(fo(page, 'status')).toHaveText('Opened other.json. It uses the paper, orientation and units set here.');
  expect(JSON.parse((await stored(page))!).blocks).toHaveLength(1);

  // One block: the question is singular.
  page.once('dialog', (d) => {
    asked.push(d.message());
    void d.dismiss();
  });
  await open(page, 'other.json', file);
  await expect.poll(() => asked[2]).toBe('Replace the block on this page with the folio in other.json? This can’t be undone.');
  await expect(list(page)).toHaveText(['Ruling lines 1']);
});

test('an empty folio opens a file with no question; a refused file never asks', async ({ page }) => {
  const dialogs: string[] = [];
  page.on('dialog', (d) => {
    dialogs.push(d.message());
    void d.dismiss();
  });
  await freshFolio(page);
  await open(page, 'one.json', JSON.stringify({ v: 1, blocks: [{ type: 'ruling' }] }));
  await expect(list(page)).toHaveText(['Ruling lines 1']);
  // Now there is a block: a refused file still opens no dialog.
  await open(page, 'bad.json', 'not json');
  await expect(fo(page, 'status')).toContainText('wasn’t opened');
  await expect(list(page)).toHaveText(['Ruling lines 1']);
  expect(dialogs).toEqual([]);
});
