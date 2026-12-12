/**
 * Shared helpers for the complementary layers specs (folio-layers-more,
 * folio-layers-sync). Not a spec itself. The oracle for drawn output is the
 * branch's own pure code run in Node (parseFolio → folioLayout → folioSvg /
 * folioWarnings) on what the page stored: so "the page draws what it saved,
 * in storage order" is checked byte for byte without parsing SVG.
 *
 * Labels come from FOLIO_UI / FOLIO_COPY, never hard-coded (wording may change).
 */
import { readFile } from 'node:fs/promises';
import { expect, type BrowserContext, type Page } from '@playwright/test';
import { plait } from '../src/blocks/plait.ts';
import { ruling } from '../src/blocks/ruling.ts';
import { FOLIO_COPY, FOLIO_UI } from '../src/core/folio-copy.ts';
import { folioLayout, folioWarnings, lookupIn, parseFolio, type Folio } from '../src/core/folio.ts';
import type { PageSettings } from '../src/core/page.ts';
import { folioSvg } from '../src/render/folio-output.ts';

export const FOLIO = 'scribe-monk:folio:v1';
export const PAGE = 'scribe-monk:page:v1';
/** mm, Letter, auto (portrait): 215.9 × 279.4 mm. */
export const MM_PAGE: PageSettings = { unit: 'mm', paper: 'letter', orient: 'auto', fit: false };

export const lookup = lookupIn([plait, ruling]);
export const TAB: Record<string, string> = { plait: plait.tab, ruling: ruling.tab };
export const nameOf = (i: number, type: string) => FOLIO_COPY.name(i, TAB[type]!);

/** Console errors and uncaught page errors, per page, fail the test (checked in afterEach). */
export function watchErrors(page: Page, errors: string[]) {
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
}

/** Count writes to the folio key (every page of the context), as `window.__folioWrites`. Call before the first goto. */
export const countWrites = (ctx: BrowserContext | Page) =>
  ctx.addInitScript((key) => {
    const w = window as unknown as { __folioWrites: number };
    w.__folioWrites = 0;
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function (k: string, v: string) {
      if (k === key) w.__folioWrites++;
      return set.call(this, k, v);
    };
  }, FOLIO);
export const writes = (page: Page) => page.evaluate(() => (window as unknown as { __folioWrites: number }).__folioWrites);

export const fo = (page: Page, f: string) => page.locator(`main[data-shell="folio"] [data-fo="${f}"]`);
export const field = (page: Page, f: string) => fo(page, 'blockForm').locator(`[data-f="${f}"]`);
export const list = (page: Page) => fo(page, 'list').getByRole('button');
export const up = (page: Page) => fo(page, 'moveUp');
export const down = (page: Page) => fo(page, 'moveDown');
export const remove = (page: Page) => fo(page, 'remove');
export const addBtn = (page: Page, type: string) => page.getByRole('button', { name: FOLIO_UI.add(TAB[type]!), exact: true });
export const stored = (page: Page) => page.evaluate((k) => localStorage.getItem(k), FOLIO);

export interface StoredBlock {
  type: string;
  anchor: string;
  rect: 'textblock' | { x: number; y: number; w: number; h: number };
  params: Record<string, unknown>;
}
export const storedBlocks = async (page: Page): Promise<StoredBlock[]> => (JSON.parse((await stored(page))!) as { blocks: StoredBlock[] }).blocks;

/** Seed storage (page settings in mm, and the folio when given), then open the Folio tab fresh. */
export async function openFolio(page: Page, folio?: unknown, pagePrefs: PageSettings = MM_PAGE) {
  await page.goto('./');
  await page.evaluate(
    ([fk, f, pk, p]) => {
      localStorage.clear();
      localStorage.setItem(pk, p);
      if (f !== null) localStorage.setItem(fk, f);
    },
    [FOLIO, folio === undefined ? null : typeof folio === 'string' ? folio : JSON.stringify(folio), PAGE, JSON.stringify({ v: 1, ...pagePrefs })] as const,
  );
  await page.goto('about:blank');
  await page.goto('./#/folio');
  await expect(fo(page, 'list')).toBeVisible();
}

/** Parse what the page stored, as the page would load it. */
export function parsed(text: string): Folio {
  return parseFolio(JSON.parse(text), lookup).folio;
}
/** The SVG file the branch draws for this stored folio (draw order = storage order). */
export function expectedSvg(text: string, page: PageSettings = MM_PAGE): string {
  const f = parsed(text);
  return folioSvg(f, folioLayout(f, page, lookup), page, 'file');
}
/** The warnings the branch shows for this stored folio. */
export function expectedWarnings(text: string, page: PageSettings = MM_PAGE): string[] {
  const f = parsed(text);
  const L = folioLayout(f, page, lookup);
  return L.errors.length ? [] : folioWarnings(L, page.unit);
}
/** Which stored block (index) snaps the text block, or null. */
export function snapIndex(text: string, page: PageSettings = MM_PAGE): number | null {
  const f = parsed(text);
  return folioLayout(f, page, lookup).snap?.index ?? null;
}

/** A download's bytes, through the shell's own button. */
export async function download(page: Page, f: 'dlSvg' | 'dlPdf' | 'saveFile'): Promise<{ bytes: Buffer; name: string }> {
  const [d] = await Promise.all([page.waitForEvent('download'), fo(page, f).click()]);
  return { bytes: await readFile((await d.path())!), name: d.suggestedFilename() };
}
export const svgOf = async (page: Page) => (await download(page, 'dlSvg')).bytes.toString('utf8');

/** A PDF's bytes without its timestamps and file id (jsPDF writes the current time). */
export const stablePdf = (b: Buffer) =>
  b
    .toString('latin1')
    .replace(/\/(CreationDate|ModDate) \(D:[^)]*\)/g, '/$1 ()')
    .replace(/\/ID \[[^\]]*\]/g, '/ID []');

/** Open a file through the folio's hidden file input. */
export const openFile = (page: Page, name: string, body: string | Buffer) =>
  fo(page, 'fileInput').setInputFiles({ name, mimeType: 'application/json', buffer: typeof body === 'string' ? Buffer.from(body) : body });

/** Whether each list entry is the current one (aria-current="true"), as 'true' / 'false', top first. */
export const currentStates = (page: Page) => list(page).evaluateAll((els) => els.map((e) => String(e.getAttribute('aria-current') === 'true')));

/**
 * The page agrees with storage: the list (top first) is the exact reverse of the stored blocks,
 * exactly one entry is current (the one at `selectedStored`, a storage index, or none), and
 * Move up / Move down are disabled exactly at the ends.
 */
export async function expectListMatchesStorage(page: Page, selectedStored: number | null) {
  const blocks = await storedBlocks(page);
  const n = blocks.length;
  const names = blocks.map((b, i) => nameOf(i, b.type)).reverse();
  if (n) await expect(list(page)).toHaveText(names);
  else await expect(list(page)).toHaveCount(0);
  const want = names.map((_, k) => String(selectedStored !== null && k === n - 1 - selectedStored));
  await expect.poll(() => currentStates(page)).toEqual(want);
  if (selectedStored === null) {
    await expect(fo(page, 'selected')).toBeHidden();
    return;
  }
  await expect(fo(page, 'selected')).toBeVisible();
  await expect(fo(page, 'selName')).toHaveText(nameOf(selectedStored, blocks[selectedStored]!.type));
  if (selectedStored === n - 1) await expect(up(page)).toBeDisabled();
  else await expect(up(page)).toBeEnabled();
  if (selectedStored === 0) await expect(down(page)).toBeDisabled();
  else await expect(down(page)).toBeEnabled();
}
