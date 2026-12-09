/**
 * More folio-file tests (PR #11), complementing e2e/folio-file.spec.ts: the
 * real download → file chooser round trip for a 30-block folio (same list,
 * preview, stored bytes, SVG and PDF), the 256 KB cap checked before the file
 * is read (an instrumented Blob/FileReader), exactly 256 KB opening, garbage,
 * BOM and invalid-UTF-8 files, hostile HTML/script text in every string field
 * (shown as text, no element injected, no dialog), cancelling the chooser,
 * opening while the folio has errors, and two pages in one context (the other
 * follows through the storage event and never writes back).
 *
 * Wording comes from FOLIO_UI / FOLIO_COPY, never hard-coded. Every test
 * fails on an uncaught page error, a console error or a dialog.
 */
import { readFile } from 'node:fs/promises';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { FOLIO_COPY as C, FOLIO_UI as UI } from '../src/core/folio-copy.ts';
import { MAX_BLOCKS, MAX_FOLIO_FILE_BYTES } from '../src/core/folio.ts';

const FOLIO = 'scribe-monk:folio:v1';
const PAGE = 'scribe-monk:page:v1';
const MM = JSON.stringify({ v: 1, unit: 'mm', paper: 'letter', orient: 'auto', fit: false });
const KB = MAX_FOLIO_FILE_BYTES / 1024;

let errors: string[] = [];
const watch = (page: Page) => {
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  page.on('dialog', (d) => {
    errors.push(`dialog: ${d.message()}`);
    void d.dismiss();
  });
};
test.beforeEach(({ page }) => {
  errors = [];
  watch(page);
});
test.afterEach(() => {
  expect(errors).toEqual([]);
});

/**
 * Counts, per page: reads of any Blob/File (text, arrayBuffer, stream, slice,
 * FileReader) and writes of the folio key. Installed before any page script.
 */
const instrument = (ctx: BrowserContext) =>
  ctx.addInitScript((key) => {
    const w = window as unknown as { __reads: string[]; __folioWrites: number };
    w.__reads = [];
    w.__folioWrites = 0;
    for (const m of ['text', 'arrayBuffer', 'stream', 'slice', 'bytes'] as const) {
      const orig = (Blob.prototype as unknown as Record<string, (...a: unknown[]) => unknown>)[m];
      if (!orig) continue;
      (Blob.prototype as unknown as Record<string, unknown>)[m] = function (this: Blob, ...a: unknown[]) {
        w.__reads.push(`Blob.${m}`);
        return orig.apply(this, a);
      };
    }
    for (const m of ['readAsText', 'readAsArrayBuffer', 'readAsDataURL', 'readAsBinaryString'] as const) {
      const orig = FileReader.prototype[m] as (...a: unknown[]) => void;
      (FileReader.prototype as unknown as Record<string, unknown>)[m] = function (this: FileReader, ...a: unknown[]) {
        w.__reads.push(`FileReader.${m}`);
        return orig.apply(this, a);
      };
    }
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function (k: string, v: string) {
      if (k === key) w.__folioWrites++;
      return set.call(this, k, v);
    };
  }, FOLIO);
const reads = (page: Page) => page.evaluate(() => (window as unknown as { __reads: string[] }).__reads);
const folioWrites = (page: Page) => page.evaluate(() => (window as unknown as { __folioWrites: number }).__folioWrites);

const fo = (page: Page, f: string) => page.locator(`main[data-shell="folio"] [data-fo="${f}"]`);
const list = (page: Page) => fo(page, 'list').getByRole('button');
const stored = (page: Page) => page.evaluate((k) => localStorage.getItem(k), FOLIO);
const preview = (page: Page) => fo(page, 'preview').innerHTML();
const saveBtn = (page: Page) => page.getByRole('button', { name: UI.labels.saveFile });
const openBtn = (page: Page) => page.getByRole('button', { name: UI.labels.openFile });

