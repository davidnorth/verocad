# Verocad — phased delivery plan

Companion to [plan.md](./plan.md), which is the product spec. This file breaks v1 into phases
sized for one fresh agent session each. Every phase is self-contained, leaves the app
runnable with green tests, and ends with exactly one commit.

## How to use this file (per session)

1. Read `plan.md`, then this file, then the files named in the phase you are doing.
2. Do **only** the next unchecked phase (the first `- [ ]` item in Progress below). Do not
   start the following phase in the same session.
3. Work the numbers/logic out first; keep the model layer pure and tested.
4. Run `npm test` and `npm run build`, and do the phase's manual check with `npm run dev`.
5. Tick the phase's checkbox in Progress (`- [ ]` → `- [x]`).
6. Commit code, tests and the tick together with the listed commit message. Never commit
   `node_modules` or `dist`.
7. If a phase has to change a locked convention below, update this file in the same commit
   and say so in the commit body. Do not silently diverge.

When the user says **"Next phase"**, that means: read `plan.md` and this file, implement the
first unchecked phase in Progress only, following the locked conventions, and finish with
tests passing, the phase's manual check done, the checkbox ticked, and the phase's commit.
If all phases are ticked, say v1 is complete and do not invent new work.

Starting prompt for a fresh session:

> Read plan.md and PHASES.md. Implement the next phase only, following the locked conventions.
> Finish with tests passing, the manual check done, the checkbox ticked, and the phase commit.

## Progress

Todo list — tick a phase only when its tests pass, its manual check is done and everything is
ready to commit. The next phase is the first unchecked item.

- [x] **Phase 0 — Plan and phase breakdown** · `docs: add v1 plan and phased delivery breakdown`
- [x] **Phase 1 — Foundation: scaffold, data model, solver** · `feat: scaffold project with data model and connectivity solver`
- [x] **Phase 2 — Board view: SVG, viewport, orientation, board size** · `feat: render board in SVG with zoom-to-fit, pan/zoom and orientation toggle`
- [x] **Phase 3 — Layout core: components, selection, undo/redo** · `feat: add component placement, selection, editing and undo/redo`
- [x] **Phase 4 — Layout tools: ad-hoc parts and wires** · `feat: add ad-hoc component and wire layout tools`
- [x] **Phase 5 — Layout tools: breaks and shortcuts** · `feat: add strip-break tool with drag-to-cut and keyboard shortcuts`
- [x] **Phase 6 — Nets sidebar and pin assignment** · `feat: add nets mode with net sidebar and click-to-assign pins`
- [x] **Phase 7 — Checking UI, warnings, continuity probe** · `feat: add net statuses, warnings, short highlights and continuity probe`
- [x] **Phase 8 — Persistence: JSON save/load, autosave** · `feat: add versioned JSON save/load and browser autosave`
- [x] **Phase 9 — True-scale PNG export** · `feat: add true-scale PNG export`
- [x] **Phase 10 — Polish and v1 hardening** · `chore: polish UI, edge cases and docs for v1`

---

## Locked conventions

These decisions span phases. Follow them unless a phase brief explicitly says otherwise.

### Canonical coordinates and orientation

- The board is canonical `strips × holesPerStrip`. A hole is `(strip, position)`, 0-based
  integers. Hole pitch is 2.54 mm; **1 hole unit = one pitch** (use hole units inside the
  SVG viewBox and convert to mm/px only at the edges).
- All document geometry (pins, cuts, component bodies) is stored in canonical
  `(strip, position)` coordinates. Orientation is a view transform only.
- `src/model/geometry.ts` is the single source of truth for mapping:
  - horizontal: `(s, p) → (x = p, y = s)`; board extent
    `[-0.5, holesPerStrip − 0.5] × [-0.5, strips − 0.5]`
  - vertical (90° clockwise rotation of the whole drawing):
    `(s, p) → (x = strips − 1 − s, y = p)`; board extent
    `[-0.5, strips − 0.5] × [-0.5, holesPerStrip − 0.5]`
  - Provide the inverse mapping and `boardExtent` alongside `holeCenter`. Never inline this
    maths in UI, renderer or export code.
- Toggling orientation flips `board.orientation` only: coordinates do not change and
  connectivity is unchanged.
