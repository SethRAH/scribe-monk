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

/** Parse a saved record; each invalid or missing page field falls back to its default. Params come back resolved. */
export function parseRecord<P>(block: BlockType<P>, raw: string | null): Saved<P> {
  let data: unknown;
  try {
    data = raw === null ? null : JSON.parse(raw);
  } catch {
    data = null;
  }
  if (typeof data !== 'object' || data === null || (data as { v?: unknown }).v !== SCHEMA_VERSION)
    return { page: { ...PAGE_DEFAULTS }, params: block.defaults() };
  const rec = data as Record<string, unknown>;
  const page: PageSettings = { ...PAGE_DEFAULTS };
  for (const key of PAGE_KEYS) if (PAGE_CHECKS[key](rec[key])) (page as Record<keyof PageSettings, unknown>)[key] = rec[key];
  return { page, params: block.resolve(block.parse(rec)) };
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