/** A fresh document on #/folio with only the given folio (and mm, Letter page settings) in localStorage. */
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
  await expect(fo(page, 'list')).toBeVisible();
}

/** Open a file the way a user does: the "Open folio file" button, then the browser's file chooser. */
async function chooseFile(page: Page, file: { name: string; buffer: Buffer } | string) {
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), openBtn(page).click()]);
  await chooser.setFiles(typeof file === 'string' ? file : { ...file, mimeType: 'application/json' });
}
/** Open a file straight through the hidden input (no button click, so focus stays where it was). */
const setFile = (page: Page, name: string, body: string | Buffer) =>
  fo(page, 'fileInput').setInputFiles({ name, mimeType: 'application/json', buffer: typeof body === 'string' ? Buffer.from(body) : body });

/** Everything the user can see or that is saved. */
const snapshot = async (page: Page) => ({
  stored: await stored(page),
  preview: await preview(page),
  list: await list(page).allTextContents(),
  err: await fo(page, 'err').textContent(),
});

const ruling = (x: number, y: number, w = 50, h = 3, anchor = 'page', params: Record<string, unknown> = {}) => ({ type: 'ruling', anchor, rect: { x, y, w, h }, params });

/** A PDF's bytes without its timestamps and file id (jsPDF writes the current time). */
const stablePdf = (b: Buffer) =>
  b
    .toString('latin1')
    .replace(/\/(CreationDate|ModDate) \(D:[^)]*\)/g, '/$1 ()')
    .replace(/\/ID \[[^\]]*\]/g, '/ID []');

// ---------------------------------------------------------------- round trip

test(`round trip through the real download and file chooser: a ${MAX_BLOCKS}-block folio with both block types, every mode, anchors and Fill text block`, async ({ page, browser }) => {
  test.slow();
  // Arrange: 30 blocks cycling through plait tile/area/fixed-cord, ruling presets and toggles, page/text anchors and 'textblock'.
  const kinds: unknown[] = [
    { type: 'ruling', rect: 'textblock', params: { nib: 2, showAsc: true, showDesc: true } },
    { type: 'plait', anchor: 'page', rect: { x: 20, y: 20, w: 60, h: 60 }, params: { cols: 3, rows: 3 } },
    { type: 'plait', anchor: 'text', rect: { x: 0, y: 40, w: 100, h: 50 }, params: { sizeBy: 'area', areaW: 100, areaH: 50, squareLock: false, cols: 6, rows: 3 } },
    { type: 'plait', anchor: 'page', rect: { x: 120, y: 30, w: 40, h: 40 }, params: { cordMode: 'fixed', cord: 1.2, shade: 'none', outline: true, tiles: true } },
    ruling(25, 200, 140, 30, 'page', { xNibs: 3.5, ascNibs: 1, descNibs: 1, interlineNibs: 3.5, slant: true, slantAngle: 7, bounds: true, lineStyle: 'bold' }),
    ruling(10, 10, 80, 20, 'text', { nib: 1.5, ladder: true, showAsc: false }),
  ];
  const seed = { v: 1, margins: { kind: 'custom', top: 20, bottom: 40, inner: 22, outer: 30 }, blocks: Array.from({ length: MAX_BLOCKS }, (_, i) => kinds[i % kinds.length]) };
  await openFolio(page, seed);
  await expect(list(page)).toHaveCount(MAX_BLOCKS);
  await list(page).nth(1).click(); // select a plait, so the chooser's open must reset the selection
  await list(page).nth(0).click();
  const before = await snapshot(page);

  // Act: Save folio file, SVG and PDF from the original.
  let downloads = 0;
  const dl = async (p: Page, name: string) => {
    const [d] = await Promise.all([p.waitForEvent('download'), p.getByRole('button', { name }).click()]);
    // Saved under its suggested name (as the browser would), so the chooser opens a file of that name.
    const path = test.info().outputPath(`download-${++downloads}`, d.suggestedFilename());
    await d.saveAs(path);
    return { name: d.suggestedFilename(), path, bytes: await readFile(path) };
  };
  const file = await dl(page, UI.labels.saveFile);
  const svgA = await dl(page, UI.labels.dlSvg);
  const pdfA = await dl(page, UI.labels.dlPdf);
  expect(file.name).toBe(UI.filename('letter', MAX_BLOCKS, 'json'));

  // A fresh browser, the same page settings, opened through the button and the file chooser.
  const ctx = await browser.newContext();
  const fresh = await ctx.newPage();
  watch(fresh);
  await openFolio(fresh);
  await expect(fo(fresh, 'list')).toHaveText(UI.empty);
  await chooseFile(fresh, file.path);

  // Assert
  await expect(fo(fresh, 'status')).toHaveText(UI.opened(file.name));
  await expect(list(fresh)).toHaveText(before.list);
  await expect(list(fresh).nth(0)).toHaveAttribute('aria-pressed', 'true');
  expect(await preview(fresh)).toBe(before.preview);
  expect(await stored(fresh)).toBe(file.bytes.toString('utf8'));
  // The saved file is a fixed point: Save again in the fresh browser gives the same bytes.
  const again = await dl(fresh, UI.labels.saveFile);
  expect(again.bytes.equals(file.bytes)).toBe(true);
  const svgB = await dl(fresh, UI.labels.dlSvg);
  const pdfB = await dl(fresh, UI.labels.dlPdf);
  expect(svgB.bytes.equals(svgA.bytes)).toBe(true);
  expect(stablePdf(pdfB.bytes)).toBe(stablePdf(pdfA.bytes));
  expect(pdfB.bytes.subarray(0, 5).toString()).toBe('%PDF-');
  await ctx.close();
});

