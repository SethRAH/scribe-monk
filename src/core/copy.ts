/**
 * On-screen wording that the code builds: errors, warnings, stats and the
 * live notes beside the sizing and cord controls. Static labels (fieldset
 * legends, button and checkbox text) are in index.html. The PDF caption and
 * filename are in decorations.ts.
 */
import { fmtU, type Unit } from './units.ts';

const pct = (r: number): number => Math.round(r * 100);

export const COPY = {
  // ---- validation (tile-mode wording matches the prototype) ----
  tileSizePositive: 'Tile width and height must be greater than zero.',
  countsRange: 'Tiles across and down must be whole numbers from 1 to 200.',
  areaSizePositive: 'Area width and height must be greater than zero.',
  colsRange: 'Tiles across must be a whole number from 1 to 200.',
  cordNegative: 'Cord thickness can’t be negative.',
  cordRatioRange: 'Cord share must be from 0% to 98%.',
  cordTooThick: (maxCordMm: number, unit: Unit) =>
    `Cord is too thick for this tile — the gaps vanish at ${fmtU(maxCordMm, unit)}.`,
  cordTooThickArea: (maxCordMm: number, unit: Unit) =>
    `Cord is too thick for these tiles — the gaps vanish at ${fmtU(maxCordMm, unit)}. Use a thinner cord, a bigger area or fewer tiles.`,

  // ---- warnings ----
  scaledToFit: (scale: number) =>
    `Too big for one page — the PDF is scaled to ${(scale * 100).toFixed(1)}%. The check bar stays true size so you can tell.`,
  tooBig: (availW: string, availH: string) =>
    `The grid is larger than the printable area (${availW} × ${availH}). Reduce tiles, pick bigger paper, or tick “Scale down to fit”.`,
  tooBigArea: (availW: string, availH: string) =>
    `The area is larger than the printable area (${availW} × ${availH}). Make the area smaller, pick bigger paper, tick “Scale down to fit”, or use “Fill printable area”.`,

  // ---- stats and live notes ----
  stats: (gw: string, gh: string, orient: string) => `Grid <b>${gw} × ${gh}</b> · page ${orient}`,
  /** Cord ratio = cord ÷ (cord + gap); shown with the live thickness. */
  cordShare: (ratio: number, cordMm: number, unit: Unit) =>
    `cord ${pct(ratio)}% · gap ${100 - pct(ratio)}% · ${fmtU(cordMm, unit)} thick`,
  gridHeightVsArea: (gh: string, areaH: string) => `Grid height ${gh} (area height ${areaH})`,
  tileAspect: (tw: number, th: number) => `Tile aspect 1 : ${+(th / tw).toFixed(3)} (width : height)`,

  // ---- downloads ----
  saved: (name: string) => `Saved ${name}`,
  pdfLibFailed: 'The PDF library didn’t load. Try the SVG instead.',
  saveFailed: 'Couldn’t save the file here.',
} as const;