- Cuts occupy a copper interval `[centre − extent, centre + extent]` along their strip,
  in hole units. v1 at-hole cut: `centre` = integer hole position `k`, `extent = 0.5`.
  Future knife cut: `centre = k + 0.5`, `extent = 0.25`. The solver must handle any
  centre/extent generically.

### Pin references and nets

- `pinRef = "${ref}.${pinName}"`. A terminal (single-pin part) is referred to by its `ref`
  alone.
- Refs are unique across all components, non-empty, and contain no `.` (trim input; reject
  invalid or duplicate names with a visible message). Pin names are non-empty, unique
  within the component, and contain no `.`.
- Renaming a ref or pin name rewrites every net's `pins` entries atomically in the same
  edit. Deleting a component removes its pinRefs from all nets.
- A pin belongs to at most one defined net. Moving a pin between nets is one edit.
- Two pins may occupy the same hole; both join that hole's physical net. No collision
  validation for pins/body overlap.
- Components never connect their own pins electrically.

### Model, solver, store

- `src/model/` is pure TypeScript: no DOM imports.
- Solver API in `src/model/solver.ts`, pure and deterministic:
  - `solvePhysical(...)` (or equivalent) returns physical nets
    `{ id, holes: HoleRef[], pins: PinRef[], wires: wireId[] }`, plus hole→physical-net and
    pin→physical-net lookups, plus warnings `pin-on-cut-hole` and
    `wire-endpoint-on-cut-hole`.
  - `checkNets(doc)` returns the physical solve, per-net results
    `{ netId, status, groups, ... }` where status is one of
    `'fulfilled' | 'open' | 'shorted' | 'empty'` and `groups` lists the net's pins per
    physical net, plus warnings (solver warnings and
    `unassigned-pin-on-defined-net`: pin, net, physical net) and the list of physical net
    ids involved in a short.
  - Exact type names may be settled in Phase 1 and documented in `solver.ts`. Later
    phases consume these results; they do not re-implement connectivity.
  - Rules: a hole is live unless a cut on its strip covers its position. Adjacent holes
    `p` and `p+1` are joined iff both are live and no cut interval intersects the span
    `[p, p+1]`. Wires join their two endpoint holes iff both are live. Pins join the
    physical net of their hole iff the hole is live. A cut-hole pin or wire endpoint joins
    nothing and raises a warning.
  - Checking: a net is **shorted** if any physical net contains pins from two or more
    defined nets (flag every net involved). Otherwise **open** if its pins do not all
    belong to one physical net (a pin on a cut hole belongs to none). Otherwise
    **fulfilled**. An empty net is `empty`, never open/shorted, and raises no warnings.
    Extra copper and unassigned pins not touching a defined net are fine.
- IDs are short unique strings; never reused.
- Store in `src/store/` is plain TypeScript: `{ doc, ui, history }`. Every document edit
  goes through one commit path that pushes the previous doc onto undo, clears redo, and
  caps history (100 entries). UI state (tool, selection, hover, viewport, active net)
  is never in history and never persisted. A drag gesture is a single commit on
  pointer-up; Esc cancels without committing.
- Undo/redo covers every document edit, including net edits.

### Rendering and colours

- One SVG board renderer. Canonical→screen mapping only through geometry helpers.
- Layer order, back to front: board base, copper strips (with real gaps across cut
  intervals), holes, break marks, wires, component bodies, pins, overlays (probe/net
  highlight, short red, selection, tool ghost/preview).
- The renderer works from a document plus view options, with selection/hover/overlay
  inputs optional, so PNG export can reuse it. Export SVG must be self-contained (inline
  colours, no external CSS required).
- Distinct colours for strips, breaks, wires, component bodies, pins and highlights;
  component colour overrides its body colour. One palette module
  (`src/render/palette.ts`); CSS custom properties may mirror it.

### Library templates and layout rules

- Every template takes the clicked hole as anchor = pin 1 and builds pins in canonical
  coordinates. Bodies derive from pin bounds plus margin (and are recomputed on move /
  rotate); template parts may add visual detail (e.g. DIP pin-1 marker, notch).
