# Verocad — stripboard layout tool

A web-based tool for laying out stripboard (veroboard) circuits and checking that the
copper, breaks and wires deliver the circuit's required continuity.

Single static web app, no backend.

## Original brief

- Place rectangles to indicate components, and their pins.
- Pins are contact points to the copper strips.
- Place copper strip breaks.
- Place wires (bridges) orthogonal to the strip direction.
- Choose vertical or horizontal copper strip orientation.
- Choose the grid dimensions of the board.
- Confirm continuity (or lack of) as needed by the circuit.
- A tool that hovers over a pin and shows what other pins it has continuity to.
- Rectangles, pins, bridge wires, breaks all have their own colour for clarity.
- UI: sidebar tool menu; main view zooms to fit the whole board.

## Key decisions (from discussion)

| Topic | Decision |
| --- | --- |
| Circuit checking | Physical continuity probe **plus** user-defined nets in a sidebar, checked against the layout. Unassigned pin touching a defined net → warning. |
| Building nets | Click pins on the board to add them to the selected net. Hover cross-highlights between Net list and board. |
| Footprints | Hybrid: small parameterised library + single-pin terminals + ad-hoc multi-pin parts (pins clicked on holes, body auto-fitted). Reference auto-assigned, editable. |
| Wires | Straight jumpers only in v1, perpendicular to strips. Connect only at their two endpoint holes. |
| Breaks | Cuts are centred at a hole (isolating it) or half a hole between holes (knife cut, splitting only that span). Visible cut gap in the copper. Selected breaks are dragged or arrow-nudged along their strip in whole-hole steps, with Shift+arrow moving by half a hole; a half step switches between at-hole and between-holes cuts. Multiple per strip. Drag-a-column cutter kept. |
| Orientation | Toggling horizontal ↔ vertical rotates the whole design 90°. |
| Views | Component-side, plus X-ray and mirrored copper-side (copper + breaks only) view modes; PNG export follows the active view mode. |
| Saving | JSON save/load + browser autosave. PNG export at true scale. |
| Tech | TypeScript + Vite + SVG rendering + plain TS with a small store + Vitest. |

Defaults confirmed: a pin or wire endpoint on a cut hole is allowed but warned (connects
to nothing); one board per document; undo history is in-memory for the session.

## Data model

All coordinates are logical board coordinates; rendering maps them to the screen.

### Board
- `strips` (count) × `holesPerStrip` (count), hole pitch 2.54 mm (fixed).
- `orientation: 'horizontal' | 'vertical'` — how the canonical grid is drawn
  (horizontal: strips are rows; vertical: the whole picture is rotated 90°,
  strips become columns, dimensions swap on screen).
- A hole is `(strip, position)` where `strip` indexes the copper strip and
  `position` indexes the hole along it.
- Toggling orientation is a rigid 90° rotation of the whole design: board, components,
  wires and breaks all turn together, so connectivity is unchanged and wires
  stay perpendicular to strips.

### Board contents
- **Cuts**: per strip, a position along the strip in hole units plus an extent.
  - At-hole cut: centre `k` (integer), extent ±0.5.
  - Between-holes cut: centre `k + 0.5`, extent ±0.25.
  - The solver derives everything from position/extent (see Connectivity).
- **Wires**: two endpoint holes, perpendicular to the strip direction. Connect only
  their endpoints; crossing intermediate strips does not connect.
- **Components**: `{ id, ref, kind, colour, body, pins[] }`
  - `ref` is the identifier in net lists and pin references: `R1`, `U2`, `LED1`, `B+`.
  - Each pin has a hole `(strip, position)`, a number/name (`2`, `A`, `K`, `+`, …),
    and a display offset. Pin reference = `ref.pin` (e.g. `U1.3`, `LED1.A`);
    a terminal is referred to by its own ref (e.g. `B+`).
  - `body` is a visual rectangle; auto-fitted for ad-hoc parts, template-provided for
    library parts.
- **Component kinds**
  - **Library templates** (parameterised): DIP-*N* (4–28), 1×*N* and 2×*N* headers,
    TO-92 (3-pin). Generated pins with correct numbering and a pin-1 marker.
  - **Terminal**: a single-pin part for off-board leads, battery clips, test points
    (e.g. `B+`, `B−`).
  - **Ad-hoc multi-pin**: click the holes where pins go, in order; pin numbers follow
    click order; names optional; body auto-fitted. Covers resistors (any span),
    diodes, LEDs, capacitors, anything uncatalogued.
- **Nets** (expected nets): `{ id, name, pins: pinRef[] }` — a named set of pins that
  must be electrically common. A pin may belong to at most one net. Unassigned pins
  are allowed. Nets live in the saved file.

