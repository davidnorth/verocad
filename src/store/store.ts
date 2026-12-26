import type { ComponentKind, HoleRef, VerocadDocument } from '../model/types';
import type { Point } from '../model/geometry';
import type { TemplateType } from '../model/library';
import type { Viewport } from '../render/viewport';

/**
 * Small plain-TypeScript application store: `{ doc, ui, history }`.
 *
 * Every document edit goes through the single `setDocument` path, which pushes
 * the previous document onto the undo stack (capped at HISTORY_LIMIT entries)
 * and clears redo. UI state is never part of the document, never in history
 * and never persisted.
 */

export const HISTORY_LIMIT = 100;

/**
 * Active board tool; template tools map directly to their TemplateType,
 * plus the ad-hoc multi-pin part tool, the straight wire tool, the strip-break
 * tool and the pin-assignment tool for the active net.
 */
export type Tool = 'select' | TemplateType | 'adhoc' | 'wire' | 'break' | 'assign';

/** Identifies the currently selected document object. */
export interface Selection {
  kind: 'component' | 'wire' | 'cut';
  id: string;
}

/** Hover state for tool previews (e.g. the hole under the pointer). */
export interface HoverState {
  hole: HoleRef;
}

/** Active drag preview: a component moved by a hole offset, or a break being moved. */
export type DragUiState =
  | {
      kind: 'component';
      componentId: string;
      offset: { ds: number; dp: number };
    }
  | {
      kind: 'cut';
      cutId: string;
      /** Snapped break centre in canonical position units. */
      centre: number;
    };

export interface UIState {
  /** Active board tool, or 'select'. */
  tool: Tool;
  /** Parameters of the active placement template (null for select/wire). */
  toolKind: ComponentKind | null;
  /** Holes clicked so far for the ad-hoc tool, in pin order. */
  adhocDraft: HoleRef[];
  /** First endpoint of the wire being drawn, or null when no wire is started. */
  wireStart: HoleRef | null;
  /** Selected object, if any. */
  selection: Selection | null;
  /** Hole hovered while a placement tool is active. */
  hover: HoverState | null;
  /** Raw logical pointer position while drawing a wire (for preview off holes). */
  pointer: Point | null;
  /** Active component or break drag preview, once the pointer passes the drag threshold. */
  drag: DragUiState | null;
  /**
   * Holes visited by an in-progress Break press-drag gesture, or null when no
   * break gesture is in progress. Each is toggled once and committed as one
   * edit on release.
   */
  breakDrag: HoleRef[] | null;
  /** Board viewport (pixels per hole, translation in CSS pixels). */
  viewport: Viewport;
  activeNetId: string | null;
  /** Pin ref under the probe (from the board pin or a sidebar pin row). */
  hoverPinRef: string | null;
  /** Warning key hovered in a sidebar warnings list, if any. */
  hoverWarningKey: string | null;
  /** Warning key clicked/pinned in a sidebar warnings list, if any. */
  pinnedWarningKey: string | null;
  /** Screen-only X-ray view: component bodies drawn transparent. */
  bodiesTransparent: boolean;
  /**
   * Screen-only copper-side view: mirror the board horizontally and show only
   * copper strips, holes and breaks (components, wires and pins hidden).
   */
  copperSide: boolean;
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
  /** Single document commit path: pushes the previous doc onto undo, clears redo. */
  setDocument(next: DocumentUpdate): void;
  /**
   * Replace the document and clear undo/redo history without creating a
   * history entry. Used by New board and Open (loading a file).
   */
  resetDocument(next: VerocadDocument): void;
  updateUI(patch: UIUpdate): void;
  /** Undo one document edit; returns false when there is nothing to undo. */
  undo(): boolean;
  /** Redo one document edit; returns false when there is nothing to redo. */
  redo(): boolean;
  canUndo(): boolean;
  canRedo(): boolean;
}

export function createInitialUI(): UIState {
  return {
    tool: 'select',
    toolKind: null,
    adhocDraft: [],
    wireStart: null,
    selection: null,
    hover: null,
    pointer: null,
    drag: null,
    breakDrag: null,
    viewport: { scale: 20, tx: 0, ty: 0 },
    activeNetId: null,
    hoverPinRef: null,
    hoverWarningKey: null,
    pinnedWarningKey: null,
    bodiesTransparent: false,
    copperSide: false,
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
      const past = [...state.history.past, state.doc];
      if (past.length > HISTORY_LIMIT) {
        past.splice(0, past.length - HISTORY_LIMIT);
      }
      state = { ...state, doc, history: { past, future: [] } };
      emit();
    },

    resetDocument(next) {
      state = { ...state, doc: next, history: { past: [], future: [] } };
      emit();
    },

    updateUI(patch) {
      const next = typeof patch === 'function' ? patch(state.ui) : patch;
      state = { ...state, ui: { ...state.ui, ...next } };
      emit();
    },

    undo() {
      const { past, future } = state.history;
      if (past.length === 0) return false;
      const previous = past[past.length - 1];
      state = {
        ...state,
        doc: previous,
        history: {
          past: past.slice(0, -1),
          future: [state.doc, ...future],
        },
      };
      emit();
      return true;
    },

    redo() {
      const { past, future } = state.history;
      if (future.length === 0) return false;
      const nextDoc = future[0];
      const nextPast = [...past, state.doc];
      if (nextPast.length > HISTORY_LIMIT) {
        nextPast.splice(0, nextPast.length - HISTORY_LIMIT);
      }
      state = {
        ...state,
        doc: nextDoc,
        history: {
          past: nextPast,
          future: future.slice(1),
        },
      };
      emit();
      return true;
    },

    canUndo() {
      return state.history.past.length > 0;
    },

    canRedo() {
      return state.history.future.length > 0;
    },
  };
}