- Templates:
  - DIP-N: N even, 4–28. Pins 1..N/2 at `(s, p + i)` for i = 0..N/2−1 on strip `s`;
    pins N/2+1..N on strip `s + 3` running back (pin N at `(s + 3, p)`).
  - 1×N header: pins 1..N at `(s, p + i)`; N 1–40.
  - 2×N header: odd pins at `(s, p + i)`, even pins at `(s + 1, p + i)`; N 2–40.
  - TO-92: pins 1, 2, 3 at `(s, p)`, `(s + 1, p)`, `(s + 2, p)`.
  - Terminal: single pin at anchor; ref prefix `T` (renameable, e.g. `B+`).
  - Ad-hoc: pins clicked in order become pins 1..n; body auto-fits.
- Auto refs: smallest positive integer not in use with prefix per kind — `U` DIP, `J`
  headers, `Q` TO-92, `T` terminal, `X` ad-hoc. Always editable.
- Rotate (90° clockwise in horizontal view) about pin 1: offset `(ds, dp) → (dp, −ds)`.
  Move: translate all pins by an integer offset. Reject the action with a visible message
  if any pin would leave the board.
- Board size change is allowed only if no pin, wire endpoint or cut falls outside the new
  dimensions; otherwise reject with a message. Never silently drop content.
- Wire: straight jumper whose endpoints share `position` and have different `strip`
  (canonical); both in bounds; duplicate endpoint pairs rejected. Endpoints on cut holes
  are allowed (solver warns).
- Break: v1 cut at the clicked hole. Dragging paints a cut on each hole entered during the
  gesture (already-cut holes skipped); the whole gesture is one undo entry.
- Active placement tools stay active until Esc or choosing Select. Esc always returns to
  Select, cancelling any in-progress gesture.

### Stack, files and defaults

- TypeScript strict, Vite, vanilla TS (no framework), Vitest, npm. Avoid runtime
  dependencies unless a phase really needs one (say so in the commit).
- Suggested layout:
  - `src/model/` — types, geometry, solver, library, document factories/validation, demo fixture
  - `src/store/` — store, actions, history, selectors
  - `src/render/` — SVG renderer, palette
  - `src/ui/` — app shell, sidebar, panels, overlays
  - `src/export/` — JSON, PNG
  - `src/styles.css`
  - colocated `*.test.ts`
- Fresh board defaults: `strips: 20`, `holesPerStrip: 30`, `orientation: 'horizontal'`.
  Validation ranges: strips 1–100, holesPerStrip 1–200.
- Tests: pure-logic tests with Vitest are required for every phase; UI is verified
  manually against the phase checklist (no DOM test framework needed). Each phase keeps
  `npm test` and `npm run build` green.

---

## Phase 1 — Foundation: scaffold, data model, solver

**Goal:** a buildable project skeleton with a complete pure model and tested solver.

**Scope**
- npm project: Vite + TypeScript strict + Vitest; scripts `dev`, `build`, `preview`,
  `test` (single run), `test:watch`; `.gitignore` (`node_modules`, `dist`, `.DS_Store`);
  `index.html`, `src/main.ts`, `src/styles.css` with a minimal placeholder shell.
- `src/model/types.ts`: `Orientation`, `HoleRef`/hole, `Cut { id, strip, centre, extent }`,
  `Wire { id, a, b }`, `Pin { name, hole, ... }`, `Component { id, ref, kind, colour?, body, pins }`,
  `Net { id, name, pins: pinRef[] }`, `VerocadDocument { version: 1, board, components, wires, cuts, nets }`.
- `src/model/document.ts`: factory for a fresh default document, ID helper.
- `src/model/geometry.ts`: `holeCenter`, `boardExtent`, inverse mapping; tests for both
  orientations.
- `src/model/solver.ts`: generic cut-interval solver, `solvePhysical` and `checkNets`
  exactly as specified under Locked conventions; export the physical net contents
  (holes, pins, wires) so the probe and highlights can use them later.
- Solver/geometry tests: uncut strip is one net; one cut splits the strip and isolates the
  cut hole; multiple cuts on one strip; cuts on other strips do not interfere; future
  knife cut (`centre k+0.5, extent 0.25`) blocks only the span it lies in; wire joins its
  two endpoints and does not connect crossed strips; two wires sharing an endpoint hole
  connect; wire endpoint on a cut hole connects nothing and warns; pin joins hole net; two
  pins on one hole connect; pin on cut hole is warned and unconnected; terminal ref;
  fulfilled / open (with groups) / shorted (both nets flagged) / empty net; unassigned pin
  on a defined net's copper warns; unassigned pin on unused copper does not warn; extra
  copper is fine; orientation does not change results.

