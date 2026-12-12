/**
 * A seeded corpus of folios with page settings, for the layers byte-identity
 * check: random plaits and rulings, mostly apart, some touching or
 * overlapping by a sliver under the plait's HIDE_MIN_OVERLAP. Shared by
 * tests/fixtures/gen-folio-output.mjs (run against main, before layers) and
 * tests/folio-layers.test.ts (run against the branch). Plain JS so both can
 * import it. Each case: { page, folio } (a serializeFolio-shaped value).
 */
import { mulberry32 } from './folio-load-corpus.mjs';

export function folioOutputCorpus(count = 120, seed = 20261211) {
  const rand = mulberry32(seed);
  const pick = (xs) => xs[Math.floor(rand() * xs.length)];
  const num = (lo, hi) => Math.round((lo + rand() * (hi - lo)) * 100) / 100;
  const int = (lo, hi) => lo + Math.floor(rand() * (hi - lo + 1));
  const plaitParams = () => {
    const tw = num(4, 15);
    const th = rand() < 0.5 ? tw : num(4, 15);
    return { tw, th, cols: int(1, 6), rows: int(1, 6), cord: num(0.5, 2.5), shade: pick([null, 165, 200]), outline: rand() < 0.5, tiles: rand() < 0.7 };
  };
  const rulingParams = () => ({
    nib: num(1, 4),
    xNibs: int(3, 5),
    ascNibs: int(2, 4),
    descNibs: int(2, 4),
    interlineNibs: int(0, 3),
    showAsc: rand() < 0.5,
    showDesc: rand() < 0.5,
    slant: rand() < 0.4,
    slantAngle: num(0, 20),
    slantSpacing: num(3, 12),
    bounds: rand() < 0.4,
    lineStyle: pick(['thin', 'bold']),
  });
  const cases = [];
  for (let n = 0; n < count; n++) {
    const page = { unit: pick(['mm', 'in']), paper: pick(['letter', 'a4', 'legal', 'a3']), orient: pick(['auto', 'portrait', 'landscape']), fit: false };
    // Blocks down a column, each in its own band (apart), or a band shared with a sliver overlap.
    const blocks = [];
    let y = 5;
    const k = int(1, 4);
    for (let b = 0; b < k; b++) {
      const type = rand() < 0.5 ? 'plait' : 'ruling';
      const params = type === 'plait' ? plaitParams() : rulingParams();
      const h = type === 'plait' ? params.th * params.rows : num(15, 50);
      const w = type === 'plait' ? params.tw * params.cols : num(30, 120);
      const mode = rand();
      // Rulings hang extenders out of their rect, so leave room for them.
      const gap = mode < 0.15 ? -num(0.05, 0.45) : mode < 0.3 ? 0 : 20;
      const rect = rand() < 0.1 && type === 'ruling' && b === k - 1 ? 'textblock' : { x: num(0, 40), y, w, h };
      blocks.push({ type, anchor: 'text', rect, params });
      y += h + (type === 'ruling' ? 20 : 0) + gap;
    }
    cases.push({ page, folio: { v: 1, margins: pick([{ kind: 'canon' }, { kind: 'equal', m: 20 }]), blocks } });
  }
  return cases;
}
