import type { Net, PinRef, VerocadDocument } from './types';
import { createUniqueId } from './document';
import { findPin } from './refs';

/**
 * Pure document-level net edits.
 *
 * Invariants:
 * - net IDs and names are unique; names are trimmed and non-empty;
 * - a pin belongs to at most one net;
 * - assigned pinRefs refer to pins that exist in the document;
 * - every mutation returns a new document, or the same reference for a no-op
 *   so the store keeps no-ops out of undo history.
 */

export type NetEditResult =
  | { ok: true; doc: VerocadDocument }
  | { ok: false; error: string };

export type CreateNetResult =
  | { ok: true; doc: VerocadDocument; net: Net }
  | { ok: false; error: string };

/** Validate and trim a net name; ignore one net's current name when renaming. */
export function validateNetName(
  doc: Pick<VerocadDocument, 'nets'>,
  rawName: string,
  ignoreNetId: string | null = null,
): { ok: true; name: string } | { ok: false; error: string } {
  const name = rawName.trim();
  if (name === '') {
    return { ok: false, error: 'Net name must not be empty.' };
  }
  const duplicate = doc.nets.some(
    (net) => net.id !== ignoreNetId && net.name === name,
  );
  if (duplicate) {
    return { ok: false, error: `Net name "${name}" is already in use.` };
  }
  return { ok: true, name };
}

/** Smallest unused auto net name: Net1, Net2, … */
export function autoNetName(doc: Pick<VerocadDocument, 'nets'>): string {
  const taken = new Set(doc.nets.map((net) => net.name));
  let index = 1;
  while (taken.has(`Net${index}`)) index += 1;
  return `Net${index}`;
}

/**
 * Create an empty net. Without a name one is auto-assigned (Net1, Net2, …).
 * IDs come from the session counter and never collide with existing IDs.
 */
export function createNet(
  doc: VerocadDocument,
  rawName?: string,
  options: { id?: string } = {},
): CreateNetResult {
  let name: string;
  if (rawName === undefined) {
    name = autoNetName(doc);
  } else {
    const checked = validateNetName(doc, rawName);
    if (!checked.ok) return checked;
    name = checked.name;
  }

  let id: string;
  if (options.id !== undefined) {
    if (doc.nets.some((net) => net.id === options.id)) {
      return { ok: false, error: 'Net id is already in use.' };
    }
    id = options.id;
  } else {
    id = createUniqueId(
      'n',
      doc.nets.map((net) => net.id),
    );
  }

  const net: Net = { id, name, pins: [] };
  return { ok: true, doc: { ...doc, nets: [...doc.nets, net] }, net };
}

/** Rename a net (trimmed, non-empty, unique). No-op when unchanged. */
export function renameNet(
  doc: VerocadDocument,
  netId: string,
  rawName: string,
): NetEditResult {
  const net = doc.nets.find((item) => item.id === netId);
  if (!net) return { ok: false, error: 'Net not found.' };
  const checked = validateNetName(doc, rawName, netId);
  if (!checked.ok) return checked;
  if (checked.name === net.name) return { ok: true, doc };
  return {
    ok: true,
    doc: {
      ...doc,
      nets: doc.nets.map((item) =>
        item.id === netId ? { ...item, name: checked.name } : item,
      ),
    },
  };
}

/** Delete a net. Pins that were on it become unassigned. */
export function deleteNet(doc: VerocadDocument, netId: string): NetEditResult {
  if (!doc.nets.some((net) => net.id === netId)) {
    return { ok: false, error: 'Net not found.' };
  }
  return {
    ok: true,
    doc: { ...doc, nets: doc.nets.filter((net) => net.id !== netId) },
  };
}

/** The net currently containing a pin, or null when the pin is unassigned. */
export function findNetForPin(doc: VerocadDocument, pinRef: PinRef): Net | null {
  for (const net of doc.nets) {
    if (net.pins.includes(pinRef)) return net;
  }
  return null;
}

/**
 * Add a pin to a net. The pin must exist; a pin already on this net is a
 * no-op, and a pin on another net is rejected (move it explicitly instead).
 */
export function assignPinToNet(
  doc: VerocadDocument,
  netId: string,
  pinRef: PinRef,
): NetEditResult {
  const net = doc.nets.find((item) => item.id === netId);
  if (!net) return { ok: false, error: 'Net not found.' };
  if (!findPin(doc, pinRef)) {
    return { ok: false, error: `Pin "${pinRef}" does not exist.` };
  }
  const owner = findNetForPin(doc, pinRef);
  if (owner) {
    if (owner.id === netId) return { ok: true, doc };
    return {
      ok: false,
      error: `Pin ${pinRef} is already assigned to net "${owner.name}".`,
    };
  }
  return {
    ok: true,
    doc: {
      ...doc,
      nets: doc.nets.map((item) =>
        item.id === netId ? { ...item, pins: [...item.pins, pinRef] } : item,
      ),
    },
  };
}

