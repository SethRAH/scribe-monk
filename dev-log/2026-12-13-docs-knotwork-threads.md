# 2026-12-13 — docs/: knotwork thread-counting note

The owner asked to keep a design note on counting the separate threads in a
knotwork panel (plait + breaks + missing tiles) as reference, for a possible
future breaks / missing-tiles feature.

## Decisions

- **A new `docs/` folder** for design notes and reference material that
  aren't implemented (or explain how things work), with a `docs/README.md`
  index. The dev log stays for decisions as they land; a note in `docs/` is
  not a decision, and nothing in it is built yet.
- **`docs/knotwork-thread-count.md` is the owner's text as given**: plain
  plaits have gcd(a, b) threads; with breaks and holes, the count is
  vertices − rank of the mod-2 Laplacian of the underlying dot graph.
- **Check before implementing:** the note's mapping of a break along / across
  the dot-to-dot line to contracting / deleting an edge has to be checked
  against how our breaks would be drawn (its own test cases catch a swap).
- **The note uses the app's terms** (owner's follow-up): threads → cords,
  primary dots → tiles (cols × rows; their centre gaps), crossings → the
  tile-edge midpoints where cords cross, gcd(a, b) → gcd(cols, rows). Terms
  the app has no word for (break, missing tile, graph G, contract / delete,
  the mod-2 Laplacian) are kept and defined once in app terms in a Terms
  table; a missing tile is not the folio's whole-tile hiding. The maths, the
  sketch's logic, the test values and the references are unchanged.
- No code, output or storage changes.
