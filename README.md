# Verocad

A browser-based stripboard (veroboard) layout tool. Place components and pins on a
2.54 mm hole grid, cut copper strips, add jumper wires, and define the expected nets so
Verocad can check continuity against the physical layout.

Verocad is a single static web app: TypeScript + Vite, SVG rendering, a small plain-TS
store, no backend and no runtime dependencies. Designs are saved as versioned JSON and
autosaved in the browser.

## Quick start

```sh
npm install
npm run dev       # development server
npm test          # run the Vitest suite once
npm run build     # type-check and build the static site into dist/
npm run preview   # serve the production build locally
```

Open the development URL in a browser. A fresh session starts with an empty 20 × 30
horizontal board. Add `?demo=1` to the URL to load a rich demo fixture containing every
component kind, wires, cuts, warnings and shorted/open/fulfilled/empty nets.

## Usage walkthrough

### Layout

The left sidebar holds the board controls and layout tools; the right sidebar always
shows the Nets and Warnings panels, with status badges updating live as you edit.

1. **Board** — set the number of strips (1–100) and holes per strip (1–200) in the
   sidebar and click **Apply**. Shrinking is refused, with a message, if any pin, wire
   endpoint or cut would fall off the board. **Orientation** rotates the whole drawing
   90° (strips become columns); connectivity is unchanged.
2. **Place parts** — pick a tool in the sidebar or with its shortcut, then click a hole:
   - **DIP-N** (4–28, even), **Header 1×N** (1–40), **Header 2×N** (2–40 columns),
     **TO-92** and **Terminal** are anchored at pin 1.
   - **Ad-hoc (A)** — click holes in pin order for resistors, LEDs, diodes, etc.; the
     body auto-fits. Press **Enter**, double-click or click **Finish** to place, **Backspace**
     to undo the last pin, **Esc** to cancel.
   - Placement tools stay active until **Esc** or choosing **Select**.
3. **Select and edit** — in **Select (V)** click a component, wire or break. Drag a
   component, or use the arrow keys to nudge it, in whole-hole steps; **R** rotates it 90°
   clockwise about pin 1; **Delete/Backspace** removes it. A selected break can be dragged
   along its strip or nudged with the arrow keys by one hole; **Shift+arrow** moves it half
   a hole, turning an at-hole cut into a between-holes (knife) cut and back. Off-board
   moves/rotations, and break moves onto another break, are refused with a message.
   The Selection panel mirrors these actions. Double-click a pin on the board to rename
   it.
4. **Components list** — select a row to rename its reference, rename pins, set a body
   colour override (or reset it), or delete the part. Renaming rewrites defined-net pin
   references atomically; deleting removes its pins from nets.
5. **Wire (W)** — click a start hole then an end hole at the same position on a different
   strip. Wires connect only their endpoints; crossing intermediate strips does not join
   them. Diagonal, same-strip and duplicate wires are rejected.
6. **Break (B)** — click a hole to toggle its break: an uncut hole is cut (isolating it
   and splitting the copper), while clicking an existing break removes it. Press and drag
   to toggle every hole entered; the whole drag is one undo step. **Esc** cancels
   gestures without committing.

### Nets sidebar

The Nets panel stays visible on the right while you edit the layout.

- **New net** creates and activates a net; rename nets inline; delete nets.
- Select a net (or create one with **New net**) and click pins on the board to add or
  remove them. Clicking a pin on another net asks for confirmation before moving it
  (one undoable edit). Selecting a net arms pin assignment automatically; click
  **Done assigning**, press **Esc**, or pick a layout tool to return to layout editing,
  then use **Assign pins** to re-arm the selected net.
- Hover a pin in the net list to highlight its physical net on the board; hover a pin on
  the board to probe its continuity and highlight its row.
- Every net shows a status badge: **fulfilled** (all pins on one physical net), **open**
  (split across groups, e.g. `R1.2 | LED1.A`), **shorted** (with the other nets involved),
  or **empty**. Statuses refresh live as you move parts, add wires or toggle breaks.
