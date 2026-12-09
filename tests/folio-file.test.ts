/**
 * Complementary tests for folio files (PR #11: readFolioFile, the 256 KB and
 * 30-block caps, new ids on load, the "settings reset" note in parseFolio);
 * tests/folio.test.ts has the worked examples. Seeded (mulberry32).
 *
 * Covered: the size cap at its edges (bytes vs UTF-16 length), every kind of
 * not-a-folio text, BOM and invalid UTF-8, deep nesting, prototype pollution
 * at every level, the block cap and hostile ids, huge numbers; a fuzz that
 * readFolioFile never throws and always gives a valid, re-save-stable folio
 * or a problem; when the settings-reset note fires and when it doesn't;
 * storage loads unchanged vs main apart from that note (golden fixture
 * tests/fixtures/folio-load-main.json from main's parseFolio); and
 * Open(Save(f)) for every block type and mode, every margin kind, anchors,
 * 'textblock' and 30 blocks, with identical layout, SVG and PDF.
 *
 * The size check before reading lives in ui/folio-page.ts (file.size), so it
 * is tested in e2e/folio-file-more.spec.ts with an instrumented Blob.
 *
 * Bugs found are written as it.fails with the exact trigger (see "BUG").
 */
import { readFileSync } from 'node:fs';
import { plait } from '../src/blocks/plait.ts';
import { ruling } from '../src/blocks/ruling.ts';
import type { BlockType } from '../src/core/block.ts';
import { FOLIO_COPY } from '../src/core/folio-copy.ts';
import {
  ANCHORS,
  emptyFolio,
  folioFileTooBig,
  folioLayout,
  isRect,
  lookupIn,
  MARGIN_KINDS,
  MAX_BLOCKS,
  MAX_FOLIO_FILE_BYTES,
  parseFolio,
  readFolioFile,
  serializeFolio,
  type Folio,
  type FolioBlock,
  type Margins,
} from '../src/core/folio.ts';
import { PAGE_DEFAULTS, PAPERS, ORIENTS, type Paper, type PageSettings } from '../src/core/page.ts';
import type { PlaitBlockParams } from '../src/core/plait-params.ts';
import { applyPreset, type RulingParams } from '../src/core/ruling-params.ts';
import { fillPrintable, setCordMode, setSizeBy } from '../src/core/sizing.ts';
import { folioPdf, folioPreviewSvg, folioSvg } from '../src/render/folio-output.ts';
import { folioLoadCorpus, mulberry32 } from './fixtures/folio-load-corpus.mjs';
import { recorder } from './normalize.ts';

const lookup = lookupIn([plait, ruling] as BlockType<unknown>[]);
const P = plait.resolve(plait.defaults());
const R = ruling.defaults();
const page: PageSettings = { ...PAGE_DEFAULTS, unit: 'mm' };
const C = FOLIO_COPY;

const read = (text: string) => readFolioFile(text, lookup);
/** readFolioFile that must succeed. */
const ok = (text: string) => {
  const r = read(text);
  if (!r.ok) throw new Error(`not ok: ${r.problem}`);
  return r;
};
const fb = (type: 'plait' | 'ruling', rect: FolioBlock['rect'] = 'textblock', anchor: FolioBlock['anchor'] = 'text', params?: unknown, id = 'z'): FolioBlock => ({
  id,
  type,
  anchor,
  rect,
  params: params ?? (type === 'plait' ? P : R),
});
const withIds = (f: Folio): Folio => ({ ...f, blocks: f.blocks.map((b, i) => ({ ...b, id: `b${i + 1}` })) });
const utf8Bytes = (s: string) => new TextEncoder().encode(s).length;

/** A valid folio text padded with spaces (still valid JSON) to exactly `bytes` UTF-8 bytes. */
const paddedTo = (bytes: number, f: Folio = { margins: { kind: 'canon' }, blocks: [fb('ruling')] }) => {
  const s = serializeFolio(f);
  return s.slice(0, -1) + ' '.repeat(bytes - utf8Bytes(s)) + '}';
};

/** Invariants of any folio readFolioFile hands the UI. */
function expectValidFolio(f: Folio) {
  expect(MARGIN_KINDS).toContain(f.margins.kind);
  for (const v of Object.entries(f.margins)) if (v[0] !== 'kind') expect(Number.isFinite(v[1]) && (v[1] as number) >= 0).toBe(true);
  expect(f.blocks.length).toBeLessThanOrEqual(MAX_BLOCKS);
  expect(f.blocks.map((b) => b.id)).toEqual(f.blocks.map((_, i) => `b${i + 1}`));
  for (const b of f.blocks) {
    expect(Object.keys(b)).toEqual(['id', 'type', 'anchor', 'rect', 'params']);
    expect(lookup(b.type)).toBeDefined();
    expect(ANCHORS).toContain(b.anchor);
    if (b.rect === 'textblock') expect(b.anchor).toBe('text');
    else {
      expect(Object.keys(b.rect)).toEqual(['x', 'y', 'w', 'h']);
      expect(isRect(b.rect)).toBe(true);
    }
    // Params are the block's own resolved params: parse → resolve is a fixed point (as JSON: -0 saves as 0).
    const blk = lookup(b.type)!;
    expect(JSON.stringify(blk.resolve(blk.parse(JSON.parse(JSON.stringify(b.params)))))).toBe(JSON.stringify(b.params));
  }
}

