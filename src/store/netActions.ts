import type { PinRef } from '../model/types';
import {
  assignPinToNet,
  createNet,
  deleteNet,
  movePinBetweenNets,
  renameNet,
  resolvePinClick,
  unassignPinFromNet,
} from '../model/nets';
import type { Store } from './store';

/**
 * Net editing actions applied through the store's single commit path, so every
 * change is undoable/redoable in both modes. Each action reports a user-facing
 * message on failure (via ui.message) and leaves the document/history untouched
 * on errors and no-ops.
 */

export interface NetActionOutcome {
  ok: boolean;
  changed: boolean;
  error: string | null;
  netId?: string;
}

function fail(store: Store, error: string): NetActionOutcome {
  store.updateUI({ message: error });
  return { ok: false, changed: false, error };
}

/** Create a net (auto-named when no name is supplied) and make it active. */
export function createNetAction(store: Store, rawName?: string): NetActionOutcome {
  const { doc } = store.getState();
  const result = createNet(doc, rawName);
  if (!result.ok) return fail(store, result.error);
  store.setDocument(result.doc);
  store.updateUI({
    activeNetId: result.net.id,
    hoverPinRef: null,
    message: null,
  });
  return { ok: true, changed: true, error: null, netId: result.net.id };
}

/** Rename a net inline; invalid input is rejected with a visible message. */
export function renameNetAction(
  store: Store,
  netId: string,
  rawName: string,
): NetActionOutcome {
  const { doc } = store.getState();
  const result = renameNet(doc, netId, rawName);
  if (!result.ok) return fail(store, result.error);
  if (result.doc !== doc) store.setDocument(result.doc);
  store.updateUI({ message: null });
  return { ok: true, changed: result.doc !== doc, error: null, netId };
}

/** Delete a net; if it was active the first remaining net becomes active. */
export function deleteNetAction(store: Store, netId: string): NetActionOutcome {
  const { doc, ui } = store.getState();
  const result = deleteNet(doc, netId);
  if (!result.ok) return fail(store, result.error);
  const nextActive =
    ui.activeNetId === netId
      ? result.doc.nets[0]?.id ?? null
      : ui.activeNetId !== null &&
          result.doc.nets.some((net) => net.id === ui.activeNetId)
        ? ui.activeNetId
        : null;
  store.setDocument(result.doc);
  store.updateUI({
    activeNetId: nextActive,
    hoverPinRef: null,
    message: null,
  });
  return { ok: true, changed: true, error: null, netId };
}

/** Assign a pin to a net (rejects a pin already on another net). */
export function assignPinAction(
  store: Store,
  netId: string,
  pinRef: PinRef,
): NetActionOutcome {
  const { doc } = store.getState();
  const result = assignPinToNet(doc, netId, pinRef);
  if (!result.ok) return fail(store, result.error);
  if (result.doc !== doc) store.setDocument(result.doc);
  store.updateUI({ message: null });
  return { ok: true, changed: result.doc !== doc, error: null, netId };
}

/** Remove a pin from a net. */
export function unassignPinAction(
  store: Store,
  netId: string,
  pinRef: PinRef,
): NetActionOutcome {
  const { doc } = store.getState();
  const result = unassignPinFromNet(doc, netId, pinRef);
  if (!result.ok) return fail(store, result.error);
  if (result.doc !== doc) store.setDocument(result.doc);
  store.updateUI({ message: null });
  return { ok: true, changed: result.doc !== doc, error: null, netId };
}

/** Move a pin from one net to another as one undoable edit. */
export function movePinAction(
  store: Store,
  fromNetId: string,
  toNetId: string,
  pinRef: PinRef,
): NetActionOutcome {
  const { doc } = store.getState();
  const result = movePinBetweenNets(doc, fromNetId, toNetId, pinRef);
  if (!result.ok) return fail(store, result.error);
  if (result.doc !== doc) store.setDocument(result.doc);
  store.updateUI({ message: null });
  return { ok: true, changed: result.doc !== doc, error: null, netId: toNetId };
}

export type PinClickAction =
  | 'assigned'
  | 'unassigned'
  | 'moved'
  | 'cancelled'
  | 'no-active-net'
  | 'error';

export interface PinClickOutcome {
  action: PinClickAction;
  changed: boolean;
  error: string | null;
}

/**
 * Handle one click on a board pin in Nets mode. A pin on another net asks for
 * confirmation through `confirmMove`; accepting performs one move edit.
 */
export function clickPinAction(
  store: Store,
  pinRef: PinRef,
  confirmMove: (message: string) => boolean,
): PinClickOutcome {
  const { doc, ui } = store.getState();
  const resolution = resolvePinClick(doc, ui.activeNetId, pinRef);
  switch (resolution.type) {
    case 'no-active-net': {
      const message = 'Select a net in the sidebar first, then click pins to add or remove them.';
      store.updateUI({ message });
      return { action: 'no-active-net', changed: false, error: message };
    }
    case 'error': {
      store.updateUI({ message: resolution.error });
      return { action: 'error', changed: false, error: resolution.error };
    }
    case 'assign':
    case 'unassign': {
      store.setDocument(resolution.doc);
      store.updateUI({ message: null });
      return {
        action: resolution.type === 'assign' ? 'assigned' : 'unassigned',
        changed: true,
        error: null,
      };
    }
    case 'needs-move': {
      const prompt = `Move ${resolution.pinRef} from net "${resolution.fromNetName}" to net "${resolution.netName}"?`;
      if (!confirmMove(prompt)) {
        store.updateUI({ message: null });
        return { action: 'cancelled', changed: false, error: null };
      }
      const result = movePinBetweenNets(
        doc,
        resolution.fromNetId,
        resolution.netId,
        resolution.pinRef,
      );
      if (!result.ok) {
        store.updateUI({ message: result.error });
        return { action: 'error', changed: false, error: result.error };
      }
      store.setDocument(result.doc);
      store.updateUI({ message: null });
      return { action: 'moved', changed: true, error: null };
    }
  }
}
