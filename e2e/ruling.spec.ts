/**
 * Smoke tests for the tool tabs, the ruling lines page and the page settings
 * shared between tools (scribe-monk:page:v1), against the production build
 * under /scribe-monk/. Every test fails on an uncaught page error or a console error.
 */
import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';

const PLAIT = 'scribe-monk:plait:v1';
const RULING = 'scribe-monk:ruling:v1';
const PAGE = 'scribe-monk:page:v1';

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

const field = (page: Page, f: string) => page.locator(`#blockForm [data-f="${f}"]`);
const stored = (page: Page, key: string) => page.evaluate((k) => localStorage.getItem(k), key);
const tab = (page: Page, name: string) => page.locator('#tools').getByRole('link', { name });
/** Letter portrait printable height 245.4 mm; a 3 mm nib, 7 nw tall, 24 mm pitch: 10 lines. */
const DEFAULT_STATS = '10 lines · x-height 0.472 in (12 mm) · baseline to baseline 0.945 in (24 mm) · page portrait';

test('tabs: the plait is the default; the ruling tab draws lines and downloads', async ({ page }) => {
  await page.goto('./');
  await expect(tab(page, 'Plait grid')).toHaveAttribute('aria-current', 'page');
  await expect(tab(page, 'Ruling lines')).not.toHaveAttribute('aria-current', 'page');

  await tab(page, 'Ruling lines').click();
  await expect(page).toHaveURL(/\/scribe-monk\/#\/ruling$/);
  await expect(tab(page, 'Ruling lines')).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('heading', { name: 'Ruling lines' })).toBeVisible();
  const preview = page.locator('#preview svg');
  await expect(preview).toBeVisible();
  expect(await preview.locator('path').count()).toBeGreaterThan(0);
  await expect(page.locator('#stats')).toHaveText(DEFAULT_STATS);
  // A fill block always prints true size.
  await expect(page.locator('#fit')).toBeDisabled();
  await expect(page.locator('#blockForm [id]')).toHaveCount(0);

  await page.getByLabel('Nib width, mm (measure a full-width stroke)').fill('2');
  await expect(page.locator('#stats')).toHaveText(/^15 lines · x-height 0\.315 in \(8 mm\)/);

  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download SVG' }).click()]);
  expect(download.suggestedFilename()).toBe('ruling-nib2mm-x4-asc1.5-desc1.5-gap4.svg');
  const svg = await readFile(await download.path(), 'utf8');
  expect(svg).toContain('width="196.4mm"');

  const [pdf] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download PDF' }).click()]);
  expect(pdf.suggestedFilename()).toBe('ruling-nib2mm-x4-asc1.5-desc1.5-gap4.pdf');
  expect((await readFile(await pdf.path())).subarray(0, 5).toString('latin1')).toBe('%PDF-');
});

test('presets fill the heights; editing one shows Custom; asc/desc toggles and slant fields', async ({ page }) => {
  await page.goto('./#/ruling');
  await expect(field(page, 'preset')).toHaveValue('uncial');
  await expect(field(page, 'penNote')).toHaveText(/20°/);
  await field(page, 'preset').selectOption('insular');
  await expect(field(page, 'xNibs')).toHaveValue('3.5');
  await expect(field(page, 'ascNibs')).toHaveValue('1');
  await expect(field(page, 'interlineNibs')).toHaveValue('3.5');
  await field(page, 'xNibs').fill('3');
  await expect(field(page, 'preset')).toHaveValue('custom');

  const paths = page.locator('#preview svg path');
  const before = await paths.count();
  await field(page, 'showAsc').check();
  await expect(paths).toHaveCount(before + 1);

  await expect(field(page, 'slantBox')).toBeHidden();
  await field(page, 'slant').check();
  await expect(field(page, 'slantBox')).toBeVisible();
  await expect(paths).toHaveCount(before + 2);
  await field(page, 'slantAngle').fill('90');
  await expect(page.locator('#err')).toHaveText(/Slant angle/);
  await expect(page.getByRole('button', { name: 'Download SVG' })).toBeDisabled();
});

test('each tool keeps its own settings across tab switches; unit and paper are shared', async ({ page }) => {
  await page.goto('./');
  await field(page, 'cols').fill('3');
  await tab(page, 'Ruling lines').click();
  await field(page, 'nib').fill('2.5');
  await page.locator('#units button[data-v="mm"]').click();
  await page.locator('#paper').selectOption('a4');

  await tab(page, 'Plait grid').click();
  await expect(field(page, 'cols')).toHaveValue('3');
  await expect(page.locator('#units button[data-v="mm"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#paper')).toHaveValue('a4');
  await expect(field(page, 'tw')).toHaveValue('19.05');
  // The plait mirrors the shared settings into its own record when it saves.
  expect(JSON.parse((await stored(page, PLAIT))!)).toMatchObject({ unit: 'mm', paper: 'a4', cols: 3 });

  await tab(page, 'Ruling lines').click();
  await expect(field(page, 'nib')).toHaveValue('2.5');
  await expect(page.locator('#paper')).toHaveValue('a4');
  expect(JSON.parse((await stored(page, PAGE))!)).toEqual({ v: 1, unit: 'mm', paper: 'a4', orient: 'auto', fit: false });
});

test('an unknown route shows the plait', async ({ page }) => {
  await page.goto('./#/nope');
  await expect(page.getByRole('heading', { name: 'Celtic plait grid' })).toBeVisible();
  await expect(tab(page, 'Plait grid')).toHaveAttribute('aria-current', 'page');
});