// ------------------------------------------------------------------ size

describe('readFolioFile: the size cap', () => {
  it('exactly 256 KB of UTF-8 opens; one byte more is too big; 0 bytes is not JSON', () => {
    // Arrange
    const exact = paddedTo(MAX_FOLIO_FILE_BYTES);
    const over = paddedTo(MAX_FOLIO_FILE_BYTES + 1);
    // Act / Assert
    expect(utf8Bytes(exact)).toBe(MAX_FOLIO_FILE_BYTES);
    expect(folioFileTooBig(utf8Bytes(exact))).toBe(false);
    expect(ok(exact).folio.blocks).toHaveLength(1);
    expect(utf8Bytes(over)).toBe(MAX_FOLIO_FILE_BYTES + 1);
    expect(folioFileTooBig(utf8Bytes(over))).toBe(true);
    expect(read(over)).toEqual({ ok: false, problem: 'tooBig' });
    expect(folioFileTooBig(0)).toBe(false);
    expect(read('')).toEqual({ ok: false, problem: 'notJson' });
  });

  it('the byte cap is the UI\'s (file.size); on text, readFolioFile caps UTF-16 length only, so multi-byte text over 256 KB of bytes still parses', () => {
    // 'é' is 2 UTF-8 bytes, 1 UTF-16 unit: 200 K of them is ~400 KB on disk, 200 K characters here.
    const f = { margins: { kind: 'canon' } as Margins, blocks: [fb('ruling')] };
    const s = serializeFolio(f).replace('{', `{"pad":"${'é'.repeat(200_000)}",`);
    expect(folioFileTooBig(new Blob([s]).size)).toBe(true); // what the UI checks before reading
    expect(s.length).toBeLessThan(MAX_FOLIO_FILE_BYTES);
    expect(ok(s).folio).toEqual(withIds(f)); // the safety net is length, by design (documented in folio.ts)
  });

  it('folioFileTooBig: non-finite or negative sizes', () => {
    expect(folioFileTooBig(Infinity)).toBe(true);
    expect(folioFileTooBig(NaN)).toBe(true);
    expect(folioFileTooBig(-1)).toBe(false); // a File's size is never negative
  });
});

// ------------------------------------------------------------------ not a folio

