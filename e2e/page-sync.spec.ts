/**
 * The storage-event listener in ui/tool-page.ts, driven in a real browser:
 * synthetic StorageEvents in one page (other keys, removed keys, cleared
 * storage, garbage values) and two pages in one context (same tool, and no
 * write-back loop). Every test fails on an uncaught page error or a console error.
 */
import { expect, test, type Page } from '@playwright/test';

const PLAIT = 'scribe-monk:plait:v1';
const RULING = 'scribe-monk:ruling:v1';
const PAGE = 'scribe-monk:page:v1';

let errors: string[] = [];
test.beforeEach(({ context }) => {
  errors = [];
  context.on('page', (p) => watch(p));
});
test.afterEach(() => {
  expect(errors).toEqual([]);
});
const watch = (p: Page) => {
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
};

/** Count every localStorage.setItem the page makes (window.__writes). */
const COUNT_WRITES = () => {
  const w = window as unknown as { __writes: [string, string][] };
  w.__writes = [];
  const set = Storage.prototype.setItem;
  Storage.prototype.setItem = function (k: string, v: string) {
    w.__writes.push([k, v]);
    return set.call(this, k, v);
  };
};
const writes = (p: Page) => p.evaluate(() => (window as unknown as { __writes: [string, string][] }).__writes.slice());
const resetWrites = (p: Page) => p.evaluate(() => void ((window as unknown as { __writes: unknown[] }).__writes.length = 0));
const field = (p: Page, f: string) => p.locator(`#blockForm [data-f="${f}"]`);

/** Change storage without the page's own setItem counter, then tell the page as another tab would. */
const fromOtherTab = (p: Page, key: string | null, value: string | null, store = true) =>
  p.evaluate(
    ([k, v, s]) => {
      if (s) {
        if (k === null) localStorage.clear();
        else if (v === null) localStorage.removeItem(k);
        else Storage.prototype.setItem.call(localStorage, k, v); // counted, reset after
      }
      window.dispatchEvent(new StorageEvent('storage', { key: k, newValue: v, storageArea: localStorage }));
    },
    [key, value, store] as const,
  );

