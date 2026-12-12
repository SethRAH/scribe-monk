/**
 * Hiding by covers, as pure geometry (no clip paths): the folio's layers
 * (core/folio.ts). A cover is an upper block's rectangle in a lower block's
 * box mm; whatever of the lower block lies under it is not drawn.
 *
 * `cutShapes` is the generic cut: every straight segment of every path is
 * split at the covers' edges and the pieces inside a cover are dropped; text
 * whose anchor point (its x, y) is inside a cover is dropped. Blocks use it for their
 * `inFolio.hide` (core/block.ts) when they have nothing better to do.
 * Generic: it never names a block.
 *
 * Only straight segments (M, L, Z) are cut. A path with a curve (C) is never
 * cut: it is kept whole, as it is (no block draws curves today; a block that
 * does must hide them itself). A filled straight path is not cut either: it
 * is dropped when every point is inside one cover (then all of it is, the
 * cover being convex), else kept whole.
 */
import type { PathShape, PathStyle, Seg, Shape } from './draw.ts';

/** A rectangle in a block's box mm: top-left x, y and size. */
export interface CoverRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** What is left of a block under its covers. */
export interface Hidden {
  /** The block's shapes with everything under the covers removed, box mm. */
  shapes: Shape[];
  /** Nothing of the block is left visible (for the "completely hidden" warning). */
  all: boolean;
}

/** Tolerance, mm (floating point only): a segment lying on a cover's edge is kept. */
const EPS = 1e-9;

/** Is the point strictly inside the cover (more than EPS from every edge)? */
export const insideCover = (c: CoverRect, x: number, y: number): boolean =>
  x > c.x + EPS && x < c.x + c.w - EPS && y > c.y + EPS && y < c.y + c.h - EPS;

/**
 * The part of the segment a→b inside the rectangle, as parameters t0 < t1 on
 * [0, 1] (Liang–Barsky), or null when none of it is.
 */
function clipT(ax: number, ay: number, bx: number, by: number, x0: number, y0: number, x1: number, y1: number): [number, number] | null {
  const dx = bx - ax;
  const dy = by - ay;
  let t0 = 0;
  let t1 = 1;
  const edges: [number, number][] = [
    [-dx, ax - x0],
    [dx, x1 - ax],
    [-dy, ay - y0],
    [dy, y1 - ay],
  ];
  for (const [p, q] of edges) {
    if (p === 0) {
      if (q < 0) return null;
      continue;
    }
    const t = q / p;
    if (p < 0) t0 = Math.max(t0, t);
    else t1 = Math.min(t1, t);
    if (t0 > t1) return null;
  }
  return t0 < t1 ? [t0, t1] : null;
}

/**
 * The visible pieces of segment a→b as parameter intervals on [0, 1], or
 * null when no cover touches its interior (the segment is drawn as it is).
 * A segment hidden only where it passes strictly inside a cover; the cut
 * ends sit exactly on the cover's edges.
 */
export function visibleIntervals(ax: number, ay: number, bx: number, by: number, covers: readonly CoverRect[]): [number, number][] | null {
  const hidden: [number, number][] = [];
  for (const c of covers) {
    // Strictly inside (shrunk by EPS) decides whether it hides; the exact rectangle places the cut.
    if (!clipT(ax, ay, bx, by, c.x + EPS, c.y + EPS, c.x + c.w - EPS, c.y + c.h - EPS)) continue;
    const t = clipT(ax, ay, bx, by, c.x, c.y, c.x + c.w, c.y + c.h);
    if (t) hidden.push(t);
  }
  if (!hidden.length) return null;
  hidden.sort((p, q) => p[0] - q[0]);
  const len = Math.hypot(bx - ax, by - ay);
  const out: [number, number][] = [];
  let at = 0;
  for (const [t0, t1] of hidden) {
    if ((t0 - at) * len > EPS) out.push([at, t0]);
    at = Math.max(at, t1);
  }
  if ((1 - at) * len > EPS) out.push([at, 1]);
  return out;
}

/** The dash pattern as SVG and PDF repeat it (an odd list is repeated twice), or null when solid. */
const dashCycle = (dash: readonly number[] | undefined): number[] | null => {
  if (!dash || !dash.length || !dash.every((d) => Number.isFinite(d) && d >= 0)) return null;
  const cycle = dash.length % 2 ? [...dash, ...dash] : [...dash];
  return cycle.reduce((s, d) => s + d, 0) > 0 ? cycle : null;
};

type Line = [number, number, number, number];

/**
 * A visible piece [s, e] (mm along a dashed line from its start) split so
 * the dashes keep their place: the partial pattern up to the next period
 * boundary as solid pieces (each "on" part), then the rest dashed from the
 * boundary, where the pattern restarts as it would have.
 */
