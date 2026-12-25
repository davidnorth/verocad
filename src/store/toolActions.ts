import type { HoleRef, VerocadDocument, Wire } from '../model/types';
import { placeAdhocComponent, type PlaceResult } from '../model/components';
import { addWire } from '../model/wires';

/**
 * Pure state transitions for the layout tools (ad-hoc part drafting and wire
 * drawing). The UI store applies the returned patches / documents; keeping
 * these functions pure makes the click-by-click behaviour unit-testable.
 */

/** Append a clicked hole as the next pin of an ad-hoc draft. */
export function addAdhocDraftHole(draft: readonly HoleRef[], hole: HoleRef): HoleRef[] {
  return [...draft, { strip: hole.strip, position: hole.position }];
}

/** Remove the most recently clicked pin from an ad-hoc draft. */
export function removeLastAdhocDraftHole(draft: readonly HoleRef[]): HoleRef[] {
  return draft.slice(0, -1);
}

/**
 * Finish an ad-hoc draft: place a component with pins 1..n in click order and
 * an auto-fitted body. Requires at least one pin.
 */
export function finishAdhocDraft(
  doc: VerocadDocument,
  draft: readonly HoleRef[],
  options: { ref?: string; id?: string } = {},
): PlaceResult {
  if (draft.length === 0) {
    return { ok: false, error: 'Click at least one hole to add an ad-hoc part.' };
  }
  return placeAdhocComponent(doc, draft, options);
}

export interface WireClickOutcome {
  /**
   * Wire start after the click: the clicked hole when starting a wire, the
   * previous start when the click was rejected, or null after a wire is added.
   */
  start: HoleRef | null;
  /** New document when a wire was added, otherwise null. */
  doc: VerocadDocument | null;
  /** The added wire, or null. */
  wire: Wire | null;
  /** Visible error message when the end was rejected, otherwise null. */
  error: string | null;
}

/**
 * Apply one click of the wire tool. With no start hole, the click starts a
 * wire. With a start hole, a valid end adds the wire (single edit) and clears
 * the start; an invalid end returns an error and keeps the start.
 */
export function resolveWireClick(
  doc: VerocadDocument,
  start: HoleRef | null,
  hole: HoleRef,
): WireClickOutcome {
  if (start === null) {
    return {
      start: { strip: hole.strip, position: hole.position },
      doc: null,
      wire: null,
      error: null,
    };
  }
  const result = addWire(doc, start, hole);
  if (!result.ok) {
    return {
      start: { strip: start.strip, position: start.position },
      doc: null,
      wire: null,
      error: result.error,
    };
  }
  return {
    start: null,
    doc: result.doc,
    wire: result.wire,
    error: null,
  };
}