**Manual check:** `npm run dev` shows the placeholder; `npm test` and `npm run build` pass.

**Commit:** `feat: scaffold project with data model and connectivity solver`

---

## Phase 2 — Board view: SVG, viewport, orientation, board size

**Goal:** an interactive read-only board view that already looks like the finished thing.

**Scope**
- Store skeleton (`src/store/`): `{ doc, ui, history }`, create initial doc, subscribe.
  (Undo/redo machinery arrives in Phase 3; route edits through a single setter now.)
- `src/render/palette.ts` and `src/render/svg.ts`: render board base, copper strips with
  real gaps at cuts, holes, break marks, wires, component bodies, pins, and overlay hooks.
  Distinct colours via the palette. Works from a document + view options only.
- `src/model/demo.ts`: rich demo fixture (components of each kind, wires, cuts, nets) used
  for manual checks and later tests; load it via `?demo=1` only — a normal load starts
  empty.
- Viewport: zoom-to-fit on open, window resize and Fit button; wheel zoom around the
  pointer (clamped); drag pan on the background; explicit screen↔logical conversion via
  geometry helpers.
- App shell: top bar (mode tabs Layout / Nets, orientation toggle, Fit), left sidebar
  placeholder, main SVG canvas that fills the window.
- Orientation toggle flips `board.orientation` and rigidly rotates the whole drawing 90°.
- Board dimension inputs (strips × holesPerStrip) with the shrink-validation rule.

**Tests:** viewport fit/zoom/round-trip maths; geometry round-trip in both orientations;
board resize validation; strip segment splitting helper agrees with the solver.

**Manual check:** board fills the view; zoom/pan/fit behave; `?demo=1` shows every layer
with distinct colours; toggling orientation rotates cuts, wires, bodies and pins together;
shrinking below content is refused with a message.

**Commit:** `feat: render board in SVG with zoom-to-fit, pan/zoom and orientation toggle`

---

## Phase 3 — Layout core: components, selection, undo/redo

**Goal:** place and edit library parts and terminals, with full undo/redo.

**Scope**
- History: commit/undo/redo (cap 100), canUndo/canRedo, buttons, Cmd/Ctrl+Z,
  Shift+Cmd/Ctrl+Z and Ctrl+Y. Route Phase 2 edits (orientation, board size) through it.
- `src/model/library.ts`: templates DIP-N, 1×N, 2×N, TO-92, terminal per Locked
  conventions; creation functions, auto refs, rotate helper, body derivation; tests for
  pin numbers/positions, body bounds, pin-1 marker, auto-ref uniqueness.
- Layout sidebar: tool palette (template pickers with size/N input, Terminal, Select).
  Selected placement tool stays active; hovering a hole shows a ghost preview; clicking
  places the part anchored at pin 1 (rejected with a message if it would not fit).
- Selection and editing: click selects a component (body or pin); drag moves it snapped to
  holes with ghost preview, one undo entry per drag, Esc cancels, off-board moves
  rejected; R / button rotates 90° clockwise about pin 1; Delete/Backspace or button
  deletes and cleans nets; toolbar equivalents.
- Components list sidebar: ref, kind, pin count; selecting a row selects the part; inline
  rename of ref and pin names (validation, uniqueness, atomic net pinRef rewrite);
  component colour override and reset; delete.
- Write and test the pinRef rewrite helpers now (using a synthetic net) so Phase 6 can
  reuse them.

**Manual check:** place DIP-14, 1×N and 2×N headers, TO-92 and a terminal; rotate and drag
them; rename ref and pin names; change colour; delete; undo/redo each action and a whole
drag in one step; moves/rotations that leave the board are refused.

**Commit:** `feat: add component placement, selection, editing and undo/redo`

---

## Phase 4 — Layout tools: ad-hoc parts and wires

**Goal:** the remaining component type and straight jumper wires.

**Scope**
- Ad-hoc tool: click holes in order (pins 1..n), live preview, finish with Enter,
  double-click or Finish button (≥1 pin), Backspace removes the last pin, Esc cancels.
  Auto ref `X{n}`, body auto-fits to pin bounds. Tool stays active for the next part.
