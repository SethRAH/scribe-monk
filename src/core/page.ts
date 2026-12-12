/** The page around a block: paper, orientation, scale-to-fit, and the display unit. */
import type { Box } from './block.ts';
import type { Unit } from './units.ts';

/** Paper sizes in mm, portrait (width, height). */
export const PAPERS = {
  letter: [215.9, 279.4],
  a4: [210, 297],
  legal: [215.9, 355.6],
  a3: [297, 420],
  tabloid: [279.4, 431.8],
} as const satisfies Record<string, readonly [number, number]>;

export type Paper = keyof typeof PAPERS;

/**
 * The largest paper side, mm. A rect's size is at most this and its position
 * within ± this: anything bigger can't be on any page, and would only cost
 * time to draw (a loaded file is untrusted).
 */
export const RECT_LIMIT = Math.max(...Object.values(PAPERS).flat());

/** Paper names as the page shows them (the paper select in index.html, captions). */
export const PAPER_NAMES: Readonly<Record<Paper, string>> = { letter: 'Letter', a4: 'A4', legal: 'Legal', a3: 'A3', tabloid: 'Tabloid' };
export type Orientation = 'portrait' | 'landscape';
export type OrientChoice = Orientation | 'auto';
export const ORIENTS = ['auto', 'portrait', 'landscape'] as const satisfies readonly OrientChoice[];

/** Page margin, each side, mm. */
export const MARGIN = 10;
/** Space reserved under the content for the caption + check bar, mm. */
export const FOOTER = 14;

/** Top of the footer band (caption + check bar), page mm: content must end above it. */
export const footerTop = (ph: number): number => ph - MARGIN - FOOTER;

export interface PageOptions {
  paper: Paper;
  orient: OrientChoice;
  /** Scale the content down if it doesn't fit. */
  fit: boolean;
}

/** Page-level settings, saved with the block's params. */
export interface PageSettings extends PageOptions {
  /** Display unit for every length on the page and in the block's form. */
  unit: Unit;
}

export const PAGE_KEYS = ['unit', 'paper', 'orient', 'fit'] as const satisfies readonly (keyof PageSettings)[];

/** Owner decision: inches + Letter. */
export const PAGE_DEFAULTS: Readonly<PageSettings> = { unit: 'in', paper: 'letter', orient: 'auto', fit: false };

export interface Layout {
  /** Content (grid) size, mm. */
  gw: number;
  gh: number;
  /** Page size after orientation, mm. */
  pw: number;
  ph: number;
  orient: Orientation;
  /** Printable area for the content, mm. */
  availW: number;
  availH: number;
  tooBig: boolean;
  /** Content scale factor (1 unless `fit` and too big). */
  scale: number;
  /** Drawn content size, mm. */
  dw: number;
  dh: number;
  /** Top-left of the drawn content on the page, mm. */
  ox: number;
  oy: number;
}

/** Page size after orientation and the printable area for the content, mm. */
export function printableArea(paper: Paper, orient: Orientation): { pw: number; ph: number; availW: number; availH: number } {
  let [pw, ph]: [number, number] = [...PAPERS[paper]];
  if (orient === 'landscape') [pw, ph] = [ph, pw];
  return { pw, ph, availW: pw - 2 * MARGIN, availH: ph - 2 * MARGIN - FOOTER };
}

/** The orientation for content of size w×h: under 'auto', wider than tall → landscape. */
export const orientFor = (choice: OrientChoice, w: number, h: number): Orientation =>
  choice === 'auto' ? (w > h ? 'landscape' : 'portrait') : choice;

/** The printable area of the page that content of this size would be placed on, mm. */
export function printableBox(page: Pick<PageOptions, 'paper' | 'orient'>, content: Box): Box {
  const { availW, availH } = printableArea(page.paper, orientFor(page.orient, content.w, content.h));
  return { w: availW, h: availH };
}

/**
 * The page as a fill block sees it: 'auto' orientation is portrait (a fill
 * block has no shape of its own to choose by), and never scaled to fit (a
 * block that fills the page is measured to print true size).
 */
export const fillPage = (page: PageOptions): PageOptions & { orient: Orientation } => ({
  paper: page.paper,
  orient: page.orient === 'auto' ? 'portrait' : page.orient,
  fit: false,
});

/** The box a fill block gets on its own page: the printable area under `fillPage`, mm. */
export function fillBox(page: PageOptions): Box {
  const { paper, orient } = fillPage(page);
  const { availW, availH } = printableArea(paper, orient);
  return { w: availW, h: availH };
}

/** Place content of size gw×gh (mm) on a page: centred horizontally, centred in the area above the footer. */
export function layout(page: PageOptions, gw: number, gh: number): Layout {
  const orient = orientFor(page.orient, gw, gh);
  const { pw, ph, availW, availH } = printableArea(page.paper, orient);
  const tooBig = gw > availW + 1e-6 || gh > availH + 1e-6;
  let scale = 1;
  if (tooBig && page.fit) scale = Math.min(availW / gw, availH / gh);
  const dw = gw * scale;
  const dh = gh * scale;
  const ox = (pw - dw) / 2;
  const oy = MARGIN + Math.max(0, (availH - dh) / 2);
  return { gw, gh, pw, ph, orient, availW, availH, tooBig, scale, dw, dh, ox, oy };
}
