/**
 * Complementary checks for the Folio block list's semantics (PR #14), next to
 * folio-a11y.spec.ts: the list's invariants after every kind of action (a
 * seeded keyboard walk), focus after select / move / delete / add (never on
 * <body>, never on a detached element), Tab order from the list to the move
 * and delete buttons and the block form, exactly one status update per move,
 * delete or add (each message the status line is set to, counted with a
 * MutationObserver, so a repeated identical text is still seen), none on
 * selection or a sync from another tab, and output
 * byte-identity with main's fixture through list edits.
 *
 * Chrome's accessibility tree (CDP) exposes no "current" property, so the
 * current state is read from the DOM attribute; roles and names come from
 * getByRole / ariaSnapshot. Wording comes from FOLIO_UI / FOLIO_COPY only.
 * Every test fails on an uncaught page error or a console error.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { FOLIO_UI as UI } from '../src/core/folio-copy.ts';
import { folioLayout, MAX_BLOCKS, parseFolio, type PlacedBlock } from '../src/core/folio.ts';
import { folioOutputCorpus } from '../tests/fixtures/folio-output-corpus.mjs';
import {
  addBtn,
  download,
  down,
  fo,
  list,
  lookup,
  nameOf,
  openFolio,
  remove,
  stablePdf,
  storedBlocks,
  up,
  watchErrors,
} from './folio-layers-helpers.ts';

let errors: string[] = [];
test.beforeEach(({ context }) => {
  errors = [];
  context.on('page', (p) => watchErrors(p, errors));
});
test.afterEach(() => {
  expect(errors).toEqual([]);
});

const rul = (x: number, y: number) => ({ type: 'ruling', anchor: 'page', rect: { x, y, w: 20, h: 3 }, params: { nib: 2 } });
const pl = (x: number, y: number) => ({ type: 'plait', anchor: 'page', rect: { x, y, w: 30, h: 30 }, params: { cols: 2, rows: 2 } });
const blockList = (page: Page) => page.getByRole('list', { name: UI.listName, exact: true });
const currentEntry = (page: Page) => fo(page, 'list').locator('button[aria-current="true"]');

/**
 * Record the status line's messages: every DOM change to it, kept when it leaves text in the line (the
 * page clears the line, then sets the message after a short delay so a repeat is read again; the clears
 * are not messages).
 */
async function watchStatus(page: Page) {
  await page.evaluate(() => {
    const el = document.querySelector('main[data-shell="folio"] [data-fo="status"]')!;
    const w = window as unknown as { __said: string[] };
    w.__said = [];
    new MutationObserver((recs) => {
      for (const _ of recs) if (el.textContent) w.__said.push(el.textContent);
    }).observe(el, { childList: true, characterData: true, subtree: true });
  });
}
const peek = (page: Page) => page.evaluate(() => (window as unknown as { __said: string[] }).__said);
/** Longer than the page's announce delay (150 ms), so a message that was going to come has come. */
const SETTLE_MS = 400;
/**
 * The messages set since the last call are exactly `want` (none: after waiting longer than the announce
 * delay); then start counting again.
 */
async function expectSaid(page: Page, want: string[], step = '') {
  if (want.length) await expect.poll(() => peek(page), { message: step }).toEqual(want);
  await page.waitForTimeout(want.length ? 50 : SETTLE_MS);
  expect(await peek(page), step).toEqual(want);
  await page.evaluate(() => ((window as unknown as { __said: string[] }).__said = []));
}

/** Where focus is: never <body>, never detached. Returns a short description. */
async function expectFocusSane(page: Page, step: string): Promise<string> {
  const f = await page.evaluate(() => {
    const a = document.activeElement;
    if (!a || a === document.body) return { ok: false, what: 'body' };
    if (!a.isConnected) return { ok: false, what: 'detached' };
    const el = a as HTMLElement;
    return { ok: true, what: el.dataset.fo ?? el.dataset.f ?? `${el.tagName}:${el.textContent}` };
  });
  expect(f.ok, `${step}: focus is on ${f.what}`).toBe(true);
  return f.what;
}

