import { holeKey } from '../model/geometry';
import { warningKey } from '../model/report';
import { checkNets, type CheckResult } from '../model/solver';
import type { HoleRef, PinRef, VerocadDocument } from '../model/types';

/**
 * Memoized solver selectors over the immutable document. The UI calls
 * `checkResultFor(doc)` freely; the check is recomputed only when the document
 * reference changes.
 */

let cachedDoc: VerocadDocument | null = null;
let cachedCheck: CheckResult | null = null;

export function checkResultFor(doc: VerocadDocument): CheckResult {
  if (cachedDoc === doc && cachedCheck !== null) return cachedCheck;
  cachedDoc = doc;
  cachedCheck = checkNets(doc);
  return cachedCheck;
}

/** Drop the memoized result (used by tests). */
export function resetCheckCache(): void {
  cachedDoc = null;
  cachedCheck = null;
}

export interface HighlightSets {
  holes: Set<string>;
  pins: Set<string>;
  wires: Set<string>;
}

/** Holes and wires of every physical net involved in a short. */
export function shortHighlights(check: CheckResult): {
  holes: Set<string>;
  wires: Set<string>;
} {
  const holes = new Set<string>();
  const wires = new Set<string>();
  for (const netId of check.shortedPhysicalNetIds) {
    const net = check.physical.nets.find((item) => item.id === netId);
    if (!net) continue;
    for (const hole of net.holes) holes.add(holeKey(hole));
    for (const wireId of net.wires) wires.add(wireId);
  }
  return { holes, wires };
}

/**
 * Continuity probe: the whole physical net of `pinRef` (holes, pins and wires,
 * across wire jumps and stopping at cuts). Null when the pin is not on live
 * copper, e.g. a pin on a cut hole — that pin shows warning styling only.
 */
export function probeHighlights(
  check: CheckResult,
  pinRef: PinRef | null,
): HighlightSets | null {
  if (!pinRef) return null;
  const physicalNetId = check.physical.pinNet.get(pinRef);
  if (physicalNetId === undefined) return null;
  const net = check.physical.nets.find((item) => item.id === physicalNetId);
  if (!net) return null;
  return {
    holes: new Set(net.holes.map((hole) => holeKey(hole))),
    pins: new Set(net.pins),
    wires: new Set(net.wires),
  };
}

/** Board highlight for a warning row hovered or clicked in the sidebar. */
export function warningHighlights(
  check: CheckResult,
  key: string | null,
): HighlightSets | null {
  if (!key) return null;
  const warning = check.warnings.find((item) => warningKey(item) === key);
  if (!warning) return null;
  const holes = new Set<string>();
  const pins = new Set<string>();
  const wires = new Set<string>();
  if (warning.type === 'pin-on-cut-hole') {
    pins.add(warning.pin);
    holes.add(holeKey(warning.hole));
  } else if (warning.type === 'wire-endpoint-on-cut-hole') {
    wires.add(warning.wireId);
    holes.add(holeKey(warning.hole));
  } else {
    pins.add(warning.pin);
  }
  return { holes, pins, wires };
}

export interface WarningWireEndpoint {
  wireId: string;
  endpoint: 'a' | 'b';
  hole: HoleRef;
}

/** Persistent warning styling inputs derived from the check warnings. */
export function warningOverlayData(check: CheckResult): {
  pins: Set<string>;
  wireEndpoints: WarningWireEndpoint[];
} {
  const pins = new Set<string>();
  const wireEndpoints: WarningWireEndpoint[] = [];
  for (const warning of check.warnings) {
    if (
      warning.type === 'pin-on-cut-hole' ||
      warning.type === 'unassigned-pin-on-defined-net'
    ) {
      pins.add(warning.pin);
    } else {
      wireEndpoints.push({
        wireId: warning.wireId,
        endpoint: warning.endpoint,
        hole: { ...warning.hole },
      });
    }
  }
  return { pins, wireEndpoints };
}
