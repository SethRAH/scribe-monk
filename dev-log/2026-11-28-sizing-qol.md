# 2026-11-28 — Sizing QoL: size by area, proportional cord

Owner request: (1) define the area and subdivide it, as an alternative to
tile size × count; (2) cord thickness that follows the tile size.

## Decisions

- **One resolver.** `src/core/sizing.ts` `resolveSettings` turns the edited
  inputs into the resolved tile size, counts and cord and writes them back
  into the settings, so layout, validation, caption and filename all agree.
  Geometry and renderers are unchanged; the golden parity fixtures are
  unchanged and still pass.
- **Area stored in mm as its own fields** (`areaW`, `areaH`), so repeated edits
  don't drift. Derived values are only rewritten when they disagree with the
  inputs beyond float noise (1e-12 relative), which also keeps old saves and
  mode switches bit-for-bit stable.
- **Switching "size by" never changes the drawing.** Entering area mode with
  non-square tiles turns the "keep tiles square" lock off for that reason.
- **Square lock (on by default):** tile = area width ÷ tiles across; tiles down
  = max(1, floor(area height ÷ tile + 1e-9)), capped at 200, so the grid fits
  inside the area. A square tile wider than the area is tall still gets one
  row (grid taller than the area; the form says so). Lock off: tiles divide
  the area exactly, any aspect.
- **Cord ratio = cord ÷ maxCord = cord ÷ (cord + gap)** (owner): 50% means cord
  and gap are equally wide, for any tile aspect. Proportional is the default
  for new visitors and existing saves; fixed thickness is the option. Range
  0–98% in both the control and validation.
- **Schema stays v1.** Missing new fields are derived from the saved drawing
  (area = tile × count, ratio = cord ÷ maxCord). An old save whose cord is above
  98% of the maximum (or invalid) loads in fixed mode, so it still draws and
  reports exactly as before.
- **Area-mode caption and filename name the area as entered**, since tile sizes
  like 28.571 mm are unround. Tile-mode caption/filename are unchanged.
- **Fill printable area** under "auto" orientation turns the page to match the
  current area's shape first.