- Warnings appear per net and in the global Warnings panel: pin on a cut hole, wire
  endpoint on a cut hole, and unassigned pin touching a defined net's copper. Hover or
  click a warning to highlight the offending pin, wire or hole in red. Shorted copper
  is drawn red.
- Hovering any pin acts as a continuity probe, highlighting the whole physical net across
  strips and wires and stopping at cuts. A pin on a cut hole shows warning styling only.

### Undo/redo and shortcuts

Every document edit is undoable. **⌘/Ctrl+Z** undoes, **⇧⌘/Ctrl+Z** or
**Ctrl+Y** redoes (history holds 100 entries). Press **?** or click **Shortcuts** for the
in-app help dialog. Other shortcuts: **V** Select, **A** Ad-hoc, **W** Wire, **B** Break,
**R** Rotate, **Arrow keys** nudge selection (**Shift+arrows** half-hole steps for breaks),
**X** X-ray view, **C** copper-side view, **Delete/Backspace** delete selection, **Esc**
cancel / return to Select.

### View

The board zooms to fit on open, on window resize and via **Fit**. Scroll/wheel zooms
around the pointer (clamped); drag the background (or middle-button drag) to pan.

Click **X-ray** (or press **X**) to toggle transparent component bodies, so wires,
strips and holes underneath parts on header pins remain visible. Saved files keep opaque
bodies, but PNG export follows the active X-ray setting.

Click **Copper side** (or press **C**) to flip the board over and view it from the copper
side: the board is mirrored horizontally and only the copper strips, drilled holes and
breaks are shown (components, wires and pins are hidden). Editing still works through the
mirrored view, so breaks can be toggled directly from this side. Saved files keep the
component-side data, but PNG export follows the active copper-side view.

### Save, load and autosave

- **Save** downloads a versioned JSON file (`verocad-board.json`). **Open** validates a
  JSON file thoroughly; invalid files show readable errors and leave the current design
  untouched. Valid loads replace the design, reset undo/redo, tool and selection, and fit
  the board.
- **New** confirms, clears the design, history and autosave.
- Edits are debounced into `localStorage['verocad.autosave.v1']` and restored on the next
  visit. A corrupt or incompatible autosave is ignored with a message and cleared.

### True-scale PNG export

Click **Export PNG**, choose a resolution (72–1200 DPI; presets 150/300/600, default 300)
and export. At 2.54 mm hole pitch, `pxPerHole = DPI / 10` (300 DPI → 30 px per hole).
The canvas is `(boardWidthInHoles + 1) × pxPerHole` by `(boardHeightInHoles + 1) ×
pxPerHole`, with a 0.5-hole margin on each side, opaque white background, current
orientation, active X-ray / copper-side view mode and document content only (no
selection, hover or warning overlays). Print at 100% scale to line up with a physical
board.

## File map

- `src/model/` — pure TypeScript (no DOM): types, geometry transform, connectivity
  solver, board/component/wire/cut/net edits, part library, report formatting, demo
  fixture, plus colocated `*.test.ts` files.
- `src/store/` — app store with single document commit path and 100-entry undo history;
  pure action helpers for tools, breaks, nets and shortcuts; memoized solver selectors.
- `src/render/` — palette constants, SVG board renderer (shared with export), viewport
  fit/zoom/pan maths.
- `src/export/` — versioned JSON validation/serialization, browser autosave wrapper,
  true-scale PNG rendering, download helpers.
- `src/ui/app.ts` — app shell, sidebar panels, SVG pointer/keyboard interactions, dialogs.
- `src/styles.css` — responsive layout, palette styling, focus and cursor states.
- `src/main.ts` — startup: restore autosave (or `?demo=1`), mount the app.
- `plan.md` — product specification; `PHASES.md` — delivery phases and locked conventions.

## Deferred features

- Bent wires (L/Z paths).
- Netlist import from an EDA tool.
- Build list / cut and wire schedule.
- Additional footprints beyond DIP-N, 1×N/2×N headers, TO-92, terminal and ad-hoc parts.