/** The list as assistive tech sees it, checked against storage. */
async function expectListSemantics(page: Page, selectedStored: number | null, step: string) {
  const blocks = await storedBlocks(page);
  const n = blocks.length;
  await expect(blockList(page), step).toHaveCount(1);
  await expect(fo(page, 'list'), step).toHaveAttribute('aria-label', UI.listName);
  await expect(fo(page, 'list').locator('[aria-pressed]'), step).toHaveCount(0);
  // aria-current only ever "true", on exactly the selected entry; none when empty.
  await expect(fo(page, 'list').locator('[aria-current]'), step).toHaveCount(n ? 1 : 0);
  await expect(currentEntry(page), step).toHaveCount(n ? 1 : 0);
  if (n) {
    const names = blocks.map((b, i) => nameOf(i, b.type)).reverse();
    await expect(blockList(page).getByRole('listitem'), step).toHaveCount(n);
    await expect(blockList(page).getByRole('button'), step).toHaveText(names);
    expect(selectedStored, step).not.toBeNull();
    await expect(currentEntry(page), step).toHaveText(nameOf(selectedStored!, blocks[selectedStored!]!.type));
    // The current entry is a button named by its block (not a toggle: no pressed state in the tree).
    const snap = await blockList(page).ariaSnapshot();
    expect(snap, step).toContain(`list "${UI.listName}"`);
    expect(snap, step).not.toContain('[pressed');
  } else {
    await expect(blockList(page).getByRole('button'), step).toHaveCount(0);
    await expect(blockList(page).getByRole('listitem'), step).toHaveText([UI.empty]);
  }
}

/** Activate a control with the keyboard, as a keyboard or screen-reader user would. */
const press = async (l: Locator) => {
  await l.focus();
  await l.press('Enter');
};

test('a seeded keyboard walk: list semantics, focus and announcements after every select, move, delete and add', async ({ page }) => {
  test.setTimeout(120_000);
  await openFolio(page, { v: 1, blocks: [rul(10, 20), pl(20, 60), rul(30, 120), rul(40, 160)] });
  await watchStatus(page);
  let sel: number | null = 3; // loading selects the top layer
  await expectListSemantics(page, sel, 'load');
  let seed = 20261212;
  const rnd = (k: number) => {
    seed = (seed * 1103515245 + 12345) % 2 ** 31;
    return seed % k;
  };
  const counts = { select: 0, up: 0, down: 0, delete: 0, add: 0 };
  for (let s = 0; s < 60; s++) {
    const blocks = await storedBlocks(page);
    const n = blocks.length;
    const opts: string[] = ['add', 'add'];
    if (n) opts.push('select', 'select', 'delete');
    if (sel !== null && sel < n - 1) opts.push('up', 'up');
    if (sel !== null && sel > 0) opts.push('down', 'down');
    if (n >= 8) opts.splice(0, 2); // keep the list short
    const op = opts[rnd(opts.length)]!;
    counts[op as keyof typeof counts]++;
    const step = `step ${s}: ${op} (n=${n}, selected=${sel})`;
    if (op === 'select') {
      const k = rnd(n); // list position, top first
      await press(list(page).nth(k));
      sel = n - 1 - k;
      await expectListSemantics(page, sel, step);
      await expect(list(page).nth(k), step).toBeFocused();
      await expectSaid(page, [], step);
    } else if (op === 'up' || op === 'down') {
      const before = nameOf(sel!, blocks[sel!]!.type);
      const j: number = sel! + (op === 'up' ? 1 : -1);
      await press(op === 'up' ? up(page) : down(page));
      const after = await storedBlocks(page);
      sel = j;
      await expectListSemantics(page, sel, step);
      await expectSaid(page, [UI.moved(before, op, nameOf(j, after[j]!.type), n - j, n)], step);
      // Focus stays on the pressed button, or the other one when the pressed one disabled itself at an end.
      const atEnd = op === 'up' ? j === n - 1 : j === 0;
      await expect(atEnd ? (op === 'up' ? down(page) : up(page)) : op === 'up' ? up(page) : down(page), step).toBeFocused();
    } else if (op === 'delete') {
      const gone = nameOf(sel!, blocks[sel!]!.type);
      await press(remove(page));
      // The next one down the list (the layer below), else the one above.
      sel = n === 1 ? null : sel! > 0 ? sel! - 1 : 0;
      await expectListSemantics(page, sel, step);
      const left = await storedBlocks(page);
      await expectSaid(page, [UI.deleted(gone, sel === null ? null : nameOf(sel, left[sel]!.type), n - 1)], step);
      if (sel === null) await expect(addBtn(page, 'plait'), step).toBeFocused();
      else await expect(currentEntry(page), step).toBeFocused();
    } else {
      const type = rnd(2) ? 'plait' : 'ruling';
      await press(addBtn(page, type));
      sel = n;
      await expectListSemantics(page, sel, step);
      await expectSaid(page, [UI.added(nameOf(n, type))], step);
      await expect(addBtn(page, type), step).toBeFocused();
    }
    await expectFocusSane(page, step);
  }
  // The walk really exercised every action.
  for (const [k, v] of Object.entries(counts)) expect(v, k).toBeGreaterThan(2);
});

