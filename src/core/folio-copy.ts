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

  // ---- placement warnings (each names its block by its tab label and place in the list: "<label> 2") ----
  name: (i: number, label: string) => `${label} ${i + 1}`,
  largerThanBox: (name: string, w: string, h: string) =>
    `${name} is larger than its box (${w} × ${h}), so it spills out of it. Make its box bigger, or make it smaller in its form: “Fill area” fits it to the box.`,
  offPage: (name: string) => `${name} runs off the page.`,
  nearEdge: (name: string, edge: string) => `${name} is within ${edge} of the paper’s edge, where many printers can’t print.`,
  overFooter: (name: string) => `${name} runs into the caption and check bar at the foot of the page.`,
  overlap: (a: string, b: string) => `${a} and ${b} overlap.`,
  severalSnap: (name: string) => `More than one block fills the text block; the text block ends on ${name}’s lines.`,
  severalNoSnap: 'More than one block fills the text block, and none of them can set where it ends, so it keeps its full height.',

  // ---- load notes ----
  unknownDropped: (n: number) => `Skipped ${blocks(n)} of a kind this version doesn’t know.`,
  tooMany: (max: number) => `Only the first ${max} blocks were loaded.`,
} as const;

/**
 * The Folio tab's own wording (ui/folio-page.ts): labels (filled into
 * `data-l` elements of the folio shell in index.html), stats, errors and the
 * download filename. Placeholders, to be refined.
 */
export const FOLIO_UI = {
  tab: 'Folio',
  labels: {
    title: 'Folio',
    blurb: 'One page with several blocks: set the margins, add blocks, and give each a box on the page.',
    units: 'Units',
    paper: 'Paper',
    paperSize: 'Size',
    orient: 'Orientation',
    margins: 'Margins',
    canon: 'Canon',
    equal: 'Equal',
    custom: 'Custom',
    marginAll: 'Each margin',
    top: 'Top',
    bottom: 'Bottom',
    inner: 'Inner (left)',
    outer: 'Outer (right)',
    blocks: 'Blocks',
    box: 'Box',
    anchor: 'Measured from',
    x: 'Across',
    y: 'Down',
    w: 'Width',
    h: 'Height',
    fillText: 'Fill text block',
    remove: 'Delete block',
    dlPdf: 'Download PDF',
    dlSvg: 'Download SVG',
    hint: 'The PDF prints at true size with a 50 mm / 2 in check bar at the bottom. Print at “Actual size” / 100%, not “Fit to page”. The dashed outlines show the text block and each block’s box; they are not printed.',
  },
  orients: { auto: 'Auto (portrait)', portrait: 'Portrait', landscape: 'Landscape' },
  anchors: { text: 'the text block’s top-left', page: 'the page’s top-left' },
  marginNotes: {
    canon: 'The Van de Graaf canon: top and inner margins are a ninth of the page, bottom and outer two ninths.',
    equal: 'The same margin on every side.',
    custom: 'Each margin set separately.',
  },
  add: (label: string) => `Add ${label.toLowerCase()}`,
  empty: 'No blocks yet: add one below.',
  fillsText: 'This box is the text block: it follows the margins.',
  badRect: 'A box needs a width and height more than 0, within the size of the largest paper.',
  blockError: (name: string, err: string) => `${name}: ${err}`,
  stats: (pw: string, ph: string, tw: string, th: string) => `Page <b>${pw} × ${ph}</b> · text block <b>${tw} × ${th}</b>`,
  grew: (by: string) => `bottom margin grown by ${by} to end on whole lines`,
  filename: (paper: string, n: number, ext: string) => `folio-${paper}-${n}-${n === 1 ? 'block' : 'blocks'}.${ext}`,
} as const;
