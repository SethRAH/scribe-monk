/**
 * Generates tests/fixtures/folio-apart-main.json: main's folio SVG (file)
 * and PDF calls for each case of tests/fixtures/folio-apart-corpus.mjs, as
 * sha256 and length. tests/folio-layers-more.test.ts checks the branch
 * gives the same bytes (no block in that corpus overlaps another).
 *
 * Never regenerate this from the branch under test: the expected output must
 * come from main's code (ec79fa6, before layers). Usage:
 *
 *   git worktree add --detach ../wt-main ec79fa6
 *   (link or install node_modules in ../wt-main)
 *   node --experimental-strip-types tests/fixtures/gen-folio-apart.mjs ../wt-main   (Node 22; 23.6+ needs no flag)
 */
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { folioApartCorpus } from './folio-apart-corpus.mjs';

const [mainDir] = process.argv.slice(2);
if (!mainDir) throw new Error('usage: gen-folio-apart.mjs <main worktree>');
const load = (p) => import(pathToFileURL(resolve(mainDir, p)).href);
const { plait } = await load('src/blocks/plait.ts');
const { ruling } = await load('src/blocks/ruling.ts');
const { folioLayout, lookupIn, parseFolio } = await load('src/core/folio.ts');
const { folioPdf, folioSvg } = await load('src/render/folio-output.ts');

const sha = (s) => createHash('sha256').update(s).digest('hex');
/** A PdfSink recording every call, as JSON. */
const pdfCalls = (folio, L, page) => {
  const calls = [];
  const rec = new Proxy({}, { get: (_t, k) => (...a) => void calls.push([k, ...a]) });
  folioPdf(folio, L, page, (opts) => {
    calls.push(['new', opts]);
    return rec;
  });
  return JSON.stringify(calls);
};

const lookup = lookupIn([plait, ruling]);
const cases = folioApartCorpus().map(({ page, folio: raw }) => {
  const { folio } = parseFolio(raw, lookup);
  const L = folioLayout(folio, page, lookup);
  const svg = folioSvg(folio, L, page, 'file');
  const pdf = pdfCalls(folio, L, page);
  return { svg: sha(svg), svgLength: svg.length, pdf: sha(pdf), pdfLength: pdf.length };
});
writeFileSync(new URL('./folio-apart-main.json', import.meta.url), JSON.stringify({ generatedFrom: 'ec79fa6', cases }, null, 1) + '\n');
console.log(`${cases.length} cases`);
