import { describe, expect, it } from 'vitest';
import { createEmptyDocument } from '../model/document';
import { placeAdhocComponent, placeComponent } from '../model/components';
import { findNetForPin } from '../model/nets';
import type { VerocadDocument } from '../model/types';
import { createStore } from './store';
import {
  assignPinAction,
  clickPinAction,
  createNetAction,
  deleteNetAction,
  movePinAction,
  renameNetAction,
  unassignPinAction,
} from './netActions';

/** 6×10 board with R1 (R1.1, R1.2) and terminal B+. */
function baseDoc(): VerocadDocument {
  let doc = createEmptyDocument({ strips: 6, holesPerStrip: 10 });
  const r = placeAdhocComponent(
    doc,
    [
      { strip: 0, position: 0 },
      { strip: 2, position: 2 },
    ],
    { ref: 'R1', id: 'c1' },
  );
  if (!r.ok) throw new Error(r.error);
  doc = r.doc;
  const t = placeComponent(doc, { type: 'terminal' }, { strip: 0, position: 3 }, { ref: 'B+', id: 'c2' });
  if (!t.ok) throw new Error(t.error);
  return t.doc;
}

function storeWithNets() {
  const doc: VerocadDocument = {
    ...baseDoc(),
    nets: [
      { id: 'n1', name: 'VCC', pins: ['R1.1'] },
      { id: 'n2', name: 'GND', pins: ['R1.2'] },
    ],
  };
  return createStore(doc);
}

describe('net store actions', () => {
  it('creates a net through history and makes it active', () => {
    const store = createStore(baseDoc());
    const outcome = createNetAction(store);
    expect(outcome).toMatchObject({ ok: true, changed: true, error: null });
    const state = store.getState();
    expect(state.doc.nets).toEqual([
      { id: outcome.netId, name: 'Net1', pins: [] },
    ]);
    expect(state.ui.activeNetId).toBe(outcome.netId);
    expect(state.history.past).toHaveLength(1);

    store.undo();
    expect(store.getState().doc.nets).toEqual([]);
    store.redo();
    expect(store.getState().doc.nets).toHaveLength(1);
  });

  it('renames a net, rejecting invalid names with a message and no history entry', () => {
    const store = storeWithNets();
    const ok = renameNetAction(store, 'n1', '  3V3  ');
    expect(ok).toMatchObject({ ok: true, changed: true, error: null });
    expect(store.getState().doc.nets[0].name).toBe('3V3');
    expect(store.getState().history.past).toHaveLength(1);

    const duplicate = renameNetAction(store, 'n1', 'GND');
    expect(duplicate.ok).toBe(false);
    expect(store.getState().ui.message).toBe('Net name "GND" is already in use.');
    expect(store.getState().doc.nets[0].name).toBe('3V3');
    expect(store.getState().history.past).toHaveLength(1);

    const noop = renameNetAction(store, 'n1', '3V3');
    expect(noop).toMatchObject({ ok: true, changed: false, error: null });
    expect(store.getState().history.past).toHaveLength(1);
    expect(store.getState().ui.message).toBeNull();
  });

  it('deletes a net and moves the active selection to a remaining net', () => {
    const store = storeWithNets();
    store.updateUI({ activeNetId: 'n1' });
    const outcome = deleteNetAction(store, 'n1');
    expect(outcome).toMatchObject({ ok: true, changed: true, error: null });
    expect(store.getState().doc.nets.map((net) => net.id)).toEqual(['n2']);
    expect(store.getState().ui.activeNetId).toBe('n2');
    expect(store.getState().history.past).toHaveLength(1);

    store.undo();
    expect(store.getState().doc.nets.map((net) => net.id)).toEqual(['n1', 'n2']);
    store.redo();
    expect(store.getState().doc.nets.map((net) => net.id)).toEqual(['n2']);

    deleteNetAction(store, 'n2');
    expect(store.getState().ui.activeNetId).toBeNull();
  });

  it('assigns, unassigns and moves pins as single undoable edits', () => {
    const store = storeWithNets();

    const assigned = assignPinAction(store, 'n1', 'B+');
    expect(assigned).toMatchObject({ ok: true, changed: true, error: null });
    expect(store.getState().doc.nets[0].pins).toEqual(['R1.1', 'B+']);
    expect(store.getState().history.past).toHaveLength(1);

    const unassigned = unassignPinAction(store, 'n1', 'R1.1');
    expect(unassigned).toMatchObject({ ok: true, changed: true, error: null });
    expect(store.getState().doc.nets[0].pins).toEqual(['B+']);
    expect(store.getState().history.past).toHaveLength(2);

    const moved = movePinAction(store, 'n2', 'n1', 'R1.2');
    expect(moved).toMatchObject({ ok: true, changed: true, error: null });
    expect(store.getState().doc.nets[0].pins).toEqual(['B+', 'R1.2']);
    expect(store.getState().doc.nets[1].pins).toEqual([]);
    expect(store.getState().history.past).toHaveLength(3);

    // One undo reverses the whole move, not half of it.
    store.undo();
    expect(store.getState().doc.nets[0].pins).toEqual(['B+']);
    expect(store.getState().doc.nets[1].pins).toEqual(['R1.2']);
    store.redo();
    expect(store.getState().doc.nets[0].pins).toEqual(['B+', 'R1.2']);
    expect(store.getState().doc.nets[1].pins).toEqual([]);
  });

  it('rejects assigning a pin already on another net without changing history', () => {
    const store = storeWithNets();
    const outcome = assignPinAction(store, 'n2', 'R1.1');
    expect(outcome.ok).toBe(false);
    expect(store.getState().ui.message).toBe(
      'Pin R1.1 is already assigned to net "VCC".',
    );
    expect(store.getState().doc.nets[1].pins).toEqual(['R1.2']);
    expect(store.getState().history.past).toHaveLength(0);
  });
});

