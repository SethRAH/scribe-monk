/**
 * A second seeded corpus for the layers byte-identity check
 * (tests/folio-layers-more.test.ts): random folios whose blocks never
 * overlap, placed in a 2-D grid of cells (not just down a column), with
 * page or text anchors, canon / equal / custom margins, mm or inches,
 * oversize plaits hanging out of their rect, rulings with extenders and
 * slant lines, and up to 6 blocks. Each block sits in its own cell with room
 * for a ruling's extenders, so nothing is hidden and layers must change
 * nothing. Shared by tests/fixtures/gen-folio-apart.mjs (run against main,
 * before layers) and the test. Plain JS so both can import it. Each case:
 * { page, folio } (a serializeFolio-shaped value).
 */
import { mulberry32 } from './folio-load-corpus.mjs';

/** Cell size, mm: a block and its extenders fit inside with room to spare. */
export const CELL = { w: 85, h: 80 };

export function folioApartCorpus(count = 80, seed = 20261212) {
  const rand = mulberry32(seed);
  const pick = (xs) => xs[Math.floor(rand() * xs.length)];
  const num = (lo, hi) => Math.round((lo + rand() * (hi - lo)) * 100) / 100;
  const int = (lo, hi) => lo + Math.floor(rand() * (hi - lo + 1));
  const plaitParams = () => {
    const tw = num(4, 12);
    const th = rand() < 0.5 ? tw : num(4, 12);
    return { tw, th, cols: int(1, 5), rows: int(1, 4), cord: num(0.3, 2), shade: pick([null, 165, 210]), outline: rand() < 0.5, tiles: rand() < 0.7 };
  };
  const rulingParams = () => ({
    nib: num(1, 3),
    xNibs: int(3, 5),
    ascNibs: int(2, 4),
    descNibs: int(2, 4),
    interlineNibs: int(0, 3),
    showAsc: rand() < 0.6,
    showDesc: rand() < 0.6,
    slant: rand() < 0.5,
    slantAngle: num(0, 25),
    slantSpacing: num(3, 12),
    bounds: rand() < 0.5,
    lineStyle: pick(['thin', 'bold']),
  });
  const margins = () => {
    const r = rand();
    if (r < 0.4) return { kind: 'canon' };
    if (r < 0.7) return { kind: 'equal', m: num(15, 30) };
    return { kind: 'custom', top: num(10, 30), bottom: num(25, 40), inner: num(10, 30), outer: num(10, 30) };
  };
  const cases = [];
  for (let n = 0; n < count; n++) {
    const page = { unit: pick(['mm', 'in']), paper: pick(['letter', 'a4', 'legal', 'a3']), orient: pick(['auto', 'portrait', 'landscape']), fit: false };
    const anchor = pick(['page', 'text']);
    const ox = anchor === 'page' ? num(0, 10) : num(-10, 5);
    const oy = anchor === 'page' ? num(0, 10) : num(-10, 5);
    // Cells in a 3 × 3 grid, a random subset of them, in random list order.
    const cells = [];
    for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) cells.push([i, j]);
    for (let k = cells.length - 1; k > 0; k--) {
      const m = int(0, k);
      [cells[k], cells[m]] = [cells[m], cells[k]];
    }
    const blocks = cells.slice(0, int(1, 6)).map(([i, j]) => {
      const cx = ox + i * CELL.w;
      const cy = oy + j * CELL.h;
      if (rand() < 0.5) {
        const params = plaitParams();
        const gw = params.tw * params.cols;
        const gh = params.th * params.rows;
        // Rect narrower or wider than the grid: the plait is centred across it either way.
        const w = Math.round(gw * num(0.5, 1.2) * 100) / 100;
        return { type: 'plait', anchor, rect: { x: cx + (CELL.w - w) / 2, y: cy + num(2, CELL.h - gh - 2), w, h: num(5, gh) }, params };
      }
      // A ruling: 22 mm above and below the rect for its extenders (at most 4 × 3 + 3 × 3 mm).
      return { type: 'ruling', anchor, rect: { x: cx + num(2, 10), y: cy + 22, w: num(30, 70), h: num(10, CELL.h - 44) }, params: rulingParams() };
    });
    cases.push({ page, folio: { v: 1, margins: margins(), blocks } });
  }
  return cases;
}