describe('readFolioFile: text that is not a v1 folio is a problem, never an empty folio', () => {
  it.each([
    ['array', '[{"v":1}]'],
    ['number', '1'],
    ['string', '"{\\"v\\":1}"'],
    ['null', 'null'],
    ['boolean', 'true'],
    ['missing version', '{"blocks":[]}'],
    ['version 0', '{"v":0}'],
    ['version 2', '{"v":2,"blocks":[]}'],
    ['version "1"', '{"v":"1"}'],
    ['version true', '{"v":true}'],
    ['version null', '{"v":null}'],
    ['version 1.5', '{"v":1.5}'],
    ['version [1]', '{"v":[1]}'],
    ['no blocks list', '{"v":1}'],
    ['no blocks list, margins only', '{"v":1,"margins":{"kind":"equal","m":20}}'],
    ['blocks null', '{"v":1,"blocks":null}'],
    ['blocks an object', '{"v":1,"blocks":{"0":{"type":"ruling"}}}'],
    ['blocks a string', '{"v":1,"blocks":"ruling"}'],
    ["a tool's saved record", '{"v":1,"unit":"mm","paper":"letter","orient":"auto","fit":false,"nib":2}'],
  ])('%s → notFolio', (_, text) => {
    expect(read(text)).toEqual({ ok: false, problem: 'notFolio' });
  });

  it.each([
    ['empty', ''],
    ['whitespace', ' \n\t '],
    ['trailing comma', '{"v":1,}'],
    ['single quotes', "{'v':1}"],
    ['NaN literal', '{"v":1,"margins":{"kind":"equal","m":NaN}}'],
    ['two objects', '{"v":1}{"v":1}'],
    ['HTML', '<script>alert(1)</script>'],
    ['JS', 'module.exports = {v: 1}'],
    ['truncated', serializeFolio({ margins: { kind: 'canon' }, blocks: [fb('plait')] }).slice(0, -3)],
  ])('%s → notJson', (_, text) => {
    expect(read(text)).toEqual({ ok: false, problem: 'notJson' });
  });

  it('JSON spellings of 1 are version 1 (1.0, 1e0, 10e-1)', () => {
    for (const v of ['1.0', '1e0', '10e-1']) expect(ok(`{"v":${v},"blocks":[]}`).folio).toEqual(emptyFolio());
  });

  it('a UTF-8 BOM: the browser\'s File.text() strips it; left in the text it is not JSON (and changes nothing)', () => {
    const body = serializeFolio({ margins: { kind: 'canon' }, blocks: [fb('ruling')] });
    const bytes = new Uint8Array([0xef, 0xbb, 0xbf, ...new TextEncoder().encode(body)]);
    // What Blob.text() / TextDecoder do (the UI reads with file.text()).
    expect(ok(new TextDecoder().decode(bytes)).folio.blocks).toHaveLength(1);
    expect(read('\uFEFF' + body)).toEqual({ ok: false, problem: 'notJson' });
  });

  it('invalid UTF-8 decodes to U+FFFD: inside a string it is just data, in the structure it is not JSON', () => {
    const enc = (s: string) => [...new TextEncoder().encode(s)];
    const inString = new Uint8Array([...enc('{"v":1,"note":"'), 0xff, 0xfe, 0xc3, ...enc('","blocks":[{"type":"ruling"}]}')]);
    const inStructure = new Uint8Array([...enc('{"v":1,'), 0xff, ...enc('"blocks":[]}')]);
    const typeName = new Uint8Array([...enc('{"v":1,"blocks":[{"type":"rul'), 0xff, ...enc('ing"}]}')]);
    const dec = (b: Uint8Array) => new TextDecoder().decode(b);
    expect(ok(dec(inString)).folio.blocks).toHaveLength(1);
    expect(read(dec(inStructure))).toEqual({ ok: false, problem: 'notJson' });
    expect(ok(dec(typeName))).toEqual({ ok: true, folio: emptyFolio(), notes: [C.unknownDropped(1)] });
  });

  it('deeply nested JSON under the cap never throws, wherever it is', () => {
    const deep = (n: number) => '['.repeat(n) + ']'.repeat(n);
    const deepObj = (n: number) => '{"a":'.repeat(n) + '1' + '}'.repeat(n);
    const n = 40_000; // 80 KB of brackets
    const m = 25_000; // 150 KB of objects
    const texts = [
      deep(n),
      `{"v":1,"margins":${deep(n)}}`,
      `{"v":1,"blocks":[{"type":"ruling","params":${deepObj(m)}}]}`,
      `{"v":1,"blocks":[{"type":"plait","rect":${deepObj(m)},"anchor":${deep(n)}}]}`,
      `{"v":1,"blocks":${deep(n)}}`,
    ];
    for (const t of texts) {
      expect(utf8Bytes(t)).toBeLessThanOrEqual(MAX_FOLIO_FILE_BYTES);
      expect(() => read(t)).not.toThrow();
    }
    expect(read(texts[0]!)).toEqual({ ok: false, problem: 'notFolio' });
    expect(read(texts[1]!)).toEqual({ ok: false, problem: 'notFolio' }); // no blocks list
    expect(ok(texts[1]!.replace('{"v":1,', '{"v":1,"blocks":[],')).notes).toEqual([C.fieldsReset(1)]);
    expect(ok(texts[2]!).folio.blocks[0]!.params).toEqual(R);
    expect(ok(texts[3]!).notes).toEqual([C.fieldsReset(2)]);
    expect(ok(texts[4]!).folio).toEqual(emptyFolio());
  });
});

// ------------------------------------------------------------------ hostile content

