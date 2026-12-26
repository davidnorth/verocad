import type {
  BodyMargins,
  Component,
  ComponentKind,
  HoleRef,
  Orientation,
  PinRef,
  VerocadDocument,
} from '../model/types';
import { createEmptyDocument } from '../model/document';
import { formatDocumentErrors, parseDocument, serializeDocument } from '../export/json';
import {
  clearAutosave,
  createAutosaver,
  getBrowserStorage,
  type StorageLike,
} from '../export/autosave';
import { downloadBlob, downloadText } from '../export/download';
import {
  DEFAULT_EXPORT_DPI,
  EXPORT_DPI_PRESETS,
  EXPORT_FILENAME,
  exportDimensions,
  renderPng,
  validateExportDpi,
  type ExportDimensions,
} from '../export/png';
import {
  boardExtent,
  boardForView,
  holeAtPoint,
  logicalDeltaToCanonicalDelta,
  logicalToCanonical,
  sameHole,
  type Point,
} from '../model/geometry';
import { resizeBoard, withOrientation } from '../model/board';
import {
  autoRef,
  buildAdhocComponent,
  buildComponent,
  componentPinsInBounds,
  describeKind,
  DIP_PIN_COUNT,
  getAdhocBodyMargins,
  HEADER_1X_PIN_COUNT,
  HEADER_2X_COLUMNS,
  kindFromTemplate,
  translateComponent,
  type TemplateKindResult,
  type TemplateType,
} from '../model/library';
import {
  deleteComponent,
  moveComponent,
  placeComponent,
  renameComponentRef,
  renamePin,
  rotateComponent,
  setAdhocBodyMargins,
  setComponentColour,
  type EditResult,
} from '../model/components';
import { deleteWire, validateWireEndpoints } from '../model/wires';
import { deleteCut, isHoleCut, moveCut, snapCutCentre, toggleCuts } from '../model/cuts';
import {
  createStore,
  type AppState,
  type Selection,
  type Store,
  type Tool,
  type UIState,
} from '../store/store';
import {
  addAdhocDraftHole,
  finishAdhocDraft as finalizeAdhocDraft,
  removeLastAdhocDraftHole,
  resolveWireClick,
} from '../store/toolActions';
import {
  beginBreakPaint,
  extendBreakPaint,
} from '../store/breakActions';
import {
  clickPinAction,
  createNetAction,
  deleteNetAction,
  renameNetAction,
  unassignPinAction,
} from '../store/netActions';
import { resolveShortcut } from '../store/shortcuts';
import {
  checkResultFor,
  probeHighlights,
  shortHighlights,
  warningHighlights,
  warningOverlayData,
  type HighlightSets,
} from '../store/selectors';
import {
  formatNetGroups,
  formatShortedWith,
  formatWarning,
  netStatusLabel,
  warningKey,
  warningTypeLabel,
} from '../model/report';
import type { CheckResult, CheckWarning } from '../model/solver';
import {
  renderBoardContent,
  renderOverlayLayer,
  type GhostPreview,
  type OverlayState,
  type WirePreviewState,
} from '../render/svg';
import { PALETTE } from '../render/palette';
import {
  fitViewport,
  panViewport,
  screenToLogical,
  viewportToViewBox,
  zoomViewportAt,
  type Size,
} from '../render/viewport';

type CountTemplate = 'dip' | 'header-1x' | 'header-2x';

function shellMarkup(): string {
  return `
    <div class="app-shell">
      <header class="topbar">
        <div class="brand"><span class="brand-mark" aria-hidden="true"></span>Verocad</div>
        <div class="topbar-spacer"></div>
        <span class="board-summary" id="board-summary"></span>
        <button type="button" class="btn" id="new-button" title="Start a new empty board (asks for confirmation)">New</button>
        <button type="button" class="btn" id="open-button" title="Open a saved Verocad JSON design">Open</button>
        <input type="file" id="open-file" accept=".json,application/json" hidden>
        <button type="button" class="btn" id="save-button" title="Save the design as a Verocad JSON file">Save</button>
        <button type="button" class="btn" id="export-button" title="Export a true-scale PNG for printing">Export PNG</button>
        <button type="button" class="btn" id="undo-button" title="Undo (Cmd/Ctrl+Z)" aria-label="Undo" aria-keyshortcuts="Control+Z Meta+Z" disabled>Undo</button>
        <button type="button" class="btn" id="redo-button" title="Redo (Shift+Cmd/Ctrl+Z or Ctrl+Y)" aria-label="Redo" aria-keyshortcuts="Control+Shift+Z Meta+Shift+Z Control+Y" disabled>Redo</button>
        <button type="button" class="btn" id="orientation-toggle" title="Toggle orientation (rotate the whole design 90°)">Orientation: Horizontal</button>
        <button type="button" class="btn" id="xray-toggle" title="Toggle X-ray view: make component bodies transparent to see wires underneath (X)" aria-pressed="false">X-ray: Off</button>
        <button type="button" class="btn" id="copper-side-toggle" title="Toggle copper-side view: flip the board over to show only copper strips, holes and breaks (C)" aria-pressed="false">Copper side: Off</button>
        <button type="button" class="btn" id="fit-button" title="Zoom to fit the whole board">Fit</button>
        <button type="button" class="btn" id="help-button" title="Keyboard shortcuts and controls (?)" aria-label="Keyboard shortcuts and controls" aria-keyshortcuts="?">Shortcuts</button>
      </header>
      <div class="app-body">
        <aside class="sidebar" aria-label="Sidebar">
          <section class="panel" id="board-panel">
            <h2 class="panel-title">Board</h2>
            <form class="board-size-form" id="board-size-form" novalidate>
              <label class="field">
                <span class="field-label">Strips</span>
                <input id="board-strips" class="input" type="number" inputmode="numeric" min="1" max="100" step="1" />
              </label>
              <span class="size-times" aria-hidden="true">×</span>
              <label class="field">
                <span class="field-label">Holes / strip</span>
                <input id="board-holes" class="input" type="number" inputmode="numeric" min="1" max="200" step="1" />
              </label>
              <button type="submit" class="btn btn-primary" id="apply-board-size">Apply</button>
            </form>
          </section>
          <div class="sidebar-panels" id="layout-panel" aria-live="polite"></div>
        </aside>
        <main class="canvas-area" id="canvas-area">
          <svg id="board-svg" class="board-svg" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Stripboard"></svg>
          <div class="status-message" id="status-message" role="status" aria-live="polite" hidden></div>
        </main>
        <aside class="sidebar sidebar-right" aria-label="Nets and warnings sidebar">
          <div class="sidebar-panels" id="nets-sidebar" aria-live="polite"></div>
        </aside>
      </div>
    </div>
    <dialog id="export-dialog" class="export-dialog" aria-labelledby="export-dialog-title">
      <form id="export-form" class="export-form" novalidate>
        <h2 id="export-dialog-title" class="export-title">Export PNG</h2>
        <p class="panel-copy">True-scale board image at a 2.54 mm hole pitch. The board exports in its current orientation and view mode (X-ray and copper side included) on a white background, without UI highlights.</p>
        <div class="export-preset-row" role="group" aria-label="DPI presets">
          ${EXPORT_DPI_PRESETS.map((preset) => `<button type="button" class="btn btn-small" data-dpi-preset="${preset}" title="Set resolution to ${preset} DPI">${preset} DPI</button>`).join('')}
        </div>
        <label class="field">
          <span class="field-label">Resolution (DPI, 72–1200)</span>
          <input id="export-dpi" class="input" type="number" inputmode="numeric" min="72" max="1200" step="1" value="${DEFAULT_EXPORT_DPI}" autocomplete="off">
        </label>
        <p class="export-dimensions" id="export-dimensions" aria-live="polite"></p>
        <p class="export-status" id="export-status" role="status" hidden></p>
        <div class="export-actions">
          <button type="button" class="btn" id="export-cancel">Cancel</button>
          <button type="submit" class="btn btn-primary" id="export-confirm">Export</button>
        </div>
      </form>
    </dialog>
    <dialog id="help-dialog" class="export-dialog help-dialog" aria-labelledby="help-dialog-title">
      <div class="export-form">
        <h2 id="help-dialog-title" class="export-title">Shortcuts &amp; controls</h2>
        <div class="help-sections">
          <section class="help-section">
            <h3 class="help-heading">General</h3>
            <dl class="help-list">
              <div><dt><kbd>⌘/Ctrl</kbd>+<kbd>Z</kbd></dt><dd>Undo</dd></div>
              <div><dt><kbd>⇧⌘/Ctrl</kbd>+<kbd>Z</kbd> or <kbd>Ctrl</kbd>+<kbd>Y</kbd></dt><dd>Redo</dd></div>
              <div><dt><kbd>Esc</kbd></dt><dd>Cancel a gesture or return to Select</dd></div>
              <div><dt><kbd>?</kbd></dt><dd>Open this shortcut help</dd></div>
              <div><dt>Wheel / drag background</dt><dd>Zoom around the pointer / pan the board</dd></div>
              <div><dt><kbd>X</kbd></dt><dd>Toggle X-ray view: transparent component bodies reveal wires underneath</dd></div>
              <div><dt><kbd>C</kbd></dt><dd>Toggle copper-side view: flip the board to show only copper strips, holes and breaks</dd></div>
            </dl>
          </section>
          <section class="help-section">
            <h3 class="help-heading">Layout</h3>
            <dl class="help-list">
              <div><dt><kbd>V</kbd></dt><dd>Select tool</dd></div>
              <div><dt><kbd>A</kbd></dt><dd>Ad-hoc part: click pins, Enter finishes, Backspace removes last</dd></div>
              <div><dt><kbd>W</kbd></dt><dd>Wire tool: click start and end holes in one column</dd></div>
              <div><dt><kbd>B</kbd></dt><dd>Break tool: click a hole, or drag to toggle every hole entered</dd></div>
              <div><dt><kbd>R</kbd></dt><dd>Rotate the selected component 90° about pin 1</dd></div>
              <div><dt>Arrow keys</dt><dd>Nudge the selected component or break by one hole</dd></div>
              <div><dt><kbd>Shift</kbd>+arrows</dt><dd>Nudge the selected break by half a hole, placing it between holes</dd></div>
              <div><dt><kbd>Delete</kbd> / <kbd>Backspace</kbd></dt><dd>Delete the selected component, wire or break</dd></div>
            </dl>
          </section>
          <section class="help-section">
            <h3 class="help-heading">Nets sidebar</h3>
            <dl class="help-list">
              <div><dt>Assign pins</dt><dd>Select a net, then click pins on the board to add or remove them (confirm to move). Assign pins / Done assigning or Esc returns to layout editing</dd></div>
              <div><dt>Hover a pin</dt><dd>Probe its whole physical net on the board</dd></div>
              <div><dt>Hover a warning</dt><dd>Highlight the offending pin, wire or copper</dd></div>
              <div><dt>Status badges</dt><dd>Update live as you edit the layout, with the Nets panel always visible on the right</dd></div>
            </dl>
          </section>
        </div>
        <div class="export-actions">
          <button type="button" class="btn btn-primary" id="help-close">Close</button>
        </div>
      </div>
    </dialog>
  `;
}

