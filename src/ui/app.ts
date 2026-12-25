import type { Orientation, VerocadDocument } from '../model/types';
import { boardExtent } from '../model/geometry';
import { resizeBoard, withOrientation } from '../model/board';
import { createStore, type AppState, type Mode, type Store, type UIState } from '../store/store';
import { renderBoardContent } from '../render/svg';
import {
  fitViewport,
  panViewport,
  viewportToViewBox,
  zoomViewportAt,
  type Size,
} from '../render/viewport';

const LAYOUT_PLACEHOLDER = `
  <h2 class="panel-title">Layout</h2>
  <p class="panel-copy">Component placement, wires and strip breaks arrive in the next phases. This board view is read-only for now.</p>
`;

const NETS_PLACEHOLDER = `
  <h2 class="panel-title">Nets</h2>
  <p class="panel-copy">The net list and click-to-assign pins arrive in Phase 6.</p>
`;

function shellMarkup(): string {
  return `
    <div class="app-shell">
      <header class="topbar">
        <div class="brand"><span class="brand-mark" aria-hidden="true"></span>Verocad</div>
        <nav class="mode-tabs" role="tablist" aria-label="Mode">
          <button type="button" class="mode-tab" id="mode-layout" data-mode="layout" role="tab" aria-selected="true">Layout</button>
          <button type="button" class="mode-tab" id="mode-nets" data-mode="nets" role="tab" aria-selected="false">Nets</button>
        </nav>
        <div class="topbar-spacer"></div>
        <span class="board-summary" id="board-summary"></span>
        <button type="button" class="btn" id="orientation-toggle" title="Toggle orientation (rotate the whole design 90°)">Orientation: Horizontal</button>
        <button type="button" class="btn" id="fit-button" title="Zoom to fit the whole board">Fit</button>
      </header>
      <div class="app-body">
        <aside class="sidebar" aria-label="Sidebar">
          <section class="panel">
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
            <p class="panel-hint">Ranges: 1–100 strips × 1–200 holes. Shrinking is refused if it would cut off placed content.</p>
          </section>
          <section class="panel" id="mode-panel" aria-live="polite"></section>
        </aside>
        <main class="canvas-area" id="canvas-area">
          <svg id="board-svg" class="board-svg" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Stripboard"></svg>
          <div class="canvas-hint" aria-hidden="true">Scroll to zoom · Drag to pan</div>
          <div class="status-message" id="status-message" role="status" aria-live="polite" hidden></div>
        </main>
      </div>
    </div>
  `;
}

function query<T extends Element>(root: ParentNode, selector: string): T {
  const element = root.querySelector<T>(selector);
  if (!element) throw new Error(`Missing element: ${selector}`);
  return element;
}