describe('readFolioFile: hostile content', () => {
  const protoKeys = () => Object.getOwnPropertyNames(Object.prototype).sort();
  const before = protoKeys();
  const poison = '{"polluted":"yes","toString":"x","isAdmin":true}';
  const keys = ['__proto__', 'constructor', 'prototype'];

  it.each(keys)('a "%s" key at every level pollutes nothing and never reaches the saved output', (k) => {
    // Arrange: the key at top level, in margins, in a block, in its params and in its rect.
    const hostile = (inner: string) => `"${k}":${k === 'constructor' ? `{"prototype":${poison}}` : poison},${inner}`;
    const text =
      `{${hostile('"v":1')},"margins":{${hostile('"kind":"custom","top":20,"bottom":40,"inner":20,"outer":30')}},` +
      `"blocks":[{${hostile('"type":"ruling"')},"anchor":"page","rect":{${hostile('"x":1,"y":2,"w":30,"h":40')}},"params":{${hostile('"nib":2')}}},` +
      `{"type":"plait","params":{${hostile('"cols":4')}}}]}`;
    // Act
    const r = ok(text);
    const saved = serializeFolio(r.folio);
    // Assert
    expect(protoKeys()).toEqual(before);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(({} as Record<string, unknown>).isAdmin).toBeUndefined();
    expect(Object.prototype.toString.call([])).toBe('[object Array]');
    expect(r.notes).toEqual([]);
    expect(r.folio.margins).toEqual({ kind: 'custom', top: 20, bottom: 40, inner: 20, outer: 30 });
    expect(r.folio.blocks[0]).toEqual({ id: 'b1', type: 'ruling', anchor: 'page', rect: { x: 1, y: 2, w: 30, h: 40 }, params: { ...R, nib: 2 } });
    expect((r.folio.blocks[1]!.params as PlaitBlockParams).cols).toBe(4);
    for (const obj of [r.folio, r.folio.margins, ...r.folio.blocks, ...r.folio.blocks.map((b) => b.rect), ...r.folio.blocks.map((b) => b.params)])
      if (typeof obj === 'object') {
        expect(Object.prototype.hasOwnProperty.call(obj, k)).toBe(false);
        expect(Object.getPrototypeOf(obj)).toBe(Object.prototype);
      }
    expect(saved).not.toContain(k);
    expect(saved).not.toContain('polluted');
    expect(JSON.parse(saved)).toEqual(JSON.parse(serializeFolio(withIds({ margins: r.folio.margins, blocks: r.folio.blocks }))));
  });

  it('a block type naming an Object.prototype member is an unknown block, not a crash', () => {
    const types = ['__proto__', 'constructor', 'toString', 'hasOwnProperty', 'valueOf', 'prototype'];
    const r = ok(JSON.stringify({ v: 1, blocks: types.map((type) => ({ type })) }));
    expect(r.folio.blocks).toEqual([]);
    expect(r.notes).toEqual([C.unknownDropped(types.length)]);
  });

  it(`over ${MAX_BLOCKS} blocks: the first ${MAX_BLOCKS} kept in order, with one note; duplicate and hostile ids all regenerated, unique`, () => {
    // Arrange
    const ids = ['b1', 'b1', 'b2', '', '__proto__', '<script>alert(1)</script>', 'constructor', 'b30', 'b31', '0'];
    const blocks = Array.from({ length: 45 }, (_, i) => ({
      id: ids[i % ids.length],
      type: i % 3 ? 'ruling' : 'plait',
      anchor: 'page',
      rect: { x: i, y: 0, w: 10, h: 10 },
    }));
    // Act
    const r = ok(JSON.stringify({ v: 1, blocks }));
    // Assert
    expect(r.folio.blocks.map((b) => b.id)).toEqual(Array.from({ length: MAX_BLOCKS }, (_, i) => `b${i + 1}`));
    expect(new Set(r.folio.blocks.map((b) => b.id)).size).toBe(MAX_BLOCKS);
    expect(r.folio.blocks.map((b) => (b.rect as { x: number }).x)).toEqual(Array.from({ length: MAX_BLOCKS }, (_, i) => i));
    expect(r.folio.blocks.map((b) => b.type)).toEqual(blocks.slice(0, MAX_BLOCKS).map((b) => b.type));
    expect(r.notes).toEqual([C.tooMany(MAX_BLOCKS)]);
    expect(serializeFolio(r.folio)).not.toContain('"id"');
    // Exactly MAX_BLOCKS: no note.
    expect(ok(JSON.stringify({ v: 1, blocks: blocks.slice(0, MAX_BLOCKS) })).notes).toEqual([]);
  });

  it('unknown blocks between known ones do not count toward the cap', () => {
    const blocks = Array.from({ length: 64 }, (_, i) => (i % 2 ? { type: 'ruling' } : { type: 'dragon' })); // 32 known
    const r = ok(JSON.stringify({ v: 1, blocks }));
    expect(r.folio.blocks).toHaveLength(MAX_BLOCKS);
    // The loop stops at the 31st known block (index 61), so only the 31 unknowns before it are counted.
    expect(r.notes).toEqual([C.unknownDropped(MAX_BLOCKS + 1), C.tooMany(MAX_BLOCKS)]);
  });

  it('huge and non-numeric numbers: 1e308, -1e308, 1e309 (Infinity), "NaN", "1e308" fall back, never NaN or Infinity in the folio or its output', () => {
    const bad = [1e308, -1e308, '1e309', '"NaN"', '"Infinity"', '"1e308"', '-0', '5e-324'];
    for (const v of bad) {
      // Arrange
      const text =
        `{"v":1,"margins":{"kind":"custom","top":${v},"bottom":${v},"inner":${v},"outer":${v}},"blocks":[` +
        `{"type":"plait","anchor":"page","rect":{"x":${v},"y":${v},"w":${v},"h":${v}},"params":{"tw":${v},"th":${v},"cols":${v},"rows":${v},"cord":${v},"areaW":${v},"areaH":${v},"cordRatio":${v}}},` +
        `{"type":"ruling","params":{"nib":${v},"xNibs":${v},"ascNibs":${v},"interlineNibs":${v},"slantAngle":${v},"slantSpacing":${v}}}]}`;
      // Act
      const r = ok(text);
      // Assert
      expectValidFolio(r.folio);
      const saved = serializeFolio(r.folio);
      expect(saved).not.toMatch(/null|NaN|Infinity/);
      const L = folioLayout(r.folio, page, lookup);
      if (!L.errors.length) expect(folioSvg(r.folio, L, page, 'file')).not.toMatch(/NaN|Infinity/);
    }
  });

  it('1e308 margins are kept (they are numbers) but the layout reports an error rather than drawing NaN', () => {
    const r = ok('{"v":1,"margins":{"kind":"equal","m":1e308},"blocks":[{"type":"ruling"}]}');
    expect(r.folio.margins).toEqual({ kind: 'equal', m: 1e308 });
    const L = folioLayout(r.folio, page, lookup);
    expect(L.errors.length).toBeGreaterThan(0);
    expect(() => folioPreviewSvg(r.folio, L, page, 0)).not.toThrow();
  });
});

