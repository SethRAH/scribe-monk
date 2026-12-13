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
  noRoom: 'The margins leave no room for the text block. Make them smaller.',
  bottomOverFooter: (minMm: number, unit: Unit) =>
    `The bottom margin must be at least ${fmtU(minMm, unit)}, so the text block ends above the caption and check bar.`,

  // ---- placement warnings (each names its block by its tab label and place in the list: "<label> 2") ----
  name: (i: number, label: string) => `${label} ${i + 1}`,
  largerThanBox: (name: string, w: string, h: string) =>
    `${name} is larger than its box (${w} × ${h}), so it spills out of it. Make the box bigger, or make the block smaller in its own settings.`,
  offPage: (name: string) => `${name} runs off the page. Move it in, or make it smaller.`,
  nearEdge: (name: string, edge: string) =>
    `${name} is within ${edge} of the paper’s edge, where many printers can’t print. Move it further in.`,
  overFooter: (name: string) => `${name} runs into the caption and check bar at the foot of the page. Move it up, or make it shorter.`,
  hidden: (name: string) => `${name} is completely hidden by the blocks above it. Move it up a layer, or move it or the blocks above it.`,
  overlap: (a: string, b: string) => `${a} and ${b} overlap. If you didn’t mean them to, move or resize one.`,
  // ---- placing (a block sized to the lines of a block below it) ----
  placeBelow: (name: string, lines: string) =>
    `${name} is below ${lines} in the layers, so it isn’t sized to those lines. Move ${name} up a layer until it is above ${lines}.`,
  placeFree: (name: string) =>
    `${name} isn’t over any ruled lines, so it stays where you put its box. To size it to the lines, move its box over a block with ruled lines.`,
  placeUnusable: (name: string, lines: string) =>
    `${lines}, under ${name}, has no ruled lines to size it to, so ${name} stays where you put its box. Fix ${lines}’s settings, or make its box taller.`,
  placeUnfit: (name: string) =>
    `${name} would be too large if sized to the lines under it, so it stays where you put its box. Make it narrower, or have it span fewer lines.`,
  placeCovered: (mid: string, name: string, lines: string) =>
    `${mid} lies between ${name} and the lines it follows (${lines}), and covers those lines where ${name} sits. Move ${mid} down a layer until it is below ${lines}, or move it away.`,
  blockSays: (name: string, what: string) => `${name}: ${what}`,
  severalSnap: (name: string) =>
    `More than one block fills the text block; the text block ends on ${name}’s lines. To change that, give the others a box of their own.`,
  severalNoSnap:
    'More than one block fills the text block, and none of them can set where it ends, so it keeps its full height. To change that, give the others a box of their own.',

  // ---- load notes ----
  unknownDropped: (n: number) => `Skipped ${blocks(n)} of a kind this version doesn’t know.`,
  fieldsReset: (n: number) =>
    `${n === 1 ? 'One setting' : `${n} settings`} couldn’t be used and ${n === 1 ? 'was' : 'were'} set back to the default. Check the margins and each block’s box.`,
  tooMany: (max: number) => `Only the first ${max} blocks were kept: a folio holds at most ${max}.`,
} as const;

/**
 * The Folio tab's own wording (ui/folio-page.ts): labels (filled into
 * `data-l` elements of the folio shell in index.html), stats, errors and the
 * download filename.
 */