- Wire tool: click start hole, preview to pointer, click end hole. Enforce Locked wire
  rules; an invalid end shows a message and keeps the start; Esc cancels. Wires render in
  the wires layer with distinct colour and endpoint markers.
- Select and delete wires: clicking a wire selects it (selection model extended to carry
  component or wire); Delete/button removes it. Wire creation/deletion are single history
  entries.

**Tests:** wire validation rules, ad-hoc part creation and body fit, tool state
transitions as pure action functions.

**Manual check:** draw a 2-pin resistor across strips and a 4-pin part; wire two holes in
one column; invalid (diagonal / same-strip / duplicate) wires are rejected; select and
delete a wire; undo/redo all of it; orientation toggle keeps wires perpendicular.

**Commit:** `feat: add ad-hoc component and wire layout tools`

---

## Phase 5 — Layout tools: breaks and shortcuts

**Goal:** cut strips by click and drag; layout mode reaches its full v1 scope.

**Scope**
- Break tool: click a hole to cut it (`centre = position`, `extent = 0.5`; duplicate is a
  no-op). Press-drag paints a cut on every hole entered (snapped, works in both
  orientations through the inverse geometry mapping); one undo entry per gesture; Esc
  cancels and removes cuts painted by the gesture. Live break preview while dragging.
- Break selection and deletion: clicking a break mark / cut gap selects the cut; Delete
  removes it. Selection model covers component, wire and cut.
- Shortcuts: V Select, A Ad-hoc, W Wire, B Break, R Rotate, Delete/Backspace, Esc
  cancel-to-Select, Cmd/Ctrl+Z, Shift+Cmd/Ctrl+Z / Ctrl+Y; tooltips mention them.
- Confirm layout-mode v1 checklist from plan.md is complete.

**Tests:** drag-path hole painting (pure), cut create/delete actions, shortcut mapping
(pure key handler where practical).

**Manual check:** click-cut a strip and see the real copper gap; drag down a column cuts
each hole once and undoes in one step; Esc mid-drag undoes the gesture; cuts work in
vertical orientation; select and delete a break; all listed shortcuts work.

**Commit:** `feat: add strip-break tool with drag-to-cut and keyboard shortcuts`

---

## Phase 6 — Nets sidebar and pin assignment

**Goal:** define expected nets by clicking pins, with live cross-highlighting.

**Scope**
- Nets mode shell: mode tabs switch the sidebar and click behaviour; nothing on the board
  can be moved or deleted in Nets mode.
- Net list sidebar: New net; inline rename; delete; select active net; each net lists its
  pin refs with a remove button. Empty state text.
- Click-to-assign: with an active net, clicking a pin on the board adds or removes it. If
  the pin is on another net, prompt to move it (single edit). With no active net, show a
  hint.
- Store actions (all through history/undo): create/rename/delete net, assign, unassign,
  move pin between nets, using the pinRef rewrite helpers. Bookkeeping when renaming
  pins/refs or deleting components keeps nets consistent.
- Hover cross-highlight: pin row ↔ board pin, both directions.

**Tests:** net action functions and invariants (one net per pin, move, delete, rename),
undo/redo of net edits, pinRef bookkeeping.

**Manual check:** create two nets; assign pins from the board; remove via the pin row;
move a pin from one net to another with confirmation; rename and delete nets; hover
cross-highlight both ways; undo/redo net edits; layout tools remain unaffected when
switching back.

**Commit:** `feat: add nets mode with net sidebar and click-to-assign pins`

---

## Phase 7 — Checking UI, warnings and continuity probe

**Goal:** solver results made visible: statuses, warnings, short highlights, probe.