// ------------------------------------------------------------------ fuzz

describe('readFolioFile fuzz (seeded)', () => {
  const JUNK: unknown[] = [null, true, 0, -1, 1e308, -1e308, 'NaN', '', [], {}, 'textblock', 'page', 'canon', '<b>x</b>', JSON.parse('{"__proto__":1}'), [[[]]]];

  /** Random mutations of a valid saved folio's JSON tree. */
  function mutate(rand: () => number, v: unknown, depth = 0): unknown {
    const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(rand() * xs.length)]!;
    if (rand() < 0.06) return pick(JUNK);
    if (Array.isArray(v)) {
      const out = v.map((x) => mutate(rand, x, depth + 1));
      if (rand() < 0.1) out.push(mutate(rand, pick(v.length ? v : [{}]), depth + 1));
      if (rand() < 0.1) out.splice(Math.floor(rand() * out.length), 1);
      return out;
    }
    if (v && typeof v === 'object') {
      const out: Record<string, unknown> = {};
      for (const [k, x] of Object.entries(v)) if (rand() > 0.05) out[k] = mutate(rand, x, depth + 1);
      if (rand() < 0.05) out[pick(['__proto__', 'constructor', 'extra', 'id'])] = pick(JUNK);
      return out;
    }
    if (typeof v === 'number' && rand() < 0.15) return pick([v * 1e6, -v, v + 0.5, 1e308, 0]);
    return v;
  }

  it('never throws; always a problem, or a valid folio that re-saves to itself', () => {
    const rand = mulberry32(11);
    const base = serializeFolio({
      margins: { kind: 'custom', top: 20, bottom: 45, inner: 22, outer: 30 },
      blocks: [fb('ruling'), fb('plait', { x: 10, y: 10, w: 60, h: 60 }, 'page'), fb('ruling', { x: 0, y: 100, w: 80, h: 30 })],
    });
    let oks = 0;
    for (let run = 0; run < 400; run++) {
      // Arrange
      const tree = mutate(rand, JSON.parse(base));
      let text = JSON.stringify(tree) ?? 'undefined';
      if (rand() < 0.1) text = text.slice(0, Math.floor(rand() * text.length)); // truncated file
      // Act
      let r: ReturnType<typeof read> | undefined;
      expect(() => (r = read(text)), text).not.toThrow();
      // Assert
      if (!r!.ok) {
        expect(['notJson', 'notFolio']).toContain(r!.problem);
        continue;
      }
      oks++;
      expectValidFolio(r!.folio);
      for (const note of r!.notes) expect(typeof note).toBe('string');
      // Save → open again gives the same folio, no notes.
      const again = ok(serializeFolio(r!.folio));
      expect(JSON.stringify(again.folio), text).toBe(JSON.stringify(r!.folio)); // as JSON: -0 saves as 0
      expect(again.notes).toEqual([]);
      const L = folioLayout(r!.folio, page, lookup);
      if (!L.errors.length) expect(folioSvg(r!.folio, L, page, 'file')).not.toMatch(/NaN|Infinity/);
    }
    expect(oks).toBeGreaterThan(150); // the fuzz reaches the parser, not just the guards
  });

  it('random bytes never throw', () => {
    const rand = mulberry32(12);
    for (let run = 0; run < 300; run++) {
      const bytes = Uint8Array.from({ length: Math.floor(rand() * 300) }, () => Math.floor(rand() * 256));
      const text = new TextDecoder().decode(bytes);
      expect(() => read(text)).not.toThrow();
      expect(read(text).ok).toBe(false);
    }
  });
});