// ---------------------------------------------------------------- the size cap

test(`the ${KB} KB cap is checked before the file is read; exactly ${KB} KB opens`, async ({ page, context }) => {
  // Arrange
  await instrument(context);
  await openFolio(page, { v: 1, blocks: [ruling(30, 40)] });
  const before = await snapshot(page);
  const valid = JSON.stringify({ v: 1, blocks: [ruling(30, 100), ruling(30, 150)] });
  const pad = (bytes: number) => Buffer.from(valid.slice(0, -1) + ' '.repeat(bytes - Buffer.byteLength(valid)) + '}');

  // Act: one byte over the cap (a valid folio otherwise).
  await setFile(page, 'over.json', pad(MAX_FOLIO_FILE_BYTES + 1));
  // Assert: refused, and nothing read it.
  await expect(fo(page, 'status')).toHaveText(UI.fileProblems.tooBig(KB));
  expect(await reads(page)).toEqual([]);
  expect(await snapshot(page)).toEqual(before);

  // Far over the cap (10 MB): still never read.
  await setFile(page, 'huge.json', Buffer.alloc(10 * 1024 * 1024, 0x20));
  await expect(fo(page, 'status')).toHaveText(UI.fileProblems.tooBig(KB));
  expect(await reads(page)).toEqual([]);

  // Multi-byte text: over the cap in bytes, under it in characters: refused on bytes.
  await setFile(page, 'accents.json', Buffer.from(valid.replace('{', `{"pad":"${'é'.repeat(MAX_FOLIO_FILE_BYTES / 2 + 1)}",`)));
  await expect(fo(page, 'status')).toHaveText(UI.fileProblems.tooBig(KB));
  expect(await reads(page)).toEqual([]);
  expect(await snapshot(page)).toEqual(before);

  // Exactly the cap: read and opened.
  await setFile(page, 'exact.json', pad(MAX_FOLIO_FILE_BYTES));
  await expect(fo(page, 'status')).toHaveText(UI.opened('exact.json'));
  expect((await reads(page)).length).toBeGreaterThan(0);
  await expect(list(page)).toHaveCount(2);
  expect(JSON.parse((await stored(page))!).blocks).toHaveLength(2);
});

