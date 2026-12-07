/**
 * The folio's own wording (core/folio.ts): margin errors, placement warnings,
 * load notes and the footer caption. Generic: it never names a block, only
 * the label a block gives itself (`tab`). Warnings and notes are shown as
 * text (textContent), never as HTML.
 */
import { fmtU, type Unit } from './units.ts';

/** "1 block", "3 blocks". */
const blocks = (n: number): string => `${n} ${n === 1 ? 'block' : 'blocks'}`;

export const FOLIO_COPY = {
  // ---- footer caption ----
  canon: 'canon margins',
  equal: (mm: number, unit: Unit) => `margins ${fmtU(mm, unit)}`,
  custom: 'custom margins',
  caption: (paper: string, margins: string, n: number) => `Folio  ·  ${paper}  ·  ${margins}  ·  ${blocks(n)}`,

  // ---- margin errors ----
  marginRange: 'Margins must be 0 or more.',
  noRoom: 'The margins leave no room for the text block.',
  bottomOverFooter: (minMm: number, unit: Unit) =>
    `The bottom margin must be at least ${fmtU(minMm, unit)}, so the text block ends above the caption and check bar.`,

  // ---- placement warnings (each names its block: "Block 2 (<its tab label>)") ----
  name: (i: number, label: string) => `Block ${i + 1} (${label})`,
  largerThanBox: (name: string, w: string, h: string) =>
    `${name} is larger than its box (${w} × ${h}). It is drawn at its own size; make it smaller or the box bigger.`,
  offPage: (name: string) => `${name} runs off the page.`,
  nearEdge: (name: string, edge: string) => `${name} is within ${edge} of the paper’s edge, where many printers can’t print.`,
  overFooter: (name: string) => `${name} runs into the caption and check bar at the foot of the page.`,
  overlap: (a: string, b: string) => `${a} and ${b} overlap.`,
  severalSnap: (name: string) => `More than one block fills the text block; the text block ends on ${name}’s lines.`,

  // ---- load notes ----
  unknownDropped: (n: number) => `Skipped ${blocks(n)} of a kind this version doesn’t know.`,
  tooMany: (max: number) => `Only the first ${max} blocks were loaded.`,
} as const;
