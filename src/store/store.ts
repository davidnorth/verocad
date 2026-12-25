import type { VerocadDocument } from '../model/types';
import type { Viewport } from '../render/viewport';

/**
 * Small plain-TypeScript application store: `{ doc, ui, history }`.
 *
 * Every document edit goes through the single `setDocument` path. Undo/redo
 * history is represented here but populated in Phase 3; UI state is never
 * part of the document and never persisted.
 */

export type Mode = 'layout' | 'nets';

export interface UIState {
  mode: Mode;
  /** Active placement tool; only 'select' until Phase 3. */
  tool: string;
  /** Selection placeholder; widened in Phase 3. */
  selection: null;
  /** Hover placeholder; widened for probe / net cross-highlight later. */
  hover: null;
  /** Board viewport (pixels per hole, translation in CSS pixels). */
  viewport: Viewport;
  activeNetId: string | null;
  /** Most recent user-facing status / error message, if any. */
  message: string | null;
}

export interface HistoryState {
  past: VerocadDocument[];
  future: VerocadDocument[];
}

export interface AppState {
  doc: VerocadDocument;
  ui: UIState;
  history: HistoryState;
}

export type Listener = (state: AppState) => void;

export type DocumentUpdate = VerocadDocument | ((doc: VerocadDocument) => VerocadDocument);
export type UIUpdate = Partial<UIState> | ((ui: UIState) => Partial<UIState>);

export interface Store {
  getState(): AppState;
  subscribe(listener: Listener): () => void;
  /** Single document commit path. Phase 3 will record undo history here. */
  setDocument(next: DocumentUpdate): void;
  updateUI(patch: UIUpdate): void;
}

export function createInitialUI(): UIState {
  return {
    mode: 'layout',
    tool: 'select',
    selection: null,
    hover: null,
    viewport: { scale: 20, tx: 0, ty: 0 },
    activeNetId: null,
    message: null,
  };
}

export function createStore(initialDoc: VerocadDocument): Store {
  let state: AppState = {
    doc: initialDoc,
    ui: createInitialUI(),
    history: { past: [], future: [] },
  };
  const listeners = new Set<Listener>();

  const emit = (): void => {
    for (const listener of [...listeners]) listener(state);
  };

  return {
    getState() {
      return state;
    },

    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    setDocument(next) {
      const doc = typeof next === 'function' ? next(state.doc) : next;
      if (doc === state.doc) return;
      // Phase 3 inserts history bookkeeping here (single commit path).
      state = { ...state, doc };
      emit();
    },

    updateUI(patch) {
      const next = typeof patch === 'function' ? patch(state.ui) : patch;
      state = { ...state, ui: { ...state.ui, ...next } };
      emit();
    },
  };
}