// ---------------------------------------------------------------- garbage and odd encodings

test('garbage files change nothing; a BOM file opens; invalid UTF-8 is not JSON; an empty file is not JSON', async ({ page }) => {
  await openFolio(page, { v: 1, blocks: [ruling(30, 40, 50, 20)] });
  const before = await snapshot(page);
  const P = UI.fileProblems;
  const refused: [string, Buffer, string][] = [
    ['empty.json', Buffer.alloc(0), P.notJson],
    ['random.bin', Buffer.from(Array.from({ length: 2048 }, (_, i) => (i * 2654435761) % 251)), P.notJson],
    ['png.json', Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]), P.notJson],
    ['bad-utf8.json', Buffer.concat([Buffer.from('{"v":1,'), Buffer.from([0xff, 0xfe]), Buffer.from('"blocks":[]}')]), P.notJson],
    ['array.json', Buffer.from('[{"v":1,"blocks":[]}]'), P.notFolio],
    ['null.json', Buffer.from('null'), P.notFolio],
    ['number.json', Buffer.from('1'), P.notFolio],
    ['string.json', Buffer.from('"folio"'), P.notFolio],
    ['v2.json', Buffer.from('{"v":2,"blocks":[]}'), P.notFolio],
    ['noversion.json', Buffer.from('{"blocks":[{"type":"ruling"}]}'), P.notFolio],
    ['plait-record.json', Buffer.from('{"v":1,"unit":"mm","paper":"letter"}'.replace('"v":1', '"v":"1"')), P.notFolio],
  ];
  for (const [name, buf, problem] of refused) {
    await setFile(page, name, buf);
    await expect(fo(page, 'status'), name).toHaveText(problem);
    expect(await snapshot(page), name).toEqual(before);
  }

  // UTF-8 with a BOM (as some editors save): File.text() strips it, so it opens.
  await setFile(page, 'bom.json', Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(JSON.stringify({ v: 1, blocks: [ruling(30, 100)] }))]));
  await expect(fo(page, 'status')).toHaveText(UI.opened('bom.json'));
  await expect(list(page)).toHaveCount(1);
  expect(JSON.parse((await stored(page))!).blocks[0].rect).toEqual({ x: 30, y: 100, w: 50, h: 3 });

  // Invalid UTF-8 inside a string value is just data: it opens.
  await setFile(page, 'odd-string.json', Buffer.concat([Buffer.from('{"v":1,"note":"'), Buffer.from([0xc3, 0x28]), Buffer.from('","blocks":[{"type":"ruling"}]}')]));
  await expect(fo(page, 'status')).toHaveText(UI.opened('odd-string.json'));
  await expect(fo(page, 'rectNote')).toHaveText(UI.fillsText);
});

// ---------------------------------------------------------------- hostile text

