import { describe, expect, it } from 'vitest';
import { createEmptyDocument } from '../model/document';
import type { VerocadDocument } from '../model/types';
import { createInitialUI, createStore, HISTORY_LIMIT, type AppState } from './store';

describe('store skeleton', () => {
  it('starts with the initial document, default UI and empty history', () => {
    const doc = createEmptyDocument({ strips: 5, holesPerStrip: 8 });
    const store = createStore(doc);
    const state = store.getState();
    expect(state.doc).toBe(doc);
    expect(state.history).toEqual({ past: [], future: [] });
    expect(state.ui.mode).toBe('layout');
    expect(state.ui.message).toBeNull();
    expect(state.ui.activeNetId).toBeNull();
    expect(state.ui.tool).toBe('select');
  });

  it('creates independent default UI objects', () => {
    const a = createInitialUI();
    const b = createInitialUI();
    expect(a).toEqual(b);
    expect(a).not.toBe(b);
    expect(a.viewport).not.toBe(b.viewport);
  });

  it('notifies subscribers on setDocument and supports unsubscribing', () => {
    const doc = createEmptyDocument();
    const store = createStore(doc);
    const seen: AppState[] = [];
    const unsubscribe = store.subscribe((state) => seen.push(state));

    const next = createEmptyDocument({ strips: 10 });
    store.setDocument(next);
    expect(seen).toHaveLength(1);
    expect(seen[0].doc).toBe(next);
    expect(store.getState().doc).toBe(next);

    unsubscribe();
    store.setDocument(createEmptyDocument({ strips: 12 }));
    expect(seen).toHaveLength(1);
    expect(store.getState().doc.board.strips).toBe(12);
  });

  it('accepts an updater function and ignores no-op updates (same reference)', () => {
    const doc = createEmptyDocument();
    const store = createStore(doc);
    let calls = 0;
    store.subscribe(() => {
      calls += 1;
    });

    store.setDocument((current) => ({
      ...current,
      board: { ...current.board, orientation: 'vertical' },
    }));
    expect(calls).toBe(1);
    expect(store.getState().doc.board.orientation).toBe('vertical');
    expect(doc.board.orientation).toBe('horizontal');

    store.setDocument((current) => current);
    expect(calls).toBe(1);
  });

  it('updates UI state without touching document or history', () => {
    const doc = createEmptyDocument();
    const store = createStore(doc);
    const notifications: AppState[] = [];
    store.subscribe((state) => notifications.push(state));

    store.updateUI({ mode: 'nets', message: 'hello' });
    expect(store.getState().ui.mode).toBe('nets');
    expect(store.getState().ui.message).toBe('hello');
    expect(store.getState().doc).toBe(doc);
    expect(store.getState().history).toEqual({ past: [], future: [] });

    store.updateUI((ui) => ({ viewport: { ...ui.viewport, scale: 42 } }));
    expect(store.getState().ui.viewport.scale).toBe(42);
    expect(store.getState().ui.mode).toBe('nets');
    expect(notifications).toHaveLength(2);
  });

  it('notifies every subscriber', () => {
    const store = createStore(createEmptyDocument());
    const calls = [0, 0];
    store.subscribe(() => {
      calls[0] += 1;
    });
    store.subscribe(() => {
      calls[1] += 1;
    });
    store.setDocument(createEmptyDocument({ holesPerStrip: 5 }));
    expect(calls).toEqual([1, 1]);
  });
});

