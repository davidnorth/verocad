import type { Orientation, VerocadDocument } from './types';
import {
  MAX_HOLES_PER_STRIP,
  MAX_STRIPS,
  MIN_HOLES_PER_STRIP,
  MIN_STRIPS,
} from './document';
import { pinRefOf } from './refs';

/**
 * Board-level document edits: orientation and validated board dimensions.
 * Pure functions; the store routes their results through its single setter.
 */

const EPS = 1e-9;

export type BoardSizeCheck = { ok: true } | { ok: false; error: string };
export type ResizeBoardResult =
  | { ok: true; doc: VerocadDocument }
  | { ok: false; error: string };

/**
 * Validate a requested board size against the locked ranges and all existing
 * content. A resize is refused if any pin, wire endpoint or cut would fall
 * outside the new dimensions — content is never silently dropped.
 */
export function validateBoardSize(
  doc: VerocadDocument,
  strips: number,
  holesPerStrip: number,
): BoardSizeCheck {
  if (!Number.isInteger(strips) || !Number.isInteger(holesPerStrip)) {
    return { ok: false, error: 'Board size must use whole numbers.' };
  }
  if (strips < MIN_STRIPS || strips > MAX_STRIPS) {
    return {
      ok: false,
      error: `Strips must be between ${MIN_STRIPS} and ${MAX_STRIPS}.`,
    };
  }
  if (holesPerStrip < MIN_HOLES_PER_STRIP || holesPerStrip > MAX_HOLES_PER_STRIP) {
    return {
      ok: false,
      error: `Holes per strip must be between ${MIN_HOLES_PER_STRIP} and ${MAX_HOLES_PER_STRIP}.`,
    };
  }

  const outside = (strip: number, position: number): boolean =>
    strip < 0 || strip >= strips || position < 0 || position >= holesPerStrip;

  const offenders: string[] = [];

  for (const component of doc.components) {
    for (const pin of component.pins) {
      if (outside(pin.hole.strip, pin.hole.position)) {
        offenders.push(
          `pin ${pinRefOf(component, pin)} at strip ${pin.hole.strip}, position ${pin.hole.position}`,
        );
      }
    }
  }

  for (const wire of doc.wires) {
    if (outside(wire.a.strip, wire.a.position)) {
      offenders.push(
        `wire ${wire.id} endpoint a at strip ${wire.a.strip}, position ${wire.a.position}`,
      );
    }
    if (outside(wire.b.strip, wire.b.position)) {
      offenders.push(
        `wire ${wire.id} endpoint b at strip ${wire.b.strip}, position ${wire.b.position}`,
      );
    }
  }

  for (const cut of doc.cuts) {
    const lo = cut.centre - cut.extent;
    const hi = cut.centre + cut.extent;
    const cutOutside =
      cut.strip < 0 ||
      cut.strip >= strips ||
      lo < -0.5 - EPS ||
      hi > holesPerStrip - 0.5 + EPS;
    if (cutOutside) {
      offenders.push(`cut ${cut.id} on strip ${cut.strip} at position ${cut.centre}`);
    }
  }

  if (offenders.length > 0) {
    const shown = offenders.slice(0, 3);
    const extra = offenders.length - shown.length;
    const list = shown.join('; ') + (extra > 0 ? `; and ${extra} more` : '');
    return {
      ok: false,
      error: `Cannot resize board to ${strips} × ${holesPerStrip}: ${list} would fall outside.`,
    };
  }

  return { ok: true };
}

/** Validate and apply a board size change. Returns the new document on success. */
export function resizeBoard(
  doc: VerocadDocument,
  strips: number,
  holesPerStrip: number,
): ResizeBoardResult {
  const check = validateBoardSize(doc, strips, holesPerStrip);
  if (!check.ok) return check;
  if (doc.board.strips === strips && doc.board.holesPerStrip === holesPerStrip) {
    return { ok: true, doc };
  }
  return {
    ok: true,
    doc: { ...doc, board: { ...doc.board, strips, holesPerStrip } },
  };
}

/** Flip the board orientation without touching any canonical content. */
export function withOrientation(doc: VerocadDocument, orientation: Orientation): VerocadDocument {
  if (doc.board.orientation === orientation) return doc;
  return { ...doc, board: { ...doc.board, orientation } };
}
