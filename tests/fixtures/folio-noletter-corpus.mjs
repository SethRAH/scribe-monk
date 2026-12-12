/**
 * A seeded corpus of folios without a letter box, for the letter box PR's
 * byte-identity check (tests/initial-more.test.ts): plaits and rulings that
 * may overlap (layers active), 'textblock' rects (snapping), page and text
 * anchors, every margin kind, mm and inches, every paper and orientation,
 * and some blocks with invalid params (errors). Shared by
 * tests/fixtures/gen-folio-noletter.mjs (run against main, before the letter
 * box) and the test. Plain JS so both can import it. Each case: { page, folio }
 * (a serializeFolio-shaped value).
 */
import { mulberry32 } from './folio-load-corpus.mjs';

export function folioNoLetterCorpus(count = 200, seed = 20261213) {
  const rand = mulberry32(seed);
  const pick = (xs) => xs[Math.floor(rand() * xs.length)];
  const num = (lo, hi) => Math.round((lo + rand() * (hi - lo)) * 100) / 100;
  const int = (lo, hi) => lo + Math.floor(rand() * (hi - lo + 1));
  const plaitParams = () => {
    const tw = num(4, 14);
    const th = rand() < 0.5 ? tw : num(4, 14);
    // Now and then a cord too thick for the tile (an error).
    return { tw, th, cols: int(1, 7), rows: int(1, 7), cord: rand() < 0.08 ? 50 : num(0.3, 2), shade: pick([null, 165, 210]), outline: rand() < 0.5, tiles: rand() < 0.7 };
  };
  const rulingParams = () => ({
    // Now and then a nib out of range (an error) or one too large for any line in a small rect.
    nib: rand() < 0.06 ? -1 : rand() < 0.08 ? 25 : num(1, 3.5),
    xNibs: int(3, 5),
    ascNibs: int(2, 4),
    descNibs: int(2, 4),
    interlineNibs: int(0, 3),
    showAsc: rand() < 0.6,
    showDesc: rand() < 0.6,
    slant: rand() < 0.4,
    slantAngle: num(0, 25),
    slantSpacing: num(3, 12),
    bounds: rand() < 0.5,
    lineStyle: pick(['thin', 'bold']),
  });
  const margins = () => {
    const r = rand();
    if (r < 0.4) return { kind: 'canon' };
    if (r < 0.7) return { kind: 'equal', m: num(12, 30) };
    return { kind: 'custom', top: num(10, 30), bottom: num(25, 45), inner: num(10, 30), outer: num(10, 30) };
  };
  const cases = [];
  for (let n = 0; n < count; n++) {
    const page = { unit: pick(['mm', 'in']), paper: pick(['letter', 'a4', 'legal', 'a3']), orient: pick(['auto', 'portrait', 'landscape']), fit: false };
    const blocks = Array.from({ length: int(1, 6) }, () => {
      const type = rand() < 0.5 ? 'plait' : 'ruling';
      const anchor = pick(['page', 'text']);
      const rect =
        rand() < 0.25
          ? 'textblock'
          : anchor === 'page'
            ? { x: num(-5, 150), y: num(-5, 220), w: num(10, 140), h: num(10, 160) }
            : { x: num(-20, 100), y: num(-20, 150), w: num(10, 140), h: num(10, 160) };
      return { type, anchor: rect === 'textblock' ? 'text' : anchor, rect, params: type === 'plait' ? plaitParams() : rulingParams() };
    });
    cases.push({ page, folio: { v: 1, margins: margins(), blocks } });
  }
  return cases;
}