// ------------------------------------------------------------------ the settings-reset note

describe('parseFolio: the "settings reset to default" note', () => {
  const notesOf = (raw: unknown) => parseFolio(raw, lookup).notes;
  const reset = (n: number) => [C.fieldsReset(n)];

  it('does not fire for missing fields, \'textblock\' rects, valid values, unknown block params, or anything not a v1 object', () => {
    const quiet: unknown[] = [
      null,
      'x',
      [],
      { v: 2, margins: 'bad' },
      { v: 1 },
      { v: 1, blocks: [] },
      { v: 1, margins: { kind: 'canon' } },
      { v: 1, margins: { kind: 'canon', m: 'ignored', top: -1 } }, // canon reads no numbers
      { v: 1, margins: { kind: 'equal', m: 0 } },
      { v: 1, margins: { kind: 'custom', top: 0, bottom: 30, inner: 0, outer: 0 } },
      { v: 1, blocks: [{ type: 'ruling' }, { type: 'plait', rect: 'textblock', anchor: 'text' }] },
      { v: 1, blocks: [{ type: 'ruling', rect: 'textblock', anchor: 'page' }] }, // a valid anchor on a textblock rect: forced to text, silently
      { v: 1, blocks: [{ type: 'ruling', anchor: 'page', rect: { x: -100, y: 0, w: 1, h: 1, extra: 'ok' } }] },
      { v: 1, blocks: [{ type: 'ruling', params: { nib: -5, xNibs: 'big' } }] }, // block params fall back silently
      { v: 1, blocks: [{ type: 'plait', params: 'garbage' }] },
    ];
    for (const raw of quiet) expect(notesOf(raw), JSON.stringify(raw)).toEqual([]);
  });

  it('fires once, counting each present-but-unusable margin, rect and anchor', () => {
    const cases: [unknown, number][] = [
      [{ v: 1, margins: null }, 1],
      [{ v: 1, margins: [] }, 1],
      [{ v: 1, margins: { kind: 'golden' } }, 1],
      [{ v: 1, margins: {} }, 1], // kind missing inside a present margins object
      [{ v: 1, margins: { kind: 'equal' } }, 1], // m missing
      [{ v: 1, margins: { kind: 'equal', m: -1 } }, 1],
      [{ v: 1, margins: { kind: 'equal', m: '10' } }, 1],
      [{ v: 1, margins: { kind: 'custom', top: 10 } }, 3],
      [{ v: 1, margins: { kind: 'custom' } }, 4],
      [{ v: 1, margins: { kind: 'Equal', m: 10 } }, 1], // falls to canon: one, not two
      [{ v: 1, blocks: [{ type: 'ruling', rect: null }] }, 1],
      [{ v: 1, blocks: [{ type: 'ruling', rect: 'TEXTBLOCK' }] }, 1],
      [{ v: 1, blocks: [{ type: 'ruling', rect: { x: 0, y: 0, w: 0, h: 1 } }] }, 1],
      [{ v: 1, blocks: [{ type: 'ruling', rect: { x: 0, y: 0, w: 1 } }] }, 1],
      [{ v: 1, blocks: [{ type: 'ruling', anchor: null }] }, 1],
      [{ v: 1, blocks: [{ type: 'ruling', anchor: 'PAGE', rect: { x: 0, y: 0, w: 1, h: 1 } }] }, 1],
      [{ v: 1, blocks: [{ type: 'ruling', anchor: 1, rect: 7 }, { type: 'plait', anchor: 'x' }] }, 3],
      [{ v: 1, margins: 'x', blocks: Array.from({ length: 3 }, () => ({ type: 'ruling', anchor: 'x', rect: 'y' })) }, 7],
      [{ v: 1, blocks: null }, 1], // storage: a non-list blocks value is a reset (a file with it is refused)
      [{ v: 1, blocks: { 0: { type: 'ruling' } } }, 1],
      [{ v: 1, margins: 1, blocks: 'x' }, 2],
    ];
    for (const [raw, n] of cases) expect(notesOf(raw), JSON.stringify(raw)).toEqual(reset(n));
  });

  it('dropped blocks (unknown, or over the cap) are not counted; the note comes after the others', () => {
    const blocks = [
      { type: 'dragon', anchor: 'x', rect: 'y' },
      ...Array.from({ length: MAX_BLOCKS }, () => ({ type: 'ruling' })),
      { type: 'ruling', anchor: 'x', rect: 'y' }, // the 31st: dropped, not counted
    ];
    expect(notesOf({ v: 1, margins: 7, blocks })).toEqual([C.unknownDropped(1), C.tooMany(MAX_BLOCKS), C.fieldsReset(1)]);
  });

  it('wording: one setting vs several', () => {
    expect(C.fieldsReset(1)).not.toBe(C.fieldsReset(2));
    expect(C.fieldsReset(2)).toContain('2');
  });
});

