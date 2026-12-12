/**
 * Folio layers UI (PR #13) across browser tabs: two pages in one context
 * share localStorage, and each follows the other through the `storage` event.
 * A move in one shows in the other (list = reverse of storage); the page that
 * syncs keeps its place in the list (the same storage index) and selects the
 * top layer when that place is gone; a sync never writes (no loop); rapid
 * alternating moves in both pages lose no block and end on the last writer's
 * state. Blocks are identified by a unique rect x (page mm). Every test fails
 * on an uncaught page error or a console error.
 */
import { expect, test, type Page } from '@playwright/test';
import { serializeFolio } from '../src/core/folio.ts';
import {
  countWrites,
  down,
  expectedSvg,
  expectListMatchesStorage,
  FOLIO,
  fo,
  list,
  openFile,
  openFolio,
  parsed,
  stored,
  storedBlocks,
  svgOf,
  up,
  watchErrors,
  writes,
  type StoredBlock,
} from './folio-layers-helpers.ts';

let errors: string[] = [];
test.beforeEach(async ({ context }) => {
  errors = [];
  context.on('page', (p) => watchErrors(p, errors));
  await countWrites(context);
});
test.afterEach(() => {
  expect(errors).toEqual([]);
});

const rul = (x: number, y: number) => ({ type: 'ruling', anchor: 'page', rect: { x, y, w: 20, h: 3 }, params: {} });
const xs = (blocks: StoredBlock[]) => blocks.map((b) => (b.rect === 'textblock' ? NaN : b.rect.x));

/** A opened on the seed, then B on the same storage. */
async function twoPages(context: import('@playwright/test').BrowserContext, seed: unknown) {
  const a = await context.newPage();
  await openFolio(a, seed);
  const b = await context.newPage();
  await b.goto('./#/folio');
  await expect(fo(b, 'list')).toBeVisible();
  return { a, b };
}
const selectX = async (p: Page, x: number) => {
  const order = xs(await storedBlocks(p));
  await list(p).nth(order.length - 1 - order.indexOf(x)).click();
  await expect(fo(p, 'x')).toHaveValue(String(x));
};

test('a move in A shows in B, which keeps its place in the list; a move in B shows in A; a sync never writes', async ({ context }) => {
  const { a, b } = await twoPages(context, { v: 1, blocks: [rul(10, 20), rul(20, 40), rul(30, 60)] });
  await expectListMatchesStorage(b, 2);

  // A: the middle (x 20) up, to the top. B had the top layer selected: it still has the top (now x 20).
  await selectX(a, 20);
  await up(a).click();
  expect(xs(await storedBlocks(a))).toEqual([10, 30, 20]);
  await expectListMatchesStorage(b, 2);
  await expect(fo(b, 'x')).toHaveValue('20');

  // B selects the middle (x 30); A (selected: x 20, the top) moves down. B keeps the middle place, now x 20.
  await selectX(b, 30);
  await down(a).click();
  expect(xs(await storedBlocks(a))).toEqual([10, 20, 30]);
  await expectListMatchesStorage(b, 1);
  await expect(fo(b, 'x')).toHaveValue('20');

  // A has a block selected (x 20, the middle); B moves its selection (x 20) down. A follows, keeping its place (now x 10).
  await down(b).click();
  expect(xs(await storedBlocks(b))).toEqual([20, 10, 30]);
  await expectListMatchesStorage(a, 1);
  await expect(fo(a, 'x')).toHaveValue('10');
  await expectListMatchesStorage(b, 0);

  // Each page wrote once per its own move, never on a sync.
  expect(await writes(a)).toBe(2); // two moves (the seed was written before the last navigation)
  expect(await writes(b)).toBe(1);
  // Both draw what is stored.
  const text = (await stored(a))!;
  expect(await svgOf(a)).toBe(expectedSvg(text));
  expect(await svgOf(b)).toBe(expectedSvg(text));
});

test('a delete in A that removes B’s place selects the top layer in B', async ({ context }) => {
  const { a, b } = await twoPages(context, { v: 1, blocks: [rul(10, 20), rul(20, 40), rul(30, 60)] });
  await expectListMatchesStorage(b, 2); // B: the top (storage index 2)
  await fo(a, 'remove').click(); // A deletes the top: index 2 is past the end in B
  expect(xs(await storedBlocks(a))).toEqual([10, 20]);
  await expectListMatchesStorage(b, 1);
  await expect(fo(b, 'x')).toHaveValue('20');
  expect(await writes(b)).toBe(0);
});

test('B with no blocks follows A opening a two-block file: B selects the top layer', async ({ context }) => {
  // Regression (fixed in 7c0cece): with nothing selected the sync used to pick index max(0, -1), the bottom layer.
  const { a, b } = await twoPages(context, { v: 1, blocks: [] });
  const file = serializeFolio(parsed(JSON.stringify({ v: 1, blocks: [rul(10, 20), rul(20, 40)] })));
  await openFile(a, 'two.json', file);
  await expectListMatchesStorage(a, 1); // A: the top, as an open does
  await expect(list(b)).toHaveCount(2);
  await expectListMatchesStorage(b, 1);
});

test('rapid alternating moves in both pages: no loop, no block lost, storage is the last writer’s state, both pages agree', async ({ context }) => {
  test.slow();
  const seed = { v: 1, blocks: [rul(10, 20), rul(20, 40), rul(30, 60), rul(40, 80)] };
  const { a, b } = await twoPages(context, seed);
  // One click, read back in the same task: the write the click made (or none, if both buttons are off).
  const clickMove = (p: Page) =>
    p.evaluate((key) => {
      const root = document.querySelector('main[data-shell="folio"]')!;
      const u = root.querySelector<HTMLButtonElement>('[data-fo="moveUp"]')!;
      const d = root.querySelector<HTMLButtonElement>('[data-fo="moveDown"]')!;
      const btn = !u.disabled ? u : d;
      btn.click();
      return localStorage.getItem(key);
    }, FOLIO);
  const w0 = (await writes(a)) + (await writes(b));
  let last = '';
  let clicks = 0;
  for (let n = 0; n < 12; n++) {
    // No waiting for the other page to sync between clicks.
    last = (await clickMove(a))!;
    last = (await clickMove(b))!;
    clicks += 2;
  }
  // Both pages settle on storage, which is what the last click wrote.
  await expect.poll(() => stored(a)).toBe(last);
  const order = xs(await storedBlocks(a));
  expect([...order].sort((p, q) => p - q)).toEqual([10, 20, 30, 40]);
  for (const p of [a, b]) {
    await expect(list(p)).toHaveCount(4);
    await expect.poll(async () => xs(await storedBlocks(p))).toEqual(order);
  }
  await expect(list(a)).toHaveText(await list(b).allTextContents());
  // Every write was a click: the syncs wrote nothing back.
  expect((await writes(a)) + (await writes(b)) - w0).toBe(clicks);
  expect(await stored(b)).toBe(last);
  expect(await svgOf(a)).toBe(expectedSvg(last));
  expect(await svgOf(b)).toBe(expectedSvg(last));
});
