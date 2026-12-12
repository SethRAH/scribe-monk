/**
 * axe WCAG 2.2 AA for the letter box states e2e/a11y-axe.spec.ts does not reach (that spec has #/initial first
 * load and no fit, and a folio letter box following a ruling): #/initial with validation errors; a folio letter
 * box that is Free (by its own setting), one free with placing warnings, and one with a validation error; each
 * in light and dark. Every state fails on any violation; there are no known ones to filter.
 *
 * Wording and states come from the copy modules, never hard-coded.
 */
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { initial } from '../src/blocks/initial.ts';
import { ruling } from '../src/blocks/ruling.ts';
import { FOLIO_COPY as C, FOLIO_UI as UI } from '../src/core/folio-copy.ts';
import { INITIAL_COPY } from '../src/core/initial-copy.ts';
import { fo, openFolio } from './folio-layers-helpers.ts';

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const MODES = ['light', 'dark'] as const;

const toolField = (page: Page, f: string) => page.locator(`#blockForm [data-f="${f}"]`);
const field = (page: Page, f: string) => fo(page, 'blockForm').locator(`[data-f="${f}"]`);

const STATES: Record<string, (page: Page) => Promise<void>> = {
  'letter box tab: validation errors (line count, start line)': async (page) => {
    await page.goto('./#/initial');
    await toolField(page, 'lines').fill('0');
    await toolField(page, 'startLine').fill('');
    await expect(page.locator('#err')).toContainText(INITIAL_COPY.labels.startLine);
    await expect(page.locator('#dlSvg')).toBeDisabled();
  },
  'folio: letter box Free, selected': async (page) => {
    await openFolio(page, {
      v: 1,
      blocks: [
        { type: 'ruling', anchor: 'text', rect: 'textblock' },
        { type: 'initial', anchor: 'text', rect: { x: 2, y: 2, w: 30, h: 30 }, params: { free: true } },
      ],
    });
    await expect(fo(page, 'placeNote')).toContainText(UI.free);
    await expect(field(page, 'free')).toBeChecked();
  },
  'folio: letter box below its ruling, warnings shown': async (page) => {
    await openFolio(page, {
      v: 1,
      blocks: [
        { type: 'initial', anchor: 'text', rect: { x: 2, y: 2, w: 30, h: 30 } },
        { type: 'ruling', anchor: 'text', rect: 'textblock' },
      ],
    });
    await fo(page, 'list').getByRole('button', { name: C.name(0, initial.tab), exact: true }).click();
    await expect(fo(page, 'warn')).toContainText(C.placeBelow(C.name(0, initial.tab), C.name(1, ruling.tab)));
  },
  'folio: letter box with a validation error': async (page) => {
    await openFolio(page, {
      v: 1,
      blocks: [
        { type: 'ruling', anchor: 'text', rect: 'textblock' },
        { type: 'initial', anchor: 'text', rect: { x: 2, y: 2, w: 30, h: 30 } },
      ],
    });
    await field(page, 'lines').fill('0');
    await expect(fo(page, 'err')).toContainText(INITIAL_COPY.labels.lines);
  },
};

for (const mode of MODES)
  for (const state of Object.keys(STATES))
    test(`axe WCAG 2.2 AA: ${state} (${mode})`, async ({ page }) => {
      // Arrange
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(e.message));
      page.on('console', (m) => {
        if (m.type() === 'error') errors.push(m.text());
      });
      await page.emulateMedia({ colorScheme: mode });
      await STATES[state]!(page);
      expect(await page.evaluate(() => matchMedia('(prefers-color-scheme: dark)').matches)).toBe(mode === 'dark');

      // Act
      const r = await new AxeBuilder({ page }).withTags(TAGS).analyze();

      // Assert
      const summary = r.violations.map((v) => `- ${v.id}: ${v.nodes.map((n) => JSON.stringify(n.target)).join(', ')}`).join('\n');
      expect(r.violations, `axe violations (${state}, ${mode}):\n${summary}`).toEqual([]);
      expect(errors).toEqual([]);
    });
