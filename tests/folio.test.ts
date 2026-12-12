/**
 * The folio model (core/folio.ts) and its output (render/folio-output.ts):
 * margins and the text block, the ruling's text-block fit and snapping,
 * placing blocks, the placement checks, parsing a saved folio, and the page
 * output cross-checked against the single-block output.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { plait } from '../src/blocks/plait.ts';
import { ruling } from '../src/blocks/ruling.ts';
import type { BlockType } from '../src/core/block.ts';
import { scaleTranslate, transformShape, type Shape } from '../src/core/draw.ts';
import {
  DEFAULT_MARGIN,
  emptyFolio,
  folioCaption,
  folioFileTooBig,
  MAX_FOLIO_FILE_BYTES,
  readFolioFile,
  folioLayout,
  folioSheet,
  folioWarnings,
  lookupIn,
  marginsMm,
  MAX_BLOCKS,
  MIN_BOTTOM,
  NEAR_EDGE,
  parseFolio,
  RECT_LIMIT,
  serializeFolio,
  textBlockRect,
  validateMargins,
  type Folio,
  type FolioBlock,
  type Margins,
} from '../src/core/folio.ts';
import { FOLIO_COPY } from '../src/core/folio-copy.ts';
import { footerTop, ORIENTS, PAGE_DEFAULTS, PAPERS, type Paper, type PageSettings } from '../src/core/page.ts';
import { MAX_SLANT_LINES, rulingLines, rulingShapes, slantLines } from '../src/core/ruling.ts';
import { blockLayout, blockPdf, blockSvg } from '../src/render/block-output.ts';
import { folioOutlines, folioPdf, folioPreviewSvg, folioShapes, folioSvg } from '../src/render/folio-output.ts';
import { normPdf, recorder } from './normalize.ts';

const lookup = lookupIn([plait, ruling] as BlockType<unknown>[]);
const page: PageSettings = { ...PAGE_DEFAULTS };
const papers = Object.keys(PAPERS) as Paper[];
const R = ruling.defaults();
const P = plait.resolve(plait.defaults());

let n = 0;
const fb = (type: 'plait' | 'ruling', rect: FolioBlock['rect'] = 'textblock', anchor: FolioBlock['anchor'] = 'text', params?: unknown): FolioBlock => ({
  id: `t${++n}`,
  type,
  anchor,
  rect,
  params: params ?? (type === 'plait' ? P : R),
});
const folio = (blocks: FolioBlock[], margins: Margins = { kind: 'canon' }): Folio => ({ margins, blocks });

describe('margins and the text block', () => {
  it('canon (the default): top and inner a ninth, bottom and outer two ninths, on any paper; inner is the left', () => {
    expect(emptyFolio().margins).toEqual({ kind: 'canon' });
    for (const paper of papers)
      for (const orient of ORIENTS) {
        const { pw, ph } = folioSheet({ paper, orient });
        const m = marginsMm({ kind: 'canon' }, pw, ph);
        expect(m).toEqual({ top: ph / 9, bottom: (2 * ph) / 9, inner: pw / 9, outer: (2 * pw) / 9 });
        const tb = textBlockRect(m, pw, ph);
        expect(tb.x).toBe(pw / 9);
        expect(tb.w).toBeCloseTo((2 * pw) / 3, 9);
        expect(tb.h).toBeCloseTo((2 * ph) / 3, 9);
        // Canon keeps the page's proportions.
        expect(tb.w / tb.h).toBeCloseTo(pw / ph, 9);
        expect(validateMargins({ kind: 'canon' }, pw, ph, 'in')).toEqual([]);
      }
  });

  it('the sheet: auto orientation is portrait, landscape swaps', () => {
    expect(folioSheet({ paper: 'letter', orient: 'auto' })).toEqual({ pw: 215.9, ph: 279.4, orient: 'portrait' });
    expect(folioSheet({ paper: 'a4', orient: 'landscape' })).toEqual({ pw: 297, ph: 210, orient: 'landscape' });
  });

  it('equal and custom', () => {
    expect(marginsMm({ kind: 'equal', m: 30 }, 200, 300)).toEqual({ top: 30, bottom: 30, inner: 30, outer: 30 });
    const c = { kind: 'custom', top: 1, bottom: 2, inner: 3, outer: 4 } as const;
    expect(marginsMm(c, 200, 300)).toEqual({ top: 1, bottom: 2, inner: 3, outer: 4 });
    expect(textBlockRect(marginsMm(c, 200, 300), 200, 300)).toEqual({ x: 3, y: 1, w: 193, h: 297 });
  });

  it('validated: each 0 or more, room left, text block ending above the footer', () => {
    const { pw, ph } = folioSheet(page);
    expect(validateMargins({ kind: 'equal', m: MIN_BOTTOM }, pw, ph, 'mm')).toEqual([]);
    expect(validateMargins({ kind: 'equal', m: DEFAULT_MARGIN }, pw, ph, 'mm')).toEqual([]);
    expect(validateMargins({ kind: 'equal', m: MIN_BOTTOM - 0.01 }, pw, ph, 'mm')).toEqual([
      'The bottom margin must be at least 24 mm, so the text block ends above the caption and check bar.',
    ]);
    expect(footerTop(ph)).toBe(ph - MIN_BOTTOM);
    expect(validateMargins({ kind: 'custom', top: 0, bottom: MIN_BOTTOM, inner: 0, outer: 0 }, pw, ph, 'mm')).toEqual([]);
    expect(validateMargins({ kind: 'equal', m: -1 }, pw, ph, 'mm')).toEqual(['Margins must be 0 or more.']);
    expect(validateMargins({ kind: 'equal', m: NaN }, pw, ph, 'mm')).toEqual(['Margins must be 0 or more.']);
    expect(validateMargins({ kind: 'equal', m: pw / 2 }, pw, ph, 'mm')).toEqual(['The margins leave no room for the text block. Make them smaller.']);
  });
});

describe('ruling: text-block fit', () => {
  const box = { w: 140, h: 180 };

  it("line 1's waistline at the top, last baseline inside, the next one not; extenders outside", () => {
    const { lines, pitch } = rulingLines(R, box, 'textblock');
    const asc = R.nib * R.ascNibs;
    const x = R.nib * R.xNibs;
    expect(lines[0]).toEqual({ asc: -asc, waist: 0, base: x, desc: x + R.nib * R.descNibs });
    const last = lines.at(-1)!;
    expect(last.base).toBeLessThanOrEqual(box.h);
    expect(last.base + pitch).toBeGreaterThan(box.h);
    lines.forEach((l, i) => expect(l.waist).toBeCloseTo(i * pitch, 9));
  });

  it('property: over random params and boxes, waist 0 first, last baseline in, never a missed line', () => {
    let s = 11;
    const rand = () => (s = (s * 16807) % 2147483647) / 2147483647;
    for (let run = 0; run < 300; run++) {
      const p = { ...R, nib: 0.3 + rand() * 6, xNibs: 0.5 + rand() * 8, ascNibs: rand() * 5 + 0.1, descNibs: rand() * 5 + 0.1, interlineNibs: rand() * 6 };
      const b = { w: 100, h: rand() * 300 };
      const { lines, pitch } = rulingLines(p, b, 'textblock');
      const x = p.nib * p.xNibs;
      if (b.h < x) {
        expect(lines).toEqual([]);
        continue;
      }
      expect(lines[0]!.waist).toBe(0);
      expect(lines.at(-1)!.base).toBeLessThanOrEqual(b.h + 1e-9);
      expect(lines.at(-1)!.base + pitch).toBeGreaterThan(b.h - 1e-9);
    }
  });

  it("'extenders' is the default and unchanged: the whole line inside, starting at the top", () => {
    expect(rulingLines(R, box)).toEqual(rulingLines(R, box, 'extenders'));
    expect(rulingLines(R, box).lines[0]!.asc).toBe(0);
    expect(rulingShapes(R, box)).toEqual(rulingShapes(R, box, 'extenders'));
  });

  it('in a folio: text-block fit, no nib ladder (lines start at the edge), snap height = last baseline', () => {
    const p = { ...R, ladder: true, bounds: true, slant: true };
    const shapes = ruling.inFolio!.shapes!(p, box);
    expect(shapes).toEqual(rulingShapes({ ...p, ladder: false }, box, 'textblock'));
    const xs = shapes.flatMap((s) => (s.kind === 'path' ? s.segs.flatMap((g) => ('x' in g ? [g.x] : [])) : []));
    expect(Math.min(...xs)).toBe(0);
    const { lines } = rulingLines(p, box, 'textblock');
    expect(ruling.inFolio!.snapHeight!(p, box)).toBe(lines.at(-1)!.base);
    expect(ruling.inFolio!.snapHeight!({ ...R, nib: 25, xNibs: 20 }, box)).toBeNull();
    expect(ruling.inFolio!.statsLines!(p, box, 'mm')[0]).toBe(`<b>${lines.length} lines</b>`);
  });

  it('slant and bound lines span the first ascender line to the last descender line', () => {
    const p = { ...R, bounds: true, showAsc: false, showDesc: false, slant: false, ladder: false };
    const { lines } = rulingLines(p, box, 'textblock');
    const bounds = rulingShapes(p, box, 'textblock')[0]!;
    expect(bounds.kind === 'path' && bounds.segs.slice(0, 2)).toEqual([
      { op: 'M', x: 0, y: lines[0]!.asc },
      { op: 'L', x: 0, y: lines.at(-1)!.desc },
    ]);
  });
});

describe('placing blocks', () => {
  it('a ruling filling the text block snaps it to its last baseline; the bottom margin grows by the rest', () => {
    const { pw, ph } = folioSheet(page);
    const tb0 = textBlockRect(marginsMm({ kind: 'canon' }, pw, ph), pw, ph);
    const L = folioLayout(folio([fb('ruling'), fb('plait')]), page, lookup);
    const base = rulingLines(R, tb0, 'textblock').lines.at(-1)!.base;
    expect(L.text).toEqual({ ...tb0, h: base });
    expect(L.snap).toEqual({ index: 0, grew: tb0.h - base });
    expect(L.margins.bottom).toBeCloseTo((2 * ph) / 9 + (tb0.h - base), 9);
    expect(L.blocks[0]!.rect).toEqual(L.text);
    // The same lines after snapping.
    expect(rulingLines(R, L.text, 'textblock').lines).toEqual(rulingLines(R, tb0, 'textblock').lines);
  });

  it('no snapping without a ruling filling the text block', () => {
    const { pw, ph } = folioSheet(page);
    const tb0 = textBlockRect(marginsMm({ kind: 'canon' }, pw, ph), pw, ph);
    for (const blocks of [[], [fb('plait')], [fb('ruling', { x: 0, y: 0, w: 50, h: 50 })]]) {
      const L = folioLayout(folio(blocks), page, lookup);
      expect(L.snap).toBeNull();
      expect(L.text).toEqual(tb0);
    }
  });

  it('two rulings filling the text block: the first in draw order snaps, with a warning naming it', () => {
    const big = { ...R, nib: 5 };
    const L = folioLayout(folio([fb('ruling', 'textblock', 'text', big), fb('ruling')]), page, lookup);
    expect(L.snap?.index).toBe(0);
    expect(L.text.h).toBe(ruling.inFolio!.snapHeight!(big, textBlockRect(marginsMm({ kind: 'canon' }, L.pw, L.ph), L.pw, L.ph)));
    const w = folioWarnings(L, 'mm');
    expect(w).toContain('More than one block fills the text block; the text block ends on Ruling lines 1’s lines. To change that, give the others a box of their own.');
    // Layers: ruling 2 fills the same text block over ruling 1 and hides it, except ruling 1's longer
    // extenders reaching past ruling 2's cover. Rulings hide, so no overlap warning.
    expect(L.blocks[0]!.shapes).not.toEqual(ruling.inFolio!.shapes!(big, L.blocks[0]!.box));
    expect(L.blocks[0]!.hidden).toBe(false);
    expect(w.some((s) => s.includes('overlap'))).toBe(false);
  });

  it("anchor 'text' is relative to the text block, 'page' to the page", () => {
    const r = { x: 5, y: 7, w: 40, h: 30 };
    const L = folioLayout(folio([fb('ruling', r, 'text'), fb('ruling', r, 'page')]), page, lookup);
    expect(L.blocks[0]!.rect).toEqual({ x: L.text.x + 5, y: L.text.y + 7, w: 40, h: 30 });
    expect(L.blocks[1]!.rect).toEqual(r);
    expect([L.blocks[0]!.x, L.blocks[0]!.y]).toEqual([L.text.x + 5, L.text.y + 7]);
  });

  it('a plait keeps its own size: centred across its rect, at the top', () => {
    const L = folioLayout(folio([fb('plait')]), page, lookup);
    const pb = L.blocks[0]!;
    const size = plait.size(P);
    expect(pb.box).toEqual(size);
    expect(pb.x).toBeCloseTo(L.text.x + (L.text.w - size.w) / 2, 9);
    expect(pb.y).toBe(L.text.y);
    expect(pb.shapes).toEqual(plait.shapes(P, size));
  });

  it('blocks are drawn in list order; a block with errors draws nothing', () => {
    const bad = { ...R, nib: -1 };
    const L = folioLayout(folio([fb('plait'), fb('ruling', 'textblock', 'text', bad)]), page, lookup);
    expect(L.blocks.map((b) => b.block.type)).toEqual(['plait', 'ruling']);
    expect(L.blocks[1]!.errors.length).toBeGreaterThan(0);
    expect(L.blocks[1]!.shapes).toEqual([]);
    expect(L.snap).toBeNull(); // an invalid ruling doesn't snap
  });
});

describe('placement checks (warnings)', () => {
  it('a ruling filling the canon text block: no warnings (extenders stay in the margins)', () => {
    for (const paper of papers) {
      const L = folioLayout(folio([fb('ruling', 'textblock', 'text', { ...R, showAsc: true, showDesc: true })]), { ...page, paper }, lookup);
      expect(folioWarnings(L, 'mm')).toEqual([]);
      // Its ink does reach outside the text block: line 1's ascenders.
      expect(L.blocks[0]!.ink!.y).toBeLessThan(L.text.y);
    }
  });

  it('layers: partly overlapping rulings, off the page, near the edge, over the footer', () => {
    const L = folioLayout(
      folio([
        fb('ruling', { x: 20, y: 20, w: 50, h: 50 }, 'page'),
        fb('ruling', { x: 60, y: 60, w: 50, h: 50 }, 'page'),
        fb('ruling', { x: -5, y: 100, w: 30, h: 30 }, 'page'),
        fb('ruling', { x: 2, y: 150, w: 30, h: 30 }, 'page'),
        fb('ruling', { x: 100, y: 240, w: 50, h: 20 }, 'page'),
      ]),
      page,
      lookup,
    );
    const w = folioWarnings(L, 'mm');
    // Ruling 1 can hide what ruling 2 covers: no overlap warning.
    expect(w.some((s) => s.includes('overlap'))).toBe(false);
    expect(w).toContain('Ruling lines 3 runs off the page. Move it in, or make it smaller.');
    expect(w).toContain(`Ruling lines 4 is within ${NEAR_EDGE} mm of the paper’s edge, where many printers can’t print. Move it further in.`);
    expect(w).toContain('Ruling lines 5 runs into the caption and check bar at the foot of the page. Move it up, or make it shorter.');
    expect(w.filter((s) => s.startsWith('Ruling lines 1 '))).toEqual([]);
    expect(w).toHaveLength(3);
  });

  it('touching blocks do not overlap', () => {
    const L = folioLayout(folio([fb('ruling', { x: 0, y: 0, w: 50, h: 40 }), fb('ruling', { x: 50, y: 0, w: 50, h: 40 })]), page, lookup);
    expect(folioWarnings(L, 'mm')).toEqual([]);
  });

  it('a plait larger than its rect: drawn at its own size, with a warning', () => {
    const L = folioLayout(folio([fb('plait', { x: 0, y: 0, w: 10, h: 10 })]), page, lookup);
    expect(L.blocks[0]!.box).toEqual(plait.size(P));
    expect(folioWarnings(L, 'in')[0]).toBe(
      'Plait grid 1 is larger than its box (0.394 in × 0.394 in), so it spills out of it. Make the box bigger, or make the block smaller in its own settings.',
    );
  });
});

describe('parseFolio', () => {
  it('garbage gives an empty folio', () => {
    for (const raw of [null, undefined, 1, 'x', [], {}, { v: 2, blocks: [] }, { v: '1' }])
      expect(parseFolio(raw, lookup)).toEqual({ folio: emptyFolio(), notes: [] });
    expect(parseFolio({ v: 1 }, lookup)).toEqual({ folio: emptyFolio(), notes: [] });
  });

  it('unknown types and non-objects are dropped, with a note', () => {
    const { folio: f, notes } = parseFolio({ v: 1, blocks: [{ type: 'dragon' }, 7, { type: 'ruling' }, { type: '__proto__' }] }, lookup);
    expect(f.blocks.map((b) => b.type)).toEqual(['ruling']);
    expect(notes).toEqual(['Skipped 3 blocks of a kind this version doesn’t know.']);
  });

  it("each block's params go through its own parse (garbage → its defaults); bad fields fall back one by one", () => {
    const { folio: f } = parseFolio(
      { v: 1, margins: { kind: 'equal', m: -3 }, blocks: [{ type: 'plait', params: 'junk', anchor: 'sideways', rect: { x: 1, y: 2, w: 0, h: 5 } }, { type: 'ruling', params: { nib: 2 }, anchor: 'page', rect: { x: 1, y: 2, w: 3, h: 4, extra: 1 } }] },
      lookup,
    );
    expect(f.margins).toEqual({ kind: 'equal', m: DEFAULT_MARGIN });
    expect(f.blocks[0]).toEqual({ id: 'b1', type: 'plait', anchor: 'text', rect: 'textblock', params: plait.resolve(plait.defaults()) });
    expect(f.blocks[1]).toEqual({ id: 'b2', type: 'ruling', anchor: 'page', rect: { x: 1, y: 2, w: 3, h: 4 }, params: { ...R, nib: 2 } });
    expect(parseFolio({ v: 1, margins: { kind: 'custom', top: 5, bottom: 'x' } }, lookup).folio.margins).toEqual({
      kind: 'custom',
      top: 5,
      bottom: DEFAULT_MARGIN,
      inner: DEFAULT_MARGIN,
      outer: DEFAULT_MARGIN,
    });
    expect(parseFolio({ v: 1, margins: { kind: 'golden' } }, lookup).folio.margins).toEqual({ kind: 'canon' });
  });

  it("a 'textblock' rect is always anchored to the text block (a saved 'page' anchor is dropped)", () => {
    const { folio: f } = parseFolio({ v: 1, blocks: [{ type: 'ruling', anchor: 'page', rect: 'textblock' }, { type: 'plait', anchor: 'page', rect: { x: 'no' } }] }, lookup);
    expect(f.blocks.map((b) => [b.anchor, b.rect])).toEqual([
      ['text', 'textblock'],
      ['text', 'textblock'],
    ]);
    expect(parseFolio(JSON.parse(serializeFolio(f)), lookup).folio).toEqual(f);
  });

  it('round trip; ids are regenerated, never read from the data', () => {
    const f = folio(
      [fb('ruling'), fb('plait', { x: -3, y: 4.5, w: 60, h: 70 }, 'page'), fb('ruling', { x: 1, y: 2, w: 3, h: 4 })],
      { kind: 'custom', top: 30, bottom: 40, inner: 25, outer: 35 },
    );
    const json = serializeFolio(f);
    expect(json).not.toMatch(/"id"/);
    const back = parseFolio(JSON.parse(json), lookup);
    expect(back.notes).toEqual([]);
    expect(back.folio).toEqual({ ...f, blocks: f.blocks.map((b, i) => ({ ...b, id: `b${i + 1}` })) });
    expect(serializeFolio(back.folio)).toBe(json);
    const withIds = parseFolio({ v: 1, blocks: [{ id: 'evil', type: 'ruling' }] }, lookup);
    expect(withIds.folio.blocks[0]!.id).toBe('b1');
  });

  it('parseFolio(serializeFolio(f)) keeps everything but ids, for every margin kind, anchor and rect kind', () => {
    const margins: Margins[] = [{ kind: 'canon' }, { kind: 'equal', m: 31.5 }, { kind: 'custom', top: 20, bottom: 45.25, inner: 18, outer: 0 }];
    const blocks = [
      fb('ruling', 'textblock', 'text', { ...R, nib: 2.5, xNibs: 3.5, showAsc: true, slant: true, slantAngle: 7, ladder: false, lineStyle: 'bold' }),
      fb('plait', { x: -4, y: 0.5, w: 90, h: 80 }, 'page', plait.resolve({ ...plait.defaults(), cols: 5, rows: 3, shade: 'none' })),
      fb('ruling', { x: 3, y: 12.25, w: 100, h: 40 }, 'text'),
      fb('plait', 'textblock', 'text'),
    ];
    for (const m of margins) {
      const f = folio(blocks, m);
      const back = parseFolio(JSON.parse(serializeFolio(f)), lookup);
      expect(back.notes).toEqual([]);
      const noIds = (x: Folio) => ({ ...x, blocks: x.blocks.map(({ id: _id, ...rest }) => rest) });
      expect(noIds(back.folio)).toEqual(noIds(f));
      expect(back.folio.blocks.map((b) => b.id)).toEqual(['b1', 'b2', 'b3', 'b4']);
    }
  });

  it(`at most ${MAX_BLOCKS} blocks, with a note`, () => {
    const { folio: f, notes } = parseFolio({ v: 1, blocks: Array.from({ length: 40 }, () => ({ type: 'ruling' })) }, lookup);
    expect(f.blocks).toHaveLength(MAX_BLOCKS);
    expect(new Set(f.blocks.map((b) => b.id)).size).toBe(MAX_BLOCKS);
    expect(notes).toEqual([`Only the first ${MAX_BLOCKS} blocks were kept: a folio holds at most ${MAX_BLOCKS}.`]);
  });
});

describe('folio output', () => {
  const translated = (shapes: Shape[], x: number, y: number) => shapes.map((s) => transformShape(s, scaleTranslate(1, x, y)));

  it("one ruling filling the text block: its folio shapes moved by the margins, then the page's footer", () => {
    const f = folio([fb('ruling')]);
    const L = folioLayout(f, page, lookup);
    const shapes = folioShapes(f, L, page);
    const own = translated(ruling.inFolio!.shapes!(R, L.text), L.text.x, L.text.y);
    expect(shapes.slice(0, own.length)).toEqual(own);
    const texts = shapes.filter((s) => s.kind === 'text').map((s) => s.text);
    expect(texts).toEqual(['Folio  ·  Letter  ·  canon margins  ·  1 block', '2 in check bar (print at 100%)']);
  });

  it('a plait placed where its own page puts it draws exactly as its own PDF, with one footer', () => {
    const page: PageSettings = { ...PAGE_DEFAULTS, orient: 'landscape' }; // the default plait is wider than tall
    const Lb = blockLayout(plait, P, page);
    const f = folio([fb('plait', { x: Lb.ox, y: Lb.oy, w: Lb.gw, h: Lb.gh }, 'page')], { kind: 'equal', m: 25 });
    const L = folioLayout(f, page, lookup);
    const mk = (draw: (create: (o: unknown) => never) => unknown) => {
      const rec = recorder();
      draw((opts) => {
        rec.calls.push(['new', opts]);
        return rec as never;
      });
      return normPdf(rec.calls as never);
    };
    const single = mk((c) => blockPdf(plait, P, page, c));
    const paged = mk((c) => folioPdf(f, L, page, c));
    expect(paged.opts).toEqual(single.opts);
    const shapesOnly = (d: typeof single.drawn) => d.filter((x) => x.kind !== 'text');
    expect(shapesOnly(paged.drawn)).toEqual(shapesOnly(single.drawn));
    const texts = paged.drawn.filter((x) => x.kind === 'text').map((x) => (x as { text: string }).text);
    expect(texts).toEqual(['Folio  ·  Letter  ·  margins 0.984 in  ·  1 block', '2 in check bar (print at 100%)']);
  });

  it('SVG: the whole page, true size, white sheet, one check bar, no clipping', () => {
    const f = folio([fb('ruling'), fb('plait', { x: 0, y: 0, w: 60, h: 60 })]);
    const L = folioLayout(f, page, lookup);
    const svg = folioSvg(f, L, page, 'file');
    expect(svg).toContain(`viewBox="0 0 215.9 279.4" width="215.9mm" height="279.4mm"`);
    expect(svg).toContain('<rect x="0" y="0" width="215.9" height="279.4" fill="#fff"/>');
    expect(svg.match(/check bar/g)).toHaveLength(1);
    expect(svg).toContain('Folio  ·  Letter  ·  canon margins  ·  2 blocks');
    expect(svg).not.toMatch(/clip/i);
  });

  it('preview: the file page with the text block and each rect outlined and labelled, selected solid; downloads never have them', () => {
    const f = folio([fb('ruling'), fb('plait', { x: 0, y: 0, w: 60, h: 60 })]);
    const L = folioLayout(f, page, lookup);
    const outlines = folioOutlines(L, 1);
    expect(outlines.filter((s) => s.kind === 'path')).toHaveLength(3);
    expect(outlines.filter((s) => s.kind === 'text').map((s) => s.text)).toEqual([`${ruling.tab} 1`, `${plait.tab} 2`]);
    const dashed = outlines.filter((s) => s.kind === 'path' && s.style.dash);
    expect(dashed).toHaveLength(2); // text block and the unselected rect
    const preview = folioPreviewSvg(f, L, page, 1);
    const file = folioSvg(f, L, page, 'file');
    expect(preview).toContain('preserveAspectRatio');
    expect(preview).toContain(`>${plait.tab} 2</text>`);
    expect(file).not.toContain(`>${plait.tab} 2</text>`);
    expect(folioSvg(f, L, page, 'fluid').length).toBeLessThan(preview.length);
    const rec = recorder();
    folioPdf(f, L, page, () => rec as never);
    expect(JSON.stringify(rec.calls)).not.toContain(`${plait.tab} 2`);
  });

  it('caption names the paper and margins', () => {
    expect(folioCaption(folio([], { kind: 'custom', top: 1, bottom: 30, inner: 1, outer: 1 }), { paper: 'a4', unit: 'mm' }, 3)).toBe(
      'Folio  ·  A4  ·  custom margins  ·  3 blocks',
    );
  });
});

describe('review follow-ups', () => {
  const { pw, ph } = folioSheet(page);
  const warnFor = (rect: FolioBlock['rect']) => folioWarnings(folioLayout(folio([fb('ruling', rect, 'page')]), page, lookup), 'mm');
  const near = 'Ruling lines 1 is within 5 mm of the paper’s edge, where many printers can’t print. Move it further in.';

  it.each([
    ['left', { x: NEAR_EDGE - 0.5, y: 100, w: 40, h: 40 }],
    ['top', { x: 100, y: NEAR_EDGE - 0.5, w: 40, h: 40 }],
    ['right', { x: pw - NEAR_EDGE - 40 + 0.5, y: 100, w: 40, h: 40 }],
    ['bottom', { x: 100, y: ph - NEAR_EDGE - 40 + 0.5, w: 40, h: 40 }],
  ])('near-edge warning on the %s side; exactly NEAR_EDGE in is clean', (side, r) => {
    expect(warnFor(r)).toContain(near);
    const back = { ...r };
    if (side === 'left') back.x = NEAR_EDGE;
    if (side === 'top') back.y = NEAR_EDGE;
    if (side === 'right') back.x = pw - NEAR_EDGE - 40;
    if (side === 'bottom') back.y = ph - NEAR_EDGE - 40;
    expect(warnFor(back)).not.toContain(near);
  });

  it('footer boundary: ending a hair (1e-10 mm) past its top is fine, 1 mm past warns', () => {
    const over = 'Ruling lines 1 runs into the caption and check bar at the foot of the page. Move it up, or make it shorter.';
    const foot = footerTop(ph);
    expect(warnFor({ x: 100, y: foot - 40 + 1e-10, w: 40, h: 40 })).not.toContain(over);
    expect(warnFor({ x: 100, y: foot - 40 + 1, w: 40, h: 40 })).toContain(over);
  });

  it('noRoom when the margins leave zero height (or width)', () => {
    expect(validateMargins({ kind: 'custom', top: ph - 30, bottom: 30, inner: 10, outer: 10 }, pw, ph, 'mm')).toEqual(['The margins leave no room for the text block. Make them smaller.']);
    expect(validateMargins({ kind: 'custom', top: 10, bottom: 30, inner: pw / 2, outer: pw / 2 }, pw, ph, 'mm')).toEqual(['The margins leave no room for the text block. Make them smaller.']);
  });

  it('parseRect: zero or negative size, or size/position beyond the largest paper, falls back to the text block', () => {
    const rect = (r: unknown) => parseFolio({ v: 1, blocks: [{ type: 'ruling', rect: r }] }, lookup).folio.blocks[0]!.rect;
    for (const r of [
      { x: 0, y: 0, w: 10, h: 0 },
      { x: 0, y: 0, w: 10, h: -5 },
      { x: 0, y: 0, w: 0, h: 10 },
      { x: 0, y: 0, w: RECT_LIMIT + 0.01, h: 10 },
      { x: 0, y: 0, w: 10, h: 1e9 },
      { x: RECT_LIMIT + 0.01, y: 0, w: 10, h: 10 },
      { x: 0, y: -1e5, w: 10, h: 10 },
    ])
      expect(rect(r)).toBe('textblock');
    expect(RECT_LIMIT).toBe(431.8);
    expect(rect({ x: -RECT_LIMIT, y: RECT_LIMIT, w: RECT_LIMIT, h: 0.01 })).toEqual({ x: -RECT_LIMIT, y: RECT_LIMIT, w: RECT_LIMIT, h: 0.01 });
  });

  it('a huge rect with slant lines from a file finishes quickly with bounded output', () => {
    const raw = { v: 1, blocks: [{ type: 'ruling', anchor: 'page', rect: { x: 0, y: 0, w: 1e9, h: 50 }, params: { slant: true, slantSpacing: 1 } }] };
    const t = performance.now();
    const { folio: f } = parseFolio(raw, lookup);
    const L = folioLayout(f, page, lookup);
    const svg = folioSvg(f, L, page, 'file');
    expect(performance.now() - t).toBeLessThan(1000);
    expect(svg.length).toBeLessThan(2_000_000);
    // And the cap itself, for unchecked callers of the geometry.
    const segs = slantLines(0, 1e9, 1e9, 60, 1);
    expect(segs.length).toBeLessThanOrEqual(MAX_SLANT_LINES);
  });

  it('snapping skips blocks that fail validation or have no usable height; the warning names the one that snapped', () => {
    for (const first of [{ ...R, nib: -1 }, { ...R, nib: 25, xNibs: 20 }]) {
      const L = folioLayout(folio([fb('ruling', 'textblock', 'text', first), fb('ruling')]), page, lookup);
      expect(L.snap?.index).toBe(1);
      expect(folioWarnings(L, 'mm')).toContain('More than one block fills the text block; the text block ends on Ruling lines 2’s lines. To change that, give the others a box of their own.');
    }
  });

  it('several blocks fill the text block but none can snap: the warning says the text block keeps its full height', () => {
    const bad = { ...R, nib: -1 };
    const L = folioLayout(folio([fb('ruling', 'textblock', 'text', bad), fb('ruling', 'textblock', 'text', { ...R, nib: 25, xNibs: 20 })]), page, lookup);
    expect(L.snap).toBeNull();
    const w = folioWarnings(L, 'mm');
    expect(w).toContain('More than one block fills the text block, and none of them can set where it ends, so it keeps its full height. To change that, give the others a box of their own.');
    expect(w.filter((x) => x.startsWith('More than one'))).toHaveLength(1);
  });
});

describe('inFolio: a generic hook', () => {
  // A block the folio has never heard of: one line across the top of its box on its own page,
  // one line 2 mm lower in a folio, and a snap height of 10 mm.
  const line = (y: number, w: number): Shape[] => [{ kind: 'path', segs: [{ op: 'M', x: 0, y }, { op: 'L', x: w, y }], style: { fill: null, stroke: [0, 0, 0], width: 0.2 } }];
  const probe: BlockType<{ k: number }> = {
    type: 'probe',
    tab: 'Probe',
    title: 'Probe',
    blurb: '',
    hint: '',
    sizing: 'fill',
    defaults: () => ({ k: 1 }),
    parse: () => ({ k: 1 }),
    resolve: (p) => p,
    validate: () => [],
    shapes: (_p, box) => line(0, box.w),
    caption: () => 'probe',
    filename: (_p, _u, ext) => `probe.${ext}`,
    statsLines: () => ['own'],
    inFolio: { shapes: (_p, box) => line(2, box.w), statsLines: () => ['in folio'], snapHeight: () => 10 },
  };

  it('the folio calls any block’s inFolio without knowing the block', () => {
    const L = folioLayout(folio([{ id: 'x', type: 'probe', anchor: 'text', rect: 'textblock', params: { k: 1 } }]), page, lookupIn([probe] as BlockType<unknown>[]));
    expect(L.text.h).toBe(10);
    expect(L.snap).toEqual({ index: 0, grew: textBlockRect(marginsMm({ kind: 'canon' }, L.pw, L.ph), L.pw, L.ph).h - 10 });
    expect(L.blocks[0]!.shapes).toEqual(line(2, L.text.w));
  });

  it('single-block pages never call it: the ruling’s own page works with inFolio members that throw', () => {
    const boom = () => {
      throw new Error('inFolio called');
    };
    const r = { ...ruling, inFolio: { shapes: boom, statsLines: boom, snapHeight: boom } } as BlockType<typeof R>;
    const Lb = blockLayout(r, R, page);
    expect(blockSvg(r, R, { w: Lb.gw, h: Lb.gh }, 'file')).toBe(blockSvg(ruling, R, { w: Lb.gw, h: Lb.gh }, 'file'));
    const rec = recorder();
    expect(() => blockPdf(r, R, page, () => rec as never)).not.toThrow();
    for (const file of ['src/ui/tool-page.ts', 'src/ui/router.ts', 'src/render/block-output.ts', 'src/core/record.ts'])
      expect(readFileSync(new URL(`../${file}`, import.meta.url), 'utf8')).not.toMatch(/inFolio/);
  });
});

describe('folio files (readFolioFile)', () => {
  const two = folio([fb('ruling'), fb('plait', { x: 5, y: 7.25, w: 90, h: 45 }, 'page', plait.resolve({ ...plait.defaults(), cols: 3 }))], {
    kind: 'custom',
    top: 22.5,
    bottom: 40,
    inner: 20,
    outer: 33.3,
  });

  it('round trip: serialize then read gives the same folio, ids b1…bn, no notes', () => {
    const read = readFolioFile(serializeFolio(two), lookup);
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    expect(read.notes).toEqual([]);
    expect(read.folio).toEqual({ ...two, blocks: two.blocks.map((b, i) => ({ ...b, id: `b${i + 1}` })) });
    expect(serializeFolio(read.folio)).toBe(serializeFolio(two));
  });

  it('the size cap: 256 KB, checked on bytes before reading and on the text as a safety net', () => {
    expect(MAX_FOLIO_FILE_BYTES).toBe(256 * 1024);
    expect(folioFileTooBig(MAX_FOLIO_FILE_BYTES)).toBe(false);
    expect(folioFileTooBig(MAX_FOLIO_FILE_BYTES + 1)).toBe(true);
    expect(folioFileTooBig(NaN)).toBe(true);
    const padded = serializeFolio(two).replace('{', `{"pad":"${'x'.repeat(MAX_FOLIO_FILE_BYTES)}",`);
    expect(readFolioFile(padded, lookup)).toEqual({ ok: false, problem: 'tooBig' });
    expect(readFolioFile(padded.slice(0, MAX_FOLIO_FILE_BYTES - 100) + '"}', lookup).ok).toBe(false);
  });

  it('not JSON, or JSON that is not a v1 folio object, is a problem (so nothing changes), not an empty folio', () => {
    for (const t of ['', 'not json', '{', '<svg/>']) expect(readFolioFile(t, lookup)).toEqual({ ok: false, problem: 'notJson' });
    for (const t of ['null', '42', '"x"', '[]', '{}', '{"v":2,"blocks":[]}', '{"v":"1"}'])
      expect(readFolioFile(t, lookup)).toEqual({ ok: false, problem: 'notFolio' });
    // A v1 object without a blocks list is another file (a tool's saved record, say), not an empty folio.
    const rulingRecord = JSON.stringify({ v: 1, unit: 'mm', paper: 'letter', orient: 'auto', fit: false, ...R });
    for (const t of ['{"v":1}', '{"v":1,"margins":{"kind":"canon"}}', rulingRecord, '{"v":1,"blocks":"x"}', '{"v":1,"blocks":{"0":{"type":"ruling"}}}', '{"v":1,"blocks":null}'])
      expect(readFolioFile(t, lookup), t).toEqual({ ok: false, problem: 'notFolio' });
    expect(readFolioFile('{"v":1,"blocks":[]}', lookup)).toEqual({ ok: true, folio: emptyFolio(), notes: [] });
  });

  it(`the block cap (${MAX_BLOCKS}), ids regenerated (never the file's), unknown blocks dropped, each with a note`, () => {
    const blocks = [
      { type: 'dragon', id: 'x' },
      ...Array.from({ length: 35 }, (_, i) => ({ id: `<img ${i}>`, type: 'ruling', anchor: 'page', rect: { x: i, y: 10, w: 20, h: 3 } })),
    ];
    const read = readFolioFile(JSON.stringify({ v: 1, blocks }), lookup);
    if (!read.ok) throw new Error('not ok');
    expect(read.folio.blocks).toHaveLength(MAX_BLOCKS);
    expect(read.folio.blocks.map((b) => b.id)).toEqual(Array.from({ length: MAX_BLOCKS }, (_, i) => `b${i + 1}`));
    expect(read.folio.blocks.map((b) => (b.rect as { x: number }).x)).toEqual(Array.from({ length: MAX_BLOCKS }, (_, i) => i));
    expect(read.notes).toEqual(['Skipped 1 block of a kind this version doesn’t know.', `Only the first ${MAX_BLOCKS} blocks were kept: a folio holds at most ${MAX_BLOCKS}.`]);
  });

  it('bad margins, rects and anchors fall back field by field, with one note; missing ones are defaults with none', () => {
    const read = readFolioFile(
      JSON.stringify({
        v: 1,
        margins: { kind: 'custom', top: -1, bottom: 'x', inner: 20, outer: 30 },
        blocks: [
          { type: 'ruling', anchor: 'sideways', rect: { x: 1, y: 2, w: 0, h: 5 } },
          { type: 'plait', rect: 'nope' },
          { type: 'ruling' },
          { type: 'ruling', anchor: 'page', rect: 'textblock' },
        ],
      }),
      lookup,
    );
    if (!read.ok) throw new Error('not ok');
    expect(read.folio.margins).toEqual({ kind: 'custom', top: DEFAULT_MARGIN, bottom: DEFAULT_MARGIN, inner: 20, outer: 30 });
    expect(read.folio.blocks.map((b) => [b.anchor, b.rect])).toEqual(Array.from({ length: 4 }, () => ['text', 'textblock']));
    expect(read.notes).toEqual(['5 settings couldn’t be used and were set back to the default. Check the margins and each block’s box.']);
    expect(readFolioFile('{"v":1,"margins":"wide","blocks":[]}', lookup)).toMatchObject({ ok: true, notes: ['One setting couldn’t be used and was set back to the default. Check the margins and each block’s box.'] });
    expect(readFolioFile('{"v":1,"margins":{"kind":"golden"},"blocks":[]}', lookup)).toMatchObject({ ok: true, folio: emptyFolio() });
    // Storage (parseFolio) is forgiving: a blocks value there but not a list is a setting reset, with the note; missing or empty is none.
    const one = parseFolio({ v: 1, margins: 'wide' }, lookup).notes;
    expect(one).toEqual([FOLIO_COPY.fieldsReset(1)]);
    for (const blocks of ['x', 7, { 0: { type: 'ruling' } }, null])
      expect(parseFolio({ v: 1, blocks }, lookup)).toEqual({ folio: emptyFolio(), notes: one });
    expect(parseFolio({ v: 1, blocks: [] }, lookup)).toEqual({ folio: emptyFolio(), notes: [] });
    expect(parseFolio({ v: 1 }, lookup)).toEqual({ folio: emptyFolio(), notes: [] });
  });

  it('a hostile file pollutes nothing: __proto__ keys are data, parsed field by field', () => {
    const read = readFolioFile(
      '{"v":1,"__proto__":{"polluted":1},"margins":{"kind":"equal","m":20,"__proto__":{"polluted":1}},"blocks":[{"type":"ruling","__proto__":{"polluted":1},"params":{"__proto__":{"polluted":1}}}]}',
      lookup,
    );
    if (!read.ok) throw new Error('not ok');
    expect(read.folio.margins).toEqual({ kind: 'equal', m: 20 });
    expect(Object.keys(read.folio.blocks[0]!)).toEqual(['id', 'type', 'anchor', 'rect', 'params']);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect((read.folio as unknown as Record<string, unknown>).polluted).toBeUndefined();
  });
});

describe('generic folio modules', () => {
  it.each(['src/core/folio.ts', 'src/core/folio-copy.ts', 'src/render/folio-output.ts', 'src/ui/folio-page.ts', 'src/core/hide.ts'])('%s never names a block', (file) => {
    const src = readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
    expect(src).not.toMatch(/plait|\bcords?\b|\btiles?\b|ruling|\bnib|ladder|baseline|ascender|descender|\binitial\b|letter box|waistline/i);
  });
});
