/**
 * The re-save corpus (fixtures/resave-corpus.json) as the page-prefs tests use
 * it: main's bytes, with the one intended change from PR #7 applied. Where main
 * wrote `"areaW":null` / `"areaH":null` (a derived area that overflowed to
 * Infinity), the plait now writes the default area. Same adjustment as
 * tests/resave-corpus.test.ts, which keeps its own copy as merged in PR #7.
 */
import { readFileSync } from 'node:fs';
import { PLAIT_DEFAULTS } from '../src/core/plait-params.ts';

export interface CorpusCase {
  group: 'old v1' | 'sizing era' | 'odd' | 'mutation';
  name: string;
  blob: string | null;
  resaved: string;
  resaved2: string;
}

const raw = JSON.parse(readFileSync(new URL('./fixtures/resave-corpus.json', import.meta.url), 'utf8')) as { cases: CorpusCase[] };

const OVERFLOWED = /"(areaW|areaH)":null/g;
const withoutOverflow = (bytes: string): string =>
  bytes.replace(OVERFLOWED, (_m, k: 'areaW' | 'areaH') => `"${k}":${JSON.stringify(PLAIT_DEFAULTS[k])}`);

/** Every corpus case, with `resaved` / `resaved2` as the current code must write them. */
export const CORPUS_CASES: readonly CorpusCase[] = raw.cases.map((c) => ({
  ...c,
  resaved: withoutOverflow(c.resaved),
  resaved2: withoutOverflow(c.resaved2),
}));
