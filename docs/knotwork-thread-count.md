# Knotwork: counting cords (for breaks & holes)

Status: design note, not implemented. For when/if we add breaks and missing tiles to the plait grid.

## Goal

Given a plait (plain, or with breaks and missing tiles), tell the user how many separate cords it has, so we can show a live "single cord ✓ / ✗" indicator (and optionally colour each cord differently).

## Terms

This note uses the plait grid's own words: what the page shows where it has them, the code's names (in `src/core/plait.ts`) in backticks. The knotwork literature says "thread", "primary dot" and so on; the second column gives its word for reference.

| In this note | Knotwork / maths word | In the app |
|---|---|---|
| **cord** (one separate cord) | thread | One closed loop of cord: follow it and you come back to where you started. "Cord" on the page also means the band in general (cord thickness); here it counts loops. |
| **tile** | primary dot | A tile of the grid; its centre is where the dot sits. A grid of **cols × rows** tiles (tiles across × tiles down; `cols`, `rows`) is a plait on a cols × rows dot grid. |
| **centre gap** | (gap at a primary dot) | The shaded rhombus on a tile centre (`at: 'centre'`). |
| **corner gap** | secondary dot | The shaded rhombus on a tile corner (`at: 'corner'`), clipped at the grid border. |
| **crossing** | crossing | The midpoint of a tile edge shared by two tiles: the cords cross there ("Cords cross at the midpoint of every tile edge"; in code, the cords follow the lines joining tile-edge midpoints). On the grid border the edge midpoint is not a crossing: the cord turns back there. |
| **break** | break, barrier | Not in the app. A wall at a crossing that makes the cords turn back instead of crossing. It runs one of two ways (below). |
| **missing tile** | hole | Not in the app. A tile taken out of the knot: its centre and the crossings on its four edges are removed, and the cords are rerouted around it. This is *not* the folio's hiding of whole tiles, which only leaves covered tiles out of the drawing and never changes how the cords run. |
| **graph G** | the graph whose medial graph is the knot | Not in the app. One vertex per tile (at its centre), one edge per crossing, joining the two tiles that share that edge. |
| **contract / delete** an edge | graph operations | Not in the app. Contract: merge the edge's two tiles into one vertex and drop the edge. Delete: drop the edge, keep both tiles. |
| **mod-2 Laplacian** | Laplacian over GF(2) | Not in the app. A square table with one row and column per vertex of G (below). |

## Plain plaits (no breaks)

On a grid of **cols × rows tiles** (cords cross at the midpoints of the tile edges between neighbouring tiles), the number of cords is:

```
cords = gcd(cols, rows)
```

One continuous cord ⇔ `gcd(cols, rows) == 1`.

Units matter: count **tiles** (tiles across and tiles down, as the form shows them; equivalently, the number of times a cord turns back along each side of the grid), not crossings, tile lines or corner gaps. Along a row of n tiles there are n − 1 crossings, n + 1 tile lines counting the border, and n + 1 corner gaps along each tile line counting the clipped ones on the border. Counting any of those is off by one and makes the rule look wrong.

Intuition: each cord runs on the diagonal from crossing to crossing and turns back at the grid border like a billiard ball. When tiles across and tiles down share a factor d, the paths close early and split into d separate loops.

## General case: breaks and holes

### Model the plait as a graph

The cords of a plait are the *medial graph* of an underlying planar graph G (the cords run round the vertices and faces of G and cross once on each of its edges):

- **Vertices** = tiles (one per tile centre, where the centre gap sits).
- **Edges** = one edge per crossing, joining the two tiles that share the edge whose midpoint it is.

The corner gaps sit in the faces of G (the ones on the grid border in its outer face).

A break is a wall at a crossing; it lies either along or across the line joining the two tiles' centres:

| Plait feature | Graph operation |
|---|---|
| Break **along** the line joining the two tile centres (the wall lies on that line, through the tile-edge midpoint; the two centre gaps join through it) | **Contract** the edge (merge the two tiles into one vertex; drop the edge) |
| Break **across** that line (the wall lies along the tile edge, perpendicular to it; the two corner gaps at the ends of the tile edge join through it) | **Delete** the edge |
| Missing tile / hole | Delete the edges inside it, then **remove any tiles left with no edges** |

Tiles left with no edges must be removed. Otherwise each one counts as a phantom cord in the formula below. Contraction can create parallel edges or loops. Keep parallel edges and ignore loops; the mod-2 Laplacian handles both correctly.

> ⚠️ Double-check the along/across ↔ contract/delete mapping against our actual rendering conventions before shipping: which way a break wall runs relative to the line joining two tile centres, and which gaps it joins. It depends on which grid our breaks are drawn on. Test cases below will catch it if swapped.

### The formula

Build the Laplacian `L` of G (for each vertex, its number of edges on the diagonal; −1 per edge between two vertices) and reduce **mod 2**. Then:

```
cords = (number of vertices) − rank_GF2(L)
```

Source: the number of components of a medial link equals 1 + dim(bicycle space of G) (Rosenstiehl & Read). Equivalently `|T(G; −1, −1)| = 2^(cords − 1)` (Tutte polynomial; Las Vergnas). The Laplacian form above follows from that and also works for disconnected G (the components just add up).

### Sketch

```ts
// edges: [u, v] pairs of tiles, one per crossing, after applying breaks (contractions already merged).
// vertices: tiles 0..n-1, with tiles left with no edges already removed.
function cordCount(n: number, edges: [number, number][]): number {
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

(`rows` here are the matrix's rows, not the plait's tiles down.)

Cost is O(n³/w) for n tiles. That's trivial for plait sizes we'd care about, so it's fine to rerun on every edit.

**Alternative, if we also want per-cord colouring:** trace the cords directly through the crossings as drawn (walk each cord until it returns, marking visited half-edges). That's also linear and gives which cord each piece belongs to, not just the count. The formula is still useful as an independent cross-check in tests.

## Behaviour to expect / UX notes

- **A single break changes the cord count by at most 1.**
  - The two pieces of cord crossing there belong to **different** cords → either break direction **merges** them (−1).
  - They belong to the **same** cord → one direction **splits** it (+1), the other keeps it as one (0).
- **Which direction keeps one cord:** give the cord a direction with arrows. A break that lets both arrows flow smoothly through **splits** the cord. A break that makes the arrows meet head-on **keeps** it as one cord.
- Useful UX: when the user hovers a crossing to add a break, preview the resulting cord count for both directions. That's just two extra rank computations.

## Test cases (verified with a quick script)

| Plait | Expected cords |
|---|---|
| Plain cols×rows tiles, cols, rows ∈ 1..6 | gcd(cols, rows) (e.g. 4×6 → 2, 3×6 → 3, 5×6 → 1, 6×6 → 6) |
| 3×4 tiles, any single edge **deleted** | 2 |
| 3×4 tiles, any single edge **contracted** | 1 |
| 5×5 tiles, centre tile + its 4 edges removed (hole) | 4 (vs 5 for the plain 5×5) |

## References

- P. Rosenstiehl & R. C. Read, "On the principal edge tripartition of a graph" (1978): bicycle space ↔ medial components.
- P. R. Cromwell, "Celtic knotwork: mathematical art", *Mathematical Intelligencer* 15(1), 1993: plaits, breaks, gcd rule.
- C. Mercat, "Les entrelacs des enluminures celtes", *Pour la Science* (1997): knotwork as medial graphs; the dot-grid/barrier construction.