// ------------------------------------------------------------------ storage loads vs main

describe('storage loads of scribe-monk:folio:v1: the same as main, apart from the settings-reset note', () => {
  const golden = JSON.parse(readFileSync(new URL('./fixtures/folio-load-main.json', import.meta.url), 'utf8')) as {
    cases: { folio: string; notes: string[] }[];
  };
  const corpus = folioLoadCorpus();

  it('the corpus matches the fixture, and covers valid, partial and garbage data', () => {
    expect(golden.cases).toHaveLength(corpus.length);
    const parsed = corpus.map((t) => {
      try {
        return JSON.parse(t) as unknown;
      } catch {
        return null;
      }
    });
    const v1 = parsed.filter((d) => typeof d === 'object' && d !== null && (d as { v?: unknown }).v === 1).length;
    expect(v1).toBeGreaterThan(150);
    expect(corpus.length - v1).toBeGreaterThan(15);
    expect(golden.cases.filter((c) => c.notes.length).length).toBeGreaterThan(10);
  });

  it.each(corpus.map((text, i) => [i, text] as const))('case %i', (i, text) => {
    // Arrange: as ui/storage.ts loadFolio
    let data: unknown = null;
    try {
      data = JSON.parse(text);
    } catch {
      /* not JSON */
    }
    const want = golden.cases[i]!;
    // Act
    const { folio, notes } = parseFolio(data, lookup);
    // Assert: the same folio (re-saved bytes), the same notes plus at most the reset note, at the end.
    expect(serializeFolio(folio)).toBe(want.folio);
    const extra = notes.slice(want.notes.length);
    expect(notes.slice(0, want.notes.length)).toEqual(want.notes);
    expect(extra.length).toBeLessThanOrEqual(1);
    if (extra.length) expect(Array.from({ length: 200 }, (_, n) => C.fieldsReset(n + 1))).toContain(extra[0]);
    // A file with the same text opens to the same folio; a file refused (not a v1 object with a blocks list) had no blocks to lose.
    const file = readFolioFile(text, lookup);
    if (file.ok) {
      expect(file.folio).toEqual(folio);
      expect(file.notes).toEqual(notes);
    } else expect(folio.blocks).toEqual([]);
  });
});

// ------------------------------------------------------------------ round trip

