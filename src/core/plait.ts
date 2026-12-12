import { gray, lineSegs, polygonSegs, rectSegs, type RGB, type Shape } from './draw.ts';
import { clipRect, EPS, type Polygon, type Pt } from './geom.ts';
import type { CoverRect, Hidden } from './hide.ts';

/** Plait grid parameters, all lengths in mm. */
export interface PlaitParams {
  /** Tile width. */
  tw: number;
  /** Tile height. */
  th: number;
  /** Tiles across. */
  cols: number;
  /** Tiles down. */
  rows: number;
  /** Cord thickness, measured perpendicular to the cord. */
  cord: number;
}

/**
 * Cords follow the lines joining tile-edge midpoints. The thickest cord a
 * W×H tile can carry before the gaps vanish is the distance from a tile
 * centre to such a line, doubled: 1/√(1/W² + 1/H²).
 */
export function maxCord(W: number, H: number): number {
  const m = 1 / Math.sqrt(1 / (W * W) + 1 / (H * H));
  // Same value, rearranged, where 1/W² overflows or underflows (sides beyond ~1e±154 mm).
  // Normal sizes never reach this branch, so their results are unchanged.
  return Number.isFinite(m) && m > 0 ? m : W / Math.hypot(1, W / H);
}

/** Overall grid size in mm. */
export function gridSize(p: PlaitParams): { gw: number; gh: number } {
  return { gw: p.tw * p.cols, gh: p.th * p.rows };
}

/** One gap and where it sits: on tile (i, j)'s centre, or on grid corner (i, j) (between tiles i−1, i and rows j−1, j). */
interface Gap {
  poly: Polygon;
  at: 'centre' | 'corner';
  i: number;
  j: number;
}

/** Gap half-diagonals (0.5−e)·W and (0.5−e)·H. */
function gapHalves(p: PlaitParams): { a: number; b: number } {
  const W = p.tw;
  const H = p.th;
  const e = (p.cord / 2) * Math.sqrt(1 / (W * W) + 1 / (H * H));
  return { a: (0.5 - e) * W, b: (0.5 - e) * H };
}

function gapList(p: PlaitParams): Gap[] {
  const W = p.tw;
  const H = p.th;
  const { gw, gh } = gridSize(p);
  const { a, b } = gapHalves(p);
  const gaps: Gap[] = [];
  if (a <= 0 || b <= 0) return gaps;
  const add = (cx: number, cy: number, at: Gap['at'], i: number, j: number) => {
    const poly = clipRect(
      [
        [cx, cy - b],
        [cx + a, cy],
        [cx, cy + b],
        [cx - a, cy],
      ],
      0,
      0,
      gw,
      gh,
    );
    if (poly.length) gaps.push({ poly, at, i, j });
  };
  for (let j = 0; j < p.rows; j++) for (let i = 0; i < p.cols; i++) add((i + 0.5) * W, (j + 0.5) * H, 'centre', i, j);
  for (let j = 0; j <= p.rows; j++) for (let i = 0; i <= p.cols; i++) add(i * W, j * H, 'corner', i, j);
  return gaps;
}

/**
 * The shaded gaps between cords. Every gap is a rhombus centred on a tile
 * centre or a tile corner with half-diagonals (0.5−e)·W and (0.5−e)·H,
 * clipped to the grid rectangle. Order: tile centres row by row, then
 * corners row by row (matches the prototype).
 */
export function buildGaps(p: PlaitParams): Polygon[] {
  return gapList(p).map((g) => g.poly);
}

// ---------- display list ----------


export interface PlaitStyle {
  /** Grey level 0–255 for the gaps, or null for no fill. */
  shade: number | null;
  /** Outline the gaps. */
  outline: boolean;
  /** Dashed tile lines + a solid grid border. */
  tiles: boolean;
}

export const GAP_STROKE: RGB = [34, 34, 34];
export const GAP_STROKE_WIDTH = 0.25;
export const TILE_STROKE: RGB = [122, 156, 198];

/** The plait grid as shapes in local mm, origin at the grid's top-left. */
export function plaitShapes(p: PlaitParams, style: PlaitStyle): Shape[] {
  const { gw, gh } = gridSize(p);
  const shapes: Shape[] = [];
  const fill = style.shade === null ? null : gray(style.shade);
  const stroke = style.outline ? GAP_STROKE : null;
  const gaps = buildGaps(p);
  if ((fill || stroke) && gaps.length) {
    shapes.push({
      kind: 'path',
      segs: polygonSegs(gaps),
      style: { fill, stroke, width: GAP_STROKE_WIDTH, join: 'miter' },
    });
  }
  if (style.tiles) {
    const lines: [number, number, number, number][] = [];
    for (let i = 1; i < p.cols; i++) lines.push([i * p.tw, 0, i * p.tw, gh]);
    for (let j = 1; j < p.rows; j++) lines.push([0, j * p.th, gw, j * p.th]);
    if (lines.length) {
      shapes.push({
        kind: 'path',
        segs: lineSegs(lines),
        style: { fill: null, stroke: TILE_STROKE, width: 0.2, dash: [1, 1] },
      });
    }
    shapes.push({ kind: 'path', segs: rectSegs(0, 0, gw, gh), style: { fill: null, stroke: TILE_STROKE, width: 0.25 } });
  }
  return shapes;
}