test('an old plait save seeds the shared unit and paper; the ruling never writes the plait key', async ({ page }) => {
  const old = '{"v":1,"unit":"mm","tw":20,"th":20,"cols":3,"rows":3,"cord":5,"paper":"a4","orient":"auto","fit":false}';
  await page.goto('./#/ruling');
  await page.evaluate(([k, v]) => {
    localStorage.clear();
    localStorage.setItem(k!, v!);
  }, [PLAIT, old]);
  await page.reload();
  await expect(page.locator('#units button[data-v="mm"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#paper')).toHaveValue('a4');
  await expect(page.locator('#stats')).toHaveText(/x-height 12 mm/);
  await field(page, 'nib').fill('4');
  await page.locator('#paper').selectOption('letter');
  expect(await stored(page, PLAIT)).toBe(old);
  expect(JSON.parse((await stored(page, RULING))!)).toMatchObject({ v: 1, nib: 4, paper: 'letter' });
});

test('two browser tabs stay in sync through the storage event', async ({ context }) => {
  const a = await context.newPage();
  const b = await context.newPage();
  await a.goto('./');
  await b.goto('./#/ruling');
  await a.locator('#paper').selectOption('legal');
  await expect(b.locator('#paper')).toHaveValue('legal');
  await b.locator('#units button[data-v="mm"]').click();
  await expect(a.locator('#units button[data-v="mm"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(a.locator('#blockForm [data-f="tw"]')).toHaveValue('19.05');
});

test('page:v1 wins over a tool record’s own page fields, on both tabs', async ({ page }) => {
  await page.goto('./#/ruling');
  await page.evaluate(
    ([pk, rk]) => {
      localStorage.clear();
      localStorage.setItem(pk!, '{"v":1,"unit":"in","paper":"letter","orient":"auto","fit":false}');
      localStorage.setItem(rk!, '{"v":1,"unit":"mm","paper":"a4","orient":"landscape","fit":true,"nib":2}');
    },
    [PAGE, RULING],
  );
  await page.reload();
  await expect(field(page, 'nib')).toHaveValue('2');
  await expect(page.locator('#units button[data-v="in"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#paper')).toHaveValue('letter');
  await expect(page.locator('#orient')).toHaveValue('auto');
  await tab(page, 'Plait grid').click();
  await expect(page.locator('#units button[data-v="in"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#paper')).toHaveValue('letter');
});

test('slant spacing is stored in mm whatever the display unit', async ({ page }) => {
  await page.goto('./#/ruling');
  await field(page, 'slant').check();
  await field(page, 'slantSpacing').fill('0.5');
  await expect.poll(async () => JSON.parse((await stored(page, RULING))!).slantSpacing).toBeCloseTo(12.7, 9);
  await page.locator('#units button[data-v="mm"]').click();
  await expect(field(page, 'slantSpacing')).toHaveValue('12.7');
});

test('when no line fits, both downloads are disabled', async ({ page }) => {
  await page.goto('./#/ruling');
  const pdf = page.getByRole('button', { name: 'Download PDF' });
  const svg = page.getByRole('button', { name: 'Download SVG' });
  await field(page, 'nib').fill('25');
  await field(page, 'xNibs').fill('20');
  await expect(page.locator('#stats')).toHaveText(/^No line fits/);
  await expect(pdf).toBeDisabled();
  await expect(svg).toBeDisabled();
  await field(page, 'xNibs').fill('4');
  await expect(pdf).toBeEnabled();
  await expect(svg).toBeEnabled();
});

test('slant on, clear the angle, slant off: the error stays fixable and nothing null is saved', async ({ page }) => {
  await page.goto('./#/ruling');
  await field(page, 'slant').check();
  await field(page, 'slantAngle').fill('');
  await field(page, 'slant').uncheck();
  await expect(page.locator('#err')).toHaveText(/Slant angle/);
  await expect(field(page, 'slantBox')).toBeVisible();
  expect(await stored(page, RULING)).not.toMatch(/null/);
  await field(page, 'slantAngle').fill('5');
  await expect(page.locator('#err')).toBeEmpty();
  await expect(field(page, 'slantBox')).toBeHidden();
  expect(JSON.parse((await stored(page, RULING))!)).toMatchObject({ slant: false, slantAngle: 5 });
});

test('switching tabs does not stack listeners: one paper change after three round trips saves once', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { __writes: string[] };
    w.__writes = [];
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function (k: string, v: string) {
      w.__writes.push(k);
      return set.call(this, k, v);
    };
  });
  await page.goto('./');
  for (let i = 0; i < 3; i++) {
    await tab(page, 'Ruling lines').click();
    await expect(page.getByRole('heading', { name: 'Ruling lines' })).toBeVisible();
    await tab(page, 'Plait grid').click();
    await expect(page.getByRole('heading', { name: 'Celtic plait grid' })).toBeVisible();
  }
  await page.evaluate(() => ((window as unknown as { __writes: string[] }).__writes = []));
  await page.locator('#paper').selectOption('a4');
  await expect(page.locator('#paper')).toHaveValue('a4');
  expect(await page.evaluate(() => (window as unknown as { __writes: string[] }).__writes)).toEqual([PAGE, PLAIT]);
});

test('a tiny nib never hangs the page: typed, it is an error; stored, it falls back to the default', async ({ page }) => {
  await page.goto('./#/ruling');
  await field(page, 'nib').fill('0.000000001');
  await expect(page.locator('#err')).toHaveText(/Nib width must be from 0\.1 to 25 mm/);
  await expect(page.getByRole('button', { name: 'Download SVG' })).toBeDisabled();
  await page.evaluate((k) => localStorage.setItem(k, '{"v":1,"nib":1e-300}'), RULING);
  await page.reload();
  await expect(field(page, 'nib')).toHaveValue('3');
  await expect(page.locator('#stats')).toHaveText(/^10 lines/);
});
