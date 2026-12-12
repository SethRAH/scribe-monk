/**
 * More Folio tab (#/folio) tests against the production build, complementing
 * e2e/folio.spec.ts: deleting (selected, last, only), rect and anchor edits
 * (valid and invalid; invalid ones are errors and never saved), Fill text
 * block, the plait's Fill area filling its rect, each margin kind in the
 * preview, every placement warning in the UI, the downloads (no preview
 * outlines, no NaN, a real PDF), reload restoring the folio exactly, hostile
 * data in scribe-monk:folio:v1, and tab switching never stacking listeners.
 * Every test fails on an uncaught page error or a console error. No fixed sleeps.
 *
 * Seeded folios are in mm with the shared page settings set to mm, Letter,
 * auto (portrait): 215.9 × 279.4 mm; canon text block x 23.99, y 31.04,
 * 143.93 × 186.27 mm; footer top 279.4 − 24 = 255.4 mm.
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
/** A block's entry in the list, by its name (the list shows the top layer first). */
const entry = (page: Page, name: string) => fo(page, 'list').getByRole('button', { name, exact: true });
const tab = (page: Page, name: string) => page.locator('#tools').getByRole('link', { name });
const add = (page: Page, what: 'plait grid' | 'ruling lines') => page.getByRole('button', { name: `Add ${what}` }).click();
const dlSvg = (page: Page) => page.getByRole('button', { name: 'Download SVG' });
const dlPdf = (page: Page) => page.getByRole('button', { name: 'Download PDF' });
const stored = (page: Page) => page.evaluate((k) => localStorage.getItem(k), FOLIO);
const storedJson = async (page: Page) => JSON.parse((await stored(page))!) as { v: number; margins: Record<string, unknown>; blocks: Record<string, unknown>[] };
const previewSvg = (page: Page) => fo(page, 'preview').innerHTML();

/** A fresh document on #/folio with only the given keys in localStorage (page settings: mm, Letter, unless `pagePrefs` is null). */
async function openFolio(page: Page, folio?: unknown, pagePrefs: string | null = MM) {
  await page.goto('./');
  await page.evaluate(
    ([fk, f, pk, p]) => {
      localStorage.clear();
      if (p !== null) localStorage.setItem(pk!, p!);
      if (f !== null) localStorage.setItem(fk!, f!);
    },
    [FOLIO, folio === undefined ? null : typeof folio === 'string' ? folio : JSON.stringify(folio), PAGE, pagePrefs] as const,
  );
  // A fresh document (not a hash change, not a reload of one that already saved over the seed).
  await page.goto('about:blank');
  await page.goto('./#/folio');
  await expect(tab(page, 'Folio')).toHaveAttribute('aria-current', 'page');
}

/** A ruling at a page rect (mm). Height 3 mm is under one x-height: no lines, so its extent is just its rect. */
const ruling = (x: number, y: number, w = 50, h = 3, anchor = 'page') => ({ type: 'ruling', anchor, rect: { x, y, w, h } });

// ---------------------------------------------------------------- add, select, delete

test('delete: the selected block in the middle selects the next one down the list (the layer below); the bottom one selects the one above; the only one empties the folio', async ({ page }) => {
  await openFolio(page);
  await expect(fo(page, 'list')).toHaveText(UI.empty);
  await expect(fo(page, 'selected')).toBeHidden();
  await add(page, 'ruling lines');
  await add(page, 'plait grid');
  await add(page, 'ruling lines');
  await expect(list(page)).toHaveText(['Ruling lines 3', 'Plait grid 2', 'Ruling lines 1']); // top layer first
  // One form mounted at a time: the selected block's (the ruling's nib field, no plait fields).
  await expect(field(page, 'nib')).toHaveCount(1);
  await expect(field(page, 'cols')).toHaveCount(0);

  // Select the middle one (the plait) and delete it: the next one down the list (the layer below) is selected, and its form is mounted.
  await entry(page, 'Plait grid 2').click();
  await expect(field(page, 'cols')).toHaveCount(1);
  await expect(fo(page, 'selName')).toHaveText('Plait grid 2');
  await fo(page, 'remove').click();
  await expect(list(page)).toHaveText(['Ruling lines 2', 'Ruling lines 1']);
  await expect(entry(page, 'Ruling lines 1')).toHaveAttribute('aria-current', 'true');
  await expect(entry(page, 'Ruling lines 2')).not.toHaveAttribute('aria-current');
  await expect(fo(page, 'selName')).toHaveText('Ruling lines 1');
  await expect(field(page, 'cols')).toHaveCount(0);
  await expect(field(page, 'nib')).toHaveCount(1);
  expect((await storedJson(page)).blocks.map((b) => b.type)).toEqual(['ruling', 'ruling']);

  // Delete the bottom one (selected): the one above is selected.
  await fo(page, 'remove').click();
  await expect(list(page)).toHaveText(['Ruling lines 1']);
  await expect(list(page).nth(0)).toHaveAttribute('aria-current', 'true');

  // Delete the only one: empty list, no selection panel, no form, downloads off, saved empty.
  await fo(page, 'remove').click();
  await expect(fo(page, 'list')).toHaveText(UI.empty);
  await expect(fo(page, 'selected')).toBeHidden();
  await expect(fo(page, 'blockForm').locator('*')).toHaveCount(0);
  await expect(dlSvg(page)).toBeDisabled();
  await expect(dlPdf(page)).toBeDisabled();
  expect((await storedJson(page)).blocks).toEqual([]);
  // The preview is the bare page: the text-block outline, no block labels.
  expect(await previewSvg(page)).not.toContain('Ruling lines');
  // Adding again starts the numbering from the list, and selects the new block.
  await add(page, 'plait grid');
  await expect(list(page)).toHaveText(['Plait grid 1']);
  await expect(list(page).nth(0)).toHaveAttribute('aria-current', 'true');
});