function keepPhase(s: number, e: number, cycle: number[], solid: [number, number][], dashed: [number, number][]): void {
  const period = cycle.reduce((sum, d) => sum + d, 0);
  const phase = s - Math.floor(s / period) * period;
  if (phase <= EPS || period - phase <= EPS) {
    dashed.push([s, e]);
    return;
  }
  const boundary = s - phase + period;
  let pos = s - phase;
  for (let k = 0; pos < boundary - EPS && pos < e; k++) {
    const d = cycle[k % cycle.length]!;
    const a = Math.max(pos, s);
    const b = Math.min(pos + d, e);
    if (k % 2 === 0 && b - a > EPS) solid.push([a, b]);
    pos += d;
  }
  if (e - boundary > EPS) dashed.push([boundary, e]);
}

/** Straight segments of a path (M/L, with Z closing back to the subpath's start); null when it has curves. */
function segments(segs: readonly Seg[]): Line[] | null {
  const out: Line[] = [];
  let start: [number, number] | null = null;
  let cur: [number, number] | null = null;
  for (const g of segs) {
    if (g.op === 'C') return null;
    if (g.op === 'M') {
      start = cur = [g.x, g.y];
    } else if (g.op === 'L') {
      if (cur) out.push([cur[0], cur[1], g.x, g.y]);
      cur = [g.x, g.y];
    } else if (start && cur) {
      if (cur[0] !== start[0] || cur[1] !== start[1]) out.push([cur[0], cur[1], start[0], start[1]]);
      cur = start;
    }
  }
  return out;
}

const pathOf = (lines: readonly Line[], style: PathStyle): PathShape => ({
  kind: 'path',
  segs: lines.flatMap(([x0, y0, x1, y1]): Seg[] => [
    { op: 'M', x: x0, y: y0 },
    { op: 'L', x: x1, y: y1 },
  ]),
  style,
});

/** Does the path draw anything (a segment of positive length)? */
const drawsSomething = (s: Shape): boolean => s.kind === 'text' || (segments(s.segs) ?? [[0, 0, 1, 1]]).some(([x0, y0, x1, y1]) => Math.hypot(x1 - x0, y1 - y0) > EPS);

/**
 * The shapes with everything strictly inside a cover removed. A path a
 * cover doesn't cut is returned as the same object, so covers that hide
 * nothing leave the output byte-identical. A cut path becomes open
 * two-point pieces (curves and fills are not cut: see the top). Dashed
 * pieces keep their dash phase (`keepPhase`). `all` when the shapes drew
 * something and nothing is left.
 */
export function cutShapes(shapes: readonly Shape[], covers: readonly CoverRect[]): Hidden {
  if (!covers.length) return { shapes: [...shapes], all: false };
  const out: Shape[] = [];
  for (const s of shapes) {
    if (s.kind === 'text') {
      if (!covers.some((c) => insideCover(c, s.x, s.y))) out.push(s);
      continue;
    }
    const lines = segments(s.segs);
    if (!lines) {
      // A curve: never cut, kept whole.
      out.push(s);
      continue;
    }
    if (s.style.fill) {
      // Filled: not cut; dropped only when wholly under one cover.
      const pts = s.segs.flatMap((g) => (g.op === 'Z' || g.op === 'C' ? [] : [[g.x, g.y] as const]));
      if (!(pts.length && covers.some((c) => pts.every(([x, y]) => insideCover(c, x, y))))) out.push(s);
      continue;
    }
    const cycle = dashCycle(s.style.dash);
    const kept: Line[] = [];
    const solid: Line[] = [];
    let cut = false;
    for (const [x0, y0, x1, y1] of lines) {
      const vis = visibleIntervals(x0, y0, x1, y1, covers);
      if (!vis) {
        kept.push([x0, y0, x1, y1]);
        continue;
      }
      cut = true;
      const len = Math.hypot(x1 - x0, y1 - y0);
      const at = (d: number): [number, number] => [x0 + ((x1 - x0) * d) / len, y0 + ((y1 - y0) * d) / len];
      const pieces: [number, number][] = [];
      const solidPieces: [number, number][] = [];
      for (const [t0, t1] of vis) {
        if (cycle && t0 > 0) keepPhase(t0 * len, t1 * len, cycle, solidPieces, pieces);
        else pieces.push([t0 * len, t1 * len]);
      }
      for (const [a, b] of pieces) kept.push([...at(a), ...at(b)]);
      for (const [a, b] of solidPieces) solid.push([...at(a), ...at(b)]);
    }
    if (!cut) {
      out.push(s);
      continue;
    }
    if (kept.length) out.push(pathOf(kept, s.style));
    if (solid.length) {
      const { dash: _dash, ...rest } = s.style;
      out.push(pathOf(solid, rest));
    }
  }
  return { shapes: out, all: shapes.some(drawsSomething) && !out.some(drawsSomething) };
}