### Persistence
- Versioned JSON document: board, orientation, components, wires, cuts, nets.
- Browser autosave (localStorage); explicit save/load to file.

## Connectivity solver

A pure function, independent of the UI and unit-tested with Vitest:

`(board, components, wires, cuts) → physical nets + warnings`

1. **Strips**: a hole is live copper unless it lies inside a cut; two adjacent live
   holes are joined unless the span between them is cut. This splits each strip at
   its cuts.
2. **Wires**: if both endpoints are live-copper holes, join their physical nets.
   A wire endpoint on a cut hole connects nothing (warning).
3. **Pins**: each pin joins the physical net of its hole; a pin on a cut hole joins
   nothing (warning).
4. A **physical net** is the resulting connected group of holes and pins.
   (Components do not connect their own pins — a resistor is not a wire.)

### Checking against defined nets

- **Fulfilled** — all of the net's pins are in one physical net.
- **Open** — the net's pins are split across two or more physical nets; show the groups
  (e.g. `R1.2 | LED1.A`).
- **Shorted** — one physical net contains pins from two or more defined nets; flag
  all nets involved.
- **Warnings** — unassigned pin sitting on a physical net that belongs to a defined
  net; pin on a cut hole; wire endpoint on a cut hole.
- Extra copper is always fine: only pin membership matters, not how many unused
  holes a strip or wire touches.

### Continuity probe
- Hovering any pin highlights its whole physical net (connected holes, pins, wires).

## UI

### Main view
- SVG rendering of the board from the component side.
- Layers: board, copper strips (drawn with real gaps at cuts), holes, break marks,
  wires, component bodies, pins, highlight/overlay.
- Distinct colours per object type (strips, breaks, wires, component bodies, pins);
  components can override their colour.
- Hover highlighting for probes and net cross-highlighting; offending copper for
  shorts highlighted red.
- Zoom to fit the board on open and on demand; pan and zoom.

### Sidebars
The left sidebar is always the layout workspace; the right sidebar always shows nets
and warnings so status stays visible while editing the layout.

**Layout (left sidebar)**
- Board size/orientation, palette: library parts, terminal, ad-hoc pins, wire, break.
- Place by clicking holes; select; drag to move; rotate 90°; delete.
- Components list: references, rename, edit pin names, colour, delete.
- Wire: click start hole, click end hole (same column on horizontal strips).
- Break: click a hole; dragging down a column toggles each hole it passes.

**Nets (right sidebar)**
- Net list: create, rename, delete nets; per-net pin list and status
  badge (fulfilled / open / shorted), refreshed live as the layout changes.
- Selecting a net arms pin assignment automatically; click pins on the board to
  add/remove them (the **Assign pins** / **Done assigning** button can also re-arm or
  leave assignment). Clicking a pin already on another net prompts to move it. Hovering
  a pin in the list highlights it on the board, and hovering a pin on the board
  highlights its row in the list.
- While assigning pins only net membership changes; tool shortcuts or Esc return to
  layout editing.
- Warnings listed per net and globally in the right sidebar.

### Undo/redo
- Covers every edit; solid. In-memory for the session, not persisted.

## Export

- **PNG** at true scale: 2.54 mm hole pitch rendered at a chosen print resolution
  (e.g. 300 dpi → 30 px per hole) so the printout lines up with a real board.
- **JSON** save/load; browser autosave.

## Tech

- TypeScript + Vite; static build, no backend.
- SVG for the board (hit-testing, crisp zoom, CSS colours, easy highlights).
- Plain TypeScript with a small state store; no framework.
- Vitest for the solver and core model.

## Scope

### v1
- Board dimensions, orientation toggle (rotates design), zoom to fit, pan/zoom.
- Layout sidebar: library (DIP-N, 1×N/2×N headers, TO-92), terminal, ad-hoc pins,
  straight wires, breaks (at-hole and between-holes via half-hole dragging/nudging) +
  drag-a-column, move/rotate/delete, rename/colour, undo/redo.
- Nets right sidebar: net list always visible with live status, assign-pins tool,
  cross-highlight, fulfilled/open/shorted, warnings, red highlight of offending copper.
- Continuity probe on hover.
- JSON save/load, autosave, true-scale PNG export.
- Solver unit tests.

### Deferred
- Bent wires (L/Z paths).
- Netlist import from an EDA tool.
- Build list / cut and wire schedule.
- Additional footprints.

## Build order

Delivery is broken into ten single-session phases (scaffold/solver → board view →
layout tools → nets/probe → persistence/export → polish), each with locked conventions,
acceptance criteria and its own commit. See [PHASES.md](./PHASES.md).
