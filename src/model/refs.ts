import type { Component, Net, Pin, PinRef, VerocadDocument } from './types';

/**
 * Pin reference helpers.
 *
 * A pin's reference is `${component.ref}.${pin.name}`. A terminal (single-pin
 * part) is referred to by its component ref alone, e.g. `B+`.
 */

/** True when the component is a terminal, which is referred to by its ref alone. */
export function isTerminal(component: Component): boolean {
  return component.kind.type === 'terminal';
}

/** The pinRef for one pin of a component. */
export function pinRefOf(component: Component, pin: Pin): PinRef {
  return isTerminal(component) ? component.ref : `${component.ref}.${pin.name}`;
}

/** All pinRefs of a component, in pin order. */
export function componentPinRefs(component: Component): PinRef[] {
  return component.pins.map((pin) => pinRefOf(component, pin));
}

export interface PinLocation {
  component: Component;
  pin: Pin;
  pinIndex: number;
  pinRef: PinRef;
}

/** Every pin in the document: components in document order, pins in pin order. */
export function allPins(doc: VerocadDocument): PinLocation[] {
  const locations: PinLocation[] = [];
  for (const component of doc.components) {
    component.pins.forEach((pin, pinIndex) => {
      locations.push({ component, pin, pinIndex, pinRef: pinRefOf(component, pin) });
    });
  }
  return locations;
}

/** Find a pin by its pinRef; null when no pin matches. */
export function findPin(doc: VerocadDocument, pinRef: PinRef): PinLocation | null {
  for (const component of doc.components) {
    for (let pinIndex = 0; pinIndex < component.pins.length; pinIndex++) {
      const pin = component.pins[pinIndex];
      if (pinRefOf(component, pin) === pinRef) {
        return { component, pin, pinIndex, pinRef };
      }
    }
  }
  return null;
}

/**
 * Rewrite pinRefs in every net according to `mapping` (old pinRef → new
 * pinRef), preserving net order, pin order and untouched entries. Returns the
 * same array reference when nothing changes, so callers can keep no-op edits
 * out of undo history.
 */
export function rewritePinRefs(
  nets: Net[],
  mapping: ReadonlyMap<PinRef, PinRef>,
): Net[] {
  if (mapping.size === 0) return nets;
  let anyChanged = false;
  const next = nets.map((net) => {
    let netChanged = false;
    const pins = net.pins.map((pinRef) => {
      const replacement = mapping.get(pinRef);
      if (replacement !== undefined && replacement !== pinRef) {
        netChanged = true;
        return replacement;
      }
      return pinRef;
    });
    if (!netChanged) return net;
    anyChanged = true;
    return { ...net, pins };
  });
  return anyChanged ? next : nets;
}

/**
 * Remove every pinRef in `removed` from all nets (used when deleting a
 * component). Preserves net order and the order of remaining pins; returns the
 * same array reference when nothing changes.
 */
export function removePinRefs(nets: Net[], removed: ReadonlySet<PinRef>): Net[] {
  if (removed.size === 0) return nets;
  let anyChanged = false;
  const next = nets.map((net) => {
    const pins = net.pins.filter((pinRef) => !removed.has(pinRef));
    if (pins.length === net.pins.length) return net;
    anyChanged = true;
    return { ...net, pins };
  });
  return anyChanged ? next : nets;
}
