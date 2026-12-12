/**
 * The Folio tab's block list as assistive tech sees it: a named list of plain
 * buttons, the selected entry marked aria-current="true" (not a pressed
 * toggle), focus kept somewhere sensible on select / move / delete, and moves
 * and deletes announced in the one polite live region (the status line).
 */
import { expect, test, type Page } from '@playwright/test';
import { FOLIO_COPY as C, FOLIO_UI as UI } from '../src/core/folio-copy.ts';
import { initial } from '../src/blocks/initial.ts';
import { TAB, addBtn, down, fo, list, openFile, openFolio, remove, up } from './folio-layers-helpers.ts';

const rul = (x: number, y: number) => ({ type: 'ruling', anchor: 'page', rect: { x, y, w: 20, h: 3 }, params: { nib: 2 } });
const name = (i: number) => C.name(i, TAB.ruling!);
const status = (page: Page) => fo(page, 'status');
/** The block list by its role and accessible name. */
const blockList = (page: Page) => page.getByRole('list', { name: UI.listName });
const current = (page: Page) => fo(page, 'list').locator('[aria-current]');
const plaitName = (i: number) => C.name(i, TAB.plait!);

/**
 * Log, in order, every value the status line takes ("status:<text>", '' when cleared) and every focus move
 * ("focus:<text of the focused element>"), so a test can check what happened first.
 */
async function watchStatus(page: Page) {
  await page.evaluate(() => {
    const w = window as unknown as { __log: string[] };
    w.__log = [];
    const el = document.querySelector('main[data-shell="folio"] [data-fo="status"]')!;
    new MutationObserver(() => w.__log.push(`status:${el.textContent ?? ''}`)).observe(el, { childList: true, characterData: true, subtree: true });
    document.addEventListener('focusin', (e) => w.__log.push(`focus:${(e.target as HTMLElement).textContent ?? ''}`));
  });
}
const log = (page: Page) => page.evaluate(() => (window as unknown as { __log: string[] }).__log);
/** The messages set in the status line (not the clears), in order. */
const said = async (page: Page) => (await log(page)).filter((e) => e.startsWith('status:') && e !== 'status:').map((e) => e.slice(7));

test('the list is named, its entries are list items, exactly the selected one is current, nothing is pressed', async ({ page }) => {
  await openFolio(page, { v: 1, blocks: [rul(10, 20), rul(20, 40), rul(30, 60)] });
  await expect(blockList(page)).toBeVisible();
  await expect(blockList(page).getByRole('listitem')).toHaveCount(3);
  await expect(blockList(page).getByRole('button')).toHaveText([name(2), name(1), name(0)]);
  // Loading selects the top layer.
  await expect(current(page)).toHaveCount(1);
  await expect(blockList(page).getByRole('button', { name: name(2) })).toHaveAttribute('aria-current', 'true');
  await expect(fo(page, 'list').locator('[aria-pressed]')).toHaveCount(0);
  // The live region is the status line, a polite role="status".
  await expect(status(page)).toHaveAttribute('role', 'status');
  await expect(page.locator('main[data-shell="folio"] [role="status"], main[data-shell="folio"] [aria-live]')).toHaveCount(1);

  // Selecting another entry moves aria-current to it alone, and keyboard focus stays on that entry.
  await list(page).nth(1).focus();
  await page.keyboard.press('Enter');
  await expect(current(page)).toHaveCount(1);
  await expect(list(page).nth(1)).toHaveAttribute('aria-current', 'true');
  await expect(list(page).nth(1)).toBeFocused();
  await list(page).nth(2).click();
  await expect(current(page)).toHaveCount(1);
  await expect(list(page).nth(2)).toHaveAttribute('aria-current', 'true');
  await expect(list(page).nth(2)).toBeFocused();

  // The accessibility tree agrees: the list's name and one current entry.
  const snap = await fo(page, 'list').ariaSnapshot();
  expect(snap).toContain(`list "${UI.listName}"`);
});