export const FOLIO_UI = {
  tab: 'Folio',
  labels: {
    title: 'Folio',
    blurb: 'Several blocks on one page. Set the margins, add blocks, and give each one a box on the page.',
    units: 'Units',
    paper: 'Paper',
    paperSize: 'Size',
    orient: 'Orientation',
    margins: 'Margins',
    canon: 'Canon',
    equal: 'Equal',
    custom: 'Custom',
    marginAll: 'All sides',
    top: 'Top',
    bottom: 'Bottom',
    inner: 'Inner (left)',
    outer: 'Outer (right)',
    blocks: 'Blocks',
    layersNote: 'Top layer first: it is drawn last, over the blocks below it. Where blocks overlap, the upper one hides what is under it.',
    moveUp: 'Move up a layer',
    moveDown: 'Move down a layer',
    box: 'Box',
    anchor: 'Measured from',
    x: 'From left',
    y: 'From top',
    w: 'Width',
    h: 'Height',
    fillText: 'Fill text block',
    remove: 'Delete block',
    dlPdf: 'Download PDF',
    dlSvg: 'Download SVG',
    saveFile: 'Save folio file',
    openFile: 'Open folio file',
    hint: 'The PDF prints at true size with a 50 mm / 2 in check bar at the bottom. Print at “Actual size” / 100%, not “Fit to page”. The outlines show the text block (dashed) and each block’s box; they are not printed. Blocks are layers: the list shows the top one first, and “Move up a layer” / “Move down a layer” change the order. The folio is saved in this browser whenever it has no errors; “Save folio file” keeps a copy wherever you choose.',
  },
  orients: { auto: 'Auto (portrait)', portrait: 'Portrait', landscape: 'Landscape' },
  anchors: { text: 'Top-left of the text block', page: 'Top-left of the page' },
  marginNotes: {
    canon:
      'Van de Graaf’s canon: the top margin is 1/9 of the page height and the inner margin 1/9 of its width; the bottom and outer margins are twice those. A single sheet is treated as a right-hand page, so the inner margin is on the left.',
    equal: 'The same margin on all four sides.',
    custom: 'Set each margin yourself.',
  },
  add: (label: string) => `Add ${label.toLowerCase()}`,
  empty: 'No blocks yet. Add one below.',
  /** The block list's accessible name. */
  listName: 'Blocks, top layer first',
  // ---- announced in the status line (a polite live region) ----
  /** Spoken after a move: the old name, then the new one (names count from the bottom) and its place from the top. */
  moved: (was: string, dir: 'up' | 'down', now: string, pos: number, n: number) =>
    `${was} moved ${dir} a layer. It’s now ${now}, ${pos === 1 ? 'the top layer' : pos === n ? 'the bottom layer' : `${pos} of ${n} from the top`}.`,
  /** Spoken after an add: the new block is the top layer and selected (focus stays on the add button, so nothing else says so). */
  added: (name: string) => `${name} added as the top layer and selected.`,
  /** Spoken after a delete: the deleted block's name, the one now selected (names below it were renumbered), and how many are left. */
  deleted: (name: string, now: string | null, left: number) =>
    [`${name} deleted.`, ...(now ? [`${now} is now selected.`] : []), left === 0 ? 'No blocks left.' : `${left} ${left === 1 ? 'block' : 'blocks'} left.`].join(' '),
  /** A block that sizes itself to ruled lines below it (`inFolio.place`), by what it does now. */
  follows: (lines: string) => `Follows ${lines}: its size and place come from those ruled lines.`,
  free: 'Free: it stays where you put its box.',
  /** Spoken when an edit of the block (its form, as Free, or its rect or anchor) changes what it follows: the note's news. */
  placeNow: (name: string, lines: string | null) =>
    lines ? `${name} now follows ${lines}.` : `${name} is now free: it stays where you put its box.`,
  looksIn:
    'This box is where it looks for ruled lines: put it over the lines it should sit on, and it takes its size from them. Turn on Free to keep it at this box instead.',
  /** Why Fill text block is off for a block that sizes itself to ruled lines (beside the button, and its description). */
  noFillText: 'Fill text block is off for this block: it takes its size from the ruled lines under it.',
  fillsText: 'This block fills the text block and moves with the margins. Type a position or size to place it yourself.',
  badRect:
    'That box can’t be used: width and height must be more than 0, and no value can be larger than the largest paper. The block stays where it was until it’s fixed.',
  blockError: (name: string, err: string) => `${name}: ${err}`,
  stats: (pw: string, ph: string, tw: string, th: string) => `Page <b>${pw} × ${ph}</b> · text block <b>${tw} × ${th}</b>`,
  grew: (by: string) => `bottom margin grown by ${by} to end on whole lines`,
  // ---- folio files (Save / Open folio file) ----
  fileProblems: {
    tooBig: (maxKb: number) => `That file is too big to be a folio file (over ${maxKb} KB), so it wasn’t opened. Nothing changed.`,
    notJson: 'That file isn’t a folio file, or it’s damaged, so it wasn’t opened. Nothing changed. Choose a file made with “Save folio file”.',
    notFolio:
      'That file isn’t a folio file, or it was saved by a newer version of this site, so it wasn’t opened. Nothing changed. Choose a file made with “Save folio file”.',
    unreadable: 'That file couldn’t be read, so it wasn’t opened. Nothing changed. Try again, or choose another copy.',
  },
  /** A folio file keeps no paper, orientation or units: it is laid out on the page settings here. */
  /** Asked before an opened file replaces a folio that has blocks (window.confirm). */
  confirmReplace: (n: number, name: string) =>
    `Replace the ${n === 1 ? 'block' : `${n} blocks`} on this page with the folio in ${name}? This can’t be undone.`,
  opened: (name: string) => `Opened ${name}. It uses the paper, orientation and units set here.`,
  filename: (paper: string, n: number, ext: string) => `folio-${paper}-${n}-${n === 1 ? 'block' : 'blocks'}.${ext}`,
} as const;