test.describe('storage events in one page', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(COUNT_WRITES);
  });

  test('an event for another key changes nothing and writes nothing', async ({ page }) => {
    await page.goto('./#/ruling');
    await expect(page.locator('#preview svg')).toBeVisible();
    const stats = await page.locator('#stats').textContent();
    await resetWrites(page);
    await fromOtherTab(page, 'someone-else:key', 'x', false);
    await fromOtherTab(page, PLAIT, '{"v":1,"unit":"mm","paper":"a4"}', false); // the other tool's record
    await page.evaluate(() => new Promise((r) => setTimeout(r, 200)));
    expect(await writes(page)).toEqual([]);
    await expect(page.locator('#stats')).toHaveText(stats!);
  });

  test('garbage in the shared key: falls back to the seed, keeps drawing, and repairs the key', async ({ page }) => {
    await page.goto('./#/ruling');
    await page.locator('#paper').selectOption('a4');
    await page.locator('#units button[data-v="mm"]').click();
    await expect(page.locator('#paper')).toHaveValue('a4');
    // The ruling record mirrors a4/mm, but the plait record (seed order: plait first) does not exist.
    await fromOtherTab(page, PAGE, '{not json');
    // No plait record: the ruling record is the seed, so nothing changes for the user.
    await expect(page.locator('#paper')).toHaveValue('a4');
    await expect(page.locator('#units button[data-v="mm"]')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#preview svg path').first()).toBeVisible();
    await expect.poll(() => page.evaluate((k) => localStorage.getItem(k), PAGE)).toBe('{"v":1,"unit":"mm","paper":"a4","orient":"auto","fit":false}');
  });

  test('a v1 shared key with bad fields: those fields take their defaults', async ({ page }) => {
    await page.goto('./#/ruling');
    await fromOtherTab(page, PAGE, '{"v":1,"unit":"cm","paper":"a3","orient":"diagonal","fit":"yes"}');
    await expect(page.locator('#paper')).toHaveValue('a3');
    await expect(page.locator('#units button[data-v="in"]')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#orient')).toHaveValue('auto');
  });

  test('the shared key removed (newValue null): re-seeded from the tool records and written back', async ({ page }) => {
    await page.goto('./#/ruling');
    await page.locator('#paper').selectOption('legal');
    await fromOtherTab(page, PAGE, null);
    await expect(page.locator('#paper')).toHaveValue('legal'); // from the ruling record's mirror
    await expect.poll(() => page.evaluate((k) => localStorage.getItem(k), PAGE)).toContain('"paper":"legal"');
  });

  test('storage cleared in another tab (key null): defaults, still drawing, settings saved again', async ({ page }) => {
    await page.goto('./#/ruling');
    await field(page, 'nib').fill('2');
    await page.locator('#paper').selectOption('a4');
    await field(page, 'nib').blur(); // a focused field is never rewritten (by design)
    await fromOtherTab(page, null, null);
    await expect(field(page, 'nib')).toHaveValue('3');
    await expect(page.locator('#paper')).toHaveValue('letter');
    await expect(page.locator('#preview svg path').first()).toBeVisible();
    await expect.poll(() => page.evaluate((k) => localStorage.getItem(k), RULING)).not.toBeNull();
  });

  test('garbage in this tool’s record: the block’s defaults, no error', async ({ page }) => {
    await page.goto('./#/ruling');
    await field(page, 'nib').fill('2');
    await field(page, 'nib').blur(); // a focused field is never rewritten (by design)
    await fromOtherTab(page, RULING, '{"v":1,"nib":"lots","xNibs":-1,"lineStyle":"<img src=x onerror=alert(1)>"}');
    await expect(field(page, 'nib')).toHaveValue('3');
    await expect(field(page, 'lineStyle')).toHaveValue('thin');
  });

  test('one event leads to at most one save of each key, and no more after it', async ({ page }) => {
    await page.goto('./#/ruling');
    await expect(page.locator('#preview svg')).toBeVisible();
    await resetWrites(page);
    await fromOtherTab(page, PAGE, '{"v":1,"unit":"mm","paper":"a3","orient":"auto","fit":false}', true);
    await expect(page.locator('#paper')).toHaveValue('a3');
    await page.evaluate(() => new Promise((r) => setTimeout(r, 300)));
    const keys = (await writes(page)).map(([k]) => k);
    // the helper's own write, then the page's commit: shared key + own record
    expect(keys).toEqual([PAGE, PAGE, RULING]);
  });
});

test.describe('two pages in one context', () => {
  test('same tool in both: a param edit in one shows in the other', async ({ context }) => {
    const a = await context.newPage();
    const b = await context.newPage();
    await a.goto('./#/ruling');
    await b.goto('./#/ruling');
    await field(a, 'nib').fill('2.5');
    await expect(field(b, 'nib')).toHaveValue('2.5');
    await field(a, 'showAsc').check();
    await expect(field(b, 'showAsc')).toBeChecked();
    await expect(b.locator('#stats')).toHaveText(/^12 lines/);
  });

  test('no write-back loop: after one change both pages go quiet, and agree', async ({ context }) => {
    await context.addInitScript(COUNT_WRITES);
    const a = await context.newPage();
    const b = await context.newPage();
    await a.goto('./');
    await b.goto('./#/ruling');
    await expect(b.locator('#preview svg')).toBeVisible();
    await resetWrites(a);
    await resetWrites(b);

    await a.locator('#paper').selectOption('a3');
    await expect(b.locator('#paper')).toHaveValue('a3');
    // Wait for the traffic to settle, then check it stays settled.
    let last = -1;
    await expect
      .poll(async () => {
        const n = (await writes(a)).length + (await writes(b)).length;
        const settled = n === last;
        last = n;
        return settled;
      }, { intervals: [250] })
      .toBe(true);
    const settledAt = last;
    await a.evaluate(() => new Promise((r) => setTimeout(r, 750)));
    const total = (await writes(a)).length + (await writes(b)).length;
    expect(total).toBe(settledAt);
    // a: shared key + plait record; b: (event) shared key (same bytes: no event) + ruling record. Bounded, not a loop.
    expect(total).toBeLessThanOrEqual(6);
    expect(await a.evaluate((k) => localStorage.getItem(k), PAGE)).toBe(await b.evaluate((k) => localStorage.getItem(k), PAGE));
  });
});