test('delete top, middle, bottom, then the last: the next one down is selected and focused, then an add button', async ({ page }) => {
  await openFolio(page, { v: 1, blocks: [rul(10, 20), rul(20, 40), rul(30, 60), rul(40, 80), rul(50, 100)] });
  await watchStatus(page);
  const xs = async () => (await storedBlocks(page)).map((b) => (b.rect as { x: number }).x);
  // Top (stored 4, x 50): the one below (stored 3) is selected.
  await press(remove(page));
  await expectSaid(page, [UI.deleted(nameOf(4, 'ruling'), nameOf(3, 'ruling'), 4)]);
  expect(await xs()).toEqual([10, 20, 30, 40]);
  await expectListSemantics(page, 3, 'after top');
  await expect(currentEntry(page)).toBeFocused();
  // Middle (list position 1 = stored 2, x 30): stored 1 (x 20) is selected.
  await press(list(page).nth(1));
  await press(remove(page));
  await expectSaid(page, [UI.deleted(nameOf(2, 'ruling'), nameOf(1, 'ruling'), 3)]);
  expect(await xs()).toEqual([10, 20, 40]);
  await expectListSemantics(page, 1, 'after middle');
  await expect(currentEntry(page)).toBeFocused();
  await expect(currentEntry(page)).toHaveText(nameOf(1, 'ruling'));
  // Bottom (stored 0, x 10): nothing below, so the one above (now stored 0, x 20).
  await press(list(page).nth(2));
  await press(remove(page));
  await expectSaid(page, [UI.deleted(nameOf(0, 'ruling'), nameOf(0, 'ruling'), 2)]);
  expect(await xs()).toEqual([20, 40]);
  await expectListSemantics(page, 0, 'after bottom');
  await expect(currentEntry(page)).toBeFocused();
  await expectFocusSane(page, 'after bottom');
  // Down to none: the last delete focuses the first enabled add button.
  await press(remove(page));
  await expectSaid(page, [UI.deleted(nameOf(0, 'ruling'), nameOf(0, 'ruling'), 1)]);
  await press(remove(page));
  await expectSaid(page, [UI.deleted(nameOf(0, 'ruling'), null, 0)]);
  await expectListSemantics(page, null, 'empty');
  await expect(addBtn(page, 'plait')).toBeFocused();
});

test('Tab order: from the selected entry, Tab reaches the rest of the list, the add buttons, Move up / Move down / Delete, then the block form', async ({ page }) => {
  await openFolio(page, { v: 1, blocks: [rul(10, 20), rul(20, 40), rul(30, 60)] });
  await press(list(page).nth(1)); // the middle: both move buttons enabled
  const seen: string[] = [];
  for (let i = 0; i < 25; i++) {
    await page.keyboard.press('Tab');
    seen.push(
      await page.evaluate(() => {
        const a = document.activeElement as HTMLElement;
        if (a.closest('[data-fo="blockForm"]')) return 'form';
        return a.dataset.fo ?? (a.closest('[data-fo="list"]') ? 'entry' : a.closest('[data-fo="add"]') ? 'add' : a.tagName);
      }),
    );
  }
  const at = (k: string) => seen.indexOf(k);
  expect(seen.slice(0, 3), seen.join(' ')).toEqual(['entry', 'add', 'add']);
  for (const k of ['moveUp', 'moveDown', 'remove', 'form']) expect(at(k), `${k} in ${seen.join(' ')}`).toBeGreaterThan(0);
  expect(at('moveUp')).toBeLessThan(at('moveDown'));
  expect(at('moveDown')).toBeLessThan(at('remove'));
  expect(at('remove')).toBeLessThan(at('form'));
  expect(seen).not.toContain('BODY');

  // At the top layer Move up is disabled and skipped; Move down is still reached.
  await press(list(page).nth(0));
  const seenTop: string[] = [];
  for (let i = 0; i < 20; i++) {
    await page.keyboard.press('Tab');
    seenTop.push(await page.evaluate(() => (document.activeElement as HTMLElement).dataset.fo ?? ''));
  }
  expect(seenTop).not.toContain('moveUp');
  expect(seenTop).toContain('moveDown');
  expect(seenTop).toContain('remove');
});

test('repeated identical announcements are still made: the status line changes even when its text does not', async ({ page }) => {
  // Two rulings: moving the bottom up, then the new bottom up, says exactly the same thing twice.
  await openFolio(page, { v: 1, blocks: [rul(10, 20), rul(20, 40)] });
  await watchStatus(page);
  const text = UI.moved(nameOf(0, 'ruling'), 'up', nameOf(1, 'ruling'), 1, 2);
  await press(list(page).nth(1));
  await press(up(page));
  await expectSaid(page, [text]);
  await press(list(page).nth(1));
  await press(up(page));
  await expectSaid(page, [text]); // set once more, the same text
  await expect(fo(page, 'status')).toHaveText(text);
  // Delete, add, delete: the same deleted text twice, each time one update.
  await press(remove(page));
  const del = UI.deleted(nameOf(1, 'ruling'), nameOf(0, 'ruling'), 1);
  await expectSaid(page, [del]);
  await press(addBtn(page, 'ruling'));
  await expectSaid(page, [UI.added(nameOf(1, 'ruling'))]);
  await press(remove(page));
  await expectSaid(page, [del]);
});