// ---------- hiding under covers (folio layers) ----------

/**
 * A cover hides a tile when it overlaps it by more than this in both
 * directions, mm (owner decision; compared with EPS, so exactly 0.5 mm never
 * hides): slivers are ignored. A cover reaching right across a tile counts
 * whatever the tile's size.
 */
export const HIDE_MIN_OVERLAP = 0.5;

/** Which tiles the covers hide, row-major (`j * cols + i`); null when none. */
export function hiddenTiles(p: PlaitParams, covers: readonly CoverRect[]): Uint8Array | null {
  let any = false;
  const hidden = new Uint8Array(p.cols * p.rows);
  const enough = (lo: number, hi: number, c0: number, c1: number): boolean => {
    const ov = Math.min(hi, c1) - Math.max(lo, c0);
    // More than 0.5 mm, beyond float noise (a cover moved into box mm can gain ~1e-15): exactly 0.5 never hides.
    return ov > HIDE_MIN_OVERLAP + EPS || (ov > EPS && c0 <= lo + EPS && c1 >= hi - EPS);
  };
  for (const c of covers) {
    // Only the tiles in the cover's index range (floor/ceil), never the whole grid.
    const i0 = Math.max(0, Math.floor(c.x / p.tw));
    const i1 = Math.min(p.cols - 1, Math.ceil((c.x + c.w) / p.tw) - 1);
    const j0 = Math.max(0, Math.floor(c.y / p.th));
    const j1 = Math.min(p.rows - 1, Math.ceil((c.y + c.h) / p.th) - 1);
    for (let j = j0; j <= j1; j++) {
      if (!enough(j * p.th, (j + 1) * p.th, c.y, c.y + c.h)) continue;
      for (let i = i0; i <= i1; i++)
        if (enough(i * p.tw, (i + 1) * p.tw, c.x, c.x + c.w)) {
          hidden[j * p.cols + i] = 1;
          any = true;
        }
    }
  }
  return any ? hidden : null;
}

/**
 * A corner gap rebuilt from the quadrants whose tiles are visible: 3 → one
 * non-convex pentagon, 2 adjacent or 1 → one convex piece, 2 diagonal → two
 * triangles (never a bow-tie), 0 → none. Same winding as the whole rhombus.
 */
function cornerPieces(cx: number, cy: number, a: number, b: number, vis: readonly boolean[]): Polygon[] {
  // Rhombus vertices clockwise (y down) from the top; quadrant k lies between vertex k and k+1: TR, BR, BL, TL.
  const v: Pt[] = [
    [cx, cy - b],
    [cx + a, cy],
    [cx, cy + b],
    [cx - a, cy],
  ];
  const out: Polygon[] = [];
  for (let k = 0; k < 4; k++) {
    if (!vis[k] || vis[(k + 3) % 4]) continue; // start of a run of visible quadrants
    let n = 0;
    while (n < 4 && vis[(k + n) % 4]) n++;
    const pts: Pt[] = [];
    for (let m = 0; m <= n; m++) pts.push(v[(k + m) % 4]!);
    // Two quadrants: the centre lies on the line between the run's ends, so it is left out.
    out.push(n === 2 ? pts : [[cx, cy], ...pts]);
  }
  return out;
}

/** Closed rings around the visible tiles (outer outline and one per hole), corners only, in grid vertex units. */
function visibleRings(cols: number, rows: number, visible: (i: number, j: number) => boolean): Pt[][] {
  const key = (x: number, y: number) => y * (cols + 1) + x;
  // Directed boundary edges with the visible tile on their right (y down), by start vertex.
  const out = new Map<number, [number, number, number, number][]>();
  const edge = (x0: number, y0: number, x1: number, y1: number) => {
    const k = key(x0, y0);
    const list = out.get(k);
    if (list) list.push([x0, y0, x1, y1]);
    else out.set(k, [[x0, y0, x1, y1]]);
  };
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < cols; i++) {
      if (!visible(i, j)) continue;
      if (!visible(i, j - 1)) edge(i, j, i + 1, j);
      if (!visible(i + 1, j)) edge(i + 1, j, i + 1, j + 1);
      if (!visible(i, j + 1)) edge(i + 1, j + 1, i, j + 1);
      if (!visible(i - 1, j)) edge(i, j + 1, i, j);
    }
  const rings: Pt[][] = [];
  const take = (x: number, y: number, dx: number, dy: number): [number, number, number, number] | undefined => {
    const list = out.get(key(x, y));
    if (!list?.length) return undefined;
    // Where two rings touch at a corner, turn right, so each stays a simple ring.
    let at = list.findIndex((e) => e[2] - e[0] === -dy && e[3] - e[1] === dx);
    if (at < 0) at = 0;
    const [e] = list.splice(at, 1);
    if (!list.length) out.delete(key(x, y));
    return e;
  };
  for (const startKey of [...out.keys()]) {
    for (let list = out.get(startKey); list?.length; list = out.get(startKey)) {
      const first = list.shift()!;
      if (!list.length) out.delete(startKey);
      const pts: Pt[] = [];
      // Follow the edges until the ring is back at its start.
      for (let e: [number, number, number, number] | undefined = first; e; ) {
        pts.push([e[0], e[1]]);
        if (e[2] === first[0] && e[3] === first[1]) break;
        e = take(e[2], e[3], e[2] - e[0], e[3] - e[1]);
      }
      // Corners only: drop vertices where the direction doesn't change.
      const n = pts.length;
      const ring = pts.filter((q, m) => {
        const prev = pts[(m + n - 1) % n]!;
        const next = pts[(m + 1) % n]!;
        return (q[0] - prev[0]) * (next[1] - q[1]) - (q[1] - prev[1]) * (next[0] - q[0]) !== 0;
      });
      if (ring.length >= 3) rings.push(ring);
    }
  }
  return rings;
}

