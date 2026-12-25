import { describe, expect, it } from 'vitest';
import { createEmptyDocument } from '../model/document';
import { createInitialUI, createStore, type AppState } from './store';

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