function query<T extends Element>(root: ParentNode, selector: string): T {
  const element = root.querySelector<T>(selector);
  if (!element) throw new Error(`Missing element: ${selector}`);
  return element;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function isCountTemplate(value: string | undefined): value is CountTemplate {
  return value === 'dip' || value === 'header-1x' || value === 'header-2x';
}

function selectionExists(doc: VerocadDocument, selection: Selection | null): Selection | null {
  if (!selection) return null;
  if (selection.kind === 'component') {
    return doc.components.some((component) => component.id === selection.id) ? selection : null;
  }
  if (selection.kind === 'wire') {
    return doc.wires.some((wire) => wire.id === selection.id) ? selection : null;
  }
  return doc.cuts.some((cut) => cut.id === selection.id) ? selection : null;
}

interface PanGesture {
  pointerId: number;
  lastX: number;
  lastY: number;
  travel: number;
  moved: boolean;
  /** True for a plain click on the background in Select mode. */
  clearSelectionOnClick: boolean;
}

interface DragGesture {
  pointerId: number;
  componentId: string;
  startLogical: Point;
  startClientX: number;
  startClientY: number;
  active: boolean;
  offset: { ds: number; dp: number };
}

interface CutDragGesture {
  pointerId: number;
  cutId: string;
  startLogical: Point;
  startClientX: number;
  startClientY: number;
  active: boolean;
  startCentre: number;
  centre: number;
}

interface BreakGesture {
  pointerId: number;
  /** Last pointer position in drawing coordinates, for path interpolation. */
  lastLogical: Point;
  /** Holes visited by this gesture so far, toggled once each on commit. */
  painted: HoleRef[];
}

export interface CreateAppOptions {
  /** Storage for autosave (defaults to browser localStorage; null disables it). */
  storage?: StorageLike | null;
  /** Optional startup status message, e.g. a corrupt-autosave notice. */
  initialMessage?: string | null;
}

/** Mount the app shell and board view into `root`; returns the store. */
export function createApp(
  root: HTMLElement,
  initialDoc: VerocadDocument,
  options: CreateAppOptions = {},
): Store {
  root.innerHTML = shellMarkup();

  const svg = query<SVGSVGElement>(root, '#board-svg');
  const canvasArea = query<HTMLElement>(root, '#canvas-area');
  const layoutPanel = query<HTMLElement>(root, '#layout-panel');
  const netsSidebar = query<HTMLElement>(root, '#nets-sidebar');
  const boardSummary = query<HTMLElement>(root, '#board-summary');
  const orientationButton = query<HTMLButtonElement>(root, '#orientation-toggle');
  const xrayButton = query<HTMLButtonElement>(root, '#xray-toggle');
  const copperSideButton = query<HTMLButtonElement>(root, '#copper-side-toggle');
  const fitButton = query<HTMLButtonElement>(root, '#fit-button');
  const newButton = query<HTMLButtonElement>(root, '#new-button');
  const openButton = query<HTMLButtonElement>(root, '#open-button');
  const openInput = query<HTMLInputElement>(root, '#open-file');
  const saveButton = query<HTMLButtonElement>(root, '#save-button');
  const exportButton = query<HTMLButtonElement>(root, '#export-button');
  const exportDialog = query<HTMLDialogElement>(root, '#export-dialog');
  const exportForm = query<HTMLFormElement>(root, '#export-form');
  const exportDpiInput = query<HTMLInputElement>(root, '#export-dpi');
  const exportDimensionsEl = query<HTMLElement>(root, '#export-dimensions');
  const exportStatusEl = query<HTMLElement>(root, '#export-status');
  const exportCancelButton = query<HTMLButtonElement>(root, '#export-cancel');
  const exportConfirmButton = query<HTMLButtonElement>(root, '#export-confirm');
  const exportPresetButtons = [
    ...exportDialog.querySelectorAll<HTMLButtonElement>('[data-dpi-preset]'),
  ];
  const helpButton = query<HTMLButtonElement>(root, '#help-button');
  const helpDialog = query<HTMLDialogElement>(root, '#help-dialog');
  const helpCloseButton = query<HTMLButtonElement>(root, '#help-close');
  const undoButton = query<HTMLButtonElement>(root, '#undo-button');
  const redoButton = query<HTMLButtonElement>(root, '#redo-button');
  const sizeForm = query<HTMLFormElement>(root, '#board-size-form');
  const stripsInput = query<HTMLInputElement>(root, '#board-strips');
  const holesInput = query<HTMLInputElement>(root, '#board-holes');
  const statusMessage = query<HTMLElement>(root, '#status-message');

  const store = createStore(initialDoc);
  if (options.initialMessage) {
    store.updateUI({ message: options.initialMessage });
  }
  let canvasSize: Size = { width: 0, height: 0 };

  // Autosave: debounced write whenever the document changes. New board cancels
  // pending writes and clears the stored copy; Open schedules the loaded doc.
  const storage =
    options.storage !== undefined ? options.storage : getBrowserStorage();
  const autosaver = createAutosaver(storage, {
    onError: storage
      ? (error) => store.updateUI({ message: `Autosave failed: ${error}` })
      : undefined,
  });
  let autosaveEnabled = true;
  let lastAutosaveDoc = store.getState().doc;
  store.subscribe((state) => {
    if (state.doc === lastAutosaveDoc) return;
    lastAutosaveDoc = state.doc;
    if (autosaveEnabled) autosaver.schedule(state.doc);
  });

  // Template picker values survive sidebar re-renders.
  const templateCounts: Record<CountTemplate, string> = {
    dip: String(DIP_PIN_COUNT.default),
    'header-1x': String(HEADER_1X_PIN_COUNT.default),
    'header-2x': String(HEADER_2X_COLUMNS.default),
  };

  function measureCanvas(): boolean {
    const rect = canvasArea.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return false;
    if (rect.width === canvasSize.width && rect.height === canvasSize.height) return false;
    canvasSize = { width: rect.width, height: rect.height };
    return true;
  }

  function fitToCanvas(patch: Partial<UIState> = {}): void {
    if (canvasSize.width <= 0 || canvasSize.height <= 0) {
      if (Object.keys(patch).length > 0) store.updateUI(patch);
      return;
    }
    const { doc } = store.getState();
    const viewport = fitViewport(boardExtent(doc.board), canvasSize);
    store.updateUI({ ...patch, viewport });
  }

  function setInputsFromDoc(doc: VerocadDocument): void {
    stripsInput.value = String(doc.board.strips);
    holesInput.value = String(doc.board.holesPerStrip);
  }

  function orientationLabel(orientation: Orientation): string {
    return orientation === 'horizontal' ? 'Horizontal' : 'Vertical';
  }

  function kindForTemplate(type: TemplateType): TemplateKindResult {
    if (type === 'to92' || type === 'terminal') return kindFromTemplate(type);
    const raw = templateCounts[type].trim();
    const count = raw === '' ? Number.NaN : Number(raw);
    return kindFromTemplate(type, count);
  }

  function toolButton(
    ui: UIState,
    tool: Tool,
    label: string,
    title: string,
    shortcut?: string,
  ): string {
    const active = ui.tool === tool;
    const keys = shortcut ? ` aria-keyshortcuts="${escapeHtml(shortcut)}"` : '';
    return `<button type="button" class="tool-btn${active ? ' is-active' : ''}" data-tool="${tool}" aria-pressed="${active ? 'true' : 'false'}"${keys} title="${escapeHtml(title)}">${escapeHtml(label)}</button>`;
  }

  function toolsPanelMarkup(ui: UIState): string {
    const countInput = (
      type: CountTemplate,
      range: { min: number; max: number; step: number },
      label: string,
    ): string =>
      `<input class="input tool-count" type="number" inputmode="numeric" min="${range.min}" max="${range.max}" step="${range.step}" value="${escapeHtml(templateCounts[type])}" data-template-input="${type}" aria-label="${escapeHtml(label)}">`;

    return `
      <section class="panel">
        <h2 class="panel-title">Layout tools</h2>
        <div class="tool-grid">
          ${toolButton(ui, 'select', 'Select (V)', 'Select components, wires and breaks; drag or use arrow keys to move (V, Esc)', 'v')}
        </div>
        <div class="tool-row">
          ${countInput('dip', DIP_PIN_COUNT, 'DIP pin count')}
          ${toolButton(ui, 'dip', 'DIP-N', 'Place a DIP package anchored at pin 1')}
        </div>
        <div class="tool-row">
          ${countInput('header-1x', HEADER_1X_PIN_COUNT, '1×N header pin count')}
          ${toolButton(ui, 'header-1x', 'Header 1×N', 'Place a single-row header anchored at pin 1')}
        </div>
        <div class="tool-row">
          ${countInput('header-2x', HEADER_2X_COLUMNS, '2×N header column count N')}
          ${toolButton(ui, 'header-2x', 'Header 2×N', 'Place a two-row header; N is the number of columns')}
        </div>
        <div class="tool-row tool-row-pair">
          ${toolButton(ui, 'to92', 'TO-92', 'Place a 3-pin TO-92 transistor')}
          ${toolButton(ui, 'terminal', 'Terminal', 'Place a single-pin terminal')}
        </div>
        <div class="tool-row tool-row-pair">
          ${toolButton(ui, 'adhoc', 'Ad-hoc (A)', 'Click holes in pin order to build a custom part; Enter or Finish places it, Backspace removes the last pin, Esc cancels (A)', 'a')}
          ${toolButton(ui, 'wire', 'Wire (W)', 'Click a start hole then an end hole in the same position to draw a jumper wire; Esc cancels (W)', 'w')}
        </div>
        <div class="tool-grid">
          ${toolButton(ui, 'break', 'Break (B)', 'Click a hole to toggle its break, or press and drag across holes to toggle every hole entered; Esc cancels (B)', 'b')}
        </div>
        ${toolDraftMarkup(ui)}
      </section>
    `;
  }

  function toolDraftMarkup(ui: UIState): string {
    if (ui.tool === 'adhoc') {
      const count = ui.adhocDraft.length;
      const pinLabel = `${count} pin${count === 1 ? '' : 's'}`;
      return `
        <div class="tool-draft" data-adhoc-draft="${count}">
          <div class="tool-draft-row">
            <span class="tool-draft-count">${pinLabel} clicked</span>
            <button type="button" class="btn btn-small btn-primary" data-action="finish-adhoc"${count === 0 ? ' disabled' : ''} title="Place the ad-hoc part (Enter)">Finish (Enter)</button>
          </div>
        </div>
      `;
    }
    if (ui.tool === 'wire') {
      const start = ui.wireStart;
      if (!start) return '';
      return `
        <div class="tool-draft" data-wire-draft="started">
          <p class="tool-draft-status">Start: strip ${start.strip}, position ${start.position}</p>
        </div>
      `;
    }
    if (ui.tool === 'break') {
      const painted = ui.breakDrag ? ui.breakDrag.length : null;
      if (painted === null) return '';
      const status = `${painted} hole${painted === 1 ? '' : 's'} toggled`;
      return `
        <div class="tool-draft" data-break-draft="dragging">
          <p class="tool-draft-status">${escapeHtml(status)}</p>
        </div>
      `;
    }
    return '';
  }

  function selectionPanelMarkup(doc: VerocadDocument, selection: Selection | null): string {
    if (selection?.kind === 'wire') {
      const wire = doc.wires.find((item) => item.id === selection.id);
      if (wire) {
        return `
          <section class="panel">
            <h2 class="panel-title">Selection</h2>
            <div class="selection-summary">
              <span class="colour-swatch" style="background:${escapeHtml(PALETTE.wire)}" aria-hidden="true"></span>
              <strong>Wire</strong>
              <span class="component-kind">strip ${wire.a.strip}, pos ${wire.a.position} ↔ strip ${wire.b.strip}, pos ${wire.b.position}</span>
            </div>
            <div class="selection-actions">
              <button type="button" class="btn btn-small btn-danger" data-action="delete" title="Delete wire (Delete)">Delete</button>
            </div>
          </section>
        `;
      }
    }
    if (selection?.kind === 'cut') {
      const cut = doc.cuts.find((item) => item.id === selection.id);
      if (cut) {
        const atHole = Math.abs(cut.centre - Math.round(cut.centre)) < 1e-9;
        const location = atHole
          ? `strip ${cut.strip}, pos ${cut.centre}`
          : `strip ${cut.strip}, between pos ${Math.floor(cut.centre)}–${Math.ceil(cut.centre)}`;
        return `
          <section class="panel">
            <h2 class="panel-title">Selection</h2>
            <div class="selection-summary">
              <span class="colour-swatch" style="background:${escapeHtml(PALETTE.break)}" aria-hidden="true"></span>
              <strong>Break</strong>
              <span class="component-kind">${location}</span>
            </div>
            <div class="selection-actions">
              <button type="button" class="btn btn-small btn-danger" data-action="delete" title="Delete break (Delete)">Delete</button>
            </div>
          </section>
        `;
      }
    }
    const component =
      selection?.kind === 'component'
        ? doc.components.find((item) => item.id === selection.id) ?? null
        : null;
    if (!component) {
      return `
        <section class="panel">
          <h2 class="panel-title">Selection</h2>
          <p class="panel-copy">Nothing selected.</p>
        </section>
      `;
    }
    const colour = component.colour ?? PALETTE.body;
    return `
      <section class="panel">
        <h2 class="panel-title">Selection</h2>
        <div class="selection-summary">
          <span class="colour-swatch" style="background:${escapeHtml(colour)}" aria-hidden="true"></span>
          <strong>${escapeHtml(component.ref)}</strong>
          <span class="component-kind">${escapeHtml(describeKind(component.kind))}</span>
        </div>
        <div class="selection-actions">
          <button type="button" class="btn btn-small" data-action="rotate" title="Rotate 90° clockwise about pin 1 (R)">Rotate (R)</button>
          <button type="button" class="btn btn-small btn-danger" data-action="delete" title="Delete component and remove its pins from nets (Delete)">Delete</button>
        </div>
      </section>
    `;
  }

  function componentEditorMarkup(component: Component, orientation: Orientation): string {
    const pins = component.pins
      .map(
        (pin, index) => `
          <label class="pin-field">
            <span class="pin-index">${index + 1}</span>
            <input class="input pin-input" data-field="pin-name" data-pin-index="${index}" value="${escapeHtml(pin.name)}" autocomplete="off" spellcheck="false" aria-label="Pin ${index + 1} name">
          </label>`,
      )
      .join('');
    const colour = component.colour ?? PALETTE.body;

    let bodyMarginSection = '';
    if (component.kind.type === 'adhoc') {
      const margins = getAdhocBodyMargins(component.kind);
      const vertical = orientation === 'vertical';
      // Map screen sides to canonical margins so the labels match what the
      // user sees. In vertical view strip runs right-to-left.
      const fields: { key: keyof BodyMargins; label: string; side: string }[] = [
        { key: vertical ? 'positionLow' : 'stripLow', label: '↑ Top', side: 'top' },
        { key: vertical ? 'positionHigh' : 'stripHigh', label: '↓ Bottom', side: 'bottom' },
        { key: vertical ? 'stripHigh' : 'positionLow', label: '← Left', side: 'left' },
        { key: vertical ? 'stripLow' : 'positionHigh', label: '→ Right', side: 'right' },
      ];
      const hasExtra = Object.values(margins).some((value) => value !== 0);
      bodyMarginSection = `
        <div class="field">
          <span class="field-label" title="Extra body around the pins, in hole units; negative values shrink the body inside the pins">Extra body (holes)</span>
          <div class="body-margin-grid">
            ${fields
              .map(
                (field) => `
              <label class="body-margin-field">
                <span class="body-margin-label">${field.label}</span>
                <input class="input body-margin-input" type="number" inputmode="decimal" step="0.5" data-field="body-margin" data-margin-key="${field.key}" value="${escapeHtml(String(margins[field.key]))}" aria-label="Extra ${field.side} body margin in holes">
              </label>`,
              )
              .join('')}
          </div>
          <button type="button" class="btn btn-small body-margin-reset" data-action="reset-body-margins" title="Return the body to the auto-fitted size around the pins"${hasExtra ? '' : ' disabled'}>Reset to auto-fit</button>
        </div>`;
    }

    return `
      <form class="component-editor" data-component-editor="${escapeHtml(component.id)}" novalidate>
        <label class="field">
          <span class="field-label">Reference</span>
          <input class="input" data-field="ref" value="${escapeHtml(component.ref)}" autocomplete="off" spellcheck="false" aria-label="Reference for ${escapeHtml(component.ref)}">
        </label>
        <div class="field">
          <span class="field-label">Pin names</span>
          <div class="pin-grid">${pins}</div>
        </div>
        ${bodyMarginSection}
        <div class="colour-row">
          <label class="field colour-field">
            <span class="field-label">Body colour</span>
            <input class="input colour-input" type="color" data-field="colour" value="${escapeHtml(colour)}" aria-label="Body colour for ${escapeHtml(component.ref)}">
          </label>
          <button type="button" class="btn btn-small" data-action="reset-colour" title="Use the default body colour"${component.colour ? '' : ' disabled'}>Reset</button>
        </div>
      </form>
    `;
  }

  function componentsPanelMarkup(
    doc: VerocadDocument,
    selection: Selection | null,
  ): string {
    const items = doc.components
      .map((component) => {
        const selected = selection?.kind === 'component' && selection.id === component.id;
        const colour = component.colour ?? PALETTE.body;
        const pinCount = component.pins.length;
        const pinLabel = `${pinCount} pin${pinCount === 1 ? '' : 's'}`;
        return `
          <li class="component-item${selected ? ' is-selected' : ''}" data-component-item="${escapeHtml(component.id)}">
            <button type="button" class="component-row" data-action="select-component" aria-pressed="${selected ? 'true' : 'false'}" title="Select ${escapeHtml(component.ref)}">
              <span class="colour-swatch" style="background:${escapeHtml(colour)}" aria-hidden="true"></span>
              <span class="component-ref">${escapeHtml(component.ref)}</span>
              <span class="component-kind">${escapeHtml(describeKind(component.kind))}</span>
              <span class="component-pincount">${pinLabel}</span>
            </button>
            ${selected ? componentEditorMarkup(component, doc.board.orientation) : ''}
          </li>
        `;
      })
      .join('');
    const body =
      doc.components.length === 0
        ? `<p class="panel-copy">No components yet.</p>`
        : `<ul class="component-list">${items}</ul>`;
    return `
      <section class="panel">
        <h2 class="panel-title">Components <span class="panel-count">${doc.components.length}</span></h2>
        ${body}
      </section>
    `;
  }

  function netNameMap(doc: VerocadDocument): Map<string, string> {
    return new Map(doc.nets.map((net) => [net.id, net.name] as const));
  }

  function warningRowMarkup(
    warning: CheckWarning,
    netNames: ReadonlyMap<string, string>,
  ): string {
    const key = warningKey(warning);
    const message = formatWarning(warning, netNames);
    return `
      <button type="button" class="warning-row warning-${escapeHtml(warning.type)}" data-warning-key="${escapeHtml(key)}" data-warning-type="${escapeHtml(warning.type)}" title="Highlight ${escapeHtml(warningTypeLabel(warning).toLowerCase())} on the board">
        <span class="warning-type">${escapeHtml(warningTypeLabel(warning))}</span>
        <span class="warning-text">${escapeHtml(message)}</span>
      </button>
    `;
  }

  function warningsPanelMarkup(doc: VerocadDocument, check: CheckResult): string {
    const netNames = netNameMap(doc);
    const count = check.warnings.length;
    const body =
      count === 0
        ? `<p class="panel-copy">No warnings.</p>`
        : `<div class="warning-list">${check.warnings
            .map((warning) => warningRowMarkup(warning, netNames))
            .join('')}</div>`;
    return `
      <section class="panel warnings-panel" data-warnings-panel="true">
        <div class="panel-heading-row">
          <h2 class="panel-title">Warnings <span class="panel-count" data-warning-count="${count}">${count}</span></h2>
        </div>
        ${body}
      </section>
    `;
  }

  function layoutPanelMarkup(state: AppState): string {
    return (
      toolsPanelMarkup(state.ui) +
      selectionPanelMarkup(state.doc, state.ui.selection) +
      componentsPanelMarkup(state.doc, state.ui.selection)
    );
  }

  function netGuidanceMarkup(
    doc: VerocadDocument,
    activeNetId: string | null,
  ): { html: string; hasActive: boolean } {
    const activeNet = activeNetId
      ? doc.nets.find((net) => net.id === activeNetId) ?? null
      : null;
    if (activeNet) {
      return {
        hasActive: true,
        html: `Active net: <strong>${escapeHtml(activeNet.name)}</strong>`,
      };
    }
    return { hasActive: false, html: '' };
  }

  function netsPanelMarkup(state: AppState, check: CheckResult): string {
    const { doc, ui } = state;
    const netNames = netNameMap(doc);
    const activeNetId =
      ui.activeNetId && doc.nets.some((net) => net.id === ui.activeNetId)
        ? ui.activeNetId
        : null;
    const assigning = ui.tool === 'assign';
    const guidance = netGuidanceMarkup(doc, activeNetId);
    const items = doc.nets
      .map((net) => {
        const active = net.id === ui.activeNetId;
        const result = check.netById.get(net.id) ?? null;
        const status = result?.status ?? 'empty';
        const badge = `<span class="net-status status-${status}" data-net-status="${status}">${escapeHtml(netStatusLabel(status))}</span>`;
        let details = '';
        if (result?.status === 'open') {
          details += `<p class="net-detail net-groups" data-net-groups="true"><span class="net-detail-label">Groups:</span> <span class="net-group-list">${escapeHtml(formatNetGroups(result.groups))}</span></p>`;
        }
        if (result?.status === 'shorted') {
          details += `<p class="net-detail net-shorted" data-net-shorted="true">${escapeHtml(formatShortedWith(result.shortedWith, netNames))}</p>`;
        }
        const perNetWarnings =
          result && result.warnings.length > 0
            ? `<div class="net-warning-list" data-net-warnings="${result.warnings.length}">${result.warnings
                .map((warning) => warningRowMarkup(warning, netNames))
                .join('')}</div>`
            : '';
        const pinList =
          net.pins.length === 0
            ? `<p class="net-empty">No pins assigned yet.</p>`
            : `<ul class="net-pin-list">${net.pins
                .map(
                  (pinRef) => `
                    <li class="net-pin-row" data-net-pin="${escapeHtml(pinRef)}" data-net-id="${escapeHtml(net.id)}">
                      <span class="net-pin-ref">${escapeHtml(pinRef)}</span>
                      <button type="button" class="net-pin-remove" data-action="remove-pin" title="Remove ${escapeHtml(pinRef)} from ${escapeHtml(net.name)}" aria-label="Remove ${escapeHtml(pinRef)} from net ${escapeHtml(net.name)}">Remove</button>
                    </li>`,
                )
                .join('')}</ul>`;
        return `
          <li class="net-item${active ? ' is-active' : ''}" data-net-item="${escapeHtml(net.id)}" data-net-result="${status}">
            <div class="net-header">
              <button type="button" class="net-select" data-action="select-net" aria-pressed="${active ? 'true' : 'false'}" title="Select ${escapeHtml(net.name)} for pin assignment" aria-label="Select net ${escapeHtml(net.name)}"><span class="net-dot" aria-hidden="true"></span></button>
              <input class="input net-name-input" data-field="net-name" value="${escapeHtml(net.name)}" autocomplete="off" spellcheck="false" aria-label="Net name for ${escapeHtml(net.name)}">
              <button type="button" class="btn btn-small btn-danger net-delete" data-action="delete-net" title="Delete net ${escapeHtml(net.name)}" aria-label="Delete net ${escapeHtml(net.name)}">Delete</button>
            </div>
            <div class="net-status-row">${badge}</div>
            ${details}
            ${pinList}
            ${perNetWarnings}
          </li>
        `;
      })
      .join('');
    const listMarkup =
      doc.nets.length === 0
        ? `<p class="panel-copy">No nets yet.</p>`
        : `<ul class="net-list">${items}</ul>`;
    return `
      <section class="panel nets-panel">
        <div class="panel-heading-row">
          <h2 class="panel-title">Nets <span class="panel-count">${doc.nets.length}</span></h2>
          <button type="button" class="btn btn-small btn-primary" data-action="new-net" title="Create a new net and make it active">New net</button>
        </div>
        <p class="net-guidance${guidance.hasActive ? ' is-active-net' : ''}" data-net-guidance="true"${guidance.html ? '' : ' hidden'}>${guidance.html}</p>
        <div class="net-assign-row">
          <button type="button" class="btn btn-small net-assign-btn${assigning ? ' is-active' : ''}" data-action="toggle-assign" aria-pressed="${assigning ? 'true' : 'false'}" title="${assigning ? 'Stop assigning pins and return to Select' : 'Click pins on the board to add them to the active net'}"${activeNetId === null ? ' disabled' : ''}>${assigning ? 'Done assigning' : 'Assign pins'}</button>
        </div>
        ${listMarkup}
      </section>
      ${warningsPanelMarkup(doc, check)}
    `;
  }

  /** Update active-net, assignment, guidance and hover/focus classes without rebuilding the sidebar. */
  function syncSidebar(state: AppState): void {
    const { doc, ui } = state;
    const activeId =
      ui.activeNetId && doc.nets.some((net) => net.id === ui.activeNetId)
        ? ui.activeNetId
        : null;
    const assigning = ui.tool === 'assign';
    for (const item of netsSidebar.querySelectorAll<HTMLElement>('[data-net-item]')) {
      const active = item.dataset.netItem === activeId;
      item.classList.toggle('is-active', active);
      const select = item.querySelector<HTMLButtonElement>('[data-action="select-net"]');
      if (select) select.setAttribute('aria-pressed', active ? 'true' : 'false');
    }
    for (const row of netsSidebar.querySelectorAll<HTMLElement>('[data-net-pin]')) {
      row.classList.toggle(
        'is-pin-hover',
        ui.hoverPinRef !== null && row.dataset.netPin === ui.hoverPinRef,
      );
    }
    const guidance = netsSidebar.querySelector<HTMLElement>('[data-net-guidance]');
    if (guidance) {
      const content = netGuidanceMarkup(doc, activeId);
      guidance.innerHTML = content.html;
      guidance.hidden = !content.html;
      guidance.classList.toggle('is-active-net', content.hasActive);
    }
    const assignButton = netsSidebar.querySelector<HTMLButtonElement>(
      '[data-action="toggle-assign"]',
    );
    if (assignButton) {
      assignButton.textContent = assigning ? 'Done assigning' : 'Assign pins';
      assignButton.setAttribute('aria-pressed', assigning ? 'true' : 'false');
      assignButton.classList.toggle('is-active', assigning);
      assignButton.disabled = activeId === null;
      assignButton.title = assigning
        ? 'Stop assigning pins and return to Select'
        : activeId === null
          ? 'Select a net first'
          : 'Click pins on the board to add them to the active net';
    }
    for (const row of netsSidebar.querySelectorAll<HTMLElement>('[data-warning-key]')) {
      const key = row.dataset.warningKey ?? '';
      row.classList.toggle(
        'is-warning-hover',
        ui.hoverWarningKey !== null && key === ui.hoverWarningKey,
      );
      row.classList.toggle(
        'is-warning-pinned',
        ui.pinnedWarningKey !== null && key === ui.pinnedWarningKey,
      );
    }
  }

  function computeGhost(state: AppState): GhostPreview | null {
    const { doc, ui } = state;
    if (ui.tool === 'assign') return null;
    if (ui.drag) {
      if (ui.drag.kind !== 'component') return null;
      const dragState = ui.drag;
      const component = doc.components.find((item) => item.id === dragState.componentId);
      if (!component) return null;
      const preview = translateComponent(
        component,
        dragState.offset.ds,
        dragState.offset.dp,
      );
      return { component: preview, valid: componentPinsInBounds(doc.board, preview) };
    }
    if (ui.tool === 'adhoc') {
      // Live preview: pins clicked so far plus the hole under the pointer as
      // the tentative next pin; the body auto-fits just like the real part.
      const holes: HoleRef[] = [...ui.adhocDraft];
      if (ui.hover) holes.push(ui.hover.hole);
      if (holes.length === 0) return null;
      const preview = buildAdhocComponent(
        holes,
        autoRef(doc, { type: 'adhoc' }),
        'ghost',
      );
      return { component: preview, valid: componentPinsInBounds(doc.board, preview) };
    }
    if (ui.toolKind && ui.hover) {
      const preview = buildComponent(
        ui.toolKind,
        ui.hover.hole,
        autoRef(doc, ui.toolKind),
        'ghost',
      );
      return { component: preview, valid: componentPinsInBounds(doc.board, preview) };
    }
    return null;
  }

  function computeWirePreview(state: AppState): WirePreviewState | null {
    const { doc, ui } = state;
    if (ui.tool !== 'wire' || !ui.wireStart) return null;
    const a = ui.wireStart;
    if (ui.hover) {
      const b = ui.hover.hole;
      return { a, b, valid: validateWireEndpoints(doc, a, b) === null };
    }
    if (ui.pointer) {
      const viewBoard = boardForView(doc.board, ui.copperSide);
      return { a, b: logicalToCanonical(viewBoard, ui.pointer), valid: false };
    }
    return null;
  }

  function breakPreviewHoles(state: AppState): HoleRef[] | null {
    const { ui } = state;
    if (ui.tool !== 'break') return null;
    if (ui.breakDrag) return ui.breakDrag;
    if (ui.hover) return [ui.hover.hole];
    return null;
  }

  function computeBreakPreview(state: AppState): HoleRef[] | null {
    const { doc } = state;
    const holes = breakPreviewHoles(state);
    if (!holes) return null;
    const uncut = holes.filter((hole) => !isHoleCut(doc.cuts, hole));
    return uncut.length > 0 ? uncut : null;
  }

  function computeBreakRemovePreview(state: AppState): HoleRef[] | null {
    const { doc } = state;
    const holes = breakPreviewHoles(state);
    if (!holes) return null;
    const cut = holes.filter((hole) => isHoleCut(doc.cuts, hole));
    return cut.length > 0 ? cut : null;
  }

  function buildOverlays(state: AppState, check: CheckResult): OverlayState | undefined {
    const { ui } = state;
    const ghost = computeGhost(state);
    const wirePreview = computeWirePreview(state);
    const breakPreview = computeBreakPreview(state);
    const breakRemovePreview = computeBreakRemovePreview(state);
    const selected = ui.tool === 'assign' ? null : ui.selection;

    const highlightHoles = new Set<string>();
    const highlightPins = new Set<PinRef>();
    const highlightWires = new Set<string>();
    const addHighlights = (sets: HighlightSets | null): void => {
      if (!sets) return;
      for (const hole of sets.holes) highlightHoles.add(hole);
      for (const pin of sets.pins) highlightPins.add(pin);
      for (const wire of sets.wires) highlightWires.add(wire);
    };
    addHighlights(probeHighlights(check, ui.hoverPinRef));

    const warningFocus = warningHighlights(
      check,
      ui.hoverWarningKey ?? ui.pinnedWarningKey,
    );
    const hasWarningFocus =
      warningFocus !== null &&
      (warningFocus.holes.size > 0 ||
        warningFocus.pins.size > 0 ||
        warningFocus.wires.size > 0);

    const shorts = shortHighlights(check);
    const warningData = warningOverlayData(check);
    const focusPin = ui.hoverPinRef;
    const hasHighlights =
      highlightHoles.size > 0 ||
      highlightPins.size > 0 ||
      highlightWires.size > 0 ||
      focusPin !== null;
    const hasShorts = shorts.holes.size > 0 || shorts.wires.size > 0;
    const hasWarnings =
      warningData.pins.size > 0 || warningData.wireEndpoints.length > 0;
    if (
      !selected &&
      !ghost &&
      !wirePreview &&
      !(breakPreview && breakPreview.length > 0) &&
      !(breakRemovePreview && breakRemovePreview.length > 0) &&
      !hasHighlights &&
      !hasShorts &&
      !hasWarnings &&
      !hasWarningFocus
    ) {
      return undefined;
    }
    return {
      selected,
      ghost,
      wirePreview,
      breakPreview,
      breakRemovePreview,
      highlightHoles: highlightHoles.size > 0 ? highlightHoles : undefined,
      highlightPins: highlightPins.size > 0 ? highlightPins : undefined,
      highlightWires: highlightWires.size > 0 ? highlightWires : undefined,
      focusPin: focusPin ?? undefined,
      shortHoles: shorts.holes.size > 0 ? shorts.holes : undefined,
      shortWires: shorts.wires.size > 0 ? shorts.wires : undefined,
      warningPins: warningData.pins.size > 0 ? warningData.pins : undefined,
      warningWireEndpoints:
        warningData.wireEndpoints.length > 0 ? warningData.wireEndpoints : undefined,
      warningFocus: hasWarningFocus ? warningFocus : undefined,
    };
  }

  /** Board document including any live cut-drag preview (committed on release). */
  function previewBoardDoc(doc: VerocadDocument, ui: UIState): VerocadDocument {
    if (ui.drag?.kind === 'cut') {
      const moved = moveCut(doc, ui.drag.cutId, ui.drag.centre);
      if (moved.ok) return moved.doc;
    }
    return doc;
  }

  function overlaySignature(ui: UIState): string {
    return JSON.stringify({
      selection: ui.selection,
      drag: ui.drag,
      hover: ui.hover,
      pointer: ui.pointer,
      toolKind: ui.toolKind,
      tool: ui.tool,
      adhocDraft: ui.adhocDraft,
      wireStart: ui.wireStart,
      breakDrag: ui.breakDrag,
      hoverPinRef: ui.hoverPinRef,
      hoverWarningKey: ui.hoverWarningKey,
      pinnedWarningKey: ui.pinnedWarningKey,
    });
  }

  // Render bookkeeping so pan/zoom do not rebuild the SVG content or sidebar.
  let renderedDoc: VerocadDocument | null = null;
  let renderedBoardDoc: VerocadDocument | null = null;
  let renderedBodiesTransparent: boolean | null = null;
  let renderedCopperSide: boolean | null = null;
  let renderedOverlayKey: string | null = null;
  let renderedLayoutKey: string | null = null;
  let renderedLayoutDoc: VerocadDocument | null = null;
  let renderedNetsDoc: VerocadDocument | null = null;
  let renderedMessage: string | null | undefined = undefined;
  let renderedToolClass = '';

  function syncXrayButton(transparent: boolean): void {
    xrayButton.textContent = transparent ? 'X-ray: On' : 'X-ray: Off';
    xrayButton.setAttribute('aria-pressed', transparent ? 'true' : 'false');
    xrayButton.classList.toggle('is-active', transparent);
  }

  function syncCopperSideButton(copperSide: boolean): void {
    copperSideButton.textContent = copperSide ? 'Copper side: On' : 'Copper side: Off';
    copperSideButton.setAttribute('aria-pressed', copperSide ? 'true' : 'false');
    copperSideButton.classList.toggle('is-active', copperSide);
  }

  function render(state: AppState): void {
    const { doc, ui, history } = state;
    const docChanged = renderedDoc !== doc;
    const viewChanged =
      renderedBodiesTransparent !== ui.bodiesTransparent ||
      renderedCopperSide !== ui.copperSide;

    if (docChanged) {
      renderedDoc = doc;
      setInputsFromDoc(doc);
      boardSummary.textContent = `${doc.board.strips} × ${doc.board.holesPerStrip}`;
      const label = orientationLabel(doc.board.orientation);
      orientationButton.textContent = `Orientation: ${label}`;
      orientationButton.setAttribute(
        'aria-label',
        `Toggle orientation, currently ${label.toLowerCase()}`,
      );
      svg.setAttribute(
        'aria-label',
        `Stripboard, ${doc.board.strips} strips by ${doc.board.holesPerStrip} holes, ${label.toLowerCase()} orientation`,
      );
    }
    if (viewChanged) {
      renderedBodiesTransparent = ui.bodiesTransparent;
      renderedCopperSide = ui.copperSide;
      syncXrayButton(ui.bodiesTransparent);
      syncCopperSideButton(ui.copperSide);
    }

    const check = checkResultFor(doc);
    const overlays = buildOverlays(state, check);
    const overlayKey = overlaySignature(ui);
    const boardDoc = previewBoardDoc(doc, ui);
    const boardChanged = renderedBoardDoc !== boardDoc;
    if (boardChanged || viewChanged) {
      renderedBoardDoc = boardDoc;
      renderedOverlayKey = overlayKey;
      // Base layers are rebuilt only when the document, a break-drag preview
      // or the view mode changes; hover and drag previews update the trailing
      // live overlays group on their own.
      const viewOptions = {
        transparentBodies: ui.bodiesTransparent,
        copperSide: ui.copperSide,
      };
      svg.innerHTML =
        `<g data-live-base="true">${renderBoardContent(boardDoc, undefined, viewOptions)}</g>` +
        `<g data-live-overlays="true" pointer-events="none">${renderOverlayLayer(boardDoc, overlays, viewOptions)}</g>`;
    } else if (renderedOverlayKey !== overlayKey) {
      renderedOverlayKey = overlayKey;
      const liveOverlays = svg.querySelector<SVGGElement>('[data-live-overlays]');
      if (liveOverlays) {
        liveOverlays.innerHTML = renderOverlayLayer(boardDoc, overlays, {
          copperSide: ui.copperSide,
        });
      }
    }

    if (canvasSize.width > 0 && canvasSize.height > 0) {
      svg.setAttribute('width', String(canvasSize.width));
      svg.setAttribute('height', String(canvasSize.height));
      const box = viewportToViewBox(ui.viewport, canvasSize);
      svg.setAttribute('viewBox', `${box.x} ${box.y} ${box.width} ${box.height}`);
    }

    undoButton.disabled = history.past.length === 0;
    redoButton.disabled = history.future.length === 0;

    const layoutKey = [
      ui.tool,
      ui.selection ? `${ui.selection.kind}:${ui.selection.id}` : '',
      ui.adhocDraft.length,
      ui.wireStart ? `${ui.wireStart.strip},${ui.wireStart.position}` : '',
      ui.breakDrag ? `b${ui.breakDrag.length}` : '',
    ].join('|');
    if (renderedLayoutKey !== layoutKey || renderedLayoutDoc !== doc) {
      renderedLayoutKey = layoutKey;
      renderedLayoutDoc = doc;
      layoutPanel.innerHTML = layoutPanelMarkup(state);
    }
    if (renderedNetsDoc !== doc) {
      renderedNetsDoc = doc;
      netsSidebar.innerHTML = netsPanelMarkup(state, check);
    }
    syncSidebar(state);

    const toolClass =
      ui.tool === 'assign'
        ? 'tool-assign'
        : ui.tool === 'select'
          ? 'tool-select'
          : ui.tool === 'wire'
            ? 'tool-wire'
            : ui.tool === 'break'
              ? 'tool-break'
              : ui.tool === 'adhoc'
                ? 'tool-adhoc'
                : 'tool-place';
    if (renderedToolClass !== toolClass) {
      if (renderedToolClass) svg.classList.remove(renderedToolClass);
      svg.classList.add(toolClass);
      renderedToolClass = toolClass;
    }
    svg.classList.toggle('is-dragging', Boolean(ui.drag));

    if (renderedMessage !== ui.message) {
      renderedMessage = ui.message;
      if (ui.message) {
        statusMessage.textContent = ui.message;
        statusMessage.hidden = false;
      } else {
        statusMessage.textContent = '';
        statusMessage.hidden = true;
      }
    }
  }

  // Initial measurement and zoom-to-fit before the first paint.
  measureCanvas();
  fitToCanvas();
  store.subscribe(render);
  render(store.getState());

  // Window / container resize: re-measure and zoom to fit.
  if (typeof ResizeObserver !== 'undefined') {
    const observer = new ResizeObserver(() => {
      if (measureCanvas()) fitToCanvas();
    });
    observer.observe(canvasArea);
  } else {
    window.addEventListener('resize', () => {
      if (measureCanvas()) fitToCanvas();
    });
  }

  // ----- Component actions -------------------------------------------------

  function tryPlaceAt(hole: HoleRef, kind: ComponentKind): void {
    const { doc } = store.getState();
    const result = placeComponent(doc, kind, hole);
    if (!result.ok) {
      store.updateUI({ message: result.error });
      return;
    }
    store.setDocument(result.doc);
    store.updateUI({
      selection: { kind: 'component', id: result.component.id },
      message: null,
    });
  }

  function handleAdhocClick(hole: HoleRef): void {
    const { ui } = store.getState();
    store.updateUI({
      adhocDraft: addAdhocDraftHole(ui.adhocDraft, hole),
      message: null,
    });
  }

  function finishAdhocPart(): void {
    const { doc, ui } = store.getState();
    if (ui.tool !== 'adhoc') return;
    lastAdhocClick = null;
    const result = finalizeAdhocDraft(doc, ui.adhocDraft);
    if (!result.ok) {
      store.updateUI({ message: result.error });
      return;
    }
    store.setDocument(result.doc);
    store.updateUI({
      adhocDraft: [],
      selection: { kind: 'component', id: result.component.id },
      message: null,
    });
  }

  function handleWireClick(hole: HoleRef): void {
    const { doc, ui } = store.getState();
    const outcome = resolveWireClick(doc, ui.wireStart, hole);
    if (outcome.doc) store.setDocument(outcome.doc);
    const patch: Partial<UIState> = {
      wireStart: outcome.start,
      message: outcome.error,
    };
    if (outcome.wire) {
      patch.selection = null;
      patch.hover = { hole };
      patch.pointer = null;
    }
    store.updateUI(patch);
  }

  function rotateSelected(): void {
    const { doc, ui } = store.getState();
    if (ui.tool === 'assign' || ui.selection?.kind !== 'component') return;
    const result = rotateComponent(doc, ui.selection.id);
    if (!result.ok) {
      store.updateUI({ message: result.error });
      return;
    }
    if (result.doc !== doc) store.setDocument(result.doc);
    store.updateUI({ message: null });
  }

  /**
   * Nudge the selected object one whole hole in the arrow's screen direction.
   * Breaks additionally accept half-hole steps (Shift+arrow), switching
   * between at-hole and between-holes cuts; they only move along their strip.
   */
  function nudgeSelected(
    direction: 'left' | 'right' | 'up' | 'down',
    half: boolean,
  ): void {
    const { doc, ui } = store.getState();
    if (ui.tool === 'assign' || !ui.selection) return;
    const dx = direction === 'left' ? -1 : direction === 'right' ? 1 : 0;
    const dy = direction === 'up' ? -1 : direction === 'down' ? 1 : 0;
    const delta = logicalDeltaToCanonicalDelta(
      boardForView(doc.board, ui.copperSide),
      dx,
      dy,
    );

    if (ui.selection.kind === 'component') {
      const result = moveComponent(doc, ui.selection.id, delta.ds, delta.dp);
      if (!result.ok) {
        store.updateUI({ message: result.error });
        return;
      }
      if (result.doc !== doc) store.setDocument(result.doc);
      store.updateUI({ message: null });
      return;
    }

    if (ui.selection.kind === 'cut') {
      if (delta.dp === 0) return;
      const cut = doc.cuts.find((item) => item.id === ui.selection!.id);
      if (!cut) return;
      const step = half ? 0.5 : 1;
      const result = moveCut(doc, cut.id, cut.centre + delta.dp * step);
      if (!result.ok) {
        store.updateUI({ message: result.error });
        return;
      }
      if (result.doc !== doc) store.setDocument(result.doc);
      store.updateUI({ message: null });
    }
  }

  function deleteSelected(): void {
    const { doc, ui } = store.getState();
    if (ui.tool === 'assign' || !ui.selection) return;
    const selection = ui.selection;
    let result: EditResult;
    if (selection.kind === 'component') {
      result = deleteComponent(doc, selection.id);
    } else if (selection.kind === 'wire') {
      result = deleteWire(doc, selection.id);
    } else {
      result = deleteCut(doc, selection.id);
    }
    if (!result.ok) {
      store.updateUI({ message: result.error });
      return;
    }
    store.setDocument(result.doc);
    store.updateUI({
      selection: null,
      drag: null,
      hover: null,
      pointer: null,
      hoverPinRef: null,
      hoverWarningKey: null,
      pinnedWarningKey: null,
      message: null,
    });
  }

  function applyRenameNet(netId: string, input: HTMLInputElement): void {
    const outcome = renameNetAction(store, netId, input.value);
    if (!outcome.ok) {
      const net = store.getState().doc.nets.find((item) => item.id === netId);
      if (net) input.value = net.name;
      return;
    }
    const net = store.getState().doc.nets.find((item) => item.id === netId);
    if (net) input.value = net.name;
  }

  function applyRenameRef(componentId: string, input: HTMLInputElement): void {
    const { doc } = store.getState();
    const result = renameComponentRef(doc, componentId, input.value);
    if (!result.ok) {
      const current = doc.components.find((item) => item.id === componentId);
      if (current) input.value = current.ref;
      store.updateUI({ message: result.error });
      return;
    }
    if (result.doc !== doc) {
      store.setDocument(result.doc);
      store.updateUI({
        hoverPinRef: null,
        hoverWarningKey: null,
        pinnedWarningKey: null,
        message: null,
      });
    } else {
      const current = doc.components.find((item) => item.id === componentId);
      if (current) input.value = current.ref;
      store.updateUI({ message: null });
    }
  }

  function applyRenamePin(
    componentId: string,
    pinIndex: number,
    input: HTMLInputElement,
  ): void {
    const { doc } = store.getState();
    const result = renamePin(doc, componentId, pinIndex, input.value);
    if (!result.ok) {
      const component = doc.components.find((item) => item.id === componentId);
      const pin = component?.pins[pinIndex];
      if (pin) input.value = pin.name;
      store.updateUI({ message: result.error });
      return;
    }
    if (result.doc !== doc) {
      store.setDocument(result.doc);
      store.updateUI({
        hoverPinRef: null,
        hoverWarningKey: null,
        pinnedWarningKey: null,
        message: null,
      });
    } else {
      const component = doc.components.find((item) => item.id === componentId);
      const pin = component?.pins[pinIndex];
      if (pin) input.value = pin.name;
      store.updateUI({ message: null });
    }
  }

  function applyColour(componentId: string, colour: string | undefined): void {
    const { doc } = store.getState();
    const result = setComponentColour(doc, componentId, colour);
    if (!result.ok) {
      store.updateUI({ message: result.error });
      return;
    }
    if (result.doc !== doc) store.setDocument(result.doc);
    store.updateUI({ message: null });
  }

  const BODY_MARGIN_KEYS: readonly (keyof BodyMargins)[] = [
    'stripLow',
    'stripHigh',
    'positionLow',
    'positionHigh',
  ];

  function isBodyMarginKey(value: string | undefined): value is keyof BodyMargins {
    return value !== undefined && (BODY_MARGIN_KEYS as readonly string[]).includes(value);
  }

  function applyBodyMargin(
    componentId: string,
    key: keyof BodyMargins,
    input: HTMLInputElement,
  ): void {
    const { doc } = store.getState();
    const component = doc.components.find((item) => item.id === componentId);
    if (!component || component.kind.type !== 'adhoc') return;
    const current = getAdhocBodyMargins(component.kind);
    const raw = input.value.trim();
    const value = raw === '' ? Number.NaN : Number(raw);
    const next: BodyMargins = { ...current, [key]: value };
    const result = setAdhocBodyMargins(doc, componentId, next);
    if (!result.ok) {
      input.value = String(current[key]);
      store.updateUI({ message: result.error });
      return;
    }
    if (result.doc !== doc) {
      store.setDocument(result.doc);
    } else {
      input.value = String(current[key]);
    }
    store.updateUI({ message: null });
  }

  function resetBodyMargins(componentId: string): void {
    const { doc } = store.getState();
    const result = setAdhocBodyMargins(doc, componentId, {
      stripLow: 0,
      stripHigh: 0,
      positionLow: 0,
      positionHigh: 0,
    });
    if (!result.ok) {
      store.updateUI({ message: result.error });
      return;
    }
    if (result.doc !== doc) store.setDocument(result.doc);
    store.updateUI({ message: null });
  }

  function activateTool(tool: Tool): void {
    lastAdhocClick = null;
    cancelBreakGesture();
    if (tool === 'select' || tool === 'assign') {
      cancelActiveDrags(false);
      store.updateUI({
        tool,
        toolKind: null,
        adhocDraft: [],
        wireStart: null,
        hover: null,
        pointer: null,
        drag: null,
        breakDrag: null,
        message: null,
      });
      return;
    }
    if (tool === 'adhoc' || tool === 'wire' || tool === 'break') {
      cancelActiveDrags(false);
      store.updateUI({
        tool,
        toolKind: null,
        adhocDraft: [],
        wireStart: null,
        hover: null,
        pointer: null,
        drag: null,
        breakDrag: null,
        message: null,
      });
      return;
    }
    const result = kindForTemplate(tool);
    if (!result.ok) {
      store.updateUI({ message: result.error });
      return;
    }
    cancelActiveDrags(false);
    store.updateUI({
      tool,
      toolKind: result.kind,
      adhocDraft: [],
      wireStart: null,
      hover: null,
      pointer: null,
      drag: null,
      breakDrag: null,
      message: null,
    });
  }

  /** Select a net and arm click-to-assign so pins can be added straight away. */
  function activateNetAssignment(netId: string): void {
    lastAdhocClick = null;
    cancelBreakGesture();
    cancelActiveDrags(false);
    store.updateUI({
      activeNetId: netId,
      tool: 'assign',
      toolKind: null,
      adhocDraft: [],
      wireStart: null,
      hover: null,
      pointer: null,
      drag: null,
      breakDrag: null,
      message: null,
    });
  }

  function applyHistory(kind: 'undo' | 'redo'): void {
    cancelBreakGesture();
    cancelActiveDrags(false);
    const changed = kind === 'undo' ? store.undo() : store.redo();
    if (!changed) return;
    const { doc, ui } = store.getState();
    const activeNetId =
      ui.activeNetId !== null && doc.nets.some((net) => net.id === ui.activeNetId)
        ? ui.activeNetId
        : doc.nets[0]?.id ?? null;
    store.updateUI({
      drag: null,
      breakDrag: null,
      hover: null,
      pointer: null,
      adhocDraft: [],
      wireStart: null,
      hoverPinRef: null,
      hoverWarningKey: null,
      pinnedWarningKey: null,
      activeNetId,
      selection: selectionExists(doc, ui.selection),
      message: null,
    });
  }

  /** Abort a background pan gesture, if one is in progress. */
  function cancelPanGesture(): void {
    if (!pan) return;
    const gesture = pan;
    pan = null;
    if (svg.hasPointerCapture(gesture.pointerId)) {
      svg.releasePointerCapture(gesture.pointerId);
    }
    svg.classList.remove('is-panning');
  }

  /**
   * Replace the whole design (Open or New): clear history, reset tool,
   * selection, active net and all transient UI, then zoom to fit the new board.
   */
  function resetForLoadedDocument(
    doc: VerocadDocument,
    message: string | null,
  ): void {
    cancelBreakGesture();
    cancelActiveDrags(false);
    cancelPanGesture();
    lastAdhocClick = null;
    store.resetDocument(doc);
    fitToCanvas({
      tool: 'select',
      toolKind: null,
      adhocDraft: [],
      wireStart: null,
      selection: null,
      hover: null,
      pointer: null,
      drag: null,
      breakDrag: null,
      activeNetId: null,
      hoverPinRef: null,
      hoverWarningKey: null,
      pinnedWarningKey: null,
      message,
    });
  }

  // ----- Left sidebar: layout tools, selection and components --------------

  layoutPanel.addEventListener('click', (event) => {
    const target = event.target as Element | null;
    if (!target) return;

    const toolButtonEl = target.closest<HTMLButtonElement>('[data-tool]');
    if (toolButtonEl) {
      const tool = toolButtonEl.dataset.tool as Tool;
      activateTool(tool);
      return;
    }

    const actionButton = target.closest<HTMLButtonElement>('[data-action]');
    if (!actionButton) return;
    const action = actionButton.dataset.action;

    if (action === 'select-component') {
      const item = actionButton.closest<HTMLElement>('[data-component-item]');
      const componentId = item?.dataset.componentItem;
      if (!componentId) return;
      store.updateUI({
        selection: { kind: 'component', id: componentId },
        message: null,
      });
      return;
    }
    if (action === 'finish-adhoc') {
      finishAdhocPart();
      return;
    }
    if (action === 'rotate') {
      rotateSelected();
      return;
    }
    if (action === 'delete') {
      deleteSelected();
      return;
    }
    if (action === 'reset-colour') {
      const item = actionButton.closest<HTMLElement>('[data-component-item]');
      const selection = store.getState().ui.selection;
      const selectedId = selection?.kind === 'component' ? selection.id : null;
      const componentId = item?.dataset.componentItem ?? selectedId;
      if (componentId) applyColour(componentId, undefined);
      return;
    }
    if (action === 'reset-body-margins') {
      const item = actionButton.closest<HTMLElement>('[data-component-item]');
      if (item?.dataset.componentItem) resetBodyMargins(item.dataset.componentItem);
    }
  });

  layoutPanel.addEventListener('input', (event) => {
    const target = event.target as HTMLInputElement | null;
    if (!target) return;
    const templateType = target.dataset.templateInput;
    if (!isCountTemplate(templateType)) return;
    templateCounts[templateType] = target.value;
    const { ui } = store.getState();
    if (ui.tool === templateType) {
      const result = kindForTemplate(templateType);
      // While the count is mid-edit/invalid, clear the preview kind so no
      // stale template ghost or placement can happen until it is valid again.
      if (result.ok) store.updateUI({ toolKind: result.kind, message: null });
      else if (ui.toolKind !== null) store.updateUI({ toolKind: null });
    }
  });

  layoutPanel.addEventListener('change', (event) => {
    const target = event.target as HTMLInputElement | null;
    if (!target) return;

    const templateType = target.dataset.templateInput;
    if (isCountTemplate(templateType)) {
      templateCounts[templateType] = target.value;
      const { ui } = store.getState();
      if (ui.tool === templateType) {
        const result = kindForTemplate(templateType);
        if (result.ok) store.updateUI({ toolKind: result.kind, message: null });
        else store.updateUI({ message: result.error });
      }
      return;
    }

    const field = target.dataset.field;
    if (field === 'ref') {
      const item = target.closest<HTMLElement>('[data-component-item]');
      if (item?.dataset.componentItem) applyRenameRef(item.dataset.componentItem, target);
      return;
    }
    if (field === 'pin-name') {
      const item = target.closest<HTMLElement>('[data-component-item]');
      const pinIndex = Number(target.dataset.pinIndex);
      if (item?.dataset.componentItem && Number.isInteger(pinIndex)) {
        applyRenamePin(item.dataset.componentItem, pinIndex, target);
      }
      return;
    }
    if (field === 'colour') {
      const item = target.closest<HTMLElement>('[data-component-item]');
      if (item?.dataset.componentItem) applyColour(item.dataset.componentItem, target.value);
      return;
    }
    if (field === 'body-margin') {
      const item = target.closest<HTMLElement>('[data-component-item]');
      const key = target.dataset.marginKey;
      if (item?.dataset.componentItem && isBodyMarginKey(key)) {
        applyBodyMargin(item.dataset.componentItem, key, target);
      }
    }
  });

  layoutPanel.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') return;
    const target = event.target as HTMLInputElement | null;
    if (!target || target.tagName !== 'INPUT') return;
    if (target.dataset.templateInput || target.dataset.field) {
      event.preventDefault();
      target.blur();
    }
  });

  layoutPanel.addEventListener('submit', (event) => {
    event.preventDefault();
  });

  // ----- Right sidebar: nets and warnings ----------------------------------

  netsSidebar.addEventListener('click', (event) => {
    const target = event.target as Element | null;
    if (!target) return;

    const warningRow = target.closest<HTMLElement>('[data-warning-key]');
    if (warningRow && netsSidebar.contains(warningRow)) {
      const key = warningRow.dataset.warningKey ?? null;
      if (key) {
        const { ui } = store.getState();
        store.updateUI({
          pinnedWarningKey: ui.pinnedWarningKey === key ? null : key,
          message: null,
        });
      }
      return;
    }

    const actionButton = target.closest<HTMLButtonElement>('[data-action]');
    if (!actionButton) {
      if (!target.closest('input')) {
        const item = target.closest<HTMLElement>('[data-net-item]');
        const netId = item?.dataset.netItem;
        if (netId) activateNetAssignment(netId);
      }
      return;
    }
    const action = actionButton.dataset.action;
    if (action === 'new-net') {
      const outcome = createNetAction(store);
      if (outcome.ok) activateTool('assign');
      return;
    }
    if (action === 'toggle-assign') {
      const { doc, ui } = store.getState();
      if (ui.tool === 'assign') {
        activateTool('select');
        return;
      }
      const hasActive =
        ui.activeNetId !== null && doc.nets.some((net) => net.id === ui.activeNetId);
      if (!hasActive) {
        store.updateUI({ message: 'No net selected.' });
        return;
      }
      activateTool('assign');
      return;
    }
    if (action === 'select-net') {
      const item = actionButton.closest<HTMLElement>('[data-net-item]');
      const netId = item?.dataset.netItem;
      if (netId) activateNetAssignment(netId);
      return;
    }
    if (action === 'delete-net') {
      const item = actionButton.closest<HTMLElement>('[data-net-item]');
      const netId = item?.dataset.netItem;
      if (netId) deleteNetAction(store, netId);
      return;
    }
    if (action === 'remove-pin') {
      const row = actionButton.closest<HTMLElement>('[data-net-pin]');
      const netId = row?.dataset.netId;
      const pinRef = row?.dataset.netPin;
      if (netId && pinRef) {
        unassignPinAction(store, netId, pinRef);
        if (store.getState().ui.hoverPinRef === pinRef) {
          store.updateUI({ hoverPinRef: null });
        }
      }
    }
  });

  netsSidebar.addEventListener('change', (event) => {
    const target = event.target as HTMLInputElement | null;
    if (!target) return;
    if (target.dataset.field === 'net-name') {
      const item = target.closest<HTMLElement>('[data-net-item]');
      if (item?.dataset.netItem) applyRenameNet(item.dataset.netItem, target);
    }
  });

  netsSidebar.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') return;
    const target = event.target as HTMLInputElement | null;
    if (!target || target.tagName !== 'INPUT') return;
    if (target.dataset.field === 'net-name') {
      event.preventDefault();
      target.blur();
    }
  });

  // Focusing a net name input makes that net active without rebuilding the list,
  // so rename typing is never interrupted.
  netsSidebar.addEventListener('focusin', (event) => {
    const { ui } = store.getState();
    const target = event.target as HTMLElement | null;
    if (!target || target.dataset.field !== 'net-name') return;
    const item = target.closest<HTMLElement>('[data-net-item]');
    const netId = item?.dataset.netItem ?? null;
    if (!netId) return;
    if (ui.activeNetId !== netId || ui.tool !== 'assign') {
      activateNetAssignment(netId);
    }
  });

  // Hover cross-highlight: warning rows highlight objects on the board; net
  // list pin rows probe the pin on the board.
  netsSidebar.addEventListener('mouseover', (event) => {
    const target = event.target as Element | null;
    const warningRow = target?.closest<HTMLElement>('[data-warning-key]') ?? null;
    if (warningRow && netsSidebar.contains(warningRow)) {
      const related = event.relatedTarget as Node | null;
      if (related && warningRow.contains(related)) return;
      const key = warningRow.dataset.warningKey ?? null;
      const { ui } = store.getState();
      if (key && ui.hoverWarningKey !== key) {
        store.updateUI({ hoverWarningKey: key });
      }
      return;
    }
    const row = target?.closest<HTMLElement>('[data-net-pin]') ?? null;
    if (!row || !netsSidebar.contains(row)) return;
    const related = event.relatedTarget as Node | null;
    if (related && row.contains(related)) return;
    const pinRef = row.dataset.netPin ?? null;
    const { ui } = store.getState();
    if (pinRef && ui.hoverPinRef !== pinRef) {
      store.updateUI({ hoverPinRef: pinRef });
    }
  });

  netsSidebar.addEventListener('mouseout', (event) => {
    const target = event.target as Element | null;
    const warningRow = target?.closest<HTMLElement>('[data-warning-key]') ?? null;
    if (warningRow && netsSidebar.contains(warningRow)) {
      const related = event.relatedTarget as Node | null;
      if (related && warningRow.contains(related)) return;
      const key = warningRow.dataset.warningKey ?? null;
      const { ui } = store.getState();
      if (key && ui.hoverWarningKey === key) {
        store.updateUI({ hoverWarningKey: null });
      }
      return;
    }
    const row = target?.closest<HTMLElement>('[data-net-pin]') ?? null;
    if (!row || !netsSidebar.contains(row)) return;
    const related = event.relatedTarget as Node | null;
    if (related && row.contains(related)) return;
    const { ui } = store.getState();
    if (ui.hoverPinRef !== null) store.updateUI({ hoverPinRef: null });
  });

  netsSidebar.addEventListener('submit', (event) => {
    event.preventDefault();
  });

  // ----- History buttons, board edits -------------------------------------

  undoButton.addEventListener('click', () => applyHistory('undo'));
  redoButton.addEventListener('click', () => applyHistory('redo'));

  // Orientation toggle: flip board.orientation and rigidly rotate everything.
  orientationButton.addEventListener('click', () => {
    const { doc } = store.getState();
    const next: Orientation = doc.board.orientation === 'horizontal' ? 'vertical' : 'horizontal';
    cancelBreakGesture();
    cancelActiveDrags(false);
    cancelPanGesture();
    store.setDocument(withOrientation(doc, next));
    fitToCanvas({
      message: null,
      hover: null,
      pointer: null,
      drag: null,
      breakDrag: null,
    });
  });

  // X-ray view toggle: transparent component bodies reveal wires underneath.
  xrayButton.addEventListener('click', () => {
    const { ui } = store.getState();
    store.updateUI({ bodiesTransparent: !ui.bodiesTransparent, message: null });
  });

  // Copper-side view toggle: flip the board over and show only copper breaks.
  function toggleCopperSide(): void {
    cancelBreakGesture();
    cancelActiveDrags(false);
    cancelPanGesture();
    lastAdhocClick = null;
    const { ui } = store.getState();
    store.updateUI({
      copperSide: !ui.copperSide,
      hover: null,
      pointer: null,
      drag: null,
      breakDrag: null,
      message: null,
    });
  }

  copperSideButton.addEventListener('click', toggleCopperSide);

  // Fit button.
  fitButton.addEventListener('click', () => {
    fitToCanvas({ message: null });
  });

  // ----- File actions: New, Open, Save --------------------------------------

  newButton.addEventListener('click', () => {
    const confirmed = window.confirm(
      'Start a new board? The current design, its undo history and the browser autosave will be cleared.',
    );
    if (!confirmed) return;
    autosaver.cancel();
    autosaveEnabled = false;
    try {
      resetForLoadedDocument(createEmptyDocument(), null);
      clearAutosave(storage);
    } finally {
      autosaveEnabled = true;
    }
  });

  openButton.addEventListener('click', () => {
    openInput.value = '';
    openInput.click();
  });

  openInput.addEventListener('change', () => {
    const file = openInput.files?.[0];
    openInput.value = '';
    if (!file) return;
    void (async () => {
      let text: string;
      try {
        text = await file.text();
      } catch {
        store.updateUI({ message: `Could not read "${file.name}".` });
        return;
      }
      const result = parseDocument(text);
      if (!result.ok) {
        store.updateUI({ message: formatDocumentErrors(result.errors, file.name) });
        return;
      }
      autosaver.cancel();
      resetForLoadedDocument(result.doc, null);
    })();
  });

  saveButton.addEventListener('click', () => {
    const { doc } = store.getState();
    downloadText('verocad-board.json', serializeDocument(doc), 'application/json');
  });

  // ----- True-scale PNG export ---------------------------------------------

  let exportBusy = false;
  let lastExportDpi = DEFAULT_EXPORT_DPI;

  function formatPxPerHole(value: number): string {
    return String(Number(value.toFixed(3)));
  }

  function setExportStatus(message: string | null, kind: 'info' | 'error' = 'info'): void {
    if (!message) {
      exportStatusEl.textContent = '';
      exportStatusEl.hidden = true;
      exportStatusEl.classList.remove('is-error');
      return;
    }
    exportStatusEl.textContent = message;
    exportStatusEl.hidden = false;
    exportStatusEl.classList.toggle('is-error', kind === 'error');
  }

  function updateExportPreview(): ExportDimensions | null {
    if (exportBusy) return null;
    const validation = validateExportDpi(exportDpiInput.value);
    if (!validation.ok) {
      exportDimensionsEl.textContent = validation.error;
      exportDimensionsEl.classList.add('is-invalid');
      exportConfirmButton.disabled = true;
      return null;
    }
    const dims = exportDimensions(store.getState().doc.board, validation.dpi);
    exportDimensionsEl.textContent = `${dims.width} × ${dims.height} px · ${formatPxPerHole(dims.pxPerHole)} px per hole (2.54 mm pitch)`;
    exportDimensionsEl.classList.remove('is-invalid');
    exportConfirmButton.disabled = false;
    return dims;
  }

  exportButton.addEventListener('click', () => {
    exportDpiInput.value = String(lastExportDpi);
    setExportStatus(null);
    updateExportPreview();
    if (!exportDialog.open) exportDialog.showModal();
    exportDpiInput.focus();
    exportDpiInput.select();
  });

  exportDpiInput.addEventListener('input', () => {
    setExportStatus(null);
    updateExportPreview();
  });

  for (const presetButton of exportPresetButtons) {
    presetButton.addEventListener('click', () => {
      const preset = presetButton.dataset.dpiPreset;
      if (!preset) return;
      exportDpiInput.value = preset;
      setExportStatus(null);
      updateExportPreview();
      exportDpiInput.focus();
    });
  }

  exportCancelButton.addEventListener('click', () => {
    if (!exportBusy) exportDialog.close();
  });

  exportDialog.addEventListener('cancel', (event) => {
    if (exportBusy) event.preventDefault();
  });

  exportForm.addEventListener('submit', (event) => {
    event.preventDefault();
    if (exportBusy) return;
    const validation = validateExportDpi(exportDpiInput.value);
    if (!validation.ok) {
      updateExportPreview();
      return;
    }
    const dims = updateExportPreview();
    if (!dims) return;
    const { doc, ui } = store.getState();
    exportBusy = true;
    exportConfirmButton.disabled = true;
    exportCancelButton.disabled = true;
    setExportStatus('Rendering PNG…');
    void (async () => {
      try {
        const { blob } = await renderPng(doc, validation.dpi, {
          transparentBodies: ui.bodiesTransparent,
          copperSide: ui.copperSide,
        });
        downloadBlob(EXPORT_FILENAME, blob);
        lastExportDpi = validation.dpi;
        exportBusy = false;
        if (exportDialog.open) exportDialog.close();
      } catch (error) {
        const detail =
          error instanceof Error && error.message
            ? error.message
            : 'Unknown error while generating the PNG.';
        setExportStatus(`Export failed: ${detail}`, 'error');
        exportBusy = false;
        exportConfirmButton.disabled = false;
        exportCancelButton.disabled = false;
      }
    })();
  });

  exportDialog.addEventListener('close', () => {
    if (exportBusy) return;
    exportConfirmButton.disabled = false;
    exportCancelButton.disabled = false;
    setExportStatus(null);
  });

  // ----- Shortcut help dialog ----------------------------------------------

  function openHelpDialog(): void {
    if (exportDialog.open || helpDialog.open) return;
    helpDialog.showModal();
    helpCloseButton.focus();
  }

  helpButton.addEventListener('click', openHelpDialog);
  helpCloseButton.addEventListener('click', () => {
    if (helpDialog.open) helpDialog.close();
  });
  helpDialog.addEventListener('click', (event) => {
    if (event.target === helpDialog) helpDialog.close();
  });
  helpDialog.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && helpDialog.open) {
      event.preventDefault();
      helpDialog.close();
    }
  });

  // Flush a pending debounced autosave before the page goes away.
  window.addEventListener('beforeunload', () => autosaver.flush());
  window.addEventListener('pagehide', () => autosaver.flush());

  // Board dimension form with shrink validation.
  sizeForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const { doc } = store.getState();
    const stripsRaw = stripsInput.value.trim();
    const holesRaw = holesInput.value.trim();
    const strips = stripsRaw === '' ? Number.NaN : Number(stripsRaw);
    const holes = holesRaw === '' ? Number.NaN : Number(holesRaw);
    const result = resizeBoard(doc, strips, holes);
    if (!result.ok) {
      setInputsFromDoc(doc);
      store.updateUI({ message: result.error });
      return;
    }
    cancelBreakGesture();
    cancelActiveDrags(false);
    store.setDocument(result.doc);
    fitToCanvas({
      message: null,
      hover: null,
      pointer: null,
      drag: null,
      breakDrag: null,
      adhocDraft: [],
      wireStart: null,
    });
  });

  // ----- Board viewport and pointer interactions ---------------------------

  // Wheel zoom around the pointer, clamped by the viewport helper.
  svg.addEventListener(
    'wheel',
    (event) => {
      event.preventDefault();
      const rect = svg.getBoundingClientRect();
      const anchor = { x: event.clientX - rect.left, y: event.clientY - rect.top };
      let delta = event.deltaY;
      if (event.deltaMode === 1) delta *= 16;
      else if (event.deltaMode === 2) delta *= 400;
      if (delta === 0) return;
      const factor = Math.exp(-delta * 0.0015);
      const { viewport } = store.getState().ui;
      store.updateUI({ viewport: zoomViewportAt(viewport, anchor, factor) });
    },
    { passive: false },
  );

  let pan: PanGesture | null = null;
  let drag: DragGesture | null = null;
  let cutDrag: CutDragGesture | null = null;
  let breakGesture: BreakGesture | null = null;
  /** Last ad-hoc click, for detecting a double-click finish without duplicating a pin. */
  let lastAdhocClick: { time: number; x: number; y: number } | null = null;
  /**
   * Last pin pressed in Select mode. Pointer capture retargets the following
   * dblclick to the SVG, so the pin identity is remembered from pointerdown.
   */
  let lastPinPress: {
    componentId: string;
    pinName: string;
    pinRef: string;
    time: number;
  } | null = null;

  function eventToLogical(event: { clientX: number; clientY: number }): Point {
    const rect = svg.getBoundingClientRect();
    const { viewport } = store.getState().ui;
    return screenToLogical(viewport, {
      x: event.clientX - rect.left,
      y: event.clientY - rect.top,
    });
  }

  function beginPan(event: PointerEvent, clearSelectionOnClick: boolean): void {
    pan = {
      pointerId: event.pointerId,
      lastX: event.clientX,
      lastY: event.clientY,
      travel: 0,
      moved: false,
      clearSelectionOnClick,
    };
    svg.setPointerCapture(event.pointerId);
    svg.classList.add('is-panning');
    if (store.getState().ui.hoverPinRef !== null) {
      store.updateUI({ hoverPinRef: null });
    }
  }

  function cancelDragGesture(clearMessage = false): boolean {
    if (!drag) return false;
    const gesture = drag;
    drag = null;
    if (svg.hasPointerCapture(gesture.pointerId)) {
      svg.releasePointerCapture(gesture.pointerId);
    }
    store.updateUI(clearMessage ? { drag: null, message: null } : { drag: null });
    return true;
  }

  /** Cancel an in-progress break position drag without committing the move. */
  function cancelCutDragGesture(clearMessage = false): boolean {
    if (!cutDrag) return false;
    const gesture = cutDrag;
    cutDrag = null;
    if (svg.hasPointerCapture(gesture.pointerId)) {
      svg.releasePointerCapture(gesture.pointerId);
    }
    store.updateUI(clearMessage ? { drag: null, message: null } : { drag: null });
    return true;
  }

  function cancelActiveDrags(clearMessage = false): boolean {
    const componentCancelled = cancelDragGesture(clearMessage);
    const cutCancelled = cancelCutDragGesture(clearMessage);
    return componentCancelled || cutCancelled;
  }

  /** Cancel the in-progress break drag without committing its painted cuts. */
  function cancelBreakGesture(): boolean {
    if (!breakGesture) return false;
    const gesture = breakGesture;
    breakGesture = null;
    if (svg.hasPointerCapture(gesture.pointerId)) {
      svg.releasePointerCapture(gesture.pointerId);
    }
    store.updateUI({ breakDrag: null });
    return true;
  }

  /**
   * Complete (or cancel) a break gesture. On success every hole visited by the
   * gesture is toggled (uncut holes cut, existing breaks removed) and
   * committed as a single document edit, one undo entry.
   */
  function finishBreakGesture(cancelled: boolean): void {
    if (!breakGesture) return;
    const gesture = breakGesture;
    breakGesture = null;
    if (svg.hasPointerCapture(gesture.pointerId)) {
      svg.releasePointerCapture(gesture.pointerId);
    }
    if (cancelled || gesture.painted.length === 0) {
      store.updateUI({ breakDrag: null, message: null });
      return;
    }
    const { doc, ui } = store.getState();
    const result = toggleCuts(doc, gesture.painted);
    if (!result.ok) {
      store.updateUI({ breakDrag: null, message: result.error });
      return;
    }
    const removedIds = new Set(result.removed.map((cut) => cut.id));
    const selection =
      ui.selection?.kind === 'cut' && removedIds.has(ui.selection.id)
        ? null
        : ui.selection;
    if (result.doc !== doc) store.setDocument(result.doc);
    store.updateUI({ breakDrag: null, selection, message: null });
  }

  function finishDrag(event: PointerEvent, cancelled: boolean): void {
    if (!drag || event.pointerId !== drag.pointerId) return;
    const gesture = drag;
    drag = null;
    if (svg.hasPointerCapture(gesture.pointerId)) {
      svg.releasePointerCapture(gesture.pointerId);
    }
    if (!gesture.active || cancelled) {
      if (store.getState().ui.drag !== null) store.updateUI({ drag: null });
      return;
    }
    if (gesture.offset.ds === 0 && gesture.offset.dp === 0) {
      store.updateUI({ drag: null, message: null });
      return;
    }
    const { doc } = store.getState();
    const result = moveComponent(
      doc,
      gesture.componentId,
      gesture.offset.ds,
      gesture.offset.dp,
    );
    // Clear the preview before committing so the ghost is never offset twice.
    store.updateUI({ drag: null, message: result.ok ? null : result.error });
    if (result.ok && result.doc !== doc) store.setDocument(result.doc);
  }

  function finishCutDrag(event: PointerEvent, cancelled: boolean): void {
    if (!cutDrag || event.pointerId !== cutDrag.pointerId) return;
    const gesture = cutDrag;
    cutDrag = null;
    if (svg.hasPointerCapture(gesture.pointerId)) {
      svg.releasePointerCapture(gesture.pointerId);
    }
    if (!gesture.active || cancelled) {
      if (store.getState().ui.drag?.kind === 'cut') store.updateUI({ drag: null });
      return;
    }
    if (gesture.centre === gesture.startCentre) {
      store.updateUI({ drag: null, message: null });
      return;
    }
    const { doc } = store.getState();
    const result = moveCut(doc, gesture.cutId, gesture.centre);
    // Clear the preview before committing so the break is never moved twice.
    store.updateUI({ drag: null, message: result.ok ? null : result.error });
    if (result.ok && result.doc !== doc) store.setDocument(result.doc);
  }

  function endPan(event: PointerEvent, cancelled: boolean): void {
    if (!pan || event.pointerId !== pan.pointerId) return;
    const gesture = pan;
    pan = null;
    if (svg.hasPointerCapture(event.pointerId)) svg.releasePointerCapture(event.pointerId);
    svg.classList.remove('is-panning');
    if (!cancelled && !gesture.moved && gesture.clearSelectionOnClick) {
      const { ui } = store.getState();
      if (ui.selection !== null || ui.message !== null) {
        store.updateUI({ selection: null, message: null });
      }
    }
  }

  /** The pin ref under a pointer event target, when it is a board pin. */
  function pinRefFromTarget(target: EventTarget | null): PinRef | null {
    if (!(target instanceof Element)) return null;
    const pinEl = target.closest('[data-pin-ref]');
    if (!pinEl || !svg.contains(pinEl)) return null;
    return pinEl.getAttribute('data-pin-ref');
  }

  function updateHoverFromEvent(event: PointerEvent): void {
    const { doc, ui } = store.getState();
    const pinRef = pinRefFromTarget(event.target);
    if (ui.tool === 'select' || ui.tool === 'assign') {
      const patch: Partial<UIState> = {};
      if (ui.hover !== null) patch.hover = null;
      if (ui.pointer !== null) patch.pointer = null;
      if (ui.hoverPinRef !== pinRef) patch.hoverPinRef = pinRef;
      if (Object.keys(patch).length > 0) store.updateUI(patch);
      return;
    }
    const logical = eventToLogical(event);
    const viewBoard = boardForView(doc.board, ui.copperSide);
    const hole = holeAtPoint(viewBoard, logical);
    const nextHover: UIState['hover'] = hole ? { hole } : null;
    const wireTracking = ui.tool === 'wire' && ui.wireStart !== null;
    const nextPointer: Point | null = wireTracking ? logical : null;
    const hoverChanged =
      (nextHover === null) !== (ui.hover === null) ||
      (nextHover !== null && ui.hover !== null && !sameHole(nextHover.hole, ui.hover.hole));
    const pointerChanged =
      (nextPointer === null) !== (ui.pointer === null) ||
      (nextPointer !== null &&
        ui.pointer !== null &&
        (nextPointer.x !== ui.pointer.x || nextPointer.y !== ui.pointer.y));
    const probeChanged = ui.hoverPinRef !== pinRef;
    if (!hoverChanged && !pointerChanged && !probeChanged) return;
    const patch: Partial<UIState> = {};
    if (hoverChanged) patch.hover = nextHover;
    if (pointerChanged) patch.pointer = nextPointer;
    if (probeChanged) patch.hoverPinRef = pinRef;
    store.updateUI(patch);
  }

  svg.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 && event.button !== 1) return;
    const { doc, ui } = store.getState();
    const logical = eventToLogical(event);
    const viewBoard = boardForView(doc.board, ui.copperSide);

    // Middle button always pans.
    if (event.button === 1) {
      beginPan(event, false);
      event.preventDefault();
      return;
    }

    if (ui.tool === 'assign') {
      // Pin assignment: clicking a pin adds/removes it for the active net;
      // nothing on the board can be moved or deleted while assigning. Background pans.
      const pinRef = pinRefFromTarget(event.target);
      if (pinRef) {
        event.preventDefault();
        clickPinAction(store, pinRef, (prompt) => window.confirm(prompt));
        return;
      }
      beginPan(event, false);
      event.preventDefault();
    } else {
      if (ui.tool === 'adhoc') {
        const hole = holeAtPoint(viewBoard, logical);
        if (hole) {
          event.preventDefault();
          // The second press of a double-click finishes the part instead of
          // adding the same hole as another pin. Track it by time/distance so
          // it works in every browser regardless of PointerEvent.detail.
          const now = performance.now();
          const doubleClick =
            event.detail >= 2 ||
            (lastAdhocClick !== null &&
              now - lastAdhocClick.time <= 400 &&
              Math.hypot(event.clientX - lastAdhocClick.x, event.clientY - lastAdhocClick.y) <=
                6);
          if (doubleClick) {
            finishAdhocPart();
            return;
          }
          lastAdhocClick = { time: now, x: event.clientX, y: event.clientY };
          handleAdhocClick(hole);
          return;
        }
        beginPan(event, false);
        event.preventDefault();
        return;
      }

      if (ui.tool === 'wire') {
        const hole = holeAtPoint(viewBoard, logical);
        if (hole) {
          event.preventDefault();
          handleWireClick(hole);
          return;
        }
        beginPan(event, false);
        event.preventDefault();
        return;
      }

      if (ui.tool === 'break') {
        const hole = holeAtPoint(viewBoard, logical);
        if (hole) {
          event.preventDefault();
          cancelActiveDrags(false);
          if (breakGesture) cancelBreakGesture();
          const painted = beginBreakPaint({ board: viewBoard }, logical);
          breakGesture = {
            pointerId: event.pointerId,
            lastLogical: logical,
            painted,
          };
          svg.setPointerCapture(event.pointerId);
          store.updateUI({
            breakDrag: painted,
            hover: { hole },
            pointer: null,
            message: null,
          });
          return;
        }
        beginPan(event, false);
        event.preventDefault();
        return;
      }

      if (ui.tool !== 'select') {
        // Re-read the picker count so an invalid size is rejected with a
        // message even if the input's change event has not fired yet.
        const kindResult = kindForTemplate(ui.tool);
        if (!kindResult.ok) {
          event.preventDefault();
          store.updateUI({ message: kindResult.error });
          return;
        }
        const hole = holeAtPoint(viewBoard, logical);
        if (hole) {
          event.preventDefault();
          tryPlaceAt(hole, kindResult.kind);
          return;
        }
        // Outside the board: allow panning while a placement tool is active.
        beginPan(event, false);
        event.preventDefault();
        return;
      }

      lastPinPress = null;
      const target = event.target as Element | null;
      const componentEl = target?.closest?.('[data-component-id]') ?? null;
      if (componentEl && svg.contains(componentEl)) {
        const componentId = componentEl.getAttribute('data-component-id');
        const component = componentId
          ? doc.components.find((item) => item.id === componentId)
          : undefined;
        if (component) {
          const pressedPin = target?.closest?.('[data-pin-ref]') ?? null;
          if (pressedPin && svg.contains(pressedPin)) {
            const pinRef = pressedPin.getAttribute('data-pin-ref');
            const pinName = pressedPin.getAttribute('data-pin-name');
            if (pinRef && pinName !== null) {
              lastPinPress = {
                componentId: component.id,
                pinName,
                pinRef,
                time: performance.now(),
              };
            } else {
              lastPinPress = null;
            }
          } else {
            lastPinPress = null;
          }
          event.preventDefault();
          store.updateUI({
            selection: { kind: 'component', id: component.id },
            hoverPinRef: null,
            message: null,
          });
          drag = {
            pointerId: event.pointerId,
            componentId: component.id,
            startLogical: logical,
            startClientX: event.clientX,
            startClientY: event.clientY,
            active: false,
            offset: { ds: 0, dp: 0 },
          };
          svg.setPointerCapture(event.pointerId);
          return;
        }
      }

      const wireEl = target?.closest?.('[data-wire-id]') ?? null;
      if (wireEl && svg.contains(wireEl)) {
        const wireId = wireEl.getAttribute('data-wire-id');
        const wire = wireId ? doc.wires.find((item) => item.id === wireId) : undefined;
        if (wire) {
          event.preventDefault();
          store.updateUI({
            selection: { kind: 'wire', id: wire.id },
            message: null,
          });
          return;
        }
      }

      const cutEl = target?.closest?.('[data-cut-id]') ?? null;
      if (cutEl && svg.contains(cutEl)) {
        const cutId = cutEl.getAttribute('data-cut-id');
        const cut = cutId ? doc.cuts.find((item) => item.id === cutId) : undefined;
        if (cut) {
          event.preventDefault();
          cancelActiveDrags(false);
          store.updateUI({
            selection: { kind: 'cut', id: cut.id },
            message: null,
          });
          cutDrag = {
            pointerId: event.pointerId,
            cutId: cut.id,
            startLogical: logical,
            startClientX: event.clientX,
            startClientY: event.clientY,
            active: false,
            startCentre: cut.centre,
            centre: cut.centre,
          };
          svg.setPointerCapture(event.pointerId);
          return;
        }
      }

      // Background: pan; a plain click clears the selection on pointer-up.
      beginPan(event, true);
      event.preventDefault();
    }
  });

  svg.addEventListener('dblclick', (event) => {
    const { doc, ui } = store.getState();
    if (ui.tool === 'adhoc') {
      event.preventDefault();
      if (ui.adhocDraft.length > 0) finishAdhocPart();
      return;
    }
    if (ui.tool !== 'select') return;

    // Double-clicking a board pin in Select prompts to rename that pin.
    // Pointer capture on the component drag retargets dblclick to the SVG, so
    // fall back to the pin recorded by the immediately preceding pointerdown.
    let componentId: string | null = null;
    let pinName: string | null = null;
    let pinRef: string | null = null;
    const pinEl =
      event.target instanceof Element ? event.target.closest('[data-pin-ref]') : null;
    if (pinEl && svg.contains(pinEl)) {
      componentId = pinEl.getAttribute('data-component-id');
      pinName = pinEl.getAttribute('data-pin-name');
      pinRef = pinEl.getAttribute('data-pin-ref');
    } else if (lastPinPress && performance.now() - lastPinPress.time <= 800) {
      componentId = lastPinPress.componentId;
      pinName = lastPinPress.pinName;
      pinRef = lastPinPress.pinRef;
    }
    lastPinPress = null;

    const component = componentId
      ? doc.components.find((item) => item.id === componentId)
      : undefined;
    const pinIndex =
      component && pinName !== null
        ? component.pins.findIndex((pin) => pin.name === pinName)
        : -1;
    if (!component || pinIndex < 0 || !pinRef) return;

    event.preventDefault();
    const nextName = window.prompt(`Rename pin ${pinRef}:`, component.pins[pinIndex].name);
    if (nextName === null) return;
    const result = renamePin(doc, component.id, pinIndex, nextName);
    if (!result.ok) {
      store.updateUI({ message: result.error });
      return;
    }
    if (result.doc !== doc) {
      store.setDocument(result.doc);
      store.updateUI({
        selection: { kind: 'component', id: component.id },
        hoverPinRef: null,
        hoverWarningKey: null,
        pinnedWarningKey: null,
        message: null,
      });
    } else {
      store.updateUI({
        selection: { kind: 'component', id: component.id },
        message: null,
      });
    }
  });

  svg.addEventListener('pointermove', (event) => {
    if (drag && event.pointerId === drag.pointerId) {
      const gesture = drag;
      const { doc, ui } = store.getState();
      const component = doc.components.find((item) => item.id === gesture.componentId);
      if (!component) {
        cancelDragGesture(false);
        return;
      }
      if (!gesture.active) {
        const dxPx = event.clientX - gesture.startClientX;
        const dyPx = event.clientY - gesture.startClientY;
        if (Math.hypot(dxPx, dyPx) < 4) return;
      }
      const logical = eventToLogical(event);
      const delta = logicalDeltaToCanonicalDelta(
        boardForView(doc.board, ui.copperSide),
        logical.x - gesture.startLogical.x,
        logical.y - gesture.startLogical.y,
      );
      const ds = Math.round(delta.ds);
      const dp = Math.round(delta.dp);
      const changed = ds !== gesture.offset.ds || dp !== gesture.offset.dp;
      gesture.active = true;
      gesture.offset = { ds, dp };
      if (changed || ui.drag === null) {
        store.updateUI({
          drag: { kind: 'component', componentId: gesture.componentId, offset: { ds, dp } },
          hover: null,
        });
      }
      return;
    }

    if (cutDrag && event.pointerId === cutDrag.pointerId) {
      const gesture = cutDrag;
      const { doc, ui } = store.getState();
      const cut = doc.cuts.find((item) => item.id === gesture.cutId);
      if (!cut) {
        cancelCutDragGesture(false);
        return;
      }
      if (!gesture.active) {
        const dxPx = event.clientX - gesture.startClientX;
        const dyPx = event.clientY - gesture.startClientY;
        if (Math.hypot(dxPx, dyPx) < 4) return;
        gesture.active = true;
      }
      const logical = eventToLogical(event);
      const delta = logicalDeltaToCanonicalDelta(
        boardForView(doc.board, ui.copperSide),
        logical.x - gesture.startLogical.x,
        logical.y - gesture.startLogical.y,
      );
      const maxCentre = doc.board.holesPerStrip - 1;
      const snapped = Math.min(
        maxCentre,
        Math.max(0, snapCutCentre(gesture.startCentre + delta.dp)),
      );
      if (snapped !== gesture.centre) {
        gesture.centre = snapped;
        store.updateUI({
          drag: { kind: 'cut', cutId: gesture.cutId, centre: snapped },
          hover: null,
        });
      }
      return;
    }

    if (breakGesture && event.pointerId === breakGesture.pointerId) {
      const gesture = breakGesture;
      const logical = eventToLogical(event);
      const { doc } = store.getState();
      const painted = extendBreakPaint(
        { board: boardForView(doc.board, store.getState().ui.copperSide) },
        gesture.painted,
        gesture.lastLogical,
        logical,
      );
      gesture.lastLogical = logical;
      if (painted.length !== gesture.painted.length) {
        gesture.painted = painted;
        store.updateUI({ breakDrag: painted, hover: null });
      }
      return;
    }

    if (pan && event.pointerId === pan.pointerId) {
      const gesture = pan;
      const dx = event.clientX - gesture.lastX;
      const dy = event.clientY - gesture.lastY;
      gesture.lastX = event.clientX;
      gesture.lastY = event.clientY;
      if (dx === 0 && dy === 0) return;
      gesture.travel += Math.abs(dx) + Math.abs(dy);
      if (gesture.travel > 3) gesture.moved = true;
      const { viewport } = store.getState().ui;
      store.updateUI({ viewport: panViewport(viewport, dx, dy) });
      return;
    }

    if (event.buttons !== 0) return;
    const { ui } = store.getState();
    if (ui.tool === 'assign') {
      const pinRef = pinRefFromTarget(event.target);
      if (ui.hoverPinRef !== pinRef) store.updateUI({ hoverPinRef: pinRef });
      return;
    }
    updateHoverFromEvent(event);
  });

  svg.addEventListener('pointerup', (event) => {
    if (drag && event.pointerId === drag.pointerId) {
      finishDrag(event, false);
      return;
    }
    if (cutDrag && event.pointerId === cutDrag.pointerId) {
      finishCutDrag(event, false);
      return;
    }
    if (breakGesture && event.pointerId === breakGesture.pointerId) {
      finishBreakGesture(false);
      return;
    }
    if (pan && event.pointerId === pan.pointerId) {
      endPan(event, false);
    }
  });

  svg.addEventListener('pointercancel', (event) => {
    if (drag && event.pointerId === drag.pointerId) {
      finishDrag(event, true);
      return;
    }
    if (cutDrag && event.pointerId === cutDrag.pointerId) {
      finishCutDrag(event, true);
      return;
    }
    if (breakGesture && event.pointerId === breakGesture.pointerId) {
      finishBreakGesture(true);
      return;
    }
    if (pan && event.pointerId === pan.pointerId) {
      endPan(event, true);
    }
  });

  svg.addEventListener('pointerleave', () => {
    if (drag || cutDrag || breakGesture || pan) return;
    const { ui } = store.getState();
    const patch: Partial<UIState> = {};
    if (ui.hover !== null) patch.hover = null;
    if (ui.pointer !== null) patch.pointer = null;
    if (ui.hoverPinRef !== null) patch.hoverPinRef = null;
    if (Object.keys(patch).length > 0) store.updateUI(patch);
  });

  // ----- Keyboard shortcuts -------------------------------------------------

  function handleEscape(): void {
    cancelBreakGesture();
    cancelActiveDrags(true);
    lastAdhocClick = null;
    store.updateUI({
      tool: 'select',
      toolKind: null,
      adhocDraft: [],
      wireStart: null,
      breakDrag: null,
      hover: null,
      pointer: null,
      drag: null,
      hoverPinRef: null,
      hoverWarningKey: null,
      pinnedWarningKey: null,
      message: null,
    });
  }

  window.addEventListener('keydown', (event) => {
    // Modal dialogs handle their own keyboard interaction (Escape, Enter, tab).
    if (exportDialog.open || helpDialog.open) return;
    const target = event.target as HTMLElement | null;
    const editing =
      !!target &&
      (target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.tagName === 'SELECT' ||
        target.isContentEditable);
    const { ui } = store.getState();
    const command = resolveShortcut(
      {
        key: event.key,
        mod: event.metaKey || event.ctrlKey,
        shift: event.shiftKey,
        alt: event.altKey,
      },
      { editing, tool: ui.tool },
    );
    if (!command) return;

    switch (command.type) {
      case 'blur-input':
        if (target) target.blur();
        return;
      case 'undo':
        event.preventDefault();
        applyHistory('undo');
        return;
      case 'redo':
        event.preventDefault();
        applyHistory('redo');
        return;
      case 'cancel':
        event.preventDefault();
        handleEscape();
        return;
      case 'finish-adhoc':
        event.preventDefault();
        finishAdhocPart();
        return;
      case 'adhoc-backspace':
        event.preventDefault();
        lastAdhocClick = null;
        if (ui.adhocDraft.length > 0) {
          store.updateUI({
            adhocDraft: removeLastAdhocDraftHole(ui.adhocDraft),
            message: null,
          });
        }
        return;
      case 'rotate':
        rotateSelected();
        return;
      case 'nudge':
        event.preventDefault();
        nudgeSelected(command.direction, command.half);
        return;
      case 'delete':
        event.preventDefault();
        deleteSelected();
        return;
      case 'help':
        event.preventDefault();
        openHelpDialog();
        return;
      case 'toggle-xray':
        store.updateUI({
          bodiesTransparent: !store.getState().ui.bodiesTransparent,
          message: null,
        });
        return;
      case 'toggle-copper-side':
        toggleCopperSide();
        return;
      case 'tool':
        activateTool(command.tool);
        return;
    }
  });

  return store;
}
