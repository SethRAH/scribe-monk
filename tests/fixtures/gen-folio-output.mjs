/**
 * Generates tests/fixtures/folio-output-main.json: main's folio SVG (file)
 * for each case of tests/fixtures/folio-output-corpus.mjs, as sha256 and
 * length. tests/folio-layers.test.ts checks the branch gives the same bytes
 * wherever no block is hidden in part (layers changed nothing).
 *
 * Never regenerate this from the branch under test: the expected output must
 * come from main's code (ec79fa6, before layers). Usage:
 *
 *   git worktree add --detach ../wt-main ec79fa6
 *   (link or install node_modules in ../wt-main)
 *   node --experimental-strip-types tests/fixtures/gen-folio-output.mjs ../wt-main   (Node 22; 23.6+ needs no flag)
 */
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { folioOutputCorpus } from './folio-output-corpus.mjs';

const [mainDir] = process.argv.slice(2);
if (!mainDir) throw new Error('usage: gen-folio-output.mjs <main worktree>');
const load = (p) => import(pathToFileURL(resolve(mainDir, p)).href);
const { plait } = await load('src/blocks/plait.ts');
const { ruling } = await load('src/blocks/ruling.ts');
const { folioLayout, lookupIn, parseFolio } = await load('src/core/folio.ts');
const { folioSvg } = await load('src/render/folio-output.ts');

const lookup = lookupIn([plait, ruling]);
const cases = folioOutputCorpus().map(({ page, folio: raw }) => {
  const { folio } = parseFolio(raw, lookup);
  const svg = folioSvg(folio, folioLayout(folio, page, lookup), page, 'file');
  return { sha256: createHash('sha256').update(svg).digest('hex'), length: svg.length };
});
writeFileSync(new URL('./folio-output-main.json', import.meta.url), JSON.stringify({ generatedFrom: 'ec79fa6', cases }, null, 1) + '\n');
console.log(`${cases.length} cases`);