test('hostile HTML/script text in the file name and every string field shows as text: no element injected, no dialog, nothing executed', async ({ page }) => {
  // Arrange
  await openFolio(page, { v: 1, blocks: [ruling(30, 40)] });
  const evil = '"><img src=x onerror="window.__pwned=1;alert(1)"><script>window.__pwned=2;alert(2)</script><svg onload="window.__pwned=3">';
  const elements = () =>
    page.evaluate(() => ({
      img: document.querySelectorAll('img').length,
      script: document.querySelectorAll('script').length,
      iframe: document.querySelectorAll('iframe').length,
      onAttr: [...document.querySelectorAll('*')].filter((el) => [...el.attributes].some((a) => a.name.startsWith('on'))).length,
    }));
  const base = await elements();
  const file = {
    v: 1,
    [evil]: evil,
    margins: { kind: evil, m: evil, top: evil },
    blocks: [
      { id: evil, type: evil, anchor: evil, rect: evil, params: { [evil]: evil } },
      { id: evil, type: 'ruling', anchor: evil, rect: { x: evil, y: 1, w: 2, h: 3 }, params: { lineStyle: evil, nib: evil, [evil]: 1 } },
      { id: evil, type: 'plait', anchor: 'page', rect: { x: 30, y: 60, w: 60, h: 60 }, params: { shade: evil, sizeBy: evil, cordMode: evil } },
    ],
  };
  const name = `${evil}.json`;

  // Act
  await setFile(page, name, JSON.stringify(file));

  // Assert: the note is the exact text (name + unknown block + 3 reset settings: margins kind, anchor, rect).
  await expect(fo(page, 'status')).toHaveText([UI.opened(name), C.unknownDropped(1), C.fieldsReset(3)].join(' '));
  expect(await fo(page, 'status').evaluate((el) => el.children.length)).toBe(0);
  await expect(list(page)).toHaveText(['Ruling lines 1', 'Plait grid 2']); // labels from the blocks, never the file
  expect(await elements()).toEqual(base);
  expect(await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBeUndefined();
  const saved = (await stored(page))!;
  expect(saved).not.toContain('onerror');
  expect(saved).not.toContain('<script');
  expect(await preview(page)).not.toMatch(/onerror|<script|onload|<img/);
  // The file's text is only ever text content: no attribute anywhere (ids, data-*) carries it.
  expect(await page.evaluate(() => [...document.querySelectorAll('*')].some((el) => [...el.attributes].some((a) => a.value.includes('__pwned'))))).toBe(false);
});

// ---------------------------------------------------------------- cancel

test('cancelling the file chooser, or a change with no file, changes nothing (status, folio, storage)', async ({ page, context }) => {
  await instrument(context);
  await openFolio(page, { v: 1, blocks: [ruling(30, 40), ruling(30, 100)] });
  await list(page).nth(1).click();
  await setFile(page, 'notes.txt', 'not json');
  await expect(fo(page, 'status')).toHaveText(UI.fileProblems.notJson);
  const before = await snapshot(page);
  const writes = await folioWrites(page);

  // The user opens the chooser and cancels it.
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), openBtn(page).click()]);
  await chooser.setFiles([]);
  // A bare change event with no file (some browsers fire one on cancel).
  await fo(page, 'fileInput').dispatchEvent('change');
  await fo(page, 'fileInput').dispatchEvent('cancel');

  await expect(fo(page, 'status')).toHaveText(UI.fileProblems.notJson);
  expect(await snapshot(page)).toEqual(before);
  await expect(list(page).nth(1)).toHaveAttribute('aria-pressed', 'true');
  expect(await folioWrites(page)).toBe(writes);

  // The same file can be chosen twice in a row (the input is cleared after each open).
  const body = JSON.stringify({ v: 1, blocks: [ruling(30, 150)] });
  await setFile(page, 'a.json', body);
  await expect(fo(page, 'status')).toHaveText(UI.opened('a.json'));
  await list(page).nth(0).click();
  await fo(page, 'y').fill('160');
  await expect.poll(async () => JSON.parse((await stored(page))!).blocks[0].rect.y).toBe(160);
  await chooseFile(page, { name: 'a.json', buffer: Buffer.from(body) });
  await expect.poll(async () => JSON.parse((await stored(page))!).blocks[0].rect.y).toBe(150);
  await expect(fo(page, 'y')).toHaveValue('150');
});

// ---------------------------------------------------------------- open while there are errors