test('a move is announced in the status line; focus stays on the move button', async ({ page }) => {
  await openFolio(page, { v: 1, blocks: [rul(10, 20), rul(20, 40), rul(30, 60)] });
  await list(page).nth(2).click(); // the bottom layer, "Ruling lines 1"
  await up(page).click();
  await expect(status(page)).toHaveText(UI.moved(name(0), 'up', name(1), 2, 3));
  await expect(up(page)).toBeFocused();
  await expect(list(page).nth(1)).toHaveAttribute('aria-current', 'true');
  await up(page).click(); // now the top: Move up disables, focus goes to Move down
  await expect(status(page)).toHaveText(UI.moved(name(1), 'up', name(2), 1, 3));
  await expect(down(page)).toBeFocused();
  await down(page).click();
  await expect(status(page)).toHaveText(UI.moved(name(2), 'down', name(1), 2, 3));
  await expect(current(page)).toHaveCount(1);
});

test('an add is announced: the new block is the top layer and selected; focus stays on the add button', async ({ page }) => {
  await openFolio(page, { v: 1, blocks: [rul(10, 20)] });
  await addBtn(page, 'plait').click();
  await expect(status(page)).toHaveText(UI.added(plaitName(1)));
  await expect(status(page)).toHaveText(`${plaitName(1)} added as the top layer and selected.`);
  await expect(list(page).nth(0)).toHaveText(plaitName(1));
  await expect(list(page).nth(0)).toHaveAttribute('aria-current', 'true');
  await expect(addBtn(page, 'plait')).toBeFocused();
  // A second add of the same kind: a new name, announced again.
  await addBtn(page, 'ruling').click();
  await expect(status(page)).toHaveText(UI.added(name(2)));
});

test('a delete is announced; focus goes to the newly selected entry, then to an add button when none is left', async ({ page }) => {
  await openFolio(page, { v: 1, blocks: [rul(10, 20), rul(20, 40)] });
  await remove(page).click(); // the top layer, "Ruling lines 2"
  await expect(status(page)).toHaveText(UI.deleted(name(1), name(0), 1));
  await expect(list(page)).toHaveText([name(0)]);
  await expect(list(page).nth(0)).toHaveAttribute('aria-current', 'true');
  await expect(list(page).nth(0)).toBeFocused();
  await remove(page).click();
  await expect(status(page)).toHaveText(UI.deleted(name(0), null, 0));
  await expect(list(page)).toHaveCount(0);
  await expect(current(page)).toHaveCount(0);
  await expect(blockList(page).getByRole('listitem')).toHaveText([UI.empty]);
  await expect(addBtn(page, 'plait')).toBeFocused();
});

test('a delete names the block now selected: the blocks below were renumbered', async ({ page }) => {
  // Bottom to top: Plait grid 1, Ruling lines 2, Ruling lines 3. Select Ruling lines 2 and delete it:
  // the plait (still "Plait grid 1") is selected; Ruling lines 3 becomes Ruling lines 2.
  const plait = { type: 'plait', anchor: 'page', rect: { x: 10, y: 10, w: 60, h: 60 }, params: {} };
  await openFolio(page, { v: 1, blocks: [plait, rul(20, 40), rul(30, 60)] });
  await list(page).nth(1).click();
  await remove(page).click();
  await expect(status(page)).toHaveText(UI.deleted(name(1), plaitName(0), 2));
  await expect(status(page)).toHaveText(`${name(1)} deleted. ${plaitName(0)} is now selected. 2 blocks left.`);
  await expect(list(page)).toHaveText([name(1), plaitName(0)]);
  await expect(list(page).nth(1)).toBeFocused();
  // Delete the top: the one below it takes the name it had, which is why the message names the new selection.
  await list(page).nth(0).click();
  await remove(page).click();
  await expect(status(page)).toHaveText(UI.deleted(name(1), plaitName(0), 1));
});

test('after a delete the status is set only once focus has moved to the new selection, and after a clear', async ({ page }) => {
  await openFolio(page, { v: 1, blocks: [rul(10, 20), rul(20, 40), rul(30, 60)] });
  // A move first, so the status line holds a message the delete has to clear.
  await down(page).click();
  await up(page).click();
  await expect(status(page)).toHaveText(UI.moved(name(1), 'up', name(2), 1, 3));
  await watchStatus(page);
  await remove(page).click(); // the top: Ruling lines 3; Ruling lines 2 is selected and focused
  const msg = UI.deleted(name(2), name(1), 2);
  await expect(status(page)).toHaveText(msg);
  const l = await log(page);
  const focusAt = l.indexOf(`focus:${name(1)}`);
  const setAt = l.indexOf(`status:${msg}`);
  expect(focusAt).toBeGreaterThanOrEqual(0);
  expect(setAt).toBeGreaterThan(focusAt); // focus first, then the message
  expect(l.slice(focusAt, setAt)).toContain('status:'); // and the line was empty in between
});

