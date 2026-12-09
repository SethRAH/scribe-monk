/** The only localStorage access. Storage that is blocked or full just means nothing persists. */
import type { BlockType } from '../core/block.ts';
import { FOLIO_STORAGE_KEY, parseFolio, serializeFolio, type BlockLookup, type Folio } from '../core/folio.ts';
import type { PageSettings } from '../core/page.ts';
import { PAGE_STORAGE_KEY, parseRecord, resolvePagePrefs, serializePagePrefs, serializeRecord, storageKey, type Saved } from '../core/record.ts';

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null; /* storage blocked: use defaults */
  }
}

function write(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* storage blocked or full: settings just won't persist */
  }
}

export function loadRecord<P>(block: BlockType<P>): Saved<P> {
  return parseRecord(block, read(storageKey(block)));
}

export function saveRecord<P>(block: BlockType<P>, saved: Saved<P>): void {
  write(storageKey(block), serializeRecord(block, saved));
}

/**
 * The shared page settings; until they are first saved, seeded from the
 * first of `seeds` (the tools, in order) that has a saved record.
 */
export function loadPagePrefs(seeds: readonly Pick<BlockType<unknown>, 'type'>[]): PageSettings {
  return resolvePagePrefs(
    read(PAGE_STORAGE_KEY),
    seeds.map((b) => read(storageKey(b))),
  );
}

export function savePagePrefs(page: PageSettings): void {
  write(PAGE_STORAGE_KEY, serializePagePrefs(page));
}

/** The Folio tab's folio (`parseFolio`: field by field, unknown blocks dropped with a note); an empty folio when missing or unreadable. */
export function loadFolio(lookup: BlockLookup): { folio: Folio; notes: string[] } {
  const raw = read(FOLIO_STORAGE_KEY);
  let data: unknown = null;
  try {
    data = raw === null ? null : JSON.parse(raw);
  } catch {
    /* not JSON: an empty folio */
  }
  return parseFolio(data, lookup);
}

export function saveFolio(folio: Folio): void {
  write(FOLIO_STORAGE_KEY, serializeFolio(folio));
}