describe('clickPinAction (pin assignment click-to-assign)', () => {
  it('shows a hint and changes nothing when no net is active', () => {
    const store = storeWithNets();
    const outcome = clickPinAction(store, 'R1.1', () => true);
    expect(outcome.action).toBe('no-active-net');
    expect(outcome.changed).toBe(false);
    expect(store.getState().ui.message).toContain('Select a net');
    expect(store.getState().history.past).toHaveLength(0);
  });

  it('assigns an unassigned pin and unassigns it on the second click', () => {
    const store = storeWithNets();
    store.updateUI({ activeNetId: 'n1' });

    const first = clickPinAction(store, 'B+', () => true);
    expect(first).toMatchObject({ action: 'assigned', changed: true, error: null });
    expect(store.getState().doc.nets[0].pins).toEqual(['R1.1', 'B+']);
    expect(store.getState().ui.message).toBeNull();

    const second = clickPinAction(store, 'B+', () => true);
    expect(second).toMatchObject({ action: 'unassigned', changed: true, error: null });
    expect(store.getState().doc.nets[0].pins).toEqual(['R1.1']);
    expect(store.getState().history.past).toHaveLength(2);

    store.undo();
    expect(store.getState().doc.nets[0].pins).toEqual(['R1.1', 'B+']);
    store.redo();
    expect(store.getState().doc.nets[0].pins).toEqual(['R1.1']);
  });

  it('does not move a pin on another net when the confirmation is declined', () => {
    const store = storeWithNets();
    store.updateUI({ activeNetId: 'n1' });
    const prompts: string[] = [];
    const outcome = clickPinAction(store, 'R1.2', (message) => {
      prompts.push(message);
      return false;
    });
    expect(prompts).toEqual(['Move R1.2 from net "GND" to net "VCC"?']);
    expect(outcome).toMatchObject({ action: 'cancelled', changed: false, error: null });
    expect(store.getState().doc.nets[0].pins).toEqual(['R1.1']);
    expect(store.getState().doc.nets[1].pins).toEqual(['R1.2']);
    expect(store.getState().history.past).toHaveLength(0);
  });

  it('moves a pin to the active net in one edit when confirmed', () => {
    const store = storeWithNets();
    store.updateUI({ activeNetId: 'n1' });
    const outcome = clickPinAction(store, 'R1.2', () => true);
    expect(outcome).toMatchObject({ action: 'moved', changed: true, error: null });
    expect(store.getState().doc.nets[0].pins).toEqual(['R1.1', 'R1.2']);
    expect(store.getState().doc.nets[1].pins).toEqual([]);
    expect(findNetForPin(store.getState().doc, 'R1.2')?.id).toBe('n1');
    expect(store.getState().history.past).toHaveLength(1);

    store.undo();
    expect(store.getState().doc.nets[0].pins).toEqual(['R1.1']);
    expect(store.getState().doc.nets[1].pins).toEqual(['R1.2']);
  });

  it('reports an error for an unknown pin without mutating the document', () => {
    const store = storeWithNets();
    store.updateUI({ activeNetId: 'n1' });
    const outcome = clickPinAction(store, 'R9.9', () => true);
    expect(outcome).toMatchObject({
      action: 'error',
      changed: false,
      error: 'Pin "R9.9" does not exist.',
    });
    expect(store.getState().ui.message).toBe('Pin "R9.9" does not exist.');
    expect(store.getState().history.past).toHaveLength(0);
  });
});