describe('undo / redo history', () => {
  function docWithStrips(strips: number) {
    return createEmptyDocument({ strips, holesPerStrip: 10 });
  }

  it('starts with empty history and returns false when nothing to undo/redo', () => {
    const store = createStore(docWithStrips(2));
    expect(store.canUndo()).toBe(false);
    expect(store.canRedo()).toBe(false);
    expect(store.undo()).toBe(false);
    expect(store.redo()).toBe(false);
    expect(store.getState().history).toEqual({ past: [], future: [] });
  });

  it('commits each setDocument to undo history and restores through undo/redo', () => {
    const d0 = docWithStrips(2);
    const d1 = docWithStrips(3);
    const d2 = docWithStrips(4);
    const store = createStore(d0);

    store.setDocument(d1);
    expect(store.getState().doc).toBe(d1);
    expect(store.getState().history.past).toEqual([d0]);
    expect(store.getState().history.future).toEqual([]);
    expect(store.canUndo()).toBe(true);
    expect(store.canRedo()).toBe(false);

    store.setDocument(d2);
    expect(store.getState().history.past).toEqual([d0, d1]);
    expect(store.canRedo()).toBe(false);

    expect(store.undo()).toBe(true);
    expect(store.getState().doc).toBe(d1);
    expect(store.getState().history).toEqual({ past: [d0], future: [d2] });
    expect(store.canUndo()).toBe(true);
    expect(store.canRedo()).toBe(true);

    expect(store.undo()).toBe(true);
    expect(store.getState().doc).toBe(d0);
    expect(store.getState().history).toEqual({ past: [], future: [d1, d2] });
    expect(store.canUndo()).toBe(false);
    expect(store.undo()).toBe(false);

    expect(store.redo()).toBe(true);
    expect(store.getState().doc).toBe(d1);
    expect(store.getState().history).toEqual({ past: [d0], future: [d2] });

    expect(store.redo()).toBe(true);
    expect(store.getState().doc).toBe(d2);
    expect(store.getState().history).toEqual({ past: [d0, d1], future: [] });
    expect(store.redo()).toBe(false);
  });

  it('clears the redo stack on a new commit after undo, but not on no-ops', () => {
    const d0 = docWithStrips(2);
    const d1 = docWithStrips(3);
    const d2 = docWithStrips(4);
    const d3 = docWithStrips(5);
    const store = createStore(d0);
    store.setDocument(d1);
    store.setDocument(d2);
    store.undo();
    expect(store.canRedo()).toBe(true);

    // No-op commits and UI updates leave history untouched.
    store.setDocument((current) => current);
    store.setDocument(store.getState().doc);
    store.updateUI({ message: 'hello' });
    expect(store.getState().doc).toBe(d1);
    expect(store.getState().history).toEqual({ past: [d0], future: [d2] });

    store.setDocument(d3);
    expect(store.getState().doc).toBe(d3);
    expect(store.getState().history).toEqual({ past: [d0, d1], future: [] });
    expect(store.canRedo()).toBe(false);
    expect(store.redo()).toBe(false);
  });

  it('notifies subscribers on undo and redo', () => {
    const store = createStore(docWithStrips(2));
    const seen: VerocadDocument[] = [];
    store.subscribe((state) => seen.push(state.doc));
    const d1 = docWithStrips(3);
    store.setDocument(d1);
    store.undo();
    store.redo();
    expect(seen).toEqual([d1, expect.any(Object), d1]);
    expect(seen[1].board.strips).toBe(2);
  });

  it('caps undo history at 100 entries and discards the oldest commits', () => {
    const docs = Array.from({ length: 106 }, (_, index) => docWithStrips(index + 1));
    const store = createStore(docs[0]);
    for (let i = 1; i <= 105; i++) store.setDocument(docs[i]);
    expect(store.getState().doc).toBe(docs[105]);
    expect(store.getState().history.past).toHaveLength(HISTORY_LIMIT);
    expect(store.getState().history.past).toEqual(docs.slice(5, 105));

    for (let i = 0; i < HISTORY_LIMIT; i++) expect(store.undo()).toBe(true);
    expect(store.getState().doc).toBe(docs[5]);
    expect(store.undo()).toBe(false);
    expect(store.getState().history.future).toHaveLength(HISTORY_LIMIT);

    for (let i = 0; i < HISTORY_LIMIT; i++) expect(store.redo()).toBe(true);
    expect(store.getState().doc).toBe(docs[105]);
    expect(store.redo()).toBe(false);
  });

  it('resetDocument replaces the doc and clears undo/redo without a history entry', () => {
    const d0 = docWithStrips(2);
    const d1 = docWithStrips(3);
    const d2 = docWithStrips(4);
    const store = createStore(d0);
    store.setDocument(d1);
    store.undo(); // doc d0, future [d1]
    expect(store.canRedo()).toBe(true);

    const seen: VerocadDocument[] = [];
    store.subscribe((state) => seen.push(state.doc));
    store.resetDocument(d2);
    expect(store.getState().doc).toBe(d2);
    expect(store.getState().history).toEqual({ past: [], future: [] });
    expect(store.canUndo()).toBe(false);
    expect(store.canRedo()).toBe(false);
    expect(seen).toEqual([d2]);

    // Resetting to the same reference still clears history.
    store.setDocument(d1);
    expect(store.canUndo()).toBe(true);
    store.resetDocument(d1);
    expect(store.getState().history).toEqual({ past: [], future: [] });
  });

  it('keeps history complete when commits and undo/redo interleave', () => {
    const docs = Array.from({ length: 8 }, (_, index) => docWithStrips(index + 2));
    const store = createStore(docs[0]);
    store.setDocument(docs[1]);
    store.setDocument(docs[2]);
    store.undo(); // docs[1]
    store.setDocument(docs[3]); // past [docs0, docs1]
    store.undo(); // docs[1]
    store.undo(); // docs[0]
    store.redo(); // docs[1]
    store.redo(); // docs[3]
    expect(store.getState().doc).toBe(docs[3]);
    expect(store.getState().history).toEqual({
      past: [docs[0], docs[1]],
      future: [],
    });
  });
});
