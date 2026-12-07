/**
 * Saved records: one localStorage entry per tool, flat JSON
 * `{ v: 1, ...page settings, ...block params }`. The page settings are parsed
 * here, the block's params by the block; anything that is not a v1 object
 * yields the defaults.
 */
import type { BlockType } from './block.ts';
import { isBool, isOneOf } from './checks.ts';
import { ORIENTS, PAGE_DEFAULTS, PAGE_KEYS, PAPERS, type PageSettings, type Paper } from './page.ts';

export const SCHEMA_VERSION = 1;

/** Namespaced, because the sethrah.github.io origin is shared with other projects. */
export const storageKey = (block: Pick<BlockType<unknown>, 'type'>): string => `scribe-monk:${block.type}:v${SCHEMA_VERSION}`;

/** What a tool saves: the page settings and its block's params. */
export interface Saved<P> {
  page: PageSettings;
  params: P;
}

const PAGE_CHECKS: { [K in keyof PageSettings]: (v: unknown) => v is PageSettings[K] } = {
  unit: isOneOf(['mm', 'in'] as const),
  paper: isOneOf(Object.keys(PAPERS) as Paper[]),
  orient: isOneOf(ORIENTS),
  fit: isBool,
};

/** A stored blob as a v1 object, or null (missing, not JSON, not an object, other version). */
function v1Object(raw: string | null): Record<string, unknown> | null {
  let data: unknown;
  try {
    data = raw === null ? null : JSON.parse(raw);
  } catch {
    data = null;
  }
  if (typeof data !== 'object' || data === null || (data as { v?: unknown }).v !== SCHEMA_VERSION) return null;
  return data as Record<string, unknown>;
}

/** The page fields of a v1 object; each invalid or missing one falls back to its default. */
function pageFields(rec: Record<string, unknown>): PageSettings {
  const page: PageSettings = { ...PAGE_DEFAULTS };
  for (const key of PAGE_KEYS) if (PAGE_CHECKS[key](rec[key])) (page as Record<keyof PageSettings, unknown>)[key] = rec[key];
  return page;
}

/**
 * Parse a saved record; each invalid or missing page field falls back to its
 * default. Params come back resolved. The page fields here are the record's
 * own copy: the page uses the shared prefs (`resolvePagePrefs`) instead.
 */
export function parseRecord<P>(block: BlockType<P>, raw: string | null): Saved<P> {
  const rec = v1Object(raw);
  if (!rec) return { page: { ...PAGE_DEFAULTS }, params: block.defaults() };
  return { page: pageFields(rec), params: block.resolve(block.parse(rec)) };
}

/**
 * Page settings shared by every tool: `scribe-monk:page:v1`, flat JSON
 * `{ v: 1, unit, paper, orient, fit }`. Each tool's record keeps a copy of
 * them (written on that tool's saves, so older code reading its record still
 * finds them), but once the shared key exists it wins.
 */
export const PAGE_STORAGE_KEY = `scribe-monk:page:v${SCHEMA_VERSION}`;

/**
 * The shared page settings: from the shared key if it holds a v1 object, else
 * seeded from the first tool record (in the order given) that does, else the
 * defaults. Field by field, as everywhere.
 */
export function resolvePagePrefs(pageRaw: string | null, seedRecords: readonly (string | null)[]): PageSettings {
  for (const raw of [pageRaw, ...seedRecords]) {
    const rec = v1Object(raw);
    if (rec) return pageFields(rec);
  }
  return { ...PAGE_DEFAULTS };
}

export function serializePagePrefs(page: PageSettings): string {
  const out: Record<string, unknown> = { v: SCHEMA_VERSION };
  for (const key of PAGE_KEYS) out[key] = page[key];
  return JSON.stringify(out);
}

/** Page settings and params as one flat object, keys in the block's record order. */
export function joinRecord<P>(block: BlockType<P>, saved: Saved<P>): Record<string, unknown> {
  const all: Record<string, unknown> = { ...saved.page, ...saved.params };
  const out: Record<string, unknown> = {};
  for (const key of block.recordOrder ?? Object.keys(all)) out[key] = all[key];
  return out;
}

export function serializeRecord<P>(block: BlockType<P>, saved: Saved<P>): string {
  return JSON.stringify({ v: SCHEMA_VERSION, ...joinRecord(block, saved) });
}
