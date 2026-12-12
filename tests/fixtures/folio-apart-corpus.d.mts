/** Types for folio-apart-corpus.mjs (plain JS, shared with the generator). */
export const CELL: { w: number; h: number };
export function folioApartCorpus(
  count?: number,
  seed?: number,
): { page: { unit: 'mm' | 'in'; paper: 'letter' | 'a4' | 'legal' | 'a3'; orient: 'auto' | 'portrait' | 'landscape'; fit: boolean }; folio: unknown }[];
