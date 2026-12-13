/**
 * Automated WCAG 2.2 AA checks with axe-core, on every tab, in light and dark
 * mode (the app follows prefers-color-scheme; it has no theme switch), in the
 * states that matter: first load, a validation error, a warning, the folio
 * empty and with blocks, and after a move or delete announcement.
 *
 * Every state fails on any violation, except the known ones listed in KNOWN:
 * each of those is filtered out of the main test (so it still guards against
 * new problems) and pinned by its own test.fail, which starts "passing" (and
 * so fails the run) once the rule is fixed, prompting removal from KNOWN.
 *
 * Wording comes from FOLIO_UI / FOLIO_COPY and the block copy, never hard-coded.
 */
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { FOLIO_UI as UI } from '../src/core/folio-copy.ts';
import { addBtn, fo, list, openFolio, remove, up } from './folio-layers-helpers.ts';

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const MODES = ['light', 'dark'] as const;
type Mode = (typeof MODES)[number];

const toolField = (page: Page, f: string) => page.locator(`#blockForm [data-f="${f}"]`);
const rul = (x: number, y: number) => ({ type: 'ruling', anchor: 'page', rect: { x, y, w: 20, h: 3 }, params: { nib: 2 } });

/** Each state: how to reach it from a fresh page, and a check that it really is that state. */
const STATES: Record<string, (page: Page) => Promise<void>> = {
  'plait: first load': async (page) => {
    await page.goto('./#/plait');
    await expect(page.locator('#preview svg')).toBeVisible();
  },
  'plait: validation error': async (page) => {
    await page.goto('./#/plait');
    await toolField(page, 'cols').fill('0');
    await expect(page.locator('#err')).not.toBeEmpty();
  },
  'plait: too-big warning': async (page) => {
    await page.goto('./#/plait');
    await toolField(page, 'cols').fill('60');
    await expect(page.locator('#warn')).not.toBeEmpty();
  },
  'ruling: first load': async (page) => {
    await page.goto('./#/ruling');
    await expect(page.locator('#preview svg')).toBeVisible();
  },
  'ruling: validation error': async (page) => {
    await page.goto('./#/ruling');
    await toolField(page, 'nib').fill('0.000000001');
    await expect(page.locator('#err')).not.toBeEmpty();
  },
  'letter box: first load': async (page) => {
    await page.goto('./#/initial');
    await expect(page.locator('#preview svg')).toBeVisible();
  },
  'letter box: lines don’t fit (downloads off)': async (page) => {
    await page.goto('./#/initial');
    await toolField(page, 'nib').fill('25');
    await toolField(page, 'lines').fill('20');
    await expect(page.locator('#dlSvg')).toBeDisabled();
  },
  'folio: letter box following a ruling, selected': async (page) => {
    await openFolio(page, {
      v: 1,
      blocks: [
        { type: 'ruling', anchor: 'text', rect: 'textblock' },
        { type: 'initial', anchor: 'text', rect: { x: 2, y: 2, w: 10, h: 10 } },
      ],
    });
    await expect(fo(page, 'placeNote')).toBeVisible();
    await expect(fo(page, 'blockForm').locator('[data-f="free"]')).toBeVisible();
  },
  'folio: no blocks': async (page) => {
    await openFolio(page);
    await expect(list(page)).toHaveCount(0);
  },
  'folio: plait + ruling, one selected, warning shown': async (page) => {
    await openFolio(page);
    await addBtn(page, 'plait').click();
    await addBtn(page, 'ruling').click();
    await list(page).nth(1).click(); // the plait
    await expect(fo(page, 'list').locator('[aria-current="true"]')).toHaveCount(1);
    await expect(fo(page, 'warn')).not.toBeEmpty();
  },
  'folio: validation error': async (page) => {
    await openFolio(page, { v: 1, blocks: [rul(10, 20)] });
    await fo(page, 'w').fill('0');
    await expect(fo(page, 'err')).not.toBeEmpty();
  },
  'folio: margin error': async (page) => {
    await openFolio(page, { v: 1, blocks: [rul(10, 20)] });
    await fo(page, 'marginKind').getByRole('button', { name: UI.labels.equal }).click();
    await fo(page, 'm').fill('0');
    await expect(fo(page, 'err')).not.toBeEmpty();
  },
  'folio: after a move announcement': async (page) => {
    await openFolio(page, { v: 1, blocks: [rul(10, 20), rul(20, 40), rul(30, 60)] });
    await list(page).nth(2).click();
    await up(page).click();
    await expect(fo(page, 'status')).not.toBeEmpty();
  },
  'folio: after a delete announcement': async (page) => {
    await openFolio(page, { v: 1, blocks: [rul(10, 20), rul(20, 40)] });
    await remove(page).click();
    await expect(fo(page, 'status')).not.toBeEmpty();
  },
};

/**
 * Violations already present on this branch (axe-core 4.14.1), each pinned below by its own test.fail.
 * Key: `${state} | ${mode}` → the rule and why. Only this rule is filtered from that state's main test.
 */
// None now. (target-size on the plait form's cord-ratio slider, 290 × 16 px, was fixed: every range input
// is 24 px tall.) Add an entry here, `${state} | ${mode}` → [{ rule, why }], only with a pinning reason.
const KNOWN: Record<string, { rule: string; why: string }[]> = {};

interface Violation {
  id: string;
  impact?: string | null;
  helpUrl: string;
  nodes: { target: unknown; failureSummary?: string }[];
}
const summary = (vs: Violation[]) =>
  vs.length
    ? vs
        .map(
          (v) =>
            `- ${v.id} [${v.impact ?? 'n/a'}] ${v.helpUrl}\n` +
            v.nodes.map((n) => `    at ${JSON.stringify(n.target)}${n.failureSummary ? `: ${n.failureSummary.replace(/\s+/g, ' ')}` : ''}`).join('\n'),
        )
        .join('\n')
    : '(none)';

async function scan(page: Page, mode: Mode, state: string): Promise<Violation[]> {
  await page.emulateMedia({ colorScheme: mode });
  await STATES[state]!(page);
  // Both checks: the emulated scheme really applies.
  expect(await page.evaluate(() => matchMedia('(prefers-color-scheme: dark)').matches)).toBe(mode === 'dark');
  const r = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  return r.violations as Violation[];
}

for (const mode of MODES)
  for (const state of Object.keys(STATES)) {
    const known = KNOWN[`${state} | ${mode}`] ?? [];
    test(`axe WCAG 2.2 AA: ${state} (${mode})`, async ({ page }) => {
      const vs = await scan(page, mode, state);
      // Known violations are pinned by their own test.fail below; anything else fails here.
      const fresh = vs.filter((v) => !known.some((k) => k.rule === v.id));
      expect(fresh, `axe violations (${state}, ${mode}):\n${summary(fresh)}`).toEqual([]);
    });
    for (const k of known)
      test(`known axe violation ${k.rule}: ${state} (${mode}) — ${k.why}`, async ({ page }) => {
        test.fail(true, `known: ${k.rule} (${k.why})`);
        const vs = await scan(page, mode, state);
        const hit = vs.filter((v) => v.id === k.rule);
        expect(hit, `axe ${k.rule} (${state}, ${mode}):\n${summary(hit)}`).toEqual([]);
      });
  }