**Scope**
- Memoized selectors over `checkNets(doc)`, recomputed when the doc changes.
- Net list: status badge per net (fulfilled green, open amber, shorted red, empty
  neutral); open nets show their groups (`R1.2 | LED1.A`); shorted nets name the other
  nets involved; per-net warning rows (unassigned pins touching this net's copper).
- Global warnings panel: pin on cut hole, wire endpoint on cut hole, unassigned pin on a
  defined net's copper; clicking/hovering a warning highlights the object; total count.
- Board overlays: physical nets involved in shorts drawn red (holes + wires) in both
  modes; continuity probe — hovering any pin in either mode highlights its entire physical
  net (connected holes, pins and wires, across wire jumps) on the board; pin on a cut
  hole shows its warning styling only.
- Pure text/format helpers for badges and warnings, tested.

**Manual check:** build an open net → groups shown; short two nets → both flagged and
their copper red; pin on a cut hole warns; wire endpoint on a cut hole warns; unassigned
pin on a defined net's strip warns, on unused copper it does not; probe a pin → whole
physical net highlights across strips joined by wires, stopping at cuts; probe works in
both orientations and both modes.

**Commit:** `feat: add net statuses, warnings, short highlights and continuity probe`

---

## Phase 8 — Persistence: JSON save/load and autosave

**Goal:** designs survive page reloads and round-trip through files.

**Scope**
- Versioned persistence module: `serializeDocument(doc)` → JSON with `version: 1`;
  `parseDocument(text)` → `{ ok: true, doc } | { ok: false, errors }` with thorough
  validation (version, finite/in-range numbers, enums, unique ids, pins/wires/cuts inside
  board, valid unique refs/pin names, net pinRefs exist and no pin in two nets, body
  rects, colour format).
- Loading replaces the doc, resets selection/history/mode/active net and zooms to fit;
  invalid files leave the current design untouched and show readable errors.
- UI: Save (download), Open (file input), New board (confirm; fresh default doc).
- Autosave: debounced write to `localStorage['verocad.autosave.v1']`; restore on startup
  when valid, otherwise start fresh; corrupt autosave ignored with a message; storage
  wrapper accepts an injected `Storage` for tests.

**Tests:** round-trip of the demo fixture and edge documents; each validation rejection;
autosave write/restore/corrupt/version mismatch.

**Manual check:** build a design, reload → restored; Save, New, Open → identical design;
tampered/invalid file shows errors and changes nothing; New clears autosave; orientation,
colours, nets and history reset behave as stated.

**Commit:** `feat: add versioned JSON save/load and browser autosave`

---

## Phase 9 — True-scale PNG export

**Goal:** print-ready PNG at exact hole pitch.

**Scope**
- Export render mode reusing the renderer: document content only (no selection, hover,
  ghost or short highlights) on an opaque white background, current orientation; inline
  colours, self-contained SVG.
- Scale: 2.54 mm pitch, so `pxPerHole = dpi / 10` (300 dpi → 30 px). Export canvas size
  = `(boardWidthInHoles + 1) × pxPerHole` × `(boardHeightInHoles + 1) × pxPerHole` (0.5
  hole margin each side to clear the board outline).
- Export dialog/control: DPI input (default 300, presets 150/300/600, validated range
  72–1200), live pixel dimensions, Export button. Rasterize SVG via Image → canvas →
  `toBlob('image/png')` → download; friendly error on failure.
- Tests: `pxPerHole`, export dimensions, export SVG contains no overlay layers.

**Manual check:** export at 300 dpi; PNG dimensions match the formula; print at 100% and
measure hole pitch across 10 holes = 25.4 mm; vertical orientation exports rotated; no
UI highlights appear in the image.

**Commit:** `feat: add true-scale PNG export`

---

## Phase 10 — Polish and v1 hardening

**Goal:** v1 is complete per plan.md and comfortable to use.

**Scope**
- Palette and interaction polish: consistent hover/selected/focus styling, cursors per
  tool, disabled states, empty states, shortcut hints/help, clear status messages.
- Accessibility basics: labels on icon buttons, keyboard-reachable controls, sensible tab
  order.
- Edge-case audit and fixes (with tests where logic): rename collisions/dots, very long
  refs, deleting parts/nets while active, shrinking boards with content at edges, zoom
  extremes and resize, vertical-orientation hit-testing for every tool, duplicate cuts and
  wires, drag cancel, history cap, highlights updating after edits, autosave after load.
- `README.md`: what it is, dev/build/test commands, usage walkthrough (layout, nets, probe,
  save/load, PNG DPI), file map, deferred features list.
- Walk the complete v1 scope checklist in plan.md and fix anything missing.

**Manual check:** full walkthrough on a fresh board building a small circuit end to end,
plus the edge cases above; `npm test` and `npm run build` green; static preview works.

**Commit:** `chore: polish UI, edge cases and docs for v1`
