/**
 * The block contract and the generic page around it, checked against the
 * plait (the only block so far): saved records, the contract's promises, and
 * that the generic modules never name a particular block.
 */
import { readFileSync } from 'node:fs';
import { plait } from '../src/blocks/plait.ts';
import { PAGE_DEFAULTS, PAGE_KEYS, printableBox } from '../src/core/page.ts';
import { parseRecord, serializeRecord, storageKey } from '../src/core/record.ts';
import { fillPrintable } from '../src/core/sizing.ts';
import { blockSvg } from '../src/render/block-output.ts';
import type { FormContext } from '../src/ui/block-form.ts';

describe('saved record', () => {
  /**
   * tests/fixtures/storage-resave.json was generated from main at d03c8c5 (before
   * blocks) as serializeSettings(parseSettings(blob)) for each blob: what the app
   * re-saved then. Loading and re-saving through the block must give the same bytes.
   */
  const fixture = JSON.parse(readFileSync(new URL('./fixtures/storage-resave.json', import.meta.url), 'utf8')) as {
    cases: { name: string; blob: string | null; resaved: string }[];
  };

  it('keeps the key', () => {
    expect(storageKey(plait)).toBe('scribe-monk:plait:v1');
  });

  it.each(fixture.cases.map((c) => [c.name, c] as const))('%s: re-saves byte-identically to main', (_name, c) => {
    expect(serializeRecord(plait, parseRecord(plait, c.blob))).toBe(c.resaved);
  });

  it('record order lists every page key and param key exactly once', () => {
    const keys = [...PAGE_KEYS, ...Object.keys(plait.defaults())];
    expect([...plait.recordOrder!].sort()).toEqual(keys.sort());
  });

  it('a save splits into page settings and params, and joins back', () => {
    const blob = fixture.cases.find((c) => c.name === 'area mode, square lock')!.resaved;
    const { page, params } = parseRecord(plait, blob);
    expect(page).toEqual({ ...PAGE_DEFAULTS, unit: 'mm' });
    expect(Object.keys(params)).not.toEqual(expect.arrayContaining(['unit']));
    expect(serializeRecord(plait, { page, params })).toBe(blob);
  });
});

describe('Fill printable area through the page context', () => {
  /**
   * tests/fixtures/fill-printable.json was generated from main at d03c8c5 as
   * serializeSettings(fillPrintable(s)), where fillPrintable read paper and
   * orientation itself. Now the page supplies avail(content) (core/page.ts
   * printableBox) and the block never sees paper or orientation; the form's
   * path must still give main's bytes, for wide and tall areas under 'auto'.
   */
  const fixture = JSON.parse(readFileSync(new URL('./fixtures/fill-printable.json', import.meta.url), 'utf8')) as {
    cases: { name: string; input: string; filled: string }[];
  };

  it('covers wide and tall areas with orientation auto', () => {
    const names = fixture.cases.map((c) => c.name);
    expect(names.some((n) => /wide.*auto/.test(n))).toBe(true);
    expect(names.some((n) => /tall.*auto/.test(n))).toBe(true);
  });

  it.each(fixture.cases.map((c) => [c.name, c] as const))('%s: same result as main', (_name, c) => {
    const { page, params } = parseRecord(plait, c.input);
    expect(serializeRecord(plait, { page, params })).toBe(c.input);
    const ctx: FormContext = { unit: page.unit, avail: (content) => printableBox(page, content), place: 'page' };
    const filled = plait.resolve(fillPrintable(params, ctx.avail));
    expect(serializeRecord(plait, { page, params: filled })).toBe(c.filled);
  });
});