test('a message the same as the last one is cleared and set again, so it is read again', async ({ page }) => {
  await openFolio(page, { v: 1, blocks: [rul(10, 20), rul(20, 40)] });
  await watchStatus(page);
  // The same bad file twice: the same message, set twice, with a clear before each.
  const bad = UI.fileProblems.notJson;
  await openFile(page, 'bad.json', 'not json');
  await expect(status(page)).toHaveText(bad);
  await expect.poll(() => said(page)).toEqual([bad]);
  await openFile(page, 'bad2.json', 'still not json');
  await expect.poll(() => said(page)).toEqual([bad, bad]);
  const l = await log(page);
  const sets = l.flatMap((e, k) => (e === `status:${bad}` ? [k] : []));
  expect(l.slice(sets[0]! + 1, sets[1]!)).toContain('status:');

  // Moves: up, down, up give the first message again; each one is cleared and set.
  await list(page).nth(1).click();
  await up(page).click();
  const first = UI.moved(name(0), 'up', name(1), 1, 2);
  await expect(status(page)).toHaveText(first);
  await down(page).click();
  await expect(status(page)).toHaveText(UI.moved(name(1), 'down', name(0), 2, 2));
  await up(page).click();
  await expect.poll(() => said(page)).toEqual([bad, bad, first, UI.moved(name(1), 'down', name(0), 2, 2), first]);
  const moves = (await log(page)).filter((e) => e.startsWith('status:')).slice(-6);
  expect(moves.filter((e) => e === 'status:')).toHaveLength(3); // one clear before each of the three
});

test('a block that follows ruled lines announces what it now follows when Free is toggled or its box moves off the lines', async ({ page }) => {
  await openFolio(page, {
    v: 1,
    blocks: [
      { type: 'ruling', anchor: 'text', rect: 'textblock' },
      { type: 'initial', anchor: 'text', rect: { x: 2, y: 2, w: 30, h: 30 } },
    ],
  });
  const box = C.name(1, initial.tab);
  const lines = name(0);
  await expect(fo(page, 'placeNote')).toContainText(UI.follows(lines));
  await watchStatus(page);
  const free = fo(page, 'blockForm').locator('[data-f="free"]');

  // Free on, then off: each change of the note is said in the status line, the one live region.
  await free.check();
  await expect(fo(page, 'placeNote')).toContainText(UI.free);
  await expect(status(page)).toHaveText(UI.placeNow(box, null));
  await free.uncheck();
  await expect(fo(page, 'placeNote')).toContainText(UI.follows(lines));
  await expect(status(page)).toHaveText(UI.placeNow(box, lines));

  // Moving its box off the lines (below the text block) frees it too; back on, it follows again.
  await fo(page, 'y').fill('240');
  await expect(fo(page, 'placeNote')).toContainText(UI.free);
  await expect(status(page)).toHaveText(UI.placeNow(box, null));
  await fo(page, 'y').fill('2');
  await expect(fo(page, 'placeNote')).toContainText(UI.follows(lines));
  await expect(status(page)).toHaveText(UI.placeNow(box, lines));

  // An edit that keeps what it follows says nothing new; nor does selecting, or editing a block without place.
  const before = await said(page);
  await fo(page, 'x').fill('3');
  await list(page).nth(1).click();
  await fo(page, 'blockForm').locator('[data-f="nib"]').fill('3');
  await list(page).nth(0).click();
  await expect(fo(page, 'placeNote')).toContainText(UI.follows(lines));
  await page.waitForTimeout(400); // past the announcement delay
  expect(await said(page)).toEqual(before);
  expect(before).toEqual([UI.placeNow(box, null), UI.placeNow(box, lines), UI.placeNow(box, null), UI.placeNow(box, lines)]);
});
