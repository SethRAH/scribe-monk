/**
 * Generates tests/fixtures/folio-noletter-main.json: for each case of
 * tests/fixtures/folio-noletter-corpus.mjs, main's folio SVG (file), PDF
 * calls, re-saved storage (serializeFolio after parseFolio) and warnings,
 * as sha256 and length. tests/initial-more.test.ts checks the letter box
 * branch gives the same bytes for folios without a letter box.
 *
 * Warnings are recorded wording-free: every FOLIO_COPY function is replaced
 * by one returning its key and arguments as JSON (the test does the same),
 * so a wording change elsewhere doesn't break the check.
 *
 * Never regenerate this from the branch under test: the expected output must
 * come from main's code (45aad38, before the letter box). Usage:
 *
 *   git worktree add --detach ../wt-main 45aad38
 *   (link or install node_modules in ../wt-main)
 *   node --experimental-strip-types tests/fixtures/gen-folio-noletter.mjs ../wt-main   (Node 22; 23.6+ needs no flag)
 */
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { folioNoLetterCorpus } from './folio-noletter-corpus.mjs';

const [mainDir] = process.argv.slice(2);
if (!mainDir) throw new Error('usage: gen-folio-noletter.mjs <main worktree>');
const load = (p) => import(pathToFileURL(resolve(mainDir, p)).href);
const { plait } = await load('src/blocks/plait.ts');
const { ruling } = await load('src/blocks/ruling.ts');
const { folioLayout, folioWarnings, lookupIn, parseFolio, serializeFolio } = await load('src/core/folio.ts');
const { FOLIO_COPY } = await load('src/core/folio-copy.ts');
const { folioPdf, folioSvg } = await load('src/render/folio-output.ts');

const sha = (s) => createHash('sha256').update(s).digest('hex');
const pdfCalls = (folio, L, page) => {
  const calls = [];
  const rec = new Proxy({}, { get: (_t, k) => (...a) => void calls.push([k, ...a]) });
  folioPdf(folio, L, page, (opts) => {
    calls.push(['new', opts]);
    return rec;
  });
  return JSON.stringify(calls);
};
/** Warnings as tokens: each FOLIO_COPY function returns its key and arguments. */
const tokenWarnings = (L, unit) => {
  const saved = { ...FOLIO_COPY };
  for (const [k, v] of Object.entries(saved)) if (typeof v === 'function') FOLIO_COPY[k] = (...a) => JSON.stringify([k, ...a]);
  try {
    return JSON.stringify(folioWarnings(L, unit));
  } finally {
    Object.assign(FOLIO_COPY, saved);
  }
};

const lookup = lookupIn([plait, ruling]);
const cases = folioNoLetterCorpus().map(({ page, folio: raw }) => {
  const { folio } = parseFolio(raw, lookup);
  const L = folioLayout(folio, page, lookup);
  const svg = folioSvg(folio, L, page, 'file');
  const pdf = pdfCalls(folio, L, page);
  const store = serializeFolio(folio);
  const warn = tokenWarnings(L, page.unit);
  return { svg: sha(svg), svgLength: svg.length, pdf: sha(pdf), pdfLength: pdf.length, store: sha(store), warn: sha(warn), warnings: JSON.parse(warn).length };
});
writeFileSync(new URL('./folio-noletter-main.json', import.meta.url), JSON.stringify({ generatedFrom: '45aad38', cases }, null, 1) + '\n');
console.log(`${cases.length} cases`);
