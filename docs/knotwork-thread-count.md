# Knotwork: counting threads (for breaks & holes)

Status: design note, not implemented. For when/if we add breaks and missing tiles to interlace panels.

## Goal

Given a knotwork panel (plait + any breaks + any missing tiles), tell the user how many separate threads it has, so we can show a live "single thread ✓ / ✗" indicator (and optionally colour each thread differently).

## Plain plaits (no breaks)

On a grid of **a × b primary dots** (threads cross at the midpoints between neighbouring dots), the number of threads is:

```
threads = gcd(a, b)
```

One continuous thread ⇔ `gcd(a, b) == 1`.

Units matter: count **dots** (equivalently, the number of times the thread turns back along each edge), not crossings or cells. Counting cells is off by one and makes the rule look wrong.

Intuition: each thread runs at 45° and turns back at the borders like a billiard ball. When the sides share a factor d, the paths close early and split into d separate loops.

## General case: breaks and holes

### Model the panel as a graph

A knot diagram like ours is the *medial graph* of an underlying planar graph G:

- **Vertices** = primary dots.
- **Edges** = one edge per crossing, joining the two dots that the crossing sits between.

Modifications:

| Panel feature | Graph operation |
|---|---|
| Break **along** the dot-to-dot line (wall lies on the line between the two dots) | **Contract** the edge (merge the two dots into one vertex; drop the edge) |
| Break **across** the dot-to-dot line (wall perpendicular to it) | **Delete** the edge |
| Missing tile / hole | Delete the edges inside it, then **remove any dots left with no edges** |

Isolated dots must be removed. Otherwise each one counts as a phantom thread in the formula below. Contraction can create parallel edges or loops. Keep parallel edges and ignore loops; the mod-2 Laplacian handles both correctly.

> ⚠️ Double-check the along/across ↔ contract/delete mapping against our actual rendering conventions before shipping. It depends on which grid our breaks are drawn on. Test cases below will catch it if swapped.

### The formula

Build the Laplacian `L` of G (degree on the diagonal, −1 per edge between two vertices) and reduce **mod 2**. Then:

```
threads = (number of vertices) − rank_GF2(L)
```

Source: the number of components of a medial link equals 1 + dim(bicycle space of G) (Rosenstiehl & Read). Equivalently `|T(G; −1, −1)| = 2^(threads − 1)` (Tutte polynomial; Las Vergnas). The Laplacian form above follows from that and also works for disconnected G (the components just add up).

### Sketch

```ts
// edges: [u, v] pairs after applying breaks (contractions already merged).
// vertices: 0..n-1, with isolated vertices already removed.
function threadCount(n: number, edges: [number, number][]): number {
  // Mod-2 Laplacian as bitset rows (use BigInt or Uint32Array words for large n)
  const rows: bigint[] = Array(n).fill(0n);
  const flip = (r: number, c: number) => { rows[r] ^= 1n << BigInt(c); };
  for (const [u, v] of edges) {
    if (u === v) continue;         // loops contribute 0 mod 2
    flip(u, u); flip(v, v);        // degree
    flip(u, v); flip(v, u);        // adjacency
  }
  return n - rankGF2(rows, n);
}

function rankGF2(rows: bigint[], ncols: number): number {
  let rank = 0;
  for (let c = 0; c < ncols && rank < rows.length; c++) {
    const bit = 1n << BigInt(c);
    const p = rows.findIndex((r, i) => i >= rank && (r & bit));
    if (p === -1) continue;
    [rows[rank], rows[p]] = [rows[p], rows[rank]];
    for (let i = 0; i < rows.length; i++)
      if (i !== rank && (rows[i] & bit)) rows[i] ^= rows[rank];
    rank++;
  }
  return rank;
}
```

Cost is O(n³/w) for n dots. That's trivial for panel sizes we'd care about, so it's fine to rerun on every edit.

**Alternative, if we also want per-thread colouring:** trace the threads directly through the rendered crossing structure (walk each strand until it returns, marking visited half-edges). That's also linear and gives the actual thread membership, not just the count. The formula is still useful as an independent cross-check in tests.

## Behaviour to expect / UX notes

- **A single break changes the thread count by at most 1.**
  - Strands at the crossing belong to **different** threads → either break direction **merges** them (−1).
  - Strands belong to the **same** thread → one direction **splits** it (+1), the other keeps it as one (0).
- **Which direction keeps one thread:** orient the thread with arrows. A break that lets both arrows flow smoothly through **splits** the thread. A break that makes the arrows meet head-on **keeps** it as one thread.
- Useful UX: when the user hovers a crossing to add a break, preview the resulting thread count for both directions. That's just two extra rank computations.

## Test cases (verified with a quick script)

| Panel | Expected threads |
|---|---|
| Plain a×b dots, a,b ∈ 1..6 | gcd(a, b) (e.g. 4×6 → 2, 3×6 → 3, 5×6 → 1, 6×6 → 6) |
| 3×4 dots, any single edge **deleted** | 2 |
| 3×4 dots, any single edge **contracted** | 1 |
| 5×5 dots, centre dot + its 4 edges removed (hole) | 4 (vs 5 for the plain 5×5) |

## References

- P. Rosenstiehl & R. C. Read, "On the principal edge tripartition of a graph" (1978): bicycle space ↔ medial components.
- P. R. Cromwell, "Celtic knotwork: mathematical art", *Mathematical Intelligencer* 15(1), 1993: plaits, breaks, gcd rule.
- C. Mercat, "Les entrelacs des enluminures celtes", *Pour la Science* (1997): knotwork as medial graphs; the dot-grid/barrier construction.