/** Runs of consecutive k in [0, n) where `on(k)`, as [start, end) pairs. */
function runs(n: number, on: (k: number) => boolean): [number, number][] {
  const out: [number, number][] = [];
  let start = -1;
  for (let k = 0; k <= n; k++) {
    if (k < n && on(k)) {
      if (start < 0) start = k;
    } else if (start >= 0) {
      out.push([start, k]);
      start = -1;
    }
  }
  return out;
}

/**
 * The plait with whole tiles hidden under the covers (box mm = grid mm):
 * nothing is drawn inside a hidden tile. Centre gaps of hidden tiles go;
 * corner gaps next to one are rebuilt from their visible quadrants (the
 * others keep their objects); dashed tile lines run only between two
 * visible tiles, in maximal runs; the border traces the visible tiles'
 * outline, holes included. Null when no tile is hidden: nothing is built,
 * and the caller keeps `plaitShapes` as they are.
 */
export function plaitHide(p: PlaitParams, style: PlaitStyle, covers: readonly CoverRect[]): Hidden | null {
  const hidden = hiddenTiles(p, covers);
  if (!hidden) return null;
  const { cols, rows, tw, th } = p;
  const visible = (i: number, j: number): boolean => i >= 0 && j >= 0 && i < cols && j < rows && !hidden[j * cols + i];
  const exists = (i: number, j: number): boolean => i >= 0 && j >= 0 && i < cols && j < rows;
  const all = hidden.every((h) => h === 1);
  const shapes: Shape[] = [];

  const fill = style.shade === null ? null : gray(style.shade);
  const stroke = style.outline ? GAP_STROKE : null;
  if (fill || stroke) {
    const { a, b } = gapHalves(p);
    const gaps: Polygon[] = [];
    for (const g of gapList(p)) {
      if (g.at === 'centre') {
        if (visible(g.i, g.j)) gaps.push(g.poly);
        continue;
      }
      // Quadrant tiles: TR, BR, BL, TL.
      const q: [number, number][] = [
        [g.i, g.j - 1],
        [g.i, g.j],
        [g.i - 1, g.j],
        [g.i - 1, g.j - 1],
      ];
      if (q.every(([i, j]) => !exists(i, j) || visible(i, j))) gaps.push(g.poly);
      else gaps.push(...cornerPieces(g.i * tw, g.j * th, a, b, q.map(([i, j]) => visible(i, j))));
    }
    if (gaps.length) shapes.push({ kind: 'path', segs: polygonSegs(gaps), style: { fill, stroke, width: GAP_STROKE_WIDTH, join: 'miter' } });
  }
  if (style.tiles && !all) {
    const lines: [number, number, number, number][] = [];
    for (let i = 1; i < cols; i++)
      for (const [j0, j1] of runs(rows, (j) => visible(i - 1, j) && visible(i, j))) lines.push([i * tw, j0 * th, i * tw, j1 * th]);
    for (let j = 1; j < rows; j++)
      for (const [i0, i1] of runs(cols, (i) => visible(i, j - 1) && visible(i, j))) lines.push([i0 * tw, j * th, i1 * tw, j * th]);
    if (lines.length) shapes.push({ kind: 'path', segs: lineSegs(lines), style: { fill: null, stroke: TILE_STROKE, width: 0.2, dash: [1, 1] } });
    const rings = visibleRings(cols, rows, visible).map((r) => r.map(([x, y]): Pt => [x * tw, y * th]));
    shapes.push({ kind: 'path', segs: polygonSegs(rings), style: { fill: null, stroke: TILE_STROKE, width: 0.25, join: 'miter' } });
  }
  return { shapes, all };
}