describe('Open(Save(f)): every block type and mode, every margin kind, anchors, textblock, 30 blocks', () => {
  const plaitModes: [string, PlaitBlockParams][] = [
    ['plait defaults (tile, ratio)', P as PlaitBlockParams],
    ['plait area mode', setSizeBy({ ...(P as PlaitBlockParams), cols: 5, rows: 3 }, 'area')],
    ['plait area, square lock off', plait.resolve({ ...setSizeBy(P as PlaitBlockParams, 'area'), squareLock: false, areaW: 90, areaH: 40 }) as PlaitBlockParams],
    ['plait fixed cord', setCordMode({ ...(P as PlaitBlockParams), cord: 1.3 }, 'fixed')],
    ['plait filled to its rect (Fill this block’s box)', fillPrintable(P as PlaitBlockParams, () => ({ w: 101.6, h: 63.5 }))],
    ['plait no shade, outline, tiles', plait.resolve({ ...(P as PlaitBlockParams), shade: 'none', outline: true, tiles: true }) as PlaitBlockParams],
  ];
  const rulingModes: [string, RulingParams][] = [
    ['ruling defaults', R],
    ['ruling insular preset', applyPreset(R, 'insular')],
    ['ruling everything on', { ...R, showAsc: true, showDesc: true, slant: true, slantAngle: 7, slantSpacing: 12.5, bounds: true, ladder: true, lineStyle: 'bold' }],
    ['ruling everything off', { ...R, showAsc: false, showDesc: false, slant: false, bounds: false, ladder: false }],
    ['ruling odd nib', { ...R, nib: 1.234567, xNibs: 3.25, interlineNibs: 0 }],
  ];
  const marginKinds: Margins[] = [
    { kind: 'canon' },
    { kind: 'equal', m: 19.05 },
    { kind: 'custom', top: 15.5, bottom: 41.3, inner: 12.7, outer: 33.333333333333336 },
  ];

  function folioWith(margins: Margins): Folio {
    const blocks: FolioBlock[] = [];
    plaitModes.forEach(([, p], i) => blocks.push(fb('plait', i % 2 ? 'textblock' : { x: 5 + i, y: 10 * i, w: 80, h: 60 }, i % 2 || i % 4 ? 'text' : 'page', p)));
    rulingModes.forEach(([, p], i) => blocks.push(fb('ruling', i === 0 ? 'textblock' : { x: -3 + i, y: 100 + 7 * i, w: 120.5, h: 30 }, i % 2 ? 'page' : 'text', p)));
    return { margins, blocks };
  }

  const pdfOf = (f: Folio, pg: PageSettings) => {
    const rec = recorder();
    folioPdf(f, folioLayout(f, pg, lookup), pg, () => rec as never);
    return rec.calls;
  };

  it.each(marginKinds.map((m) => [m.kind, m] as const))('%s margins, every block mode: same folio apart from ids, same layout, SVG and PDF', (_, margins) => {
    // Arrange
    const f = folioWith(margins);
    const papers = Object.keys(PAPERS) as Paper[];
    // Act
    const saved = serializeFolio(f);
    const r = ok(saved);
    // Assert
    expect(r.notes).toEqual([]);
    expect(r.folio).toEqual(withIds(f));
    expect(serializeFolio(r.folio)).toBe(saved);
    for (const paper of papers)
      for (const orient of ORIENTS)
        for (const unit of ['mm', 'in'] as const) {
          const pg: PageSettings = { ...PAGE_DEFAULTS, paper, orient, unit };
          const A = folioLayout(withIds(f), pg, lookup);
          const B = folioLayout(r.folio, pg, lookup);
          expect(B).toEqual(A);
          expect(folioSvg(r.folio, B, pg, 'file')).toBe(folioSvg(withIds(f), A, pg, 'file'));
          expect(folioPreviewSvg(r.folio, B, pg, 3)).toBe(folioPreviewSvg(withIds(f), A, pg, 3));
        }
    expect(pdfOf(r.folio, page)).toEqual(pdfOf(withIds(f), page));
  });

  it('every block mode on its own survives the round trip with no notes', () => {
    for (const [name, p] of [...plaitModes, ...rulingModes]) {
      const type = 'tw' in p ? 'plait' : 'ruling';
      for (const anchor of ANCHORS)
        for (const rect of ['textblock', { x: 1.5, y: -2.25, w: 33.3, h: 44.4 }] as const) {
          const f: Folio = { margins: { kind: 'canon' }, blocks: [fb(type, rect, rect === 'textblock' ? 'text' : anchor, p)] };
          const r = ok(serializeFolio(f));
          expect(r.notes, name).toEqual([]);
          expect(r.folio, name).toEqual(withIds(f));
        }
    }
  });

  it(`a ${MAX_BLOCKS}-block folio round-trips exactly (no cap note); output identical`, () => {
    const rand = mulberry32(30);
    const all = [...plaitModes, ...rulingModes];
    const blocks = Array.from({ length: MAX_BLOCKS }, (_, i) => {
      const [, p] = all[i % all.length]!;
      const rect = rand() < 0.2 ? 'textblock' : { x: Math.round(rand() * 2000) / 10 - 10, y: Math.round(rand() * 2600) / 10, w: 5 + Math.round(rand() * 900) / 10, h: 5 + Math.round(rand() * 600) / 10 };
      return fb('tw' in p ? 'plait' : 'ruling', rect, rect === 'textblock' ? 'text' : rand() < 0.5 ? 'text' : 'page', p, `dup`);
    });
    const f: Folio = { margins: { kind: 'equal', m: 22 }, blocks };
    const r = ok(serializeFolio(f));
    expect(r.notes).toEqual([]);
    expect(r.folio).toEqual(withIds(f));
    const L = folioLayout(r.folio, page, lookup);
    expect(L).toEqual(folioLayout(withIds(f), page, lookup));
    expect(folioSvg(r.folio, L, page, 'file')).toBe(folioSvg(withIds(f), L, page, 'file'));
    expect(pdfOf(r.folio, page)).toEqual(pdfOf(withIds(f), page));
  });

  it('seeded random folios from the storage corpus: Open(Save(load(x))) is a fixed point', () => {
    for (const text of folioLoadCorpus()) {
      let data: unknown = null;
      try {
        data = JSON.parse(text);
      } catch {
        /* not JSON */
      }
      const { folio } = parseFolio(data, lookup);
      const r = ok(serializeFolio(folio));
      expect(r.folio).toEqual(folio);
      expect(r.notes).toEqual([]);
    }
  });
});
