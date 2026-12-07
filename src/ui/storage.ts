import type { BlockType } from '../core/block.ts';
import { parseRecord, serializeRecord, storageKey, type Saved } from '../core/record.ts';

export function loadRecord<P>(block: BlockType<P>): Saved<P> {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(storageKey(block));
  } catch {
    /* storage blocked: use defaults */
  }
  return parseRecord(block, raw);
}

export function saveRecord<P>(block: BlockType<P>, saved: Saved<P>): void {
  try {
    localStorage.setItem(storageKey(block), serializeRecord(block, saved));
  } catch {
    /* storage blocked or full: settings just won't persist */
  }
}