test('a sync from another tab announces nothing in either tab, and keeps the list semantics', async ({ context }) => {
  const a = await context.newPage();
  await openFolio(a, { v: 1, blocks: [rul(10, 20), rul(20, 40), rul(30, 60)] });
  const b = await context.newPage();
  await b.goto('./#/folio');
  await expect(fo(b, 'list')).toBeVisible();
  await watchStatus(a);
  await watchStatus(b);
  await press(list(a).nth(2));
  await press(up(a));
  await expectSaid(a, [UI.moved(nameOf(0, 'ruling'), 'up', nameOf(1, 'ruling'), 2, 3)]);
  // B follows (its top-layer selection is the same storage index) without a word.
  await expect(list(b)).toHaveText((await storedBlocks(a)).map((bl, i) => nameOf(i, bl.type)).reverse());
  await expectListSemantics(b, 2, 'b after the move');
  await expectSaid(b, []);
  await press(remove(a));
  await expectSaid(a, [UI.deleted(nameOf(1, 'ruling'), nameOf(0, 'ruling'), 2)]);
  await expect(list(b)).toHaveCount(2);
  await expectListSemantics(b, 1, 'b after the delete');
  await expectSaid(b, []);
  // B's own move is announced once in B, nothing in A.
  await press(down(b));
  await expect.poll(() => peek(b)).toHaveLength(1);
  await expectSaid(b, await peek(b));
  await expect(list(a).nth(1)).toHaveText(nameOf(0, 'ruling'));
  await expectSaid(a, []);
});

// Was a bug (also on main): syncList disables every add button once the folio holds MAX_BLOCKS, including
// the focused one, so focus fell to <body> (WCAG 2.4.3). Focus now goes to the new block's list entry.
test('adding the last block allowed: focus does not fall to <body> when the add button disables itself', async ({ page }) => {
  await openFolio(page, { v: 1, blocks: Array.from({ length: MAX_BLOCKS - 1 }, (_, i) => rul(10, 5 + i * 8)) });
  await press(addBtn(page, 'ruling'));
  await expect(list(page)).toHaveCount(MAX_BLOCKS);
  await expect(addBtn(page, 'ruling')).toBeDisabled();
  await expectFocusSane(page, `after adding block ${MAX_BLOCKS}`);
  // The new block is the top layer: the first entry, selected and focused.
  await expect(list(page).nth(0)).toHaveAttribute('aria-current', 'true');
  await expect(list(page).nth(0)).toBeFocused();
});

// ---------- output byte-identity with main ----------

const golden = JSON.parse(readFileSync(new URL('../tests/fixtures/folio-output-main.json', import.meta.url), 'utf8')) as {
  cases: { sha256: string; length: number }[];
};
const layered = (pb: PlacedBlock) =>
  !pb.errors.length && JSON.stringify(pb.shapes) !== JSON.stringify((pb.block.inFolio?.shapes ?? pb.block.shapes)(pb.params, pb.box));
const sha = (s: string) => createHash('sha256').update(s).digest('hex');
/** Corpus folios main drew (nothing hidden, no errors) with 2+ blocks: a move there and back must give main's bytes. */
const parityCases = folioOutputCorpus()
  .map((c, n) => ({ ...c, n }))
  .filter(({ page: pg, folio: raw }) => {
    const f = parseFolio(raw, lookup).folio;
    const L = folioLayout(f, pg, lookup);
    return f.blocks.length >= 2 && !L.errors.length && !L.blocks.some((pb) => pb.errors.length || layered(pb));
  })
  .slice(0, 3);

test('there are corpus folios to check parity on', () => {
  expect(parityCases.length).toBe(3);
});
for (const c of parityCases)
  test(`output byte-identity with main (corpus case ${c.n}): SVG as main drew it, before and after a move up and back down; PDF unchanged`, async ({ page }) => {
    await openFolio(page, c.folio, c.page);
    const svg0 = (await download(page, 'dlSvg')).bytes.toString('utf8');
    expect({ sha256: sha(svg0), length: svg0.length }).toEqual(golden.cases[c.n]);
    const pdf0 = stablePdf((await download(page, 'dlPdf')).bytes);
    // Select the bottom entry, move it up and back down with the keyboard: the list UI must not change the output.
    await press(list(page).last());
    await press(up(page));
    await press(down(page));
    const svg1 = (await download(page, 'dlSvg')).bytes.toString('utf8');
    expect(sha(svg1)).toBe(golden.cases[c.n]!.sha256);
    expect(stablePdf((await download(page, 'dlPdf')).bytes)).toBe(pdf0);
  });
