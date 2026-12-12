/** Types for folio-output-corpus.mjs (plain JS, shared with the generator). */
export function folioOutputCorpus(
  count?: number,
  seed?: number,
): { page: { unit: 'mm' | 'in'; paper: 'letter' | 'a4' | 'legal' | 'a3'; orient: 'auto' | 'portrait' | 'landscape'; fit: boolean }; folio: unknown }[];
