/**
 * The single-block tabs in the browser still download what main did: for a
 * sample of tests/fixtures/single-tab-main.json (valid saved records, both
 * blocks, several papers and units), load the record as the only saved key,
 * download the SVG and compare its SHA-256 and filename with main's. The PDF
 * file carries a creation date, so its calls are compared in
 * tests/single-tab-parity.test.ts instead; here it must be a real PDF.
 * Every test fails on an uncaught page error or a console error.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';

interface Case {
  type: 'plait' | 'ruling';
  blob: string | null;
  errors: string[];
  svg: string;
  filename: string;
  page: { unit: string; paper: string };
}
const fixture = JSON.parse(readFileSync(new URL('../tests/fixtures/single-tab-main.json', import.meta.url), 'utf8')) as { cases: Case[] };
const isV1 = (blob: string | null) => {
  try {
    const o = JSON.parse(blob ?? 'null') as unknown;
    return typeof o === 'object' && o !== null && !Array.isArray(o) && (o as { v?: unknown }).v === 1;
  } catch {
    return false;
  }
};
// Valid v1 records (so the shared page settings are seeded from this one), the first 5 of each block.
const sample = (['plait', 'ruling'] as const).flatMap((t) => fixture.cases.filter((c) => c.type === t && c.errors.length === 0 && isV1(c.blob)).slice(0, 5));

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

test('the sample covers both blocks and more than one paper and unit', () => {
  expect(sample.filter((c) => c.type === 'plait')).toHaveLength(5);
  expect(sample.filter((c) => c.type === 'ruling')).toHaveLength(5);
  expect(new Set(sample.map((c) => c.page.paper)).size).toBeGreaterThan(1);
  expect(new Set(sample.map((c) => c.page.unit)).size).toBe(2);
});

for (const [i, c] of sample.entries()) {
  test(`${c.type} ${i}: the SVG download is byte-identical to main's (${c.page.paper}, ${c.page.unit})`, async ({ page }) => {
    await page.goto('./');
    await page.evaluate(
      ([k, v]) => {
        localStorage.clear();
        localStorage.setItem(k!, v!);
      },
      [`scribe-monk:${c.type}:v1`, c.blob!] as const,
    );
    await page.goto('about:blank');
    await page.goto(`./#/${c.type}`);
    await expect(page.locator('#tools a[aria-current="page"]')).toHaveAttribute('href', `#/${c.type}`);
    await expect(page.locator('#preview svg')).toBeVisible();

    const [svg] = await Promise.all([page.waitForEvent('download'), page.locator('#dlSvg').click()]);
    expect(svg.suggestedFilename()).toBe(c.filename.replace(/\.pdf$/, '.svg'));
    const bytes = await readFile(await svg.path());
    expect(createHash('sha256').update(bytes.toString('utf8')).digest('hex')).toBe(c.svg);

    const [pdf] = await Promise.all([page.waitForEvent('download'), page.locator('#dlPdf').click()]);
    expect(pdf.suggestedFilename()).toBe(c.filename);
    const text = (await readFile(await pdf.path())).toString('latin1');
    expect(text.startsWith('%PDF-')).toBe(true);
    expect(text).not.toMatch(/NaN|Infinity/);
  });
}