test('opening while the folio has a margin error or a bad rect: the file replaces it, the errors clear, it is saved', async ({ page }) => {
  await openFolio(page, { v: 1, blocks: [ruling(30, 40)] });
  const file = { v: 1, margins: { kind: 'equal', m: 30 }, blocks: [ruling(30, 100, 60, 20), { type: 'plait', rect: 'textblock' }] };
  const body = JSON.stringify(file);

  // A margin error (the equal margin cleared): downloads and Save folio file are off.
  await fo(page, 'marginKind').getByRole('button', { name: UI.labels.equal }).click();
  await fo(page, 'm').fill('');
  await expect(fo(page, 'err')).toHaveText(C.marginRange);
  await expect(saveBtn(page)).toBeDisabled();
  await expect(openBtn(page)).toBeEnabled();
  await chooseFile(page, { name: 'fix.json', buffer: Buffer.from(body) });
  await expect(fo(page, 'status')).toHaveText(UI.opened('fix.json'));
  await expect(fo(page, 'err')).toBeHidden();
  await expect(fo(page, 'm')).toHaveValue('30');
  await expect(saveBtn(page)).toBeEnabled();
  await expect(list(page)).toHaveCount(2);
  const saved = JSON.parse((await stored(page))!);
  expect(saved.margins).toEqual({ kind: 'equal', m: 30 });
  expect(saved.blocks.map((b: { rect: unknown }) => b.rect)).toEqual([{ x: 30, y: 100, w: 60, h: 20 }, 'textblock']);

  // A bad rect typed into the selected block (not applied): opening clears it and shows the file's rect.
  await fo(page, 'w').fill('0');
  await expect(fo(page, 'err')).toHaveText(UI.badRect);
  await chooseFile(page, { name: 'fix.json', buffer: Buffer.from(body) });
  await expect(fo(page, 'err')).toBeHidden();
  await expect(fo(page, 'w')).toHaveValue('60');
  await expect(saveBtn(page)).toBeEnabled();
});

test('a file whose margins leave no room opens (it is what the file says) but shows the error and is not saved', async ({ page }) => {
  await openFolio(page, { v: 1, blocks: [ruling(30, 40)] });
  const good = await stored(page);
  await chooseFile(page, { name: 'wide.json', buffer: Buffer.from(JSON.stringify({ v: 1, margins: { kind: 'equal', m: 200 }, blocks: [ruling(30, 40)] })) });
  await expect(fo(page, 'status')).toHaveText(UI.opened('wide.json'));
  await expect(fo(page, 'err')).toBeVisible();
  await expect(saveBtn(page)).toBeDisabled();
  expect(await stored(page)).toBe(good);
  expect(await preview(page)).not.toContain('NaN');
});

// ---------------------------------------------------------------- two pages