test('selecting a block shows its own rect, form and preview highlight; the add buttons stop at 30 blocks', async ({ page }) => {
  await openFolio(page, { v: 1, blocks: [ruling(30, 40), ruling(30, 100, 60, 3, 'text')] });
  await expect(list(page)).toHaveText(['Ruling lines 2', 'Ruling lines 1']);
  await entry(page, 'Ruling lines 1').click();
  await expect(fo(page, 'anchor')).toHaveValue('page');
  await expect(fo(page, 'x')).toHaveValue('30');
  await expect(fo(page, 'y')).toHaveValue('40');
  await entry(page, 'Ruling lines 2').click();
  await expect(fo(page, 'anchor')).toHaveValue('text');
  await expect(fo(page, 'x')).toHaveValue('30');
  await expect(fo(page, 'y')).toHaveValue('100');
  await expect(fo(page, 'w')).toHaveValue('60');
  // The selected rect is drawn solid (#2f5d50), the other dashed (#4678aa); one each.
  const svg = await previewSvg(page);
  expect(svg.match(/#2f5d50/g)?.length).toBe(2); // its outline and its label
  expect(svg).toContain('#4678aa');

  // At 30 blocks both add buttons are disabled; deleting one enables them again.
  await openFolio(page, { v: 1, blocks: Array.from({ length: 30 }, () => ruling(30, 40)) });
  await expect(list(page)).toHaveCount(30);
  await expect(page.getByRole('button', { name: 'Add plait grid' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Add ruling lines' })).toBeDisabled();
  await fo(page, 'remove').click();
  await expect(list(page)).toHaveCount(29);
  await expect(page.getByRole('button', { name: 'Add ruling lines' })).toBeEnabled();
});

// ---------------------------------------------------------------- rect and anchor

test('rect fields: valid edits move the block and save; invalid ones are an error, not applied and not saved', async ({ page }) => {
  await openFolio(page, { v: 1, blocks: [ruling(30, 40)] });
  await fo(page, 'x').fill('45.5');
  await expect.poll(async () => (await storedJson(page)).blocks[0]!.rect).toEqual({ x: 45.5, y: 40, w: 50, h: 3 });
  await fo(page, 'h').fill('20');
  await expect.poll(async () => (await storedJson(page)).blocks[0]!.rect).toEqual({ x: 45.5, y: 40, w: 50, h: 20 });
  // A 20 mm ruling has lines: the preview draws them inside the rect.
  await expect(fo(page, 'err')).toBeHidden();
  const good = await stored(page);

  for (const [f, v] of [
    ['w', '0'],
    ['h', '-5'],
    ['w', ''], // cleared: NaN
    ['w', '1e9'], // larger than the largest paper (RECT_LIMIT)
    ['x', '1e9'],
    ['y', '-1e9'],
  ] as const) {
    await fo(page, f).fill(v);
    await expect(fo(page, 'err'), `${f}=${v}`).toHaveText(UI.badRect);
    await expect(dlSvg(page)).toBeDisabled();
    await expect(dlPdf(page)).toBeDisabled();
    expect(await stored(page), `${f}=${v}`).toBe(good);
    // The typed text stays in the field (the field being typed in is never rewritten).
    await expect(fo(page, f)).toHaveValue(v === '' ? '' : v);
  }
  // Reload: the last valid rect is back.
  await page.reload();
  await expect(fo(page, 'x')).toHaveValue('45.5');
  await expect(fo(page, 'w')).toHaveValue('50');
  await expect(fo(page, 'h')).toHaveValue('20');
  await expect(fo(page, 'err')).toBeHidden();

  // An invalid edit, then a valid one in another field: the error clears and the bad value is dropped.
  await fo(page, 'w').fill('0');
  await expect(fo(page, 'err')).toBeVisible();
  await fo(page, 'y').fill('50');
  await expect(fo(page, 'err')).toBeHidden();
  await expect(fo(page, 'w')).toHaveValue('50');
  expect((await storedJson(page)).blocks[0]!.rect).toEqual({ x: 45.5, y: 50, w: 50, h: 20 });
  // Selecting another block also clears a rect error.
  await fo(page, 'w').fill('-1');
  await expect(fo(page, 'err')).toBeVisible();
  await add(page, 'ruling lines');
  await expect(fo(page, 'err')).toBeHidden();
});

test('anchor: page → text keeps the block in place; text-anchored blocks follow the margins, page-anchored ones do not', async ({ page }) => {
  await openFolio(page, { v: 1, blocks: [ruling(50, 60), ruling(10, 10, 50, 3, 'text')] });
  await entry(page, 'Ruling lines 1').click();
  // Page → text: re-measured from the canon text block (23.99, 31.04).
  await fo(page, 'anchor').selectOption('text');
  await expect(fo(page, 'x')).toHaveValue('26.01');
  await expect(fo(page, 'y')).toHaveValue('28.96');
  const r = (await storedJson(page)).blocks[0]!;
  expect(r.anchor).toBe('text');
  const rect = r.rect as Record<string, number>;
  expect(rect.x).toBeCloseTo(50 - 215.9 / 9, 9);
  expect(rect.y).toBeCloseTo(60 - 279.4 / 9, 9);
  // And back to the page: the original numbers.
  await fo(page, 'anchor').selectOption('page');
  await expect(fo(page, 'x')).toHaveValue('50');
  await expect(fo(page, 'y')).toHaveValue('60');

  // Margins equal 25.4: the text-anchored block moves with the text block; the page-anchored one stays.
  const outline = async (i: number) => (await fo(page, 'preview').locator('path').evaluateAll((ps) => ps.map((p) => p.getAttribute('d')))).at(i - 3);
  const before = [await outline(0), await outline(1)];
  await fo(page, 'marginKind').getByRole('button', { name: 'Equal' }).click();
  await expect(fo(page, 'm')).toHaveValue('25.4');
  const saved = await storedJson(page);
  expect(saved.blocks[0]!.rect).toEqual({ x: 50, y: 60, w: 50, h: 3 });
  expect(saved.blocks[1]!.rect).toEqual({ x: 10, y: 10, w: 50, h: 3 }); // stored relative: unchanged
  // In the preview the block outlines are the last paths (text block, then each rect).
  const after = [await outline(0), await outline(1)];
  expect(after[0]).not.toEqual(before[0]); // the text-block outline moved
  // (Page-anchored rect 1 is at 50, 60 either way; text-anchored rect 2 moved from 33.99, 41.04 to 35.4, 35.4.)
  const svg = await previewSvg(page);
  expect(svg).toContain('M50 60');
  expect(svg).toContain('M35.4 35.4');
  expect(svg).not.toContain('M33.99');
});

test('Fill text block: the box becomes the text block, the anchor locks, and it follows margin changes', async ({ page }) => {
  await openFolio(page, { v: 1, blocks: [ruling(50, 60)] });
  await expect(fo(page, 'fillText')).toBeEnabled();
  await expect(fo(page, 'rectNote')).toHaveText('');
  await fo(page, 'fillText').click();
  await expect(fo(page, 'rectNote')).toHaveText(UI.fillsText);
  await expect(fo(page, 'fillText')).toBeDisabled();
  await expect(fo(page, 'anchor')).toBeDisabled();
  await expect(fo(page, 'x')).toHaveValue('0');
  await expect(fo(page, 'w')).toHaveValue('143.93');
  expect((await storedJson(page)).blocks[0]!.rect).toBe('textblock');
  // Equal 25.4 mm: the box follows (and the ruling snaps the text block to its last baseline).
  await fo(page, 'marginKind').getByRole('button', { name: 'Equal' }).click();
  await expect(fo(page, 'w')).toHaveValue('165.1');
  await expect(fo(page, 'stats')).toContainText('bottom margin grown by');
  expect((await storedJson(page)).blocks[0]!.rect).toBe('textblock');
  // Typing a rect takes it off the text block (measured from the text block's top-left).
  await fo(page, 'w').fill('100');
  await expect(fo(page, 'fillText')).toBeEnabled();
  await expect(fo(page, 'anchor')).toBeEnabled();
  await expect(fo(page, 'rectNote')).toHaveText('');
  const b = (await storedJson(page)).blocks[0]!;
  expect(b.anchor).toBe('text'); // Fill text block anchors it to the text block
  expect((b.rect as Record<string, number>).w).toBe(100);
});

/**
 * Was a bug at a12af46 (fixed upstream in 42fa751, kept as a regression test): a block
 * anchored to the page and then set to Fill text block kept anchor 'page', so typing a rect
 * (shown measured from the text block) stored it page-relative and the block jumped to the
 * page's top-left corner.
 * Steps (mm, Letter, canon): add a ruling; Measured from = page; Fill text block; Width 100.
 */
test('typing a rect after Fill text block on a page-anchored block keeps it where it was', async ({ page }) => {
  await openFolio(page);
  await add(page, 'ruling lines');
  await fo(page, 'x').fill('10'); // numeric rect, so the anchor can change
  await fo(page, 'x').blur();
  await fo(page, 'anchor').selectOption('page');
  await fo(page, 'fillText').click();
  await expect(fo(page, 'anchor')).toHaveValue('text');
  await fo(page, 'w').fill('100');
  await expect(fo(page, 'anchor')).toBeEnabled();
  await expect(fo(page, 'warn')).not.toContainText('paper’s edge');
  const b = (await storedJson(page)).blocks[0]!;
  const rect = b.rect as { x: number; y: number };
  const at = b.anchor === 'page' ? [rect.x, rect.y] : [rect.x + 215.9 / 9, rect.y + 279.4 / 9];
  expect(at[0]).toBeCloseTo(215.9 / 9, 6);
  expect(at[1]).toBeCloseTo(279.4 / 9, 6);
});

test("the plait's Fill area fills its box: the text block, then a typed rect", async ({ page }) => {
  await openFolio(page);
  await add(page, 'plait grid');
  // The default plait (152.4 mm wide) is larger than the canon text block.
  await expect(fo(page, 'warn')).toContainText(C.largerThanBox('Plait grid 1', '143.93 mm', '186.27 mm'));
  await field(page, 'sizeBy').getByRole('button', { name: 'Area' }).click();
  await field(page, 'fillArea').click();
  await expect(field(page, 'areaW')).toHaveValue('143.93');
  await expect(field(page, 'areaH')).toHaveValue('186.27');
  await expect(fo(page, 'warn')).not.toContainText('larger than its box');
  // A smaller typed rect, then Fill area again: the area follows the rect, not the page.
  await fo(page, 'w').fill('80');
  await fo(page, 'h').fill('40');
  await expect(fo(page, 'warn')).toContainText(C.largerThanBox('Plait grid 1', '80 mm', '40 mm'));
  await field(page, 'fillArea').click();
  await expect(field(page, 'areaW')).toHaveValue('80');
  await expect(field(page, 'areaH')).toHaveValue('40');
  await expect(fo(page, 'warn')).toBeHidden();
  const p = (await storedJson(page)).blocks[0]!.params as Record<string, unknown>;
  expect(p).toMatchObject({ sizeBy: 'area', areaW: 80, areaH: 40 });
});

// ---------------------------------------------------------------- margins

test('canon, equal and custom margins each change the text block, the stats and the preview', async ({ page }) => {
  await openFolio(page);
  const textOutline = () => fo(page, 'preview').locator('path[stroke-dasharray="2 1.5"]').first().getAttribute('d');
  await expect(fo(page, 'stats')).toHaveText('Page 215.9 mm × 279.4 mm · text block 143.93 mm × 186.27 mm');
  await expect(fo(page, 'marginNote')).toHaveText(UI.marginNotes.canon);
  await expect(fo(page, 'equalBox')).toBeHidden();
  await expect(fo(page, 'customBox')).toBeHidden();
  const canon = await textOutline();

  await fo(page, 'marginKind').getByRole('button', { name: 'Equal' }).click();
  await expect(fo(page, 'equalBox')).toBeVisible();
  await expect(fo(page, 'stats')).toHaveText('Page 215.9 mm × 279.4 mm · text block 165.1 mm × 228.6 mm');
  const equal = await textOutline();
  expect(equal).not.toBe(canon);
  await fo(page, 'm').fill('30');
  await expect(fo(page, 'stats')).toHaveText('Page 215.9 mm × 279.4 mm · text block 155.9 mm × 219.4 mm');
  expect((await storedJson(page)).margins).toEqual({ kind: 'equal', m: 30 });

  // Custom starts from the margins as they are.
  await fo(page, 'marginKind').getByRole('button', { name: 'Custom' }).click();
  await expect(fo(page, 'customBox')).toBeVisible();
  await expect(fo(page, 'equalBox')).toBeHidden();
  for (const f of ['top', 'bottom', 'inner', 'outer']) await expect(fo(page, f)).toHaveValue('30');
  await fo(page, 'top').fill('20');
  await fo(page, 'inner').fill('40');
  await expect(fo(page, 'stats')).toHaveText('Page 215.9 mm × 279.4 mm · text block 145.9 mm × 229.4 mm');
  expect(await textOutline()).not.toBe(equal);
  expect((await storedJson(page)).margins).toEqual({ kind: 'custom', top: 20, bottom: 30, inner: 40, outer: 30 });
  // Too-small bottom: an error, no stats, not saved; the downloads stay off.
  const good = await stored(page);
  await fo(page, 'bottom').fill('10');
  await expect(fo(page, 'err')).toHaveText(C.bottomOverFooter(24, 'mm'));
  expect(await stored(page)).toBe(good);
  await fo(page, 'bottom').fill('-1');
  await expect(fo(page, 'err')).toHaveText(C.marginRange);
  expect(await stored(page)).toBe(good);
  await page.reload();
  await expect(fo(page, 'bottom')).toHaveValue('30');

  // Back to canon: the canon text block again.
  await fo(page, 'marginKind').getByRole('button', { name: 'Canon' }).click();
  await expect(fo(page, 'stats')).toHaveText('Page 215.9 mm × 279.4 mm · text block 143.93 mm × 186.27 mm');
  expect(await textOutline()).toBe(canon);
});

/**
 * Clearing a margin field gives a NaN margin: the error is shown and the last valid preview
 * stays (never one drawn from the NaN layout: no NaN path data, no "margins NaN mm" caption,
 * no console error). Downloads are off.
 */
for (const [kind, f] of [['Custom', 'bottom'], ['Equal', 'm']] as const)
  test(`a cleared margin field shows the error and never puts NaN in the preview: ${kind}`, async ({ page }) => {
    await openFolio(page);
    await fo(page, 'marginKind').getByRole('button', { name: kind }).click();
    await fo(page, f).fill('');
    await expect(fo(page, 'err')).toHaveText(C.marginRange);
    const svg = await previewSvg(page);
    expect(svg).not.toContain('NaN');
    expect(svg).toContain('<svg'); // the last valid preview, still there
    await expect(fo(page, f)).toHaveValue('');
    await expect(dlSvg(page)).toBeDisabled();
  });

// ---------------------------------------------------------------- warnings

test('every placement warning is shown in the UI', async ({ page }) => {
  const warn = fo(page, 'warn');
  const cases: [string, unknown[], string[]][] = [
    // Layers: a lower block that hides what is under the upper one is meant to be overlapped.
    ['partial overlap (layers)', [ruling(30, 40), ruling(40, 41)], []],
    ['completely hidden', [ruling(30, 40, 50, 30), ruling(20, 20, 70, 80)], [C.hidden('Ruling lines 1')]],
    ['touching is not overlap', [ruling(30, 40), ruling(80, 40)], []],
    ['off the page', [ruling(-10, 40)], [C.offPage('Ruling lines 1')]],
    ['near the edge', [ruling(2, 40)], [C.nearEdge('Ruling lines 1', '5 mm')]],
    ['over the footer', [ruling(30, 260)], [C.overFooter('Ruling lines 1')]],
    [
      'several snapping',
      [{ type: 'ruling' }, { type: 'ruling' }],
      [C.severalSnap('Ruling lines 1')],
    ],
    ['larger than its box', [{ type: 'plait', anchor: 'page', rect: { x: 30, y: 30, w: 150, h: 50 } }], [C.largerThanBox('Plait grid 1', '150 mm', '50 mm')]],
  ];
  for (const [name, blocks, expected] of cases) {
    await openFolio(page, { v: 1, blocks });
    if (expected.length) {
      await expect(warn, name).toBeVisible();
      await expect(warn.locator('div'), name).toHaveText(expected);
    } else await expect(warn, name).toBeHidden();
    // Warnings never block the downloads or saving.
    await expect(dlSvg(page), name).toBeEnabled();
  }

  // And through the UI: moving a block over all of another warns, moving it away clears it.
  await openFolio(page, { v: 1, blocks: [ruling(30, 40, 50, 30), ruling(20, 100, 70, 80)] });
  await entry(page, 'Ruling lines 2').click();
  await fo(page, 'y').fill('20');
  await expect(warn).toHaveText(C.hidden('Ruling lines 1'));
  await fo(page, 'y').fill('100');
  await expect(warn).toBeHidden();
  // Off the page, in inches too.
  await fo(page, 'units').getByRole('button', { name: 'in' }).click();
  await fo(page, 'x').fill('-0.1');
  await expect(warn).toHaveText(C.offPage('Ruling lines 2'));
  await fo(page, 'x').fill('0.1');
  await expect(warn).toHaveText(C.nearEdge('Ruling lines 2', '0.197 in'));
});

// ---------------------------------------------------------------- downloads

test('downloads: no preview outlines, no NaN; the PDF is a real one-page file', async ({ page }) => {
  await openFolio(page, {
    v: 1,
    margins: { kind: 'equal', m: 25.4 },
    blocks: [{ type: 'ruling' }, { type: 'plait', anchor: 'page', rect: { x: 30, y: 200, w: 150, h: 40 }, params: { sizeBy: 'area', areaW: 150, areaH: 40 } }],
  });
  await expect(list(page)).toHaveText(['Plait grid 2', 'Ruling lines 1']);
  const preview = await previewSvg(page);
  // The preview has the outlines: the dashed text block, the box colours, the labels.
  for (const s of ['stroke-dasharray="2 1.5"', '#2f5d50', '#4678aa', 'Ruling lines 1', 'Plait grid 2']) expect(preview).toContain(s);

  const [svgDl] = await Promise.all([page.waitForEvent('download'), dlSvg(page).click()]);
  expect(svgDl.suggestedFilename()).toBe('folio-letter-2-blocks.svg');
  const svg = await readFile(await svgDl.path(), 'utf8');
  for (const s of ['stroke-dasharray="2 1.5"', '#2f5d50', '#4678aa', 'Ruling lines 1', 'Plait grid 2', 'NaN', 'Infinity', 'undefined']) expect(svg, s).not.toContain(s);
  expect(svg).toMatch(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
  expect(svg).toContain('width="215.9mm" height="279.4mm"');
  expect(svg).toContain('Folio  ·  Letter  ·  margins 25.4 mm  ·  2 blocks');
  expect(svg.match(/check bar \(print at 100%\)/g)).toHaveLength(1);
  // The preview is the download plus the outlines: every path of the download is in it.
  for (const d of svg.match(/ d="[^"]*"/g)!) expect(preview).toContain(d);

  const [pdfDl] = await Promise.all([page.waitForEvent('download'), dlPdf(page).click()]);
  expect(pdfDl.suggestedFilename()).toBe('folio-letter-2-blocks.pdf');
  const pdf = (await readFile(await pdfDl.path())).toString('latin1');
  expect(pdf.startsWith('%PDF-')).toBe(true);
  expect(pdf.trimEnd().endsWith('%%EOF')).toBe(true);
  expect(pdf.match(/\/Type \/Page\b/g)).toHaveLength(1);
  // Letter in points.
  expect(pdf).toMatch(/\/MediaBox \[0 0 612\.?\d* 792\.?\d*\]/);
  for (const s of ['NaN', 'Infinity', 'undefined', 'Ruling lines 1', 'Plait grid 2']) expect(pdf, s).not.toContain(s);
  expect(pdf).toContain('(Folio');
  await expect(fo(page, 'status')).toHaveText('Saved folio-letter-2-blocks.pdf');
});

// ---------------------------------------------------------------- reload and storage

test('reload restores the folio exactly: stored bytes, list, fields, form and preview', async ({ page }) => {
  await openFolio(page);
  await add(page, 'ruling lines');
  await add(page, 'plait grid');
  await fo(page, 'marginKind').getByRole('button', { name: 'Custom' }).click();
  await fo(page, 'top').fill('22.5');
  await fo(page, 'outer').fill('33.3');
  await fo(page, 'x').fill('5');
  await fo(page, 'y').fill('7.25');
  await fo(page, 'w').fill('90');
  await fo(page, 'h').fill('45');
  await fo(page, 'anchor').selectOption('page');
  await field(page, 'cols').fill('3');
  await entry(page, 'Ruling lines 1').click();
  await field(page, 'nib').fill('3.5');
  await page.locator('main[data-shell="folio"]').click({ position: { x: 1, y: 1 } }); // blur
  const state = async () => ({
    stored: await stored(page),
    list: await list(page).allTextContents(),
    fields: await Promise.all(['top', 'bottom', 'inner', 'outer', 'x', 'y', 'w', 'h'].map((f) => fo(page, f).inputValue())),
    nib: await field(page, 'nib').inputValue(),
    stats: await fo(page, 'stats').textContent(),
    warn: await fo(page, 'warn').textContent(),
    preview: await previewSvg(page),
  });
  const before = await state();
  expect(JSON.parse(before.stored!).blocks[1].params.cols).toBe(3);
  await page.reload();
  await expect(list(page)).toHaveText(before.list);
  await entry(page, 'Ruling lines 1').click(); // a reload selects the top layer; select the one the user had
  await page.locator('main[data-shell="folio"]').click({ position: { x: 1, y: 1 } }); // blur
  expect(await state()).toEqual(before);
  // The second block's form too.
  await entry(page, 'Plait grid 2').click();
  await expect(field(page, 'cols')).toHaveValue('3');
  await expect(fo(page, 'anchor')).toHaveValue('page');
  await expect(fo(page, 'h')).toHaveValue('45');
});

test("an invalid state is not persisted: a block's own error, a bad rect, a bad margin", async ({ page }) => {
  await openFolio(page);
  await add(page, 'plait grid');
  await field(page, 'cols').fill('4');
  await expect.poll(async () => (await storedJson(page)).blocks[0]!.params).toMatchObject({ cols: 4 });
  const good = await stored(page);
  // The block's own validation error: shown with its name, downloads off, nothing saved.
  await field(page, 'cols').fill('0');
  await expect(fo(page, 'err')).toContainText('Plait grid 1: ');
  await expect(dlSvg(page)).toBeDisabled();
  expect(await stored(page)).toBe(good);
  // Other edits while it is invalid are not saved either.
  await fo(page, 'marginKind').getByRole('button', { name: 'Equal' }).click();
  expect(await stored(page)).toBe(good);
  await page.reload();
  await expect(field(page, 'cols')).toHaveValue('4');
  await expect(fo(page, 'marginKind').getByRole('button', { name: 'Canon' })).toHaveAttribute('aria-pressed', 'true');
  await expect(fo(page, 'err')).toBeHidden();
});

test('garbage, partial and over-cap data in scribe-monk:folio:v1 falls back safely', async ({ page }) => {
  const empty = UI.empty;
  // Not JSON, wrong shapes, wrong version: an empty canon folio. Opening the tab writes nothing back.
  for (const raw of ['not json', '{', 'null', '42', '"folio"', '[]', '[{"type":"ruling"}]', '{"v":2,"blocks":[{"type":"ruling"}]}', '{"v":1,"blocks":"x"}', '{"v":1,"blocks":{"0":{"type":"ruling"}}}', '{"v":1,"margins":[1,2]}']) {
    await openFolio(page, raw);
    await expect(fo(page, 'list'), raw).toHaveText(empty);
    await expect(fo(page, 'marginKind').getByRole('button', { name: 'Canon' }), raw).toHaveAttribute('aria-pressed', 'true');
    await expect(fo(page, 'err'), raw).toBeHidden();
    expect(await stored(page), raw).toBe(raw);
  }

  // Partial blocks: a type alone is the defaults filling the text block; bad fields fall back field by field.
  const partial = {
    v: 1,
    margins: { kind: 'equal', m: 'wide' },
    blocks: [
      { type: 'ruling' },
      { type: 'plait', anchor: 'sideways', rect: { x: 1, y: 2, w: -3, h: 4 }, params: { cols: 'many', rows: 3 } },
      { type: 'ruling', anchor: 'page', rect: { x: 10, y: 20, w: 30, h: 40 }, params: { nib: -1 }, id: '<img src=x onerror=alert(1)>' },
      { type: 'not-a-block-yet' },
      'junk',
      null,
    ],
  };
  await openFolio(page, partial);
  await expect(list(page)).toHaveText(['Ruling lines 3', 'Plait grid 2', 'Ruling lines 1']);
  // Bad margin, anchor and rect: one note for the settings reset to their defaults.
  await expect(fo(page, 'status')).toHaveText(`${C.unknownDropped(3)} ${C.fieldsReset(3)}`);
  await expect(fo(page, 'm')).toHaveValue('25.4');
  await entry(page, 'Ruling lines 1').click();
  await expect(fo(page, 'rectNote')).toHaveText(UI.fillsText);
  await entry(page, 'Plait grid 2').click();
  await expect(fo(page, 'anchor')).toHaveValue('text');
  await expect(fo(page, 'rectNote')).toHaveText(UI.fillsText);
  await expect(field(page, 'cols')).toHaveValue('8');
  await expect(field(page, 'rows')).toHaveValue('3');
  await entry(page, 'Ruling lines 3').click();
  await expect(fo(page, 'anchor')).toHaveValue('page');
  await expect(fo(page, 'x')).toHaveValue('10');
  await expect(field(page, 'nib')).not.toHaveValue('-1');
  await expect(page.locator('img')).toHaveCount(0);
  // Loading and selecting write nothing; the first edit saves the parsed folio. Ids are regenerated, not saved: the hostile one is gone.
  expect(await stored(page)).toBe(JSON.stringify(partial));
  await fo(page, 'marginKind').getByRole('button', { name: 'Canon' }).click();
  await expect.poll(async () => (await storedJson(page)).margins).toEqual({ kind: 'canon' });
  expect(await stored(page)).not.toContain('onerror');
  expect((await storedJson(page)).blocks).toHaveLength(3);

  // Over the cap: 40 blocks stored, the first 30 loaded, with a note; adding is off.
  await openFolio(page, { v: 1, blocks: Array.from({ length: 40 }, (_, i) => ruling(10 + (i % 5) * 30, 40 + Math.floor(i / 5) * 20)) });
  await expect(list(page)).toHaveCount(30);
  await expect(fo(page, 'status')).toHaveText(C.tooMany(30));
  await expect(page.getByRole('button', { name: 'Add ruling lines' })).toBeDisabled();
  expect((await storedJson(page)).blocks).toHaveLength(40); // untouched until an edit
  await fo(page, 'marginKind').getByRole('button', { name: 'Equal' }).click();
  await expect.poll(async () => (await storedJson(page)).blocks.length).toBe(30);

  // Huge numbers and a __proto__ key: no NaN in the preview, nothing polluted.
  await openFolio(
    page,
    '{"v":1,"margins":{"kind":"custom","top":1e400,"bottom":30,"inner":20,"outer":20},"blocks":[{"type":"ruling","anchor":"page","rect":{"x":1e308,"y":0,"w":1e308,"h":100}},{"type":"plait","params":{"__proto__":{"polluted":1},"tw":1e308}}],"__proto__":{"polluted":1}}',
  );
  await expect(list(page)).toHaveText(['Plait grid 2', 'Ruling lines 1']);
  expect(await previewSvg(page)).not.toMatch(/NaN|Infinity/);
  expect(await page.evaluate(() => ({} as Record<string, unknown>).polluted)).toBeUndefined();
  await expect(fo(page, 'top')).toHaveValue('25.4');
});

test('opening the Folio tab never rewrites storage: a block of an unknown type stays until an edit', async ({ page }) => {
  const saved = JSON.stringify({ v: 1, margins: { kind: 'canon' }, blocks: [{ type: 'not-a-block-yet', anchor: 'text', rect: 'textblock', params: {} }, ruling(30, 40)] });
  await openFolio(page, saved);
  await expect(list(page)).toHaveText(['Ruling lines 1']);
  await expect(fo(page, 'status')).toHaveText(C.unknownDropped(1));
  expect(await stored(page)).toBe(saved);
  // Selecting, switching tabs and coming back, and reloading are not edits.
  await list(page).nth(0).click();
  await tab(page, 'Plait grid').click();
  await tab(page, 'Folio').click();
  await page.reload();
  await expect(list(page)).toHaveText(['Ruling lines 1']);
  expect(await stored(page)).toBe(saved);
  // The first edit saves what the tab holds.
  await fo(page, 'h').fill('5');
  await expect.poll(async () => (await storedJson(page)).blocks).toEqual([{ type: 'ruling', anchor: 'page', rect: { x: 30, y: 40, w: 50, h: 5 }, params: expect.anything() }]);
});

// ---------------------------------------------------------------- tab switching

test('switching tabs many times never stacks listeners: one edit is one redraw and one save; the single tabs still work', async ({ page }) => {
  await openFolio(page, { v: 1, blocks: [ruling(30, 40)] });
  for (let i = 0; i < 8; i++) {
    await tab(page, 'Plait grid').click();
    await expect(page.locator('#stats')).toContainText('Grid');
    await tab(page, 'Ruling lines').click();
    await expect(page.locator('#blockForm [data-f="nib"]')).toBeVisible();
    await tab(page, 'Folio').click();
    await expect(list(page)).toHaveText(['Ruling lines 1']);
  }
  // Hash changes straight from the address bar too.
  for (const h of ['#/plait', '#/folio', '#/ruling', '#/folio', '#/plait', '#/folio']) {
    await page.evaluate((x) => (location.hash = x), h);
    await expect(page.locator('#tools a[aria-current="page"]')).toHaveAttribute('href', h);
  }
  await expect(list(page)).toHaveText(['Ruling lines 1']);

  // Count saves (per key) and preview redraws from here on.
  await page.evaluate(() => {
    const w = window as unknown as { saves: Record<string, number>; redraws: number };
    w.saves = {};
    w.redraws = 0;
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function (k: string, v: string) {
      w.saves[k] = (w.saves[k] ?? 0) + 1;
      return set.call(this, k, v);
    };
    const count = (sel: string) =>
      new MutationObserver((rs) => {
        w.redraws += rs.length;
      }).observe(document.querySelector(sel)!, { childList: true });
    count('main[data-shell="folio"] [data-fo="preview"]');
    count('#preview');
  });
  const counts = () => page.evaluate(() => {
    const w = window as unknown as { saves: Record<string, number>; redraws: number };
    const out = { saves: w.saves, redraws: w.redraws };
    w.saves = {};
    w.redraws = 0;
    return out;
  });
  const once = (key: string) => ({ saves: { [key]: 1, [PAGE]: 1 }, redraws: 1 });

  // The folio: a margin click, a rect field, the block's own form field.
  await fo(page, 'marginKind').getByRole('button', { name: 'Equal' }).click();
  await expect(fo(page, 'm')).toHaveValue('25.4');
  expect(await counts()).toEqual(once(FOLIO));
  await fo(page, 'x').fill('31');
  await expect.poll(async () => (await storedJson(page)).blocks[0]!.rect).toMatchObject({ x: 31 });
  expect(await counts()).toEqual(once(FOLIO));
  await field(page, 'nib').fill('2');
  await expect.poll(async () => (await storedJson(page)).blocks[0]!.params).toMatchObject({ nib: 2 });
  expect(await counts()).toEqual(once(FOLIO));

  // The plait tab still works, and its edits are single too (mounting it is one render).
  await tab(page, 'Plait grid').click();
  // Wait for the mount itself: #stats still holds the text from the last visit, so it alone can pass before the page mounts.
  await expect(tab(page, 'Plait grid')).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('#blockForm [data-f="cols"]')).toBeVisible();
  await expect(page.locator('#stats')).toHaveText('Grid 152.4 mm × 95.25 mm · page landscape');
  await counts();
  await page.locator('#blockForm [data-f="cols"]').fill('4');
  await expect(page.locator('#stats')).toHaveText('Grid 76.2 mm × 95.25 mm · page portrait');
  expect(await counts()).toEqual(once('scribe-monk:plait:v1'));
  const [plaitSvg] = await Promise.all([page.waitForEvent('download'), page.locator('#dlSvg').click()]);
  expect(plaitSvg.suggestedFilename()).toBe('plait-grid-4x5-19.05x19.05mm-cord6.35.svg');

  // The ruling tab too.
  await tab(page, 'Ruling lines').click();
  await expect(page.locator('#blockForm [data-f="nib"]')).toBeVisible();
  await counts();
  await page.locator('#blockForm [data-f="nib"]').fill('4');
  await expect.poll(async () => JSON.parse((await page.evaluate(() => localStorage.getItem('scribe-monk:ruling:v1')))!).nib).toBe(4);
  expect(await counts()).toEqual(once('scribe-monk:ruling:v1'));

  // And back on the folio, the state from before is there.
  await tab(page, 'Folio').click();
  await expect(fo(page, 'm')).toHaveValue('25.4');
  await expect(fo(page, 'x')).toHaveValue('31');
  await expect(field(page, 'nib')).toHaveValue('2');
});
