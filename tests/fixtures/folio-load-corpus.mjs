/**
 * A seeded corpus of scribe-monk:folio:v1 values (the strings localStorage
 * could hold): valid, partial and garbage folios. Shared by
 * tests/fixtures/gen-folio-load.mjs (run against main, before PR #11) and
 * tests/folio-file.test.ts (run against the branch), so both see the same
 * inputs. Plain JS so both can import it.
 */

/** mulberry32, as in the other seeded tests. */
export function mulberry32(seed) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const OMIT = Symbol('omit');
/** Values a hostile or stale save could hold in any field. */
const JUNK = [OMIT, null, true, false, 0, -0, -1, 1e308, -1e308, 1e-320, 'NaN', 'Infinity', '12', '', [], {}, [1, 2], 'textblock', 'page', 'text', 'canon', 'equal', 'custom'];

export function folioLoadCorpus(count = 220, seed = 20261209) {
  const rand = mulberry32(seed);
  const pick = (xs) => xs[Math.floor(rand() * xs.length)];
  const num = (lo, hi) => Math.round((lo + rand() * (hi - lo)) * 100) / 100;
  /** A field: usually a good value, sometimes junk. */
  const field = (good, pBad = 0.25) => (rand() < pBad ? pick(JUNK) : good());
  const obj = (entries) => {
    const o = {};
    for (const [k, v] of entries) if (v !== OMIT) o[k] = v;
    return o;
  };
  const margins = () =>
    field(() => {
      const kind = field(() => pick(['canon', 'equal', 'custom']), 0.15);
      return obj([
        ['kind', kind],
        ['m', field(() => num(0, 60))],
        ['top', field(() => num(0, 60))],
        ['bottom', field(() => num(20, 80))],
        ['inner', field(() => num(0, 60))],
        ['outer', field(() => num(0, 60))],
      ]);
    }, 0.2);
  const rect = () =>
    field(() => (rand() < 0.3 ? 'textblock' : obj([['x', field(() => num(-50, 300))], ['y', field(() => num(-50, 300))], ['w', field(() => num(-5, 200))], ['h', field(() => num(-5, 200))]])), 0.15);
  const plaitParams = () =>
    obj([
      ['tw', field(() => num(2, 40))],
      ['th', field(() => num(2, 40))],
      ['cols', field(() => Math.floor(num(1, 12)))],
      ['rows', field(() => Math.floor(num(1, 12)))],
      ['cord', field(() => num(0.2, 10))],
      ['sizeBy', field(() => pick(['tile', 'area']))],
      ['areaW', field(() => num(10, 200))],
      ['areaH', field(() => num(10, 200))],
      ['squareLock', field(() => rand() < 0.5)],
      ['cordMode', field(() => pick(['ratio', 'fixed']))],
      ['cordRatio', field(() => num(0, 1))],
      ['shade', field(() => pick(['235', '205', '165', 'none']))],
      ['outline', field(() => rand() < 0.5)],
      ['tiles', field(() => rand() < 0.5)],
    ]);
  const rulingParams = () =>
    obj([
      ['nib', field(() => num(0.2, 8))],
      ['xNibs', field(() => num(1, 8))],
      ['ascNibs', field(() => num(0, 6))],
      ['descNibs', field(() => num(0, 6))],
      ['interlineNibs', field(() => num(0, 8))],
      ['showAsc', field(() => rand() < 0.5)],
      ['showDesc', field(() => rand() < 0.5)],
      ['slant', field(() => rand() < 0.5)],
      ['slantAngle', field(() => num(0, 30))],
      ['slantSpacing', field(() => num(2, 40))],
      ['bounds', field(() => rand() < 0.5)],
      ['ladder', field(() => rand() < 0.5)],
      ['lineStyle', field(() => pick(['thin', 'bold']))],
    ]);
  const block = () => {
    const type = field(() => pick(['plait', 'ruling', 'ruling', 'dragon']), 0.1);
    return field(
      () =>
        obj([
          ['id', field(() => pick(['b1', 'b1', 'x', '<img src=x>', '__proto__']))],
          ['type', type],
          ['anchor', field(() => pick(['text', 'page']))],
          ['rect', rect()],
          ['params', field(() => (type === 'plait' ? plaitParams() : rulingParams()), 0.15)],
        ]),
      0.05,
    );
  };

  const out = [];
  for (let i = 0; i < count; i++) {
    const r = rand();
    if (r < 0.04) {
      out.push(pick(['', 'not json', '{', 'null', '42', '"x"', '[]', '{}', 'true']));
      continue;
    }
    const nBlocks = rand() < 0.05 ? 31 + Math.floor(rand() * 5) : Math.floor(rand() * 5);
    const f = obj([
      ['v', field(() => 1, 0.08)],
      ['margins', rand() < 0.2 ? OMIT : margins()],
      ['blocks', field(() => Array.from({ length: nBlocks }, block), 0.06)],
    ]);
    out.push(JSON.stringify(f));
  }
  return out;
}