test('two pages in one context: an open in A updates B through the storage event; B never writes back; B keeps a sane selection and its own status', async ({ page: _unused, context }) => {
  // Arrange
  await instrument(context);
  const a = await context.newPage();
  const b = await context.newPage();
  watch(a);
  watch(b);
  await openFolio(a, { v: 1, blocks: [ruling(30, 40), ruling(30, 100), ruling(30, 150)] });
  await b.goto('./#/folio');
  await expect(list(b)).toHaveCount(3);
  await list(b).nth(2).click(); // B selects the third block
  await expect(list(b).nth(2)).toHaveAttribute('aria-pressed', 'true');
  const bStatus = await fo(b, 'status').textContent();
  const bWrites = await folioWrites(b);
  const aWrites = await folioWrites(a);

  // Act: A opens a 2-block file with one unknown block (A gets a note).
  const file = { v: 1, margins: { kind: 'custom', top: 20, bottom: 40, inner: 22, outer: 30 }, blocks: [ruling(30, 60, 80, 20), { type: 'dragon' }, { type: 'plait', rect: 'textblock' }] };
  await setFile(a, 'shared.json', JSON.stringify(file));
  await expect(fo(a, 'status')).toHaveText(`${UI.opened('shared.json')} ${C.unknownDropped(1)}`);

  // Assert: B follows.
  await expect(list(b)).toHaveText(['Ruling lines 1', 'Plait grid 2']);
  await expect(fo(b, 'top')).toHaveValue('20');
  // B's selection was index 2, now past the end: exactly one block is selected, and its form is mounted.
  await expect(fo(b, 'list').locator('button[aria-pressed="true"]')).toHaveCount(1);
  await expect(list(b).nth(0)).toHaveAttribute('aria-pressed', 'true');
  await expect(fo(b, 'selName')).toHaveText('Ruling lines 1');
  await expect(fo(b, 'blockForm').locator('[data-f]').first()).toBeVisible();
  await expect(fo(b, 'err')).toBeHidden();
  // Same picture (both have the first block selected).
  expect(await preview(b)).toBe(await preview(a));
  // B's status is its own (no "Opened …" from A), and B wrote nothing: no loop.
  await expect(fo(b, 'status')).toHaveText(bStatus ?? '');
  expect(await folioWrites(a)).toBe(aWrites + 1);
  // Give any echo a chance: an edit-free round of both event loops.
  await a.evaluate(() => new Promise((r) => setTimeout(r, 50)));
  await b.evaluate(() => new Promise((r) => setTimeout(r, 50)));
  expect(await folioWrites(b)).toBe(bWrites);
  expect(await folioWrites(a)).toBe(aWrites + 1);
  expect(await stored(b)).toBe(await stored(a));

  // B's selection inside range is kept: B selects block 2, A opens a 3-block file, B stays on block 2.
  await list(b).nth(1).click();
  await setFile(a, 'three.json', JSON.stringify({ v: 1, blocks: [ruling(30, 40), { type: 'plait', anchor: 'page', rect: { x: 30, y: 80, w: 60, h: 60 } }, ruling(30, 200)] }));
  await expect(list(b)).toHaveCount(3);
  await expect(list(b).nth(1)).toHaveAttribute('aria-pressed', 'true');
  await expect(fo(b, 'x')).toHaveValue('30');
  await expect(fo(b, 'y')).toHaveValue('80');
  expect(await folioWrites(b)).toBe(bWrites);
  await a.close();
  await b.close();
});

/*
 * BUG (pre-existing, PR #10's storage handler; an open in another tab makes it
 * easy to hit): a sync from another tab clears B's rect error (load() sets
 * rectError = '') but leaves B's focused rect field showing the bad value it
 * was typing (sync never rewrites the active field). B then shows w = 0 with
 * no error, although the folio's w is 70: the error was cleared without the
 * fields showing the folio's rect again (CLAUDE.md, Folio tab).
 * Steps: tabs A and B on #/folio with one ruling at w 50; in B type 0 into
 * Width (the bad-box error shows; focus stays in Width); in A open a file whose
 * ruling has w 70. B: Width still reads 0, the error is gone.
 * (The same happens in one tab if a file is opened while Width keeps focus,
 * which only a script can do: clicking "Open folio file" moves focus.)
 */
test("BUG: a rect error being typed in B is cleared by A's open while B's field still shows the bad value", async ({ context }) => {
  test.fail();
  const a = await context.newPage();
  const b = await context.newPage();
  watch(a);
  watch(b);
  await openFolio(a, { v: 1, blocks: [ruling(30, 40)] });
  await b.goto('./#/folio');
  await fo(b, 'w').fill('0');
  await expect(fo(b, 'err')).toHaveText(UI.badRect);

  await setFile(a, 'wider.json', JSON.stringify({ v: 1, blocks: [ruling(30, 40, 70)] }));
  await expect(fo(a, 'w')).toHaveValue('70');
  await expect(list(b)).toHaveCount(1);
  expect(JSON.parse((await stored(b))!).blocks[0].rect.w).toBe(70);

  // Either B's field shows the folio's rect, or the error stays while it doesn't.
  await expect
    .poll(async () => (await fo(b, 'w').inputValue()) === '70' || (await fo(b, 'err').isVisible()), { timeout: 2000 })
    .toBe(true);
});
