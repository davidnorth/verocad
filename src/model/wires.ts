import type { HoleRef, VerocadDocument, Wire } from './types';
import { createUniqueId } from './document';
import { isHoleInBounds, sameHole } from './geometry';
import type { EditResult } from './components';

/**
 * Pure document-level wire edits.
 *
 * Locked wire rules:
 * - a wire is a straight jumper perpendicular to the strips, so its two
 *   endpoints share a position and sit on different strips (canonical coords);
 * - both endpoints must be in bounds;
 * - duplicate endpoint pairs are rejected (a wire is undirected, so a → b and
 *   b → a are the same connection);
 * - endpoints on cut holes are allowed here; the solver warns about them.
 */

export type AddWireResult =
  | { ok: true; doc: VerocadDocument; wire: Wire }
  | { ok: false; error: string };

function sameEndpoints(a: HoleRef, b: HoleRef, c: HoleRef, d: HoleRef): boolean {
  return (sameHole(a, c) && sameHole(b, d)) || (sameHole(a, d) && sameHole(b, c));
}

/** Validate a candidate wire against the board bounds and existing wires. */
export function validateWireEndpoints(
  doc: Pick<VerocadDocument, 'board' | 'wires'>,
  a: HoleRef,
  b: HoleRef,
): string | null {
  if (!isHoleInBounds(doc.board, a)) {
    return `Wire start hole (strip ${a.strip}, position ${a.position}) is outside the board.`;
  }
  if (!isHoleInBounds(doc.board, b)) {
    return `Wire end hole (strip ${b.strip}, position ${b.position}) is outside the board.`;
  }
  if (a.position !== b.position) {
    return 'Wire must run perpendicular to the strips: both endpoints must share the same position along the strip.';
  }
  if (a.strip === b.strip) {
    return 'Wire endpoints must be on two different strips.';
  }
  if (doc.wires.some((wire) => sameEndpoints(wire.a, wire.b, a, b))) {
    return `A wire already connects strip ${a.strip}, position ${a.position} and strip ${b.strip}, position ${b.position}.`;
  }
  return null;
}

/**
 * Add a straight jumper wire. Returns the new document on success or a
 * user-facing error; the input document is never mutated. One history entry.
 */
export function addWire(
  doc: VerocadDocument,
  a: HoleRef,
  b: HoleRef,
  options: { id?: string } = {},
): AddWireResult {
  const error = validateWireEndpoints(doc, a, b);
  if (error) return { ok: false, error };

  let id: string;
  if (options.id !== undefined) {
    if (doc.wires.some((wire) => wire.id === options.id)) {
      return { ok: false, error: 'Wire id is already in use.' };
    }
    id = options.id;
  } else {
    id = createUniqueId(
      'w',
      doc.wires.map((wire) => wire.id),
    );
  }

  const wire: Wire = {
    id,
    a: { strip: a.strip, position: a.position },
    b: { strip: b.strip, position: b.position },
  };
  return { ok: true, doc: { ...doc, wires: [...doc.wires, wire] }, wire };
}

/** Delete a wire by id. Wires are not referenced by nets. */
export function deleteWire(doc: VerocadDocument, wireId: string): EditResult {
  if (!doc.wires.some((wire) => wire.id === wireId)) {
    return { ok: false, error: 'Wire not found.' };
  }
  return {
    ok: true,
    doc: { ...doc, wires: doc.wires.filter((wire) => wire.id !== wireId) },
  };
}
