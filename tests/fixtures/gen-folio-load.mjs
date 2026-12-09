/**
 * Generates tests/fixtures/folio-load-main.json: what main (f932b6b, before
 * PR #11) loads from each scribe-monk:folio:v1 string in
 * tests/fixtures/folio-load-corpus.mjs (JSON.parse, else null, then
 * parseFolio, as ui/storage.ts loadFolio does): the re-serialized folio and
 * the notes. tests/folio-file.test.ts checks the branch loads the same, with
 * at most one extra note (settings reset).
 *
 * Never regenerate this from the branch under test: the expected output must
 * come from main's code. Usage:
 *
 *   git worktree add --detach ../wt-main f932b6b
 *   (link or install node_modules in ../wt-main)
 *   node --experimental-strip-types tests/fixtures/gen-folio-load.mjs ../wt-main   (Node 22; 23.6+ needs no flag)
 */
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { folioLoadCorpus } from './folio-load-corpus.mjs';

const [mainDir] = process.argv.slice(2);
if (!mainDir) throw new Error('usage: gen-folio-load.mjs <main worktree>');
const load = (p) => import(pathToFileURL(resolve(mainDir, p)).href);
const { plait } = await load('src/blocks/plait.ts');
const { ruling } = await load('src/blocks/ruling.ts');
const { lookupIn, parseFolio, serializeFolio } = await load('src/core/folio.ts');

const lookup = lookupIn([plait, ruling]);
const cases = folioLoadCorpus().map((text) => {
  let data = null;
  try {
    data = JSON.parse(text);
  } catch {
    /* not JSON: an empty folio */
  }
  const { folio, notes } = parseFolio(data, lookup);
  return { folio: serializeFolio(folio), notes };
});
writeFileSync(new URL('./folio-load-main.json', import.meta.url), JSON.stringify({ generatedFrom: 'f932b6b', cases }, null, 1) + '\n');
console.log(`${cases.length} cases`);