/** Mount the app shell and board view into `root`; returns the store. */
export function createApp(root: HTMLElement, initialDoc: VerocadDocument): Store {
  root.innerHTML = shellMarkup();

  const svg = query<SVGSVGElement>(root, '#board-svg');
  const canvasArea = query<HTMLElement>(root, '#canvas-area');
  const modePanel = query<HTMLElement>(root, '#mode-panel');
  const boardSummary = query<HTMLElement>(root, '#board-summary');
  const orientationButton = query<HTMLButtonElement>(root, '#orientation-toggle');
  const fitButton = query<HTMLButtonElement>(root, '#fit-button');
  const sizeForm = query<HTMLFormElement>(root, '#board-size-form');
  const stripsInput = query<HTMLInputElement>(root, '#board-strips');
  const holesInput = query<HTMLInputElement>(root, '#board-holes');
  const statusMessage = query<HTMLElement>(root, '#status-message');
  const modeButtons = [...root.querySelectorAll<HTMLButtonElement>('.mode-tab')];

  const store = createStore(initialDoc);
  let canvasSize: Size = { width: 0, height: 0 };

  function measureCanvas(): boolean {
    const rect = canvasArea.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return false;
    if (rect.width === canvasSize.width && rect.height === canvasSize.height) return false;
    canvasSize = { width: rect.width, height: rect.height };
    return true;
  }

  function fitToCanvas(patch: Partial<UIState> = {}): void {
    if (canvasSize.width <= 0 || canvasSize.height <= 0) return;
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

  // Render bookkeeping so pan/zoom do not rebuild the SVG content or sidebar.
  let renderedDoc: VerocadDocument | null = null;
  let renderedMode: Mode | null = null;
  let renderedMessage: string | null | undefined = undefined;

  function render(state: AppState): void {
    const { doc, ui } = state;

    if (renderedDoc !== doc) {
      renderedDoc = doc;
      svg.innerHTML = renderBoardContent(doc);
      setInputsFromDoc(doc);
      boardSummary.textContent = `${doc.board.strips} × ${doc.board.holesPerStrip}`;
      const label = orientationLabel(doc.board.orientation);
      orientationButton.textContent = `Orientation: ${label}`;
      orientationButton.setAttribute(
        'aria-label',
        `Toggle orientation, currently ${label.toLowerCase()}`,
      );
    }

    if (canvasSize.width > 0 && canvasSize.height > 0) {
      svg.setAttribute('width', String(canvasSize.width));
      svg.setAttribute('height', String(canvasSize.height));
      const box = viewportToViewBox(ui.viewport, canvasSize);
      svg.setAttribute(
        'viewBox',
        `${box.x} ${box.y} ${box.width} ${box.height}`,
      );
    }

    if (renderedMode !== ui.mode) {
      renderedMode = ui.mode;
      for (const button of modeButtons) {
        const active = button.dataset.mode === ui.mode;
        button.setAttribute('aria-selected', active ? 'true' : 'false');
        button.classList.toggle('is-active', active);
      }
      modePanel.innerHTML = ui.mode === 'layout' ? LAYOUT_PLACEHOLDER : NETS_PLACEHOLDER;
    }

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

  // Mode tabs (board stays read-only in Phase 2; only the shell swaps).
  for (const button of modeButtons) {
    button.addEventListener('click', () => {
      const mode: Mode = button.dataset.mode === 'nets' ? 'nets' : 'layout';
      store.updateUI({ mode, message: null });
    });
  }

  // Orientation toggle: flip board.orientation and rigidly rotate everything.
  orientationButton.addEventListener('click', () => {
    const { doc } = store.getState();
    const next: Orientation = doc.board.orientation === 'horizontal' ? 'vertical' : 'horizontal';
    store.setDocument(withOrientation(doc, next));
    fitToCanvas({ message: null });
  });

  // Fit button.
  fitButton.addEventListener('click', () => {
    fitToCanvas({ message: null });
  });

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
    store.setDocument(result.doc);
    fitToCanvas({ message: null });
  });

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

  // Drag pan on the canvas background.
  let pan: { pointerId: number; lastX: number; lastY: number } | null = null;

  svg.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 && event.button !== 1) return;
    pan = { pointerId: event.pointerId, lastX: event.clientX, lastY: event.clientY };
    svg.setPointerCapture(event.pointerId);
    svg.classList.add('is-panning');
    event.preventDefault();
  });

  svg.addEventListener('pointermove', (event) => {
    if (!pan || event.pointerId !== pan.pointerId) return;
    const dx = event.clientX - pan.lastX;
    const dy = event.clientY - pan.lastY;
    pan.lastX = event.clientX;
    pan.lastY = event.clientY;
    if (dx === 0 && dy === 0) return;
    const { viewport } = store.getState().ui;
    store.updateUI({ viewport: panViewport(viewport, dx, dy) });
  });

  function endPan(event: PointerEvent): void {
    if (!pan || event.pointerId !== pan.pointerId) return;
    pan = null;
    if (svg.hasPointerCapture(event.pointerId)) svg.releasePointerCapture(event.pointerId);
    svg.classList.remove('is-panning');
  }
  svg.addEventListener('pointerup', endPan);
  svg.addEventListener('pointercancel', endPan);

  return store;
}
