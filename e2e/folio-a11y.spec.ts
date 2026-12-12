/**
 * The Folio tab's block list as assistive tech sees it: a named list of plain
 * buttons, the selected entry marked aria-current="true" (not a pressed
 * toggle), focus kept somewhere sensible on select / move / delete, and moves
 * and deletes announced in the one polite live region (the status line).
 */
import { expect, test, type Page } from '@playwright/test';
import { FOLIO_COPY as C, FOLIO_UI as UI } from '../src/core/folio-copy.ts';
import { TAB, addBtn, down, fo, list, openFolio, remove, up } from './folio-layers-helpers.ts';

const rul = (x: number, y: number) => ({ type: 'ruling', anchor: 'page', rect: { x, y, w: 20, h: 3 }, params: { nib: 2 } });
const name = (i: number) => C.name(i, TAB.ruling!);
const status = (page: Page) => fo(page, 'status');
/** The block list by its role and accessible name. */
const blockList = (page: Page) => page.getByRole('list', { name: UI.listName });
const current = (page: Page) => fo(page, 'list').locator('[aria-current]');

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

test('a delete is announced; focus goes to the newly selected entry, then to an add button when none is left', async ({ page }) => {
  await openFolio(page, { v: 1, blocks: [rul(10, 20), rul(20, 40)] });
  await remove(page).click(); // the top layer, "Ruling lines 2"
  await expect(status(page)).toHaveText(UI.deleted(name(1), 1));
  await expect(list(page)).toHaveText([name(0)]);
  await expect(list(page).nth(0)).toHaveAttribute('aria-current', 'true');
  await expect(list(page).nth(0)).toBeFocused();
  await remove(page).click();
  await expect(status(page)).toHaveText(UI.deleted(name(0), 0));
  await expect(list(page)).toHaveCount(0);
  await expect(current(page)).toHaveCount(0);
  await expect(blockList(page).getByRole('listitem')).toHaveText([UI.empty]);
  await expect(addBtn(page, 'plait')).toBeFocused();
});