describe('plait block contract', () => {
  const p = plait.resolve(plait.defaults());

  it('is intrinsic and has its own heading, blurb and hint', () => {
    expect(plait.sizing).toBe('intrinsic');
    for (const t of [plait.title, plait.blurb, plait.hint]) expect(t.length).toBeGreaterThan(0);
  });

  it('defaults validate clean, and resolving them changes nothing', () => {
    expect(plait.validate(p, 'in')).toEqual([]);
    expect(p).toEqual(plait.defaults());
  });

  it.each([null, undefined, 42, 'str', [], {}])('parse(%j) gives the defaults', (raw) => {
    expect(plait.resolve(plait.parse(raw))).toEqual(plait.defaults());
  });

  it('parse round-trips its own params', () => {
    const q = plait.resolve({ ...p, sizeBy: 'area', areaW: 123, areaH: 77, cols: 9, squareLock: false, rows: 4, shade: 'none' });
    expect(plait.resolve(plait.parse(JSON.parse(JSON.stringify(q))))).toEqual(q);
  });

  it('shapes lie inside [0, size]', () => {
    const { w, h } = plait.size(p);
    for (const s of plait.shapes(p, { w, h })) {
      const pts = s.kind === 'text' ? [[s.x, s.y]] : s.segs.flatMap((g) => (g.op === 'Z' ? [] : [[g.x, g.y]]));
      for (const [x, y] of pts) {
        expect(x).toBeGreaterThanOrEqual(-1e-9);
        expect(y).toBeGreaterThanOrEqual(-1e-9);
        expect(x).toBeLessThanOrEqual(w + 1e-9);
        expect(y).toBeLessThanOrEqual(h + 1e-9);
      }
    }
  });

  it('caption and filename are non-empty; the caption carries no scale note (the page adds it)', () => {
    expect(plait.caption(p, 'mm', plait.size(p))).toMatch(/^Plait grid/);
    expect(plait.caption(p, 'mm', plait.size(p))).not.toMatch(/SCALED/);
    expect(plait.filename(p, 'in', 'svg')).toMatch(/^plait-grid-.+\.svg$/);
  });

  it('the SVG view box is the block size plus the stroke allowance, on a white backing', () => {
    const { w, h } = plait.size(p);
    const svg = blockSvg(plait, p, { w, h }, 'file');
    expect(svg).toContain(`viewBox="-0.25 -0.25 ${+(w + 0.5).toFixed(3)} ${+(h + 0.5).toFixed(3)}"`);
    expect(svg).toMatch(/<rect [^>]*fill="#fff/);
  });
});

describe('generic page modules', () => {
  it.each([
    'src/core/block.ts',
    'src/core/record.ts',
    'src/core/page.ts',
    'src/core/copy.ts',
    'src/core/decorations.ts',
    'src/render/block-output.ts',
    'src/ui/tool-page.ts',
    'src/ui/block-form.ts',
    'src/ui/storage.ts',
    'src/ui/download.ts',
    'src/ui/router.ts',
  ])('%s never names the plait or the letter box', (file) => {
    const src = readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
    expect(src).not.toMatch(/plait|\bcords?\b|\btiles?\b/i); // ("record" is fine)
    expect(src).not.toMatch(/letter box|initial-|InitialParams|['"]initial['"]|blocks\/initial/i); // ("the initial bundle" is fine)
  });
});

describe('plait block code', () => {
  it.each([
    'src/blocks/plait.ts',
    'src/ui/plait-form.ts',
    'src/core/sizing.ts',
    'src/core/plait-params.ts',
    'src/blocks/initial.ts',
    'src/core/initial.ts',
    'src/core/initial-params.ts',
    'src/ui/initial-form.ts',
  ])(
    '%s never reads paper or orientation (the page supplies avail)',
    (file) => {
      const src = readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
      expect(src).not.toMatch(/\.(paper|orient)\b|printableArea|printableBox/);
    },
  );
});

describe('tools', () => {
  it('the plait is the first tool (the default route); types are unique', async () => {
    const { TOOLS } = await import('../src/ui/tools.ts'); // only builds objects: no DOM on import
    expect(TOOLS.map((t) => t.type)).toEqual(['plait', 'ruling', 'initial']);
    expect(TOOLS.map((t) => t.tab)).toEqual([plait.tab, 'Ruling lines', 'Letter box']);
  });

  it('the tabs are the tools, then the folio (its own shell); the tools alone seed the page settings', async () => {
    const { TABS, TOOLS } = await import('../src/ui/tools.ts');
    expect(TABS.slice(0, TOOLS.length)).toEqual(TOOLS);
    expect(TABS.map((t) => t.type)).toEqual(['plait', 'ruling', 'initial', 'folio']);
    expect(TABS.map((t) => t.shell)).toEqual(['tool', 'tool', 'tool', 'folio']);
    const main = readFileSync(new URL('../src/main.ts', import.meta.url), 'utf8');
    expect(main).toMatch(/startRouter\(TABS, nav, TOOLS\)/);
  });

  it('index.html has a shell for each, and the folio shell uses no ids and no block-form data-f', () => {
    const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
    const folio = html.slice(html.indexOf('<main data-shell="folio"'), html.indexOf('</main>', html.indexOf('<main data-shell="folio"')));
    expect(html).toContain('<main data-shell="tool">');
    expect(folio.length).toBeGreaterThan(0);
    expect(folio).not.toMatch(/\sid="/);
    expect(folio).not.toMatch(/data-f="/);
  });
});

describe("the plait form's fill button, by FormContext.place", () => {
  it("reads 'Fill printable area' on its own page (as the template does before JS) and names the block's box in a folio", async () => {
    const { PLAIT_COPY } = await import('../src/core/plait-copy.ts');
    expect(PLAIT_COPY.fillArea).toEqual({ page: 'Fill printable area', folio: 'Fill this block’s box' });
    const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
    expect(/data-f="fillArea" type="button">([^<]*)</.exec(html)?.[1]).toBe(PLAIT_COPY.fillArea.page);
    const pages = ['src/ui/tool-page.ts', 'src/ui/folio-page.ts'].map((f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8'));
    expect(pages[0]).toMatch(/place: 'page'/);
    expect(pages[1]).toMatch(/place: 'folio'/);
  });
});

describe('static heading in index.html', () => {
  it("matches the default block's title and blurb (shown before JS runs, then overwritten)", () => {
    const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
    expect(/<h2 class="tool" id="toolTitle">([^<]*)<\/h2>/.exec(html)?.[1]).toBe(plait.title);
    expect(/<p id="toolBlurb">([^<]*)<\/p>/.exec(html)?.[1]).toBe(plait.blurb);
  });
});