/**
 * Remove a pin from a net. Removing a pin that is not on the net is a no-op;
 * the net itself is kept (possibly with no pins).
 */
export function unassignPinFromNet(
  doc: VerocadDocument,
  netId: string,
  pinRef: PinRef,
): NetEditResult {
  const net = doc.nets.find((item) => item.id === netId);
  if (!net) return { ok: false, error: 'Net not found.' };
  if (!net.pins.includes(pinRef)) return { ok: true, doc };
  return {
    ok: true,
    doc: {
      ...doc,
      nets: doc.nets.map((item) =>
        item.id === netId
          ? { ...item, pins: item.pins.filter((ref) => ref !== pinRef) }
          : item,
      ),
    },
  };
}

/**
 * Move a pin from one net to another as a single atomic edit: it leaves the
 * source net (preserving its other pins' order) and is appended to the target.
 */
export function movePinBetweenNets(
  doc: VerocadDocument,
  fromNetId: string,
  toNetId: string,
  pinRef: PinRef,
): NetEditResult {
  if (fromNetId === toNetId) {
    return { ok: false, error: 'Source and destination nets must differ.' };
  }
  const from = doc.nets.find((item) => item.id === fromNetId);
  if (!from) return { ok: false, error: 'Source net not found.' };
  const to = doc.nets.find((item) => item.id === toNetId);
  if (!to) return { ok: false, error: 'Destination net not found.' };
  if (!findPin(doc, pinRef)) {
    return { ok: false, error: `Pin "${pinRef}" does not exist.` };
  }
  if (!from.pins.includes(pinRef)) {
    return { ok: false, error: `Pin ${pinRef} is not in net "${from.name}".` };
  }
  if (to.pins.includes(pinRef)) {
    return { ok: false, error: `Pin ${pinRef} is already in net "${to.name}".` };
  }
  return {
    ok: true,
    doc: {
      ...doc,
      nets: doc.nets.map((item) => {
        if (item.id === fromNetId) {
          return { ...item, pins: item.pins.filter((ref) => ref !== pinRef) };
        }
        if (item.id === toNetId) {
          return { ...item, pins: [...item.pins, pinRef] };
        }
        return item;
      }),
    },
  };
}

/** Result of resolving a click on a pin while assigning pins. */
export type PinClickResolution =
  | { type: 'no-active-net' }
  | {
      type: 'assign';
      doc: VerocadDocument;
      netId: string;
      netName: string;
    }
  | {
      type: 'unassign';
      doc: VerocadDocument;
      netId: string;
      netName: string;
    }
  | {
      type: 'needs-move';
      netId: string;
      netName: string;
      fromNetId: string;
      fromNetName: string;
      pinRef: PinRef;
    }
  | { type: 'error'; error: string };

/**
 * Pure click-to-assign resolution for pin assignment:
 * - no active net → hint;
 * - pin unassigned → append to the active net;
 * - pin already on the active net → remove it;
 * - pin on another net → needs-move (the UI asks for confirmation, then
 *   performs a single `movePinBetweenNets` edit).
 */
export function resolvePinClick(
  doc: VerocadDocument,
  activeNetId: string | null,
  pinRef: PinRef,
): PinClickResolution {
  const active = activeNetId
    ? doc.nets.find((net) => net.id === activeNetId) ?? null
    : null;
  if (!active) return { type: 'no-active-net' };
  if (!findPin(doc, pinRef)) {
    return { type: 'error', error: `Pin "${pinRef}" does not exist.` };
  }
  const owner = findNetForPin(doc, pinRef);
  if (!owner) {
    const result = assignPinToNet(doc, active.id, pinRef);
    if (!result.ok) return { type: 'error', error: result.error };
    return {
      type: 'assign',
      doc: result.doc,
      netId: active.id,
      netName: active.name,
    };
  }
  if (owner.id === active.id) {
    const result = unassignPinFromNet(doc, active.id, pinRef);
    if (!result.ok) return { type: 'error', error: result.error };
    return {
      type: 'unassign',
      doc: result.doc,
      netId: active.id,
      netName: active.name,
    };
  }
  return {
    type: 'needs-move',
    netId: active.id,
    netName: active.name,
    fromNetId: owner.id,
    fromNetName: owner.name,
    pinRef,
  };
}
