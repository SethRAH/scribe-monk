/**
 * The plait block's wording: heading, validation errors, the too-big
 * warning, its stats part and the live notes beside the sizing and cord
 * controls. Static labels are in index.html (template#form-plait).
 */
import { fmtU, type Unit } from './units.ts';

const pct = (r: number): number => Math.round(r * 100);

export const PLAIT_COPY = {
  /** The form's fill button, by where the form is (FormContext.place). */
  fillArea: { page: 'Fill printable area', folio: 'Fill this block’s box' },
  // ---- page heading and hint ----
  tab: 'Plait grid',
  title: 'Celtic plait grid',
  blurb: 'Printable blocking-out grid: clipped tile corners and centre rhombuses shaded, cords left clear.',
  hint: 'Cords cross at the midpoint of every tile edge.',

  // ---- validation (tile-mode wording matches the prototype) ----
  tileSizePositive: 'Tile width and height must be greater than zero.',
  countsRange: 'Tiles across and down must be whole numbers from 1 to 200.',
  areaSizePositive: 'Area width and height must be greater than zero.',
  tileSizeOutOfRange: 'This tile is too small or too large to draw — change the tile width or height.',
  areaTileOutOfRange: 'These tiles come out too small or too large to draw — change the area size or tiles across.',
  colsRange: 'Tiles across must be a whole number from 1 to 200.',
  cordNegative: 'Cord thickness can’t be negative.',
  cordRatioRange: 'Cord thickness must be from 0% to 98% of cord + gap.',
  cordTooThick: (maxCordMm: number, unit: Unit) =>
    `Cord is too thick for this tile — the gaps vanish at ${fmtU(maxCordMm, unit)}.`,
  cordTooThickArea: (maxCordMm: number, unit: Unit) =>
    `Cord is too thick for these tiles — the gaps vanish at ${fmtU(maxCordMm, unit)}. Use a thinner cord, a larger area or fewer tiles across.`,

  // ---- warnings ----
  tooBig: (availW: string, availH: string) =>
    `The grid is larger than the printable area (${availW} × ${availH}). Reduce tiles, pick bigger paper, or tick “Scale down to fit”.`,
  tooBigArea: (availW: string, availH: string) =>
    `The area is larger than the page’s printable area (${availW} × ${availH}). Make the area smaller, pick bigger paper, tick “Scale down to fit”, or press “Fill printable area”.`,

  // ---- stats and live notes ----
  grid: (gw: string, gh: string) => `Grid <b>${gw} × ${gh}</b>`,
  /** Cord ratio = cord ÷ (cord + gap); shown with the live thickness. */
  cordShare: (ratio: number, cordMm: number, unit: Unit) =>
    `Cord ${pct(ratio)}% · gap ${100 - pct(ratio)}% (cord ${fmtU(cordMm, unit)} thick)`,
  gridHeightVsArea: (gh: string, areaH: string) =>
    `Square tiles make the grid ${gh} tall (area: ${areaH}). To match, change the area height or tiles across, or untick “Keep tiles square”.`,
  tileAspect: (tw: number, th: number) => `Tile proportions 1 : ${+(th / tw).toFixed(3)} (width : height)`,
} as const;
