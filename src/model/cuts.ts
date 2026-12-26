import type { Cut, HoleRef, VerocadDocument } from './types';
import { createUniqueId } from './document';
import { holeKey, isHoleInBounds } from './geometry';
import { cutCoversPosition } from './solver';
import type { EditResult } from './components';

/**
 * Pure document-level strip-break edits.
 *
 * Locked v1 break rule: an at-hole cut is centred on the clicked hole with
 * `centre = position` and `extent = 0.5`, isolated the cut hole and splitting
 * the strip. Deduplication uses the same coverage rule as the solver, so a
 * hole that is already dead copper can never be cut twice. Cuts carry their
 * interval generically, so future cut types need no change here.
 */

export const AT_HOLE_CUT_EXTENT = 0.5;
/**
 * Half-width of a break centred between two adjacent holes. The interval
 * [k + 0.25, k + 0.75] breaks only the span between holes k and k+1 while
 * leaving both holes live.
 */
export const BETWEEN_HOLE_CUT_EXTENT = 0.25;

const CENTRE_EPS = 1e-9;

/** Snap a break centre to the nearest half-hole slot. */
export function snapCutCentre(centre: number): number {
  return Math.round(centre * 2) / 2;
}

/**
 * Canonical extent for a break centred at `centre`: 0.5 at a hole (integer
 * centre) and 0.25 between holes (half-integer centre).
 */
export function cutExtentForCentre(centre: number): number {
  return Math.abs(centre - Math.round(centre)) < CENTRE_EPS
    ? AT_HOLE_CUT_EXTENT
    : BETWEEN_HOLE_CUT_EXTENT;
}

/** True when a snapped break centre lies along the strip (0 … holes − 1). */
export function isCutCentreInBounds(holesPerStrip: number, centre: number): boolean {
  return (
    Number.isFinite(centre) &&
    centre >= -CENTRE_EPS &&
    centre <= holesPerStrip - 1 + CENTRE_EPS
  );
}

/** The existing cut whose interval covers a hole, if any. */
export function cutCoveringHole(
  cuts: readonly Cut[],
  hole: HoleRef,
): Cut | null {
  return (
    cuts.find(
      (cut) => cut.strip === hole.strip && cutCoversPosition(cut, hole.position),
    ) ?? null
  );
}

/** True when a hole lies inside a cut interval on its strip. */
export function isHoleCut(cuts: readonly Cut[], hole: HoleRef): boolean {
  return cutCoveringHole(cuts, hole) !== null;
}

export type AddCutResult =
  | { ok: true; doc: VerocadDocument; cut: Cut; created: boolean }
  | { ok: false; error: string };

/**
 * Add an at-hole break to a strip. Returns the new document and created cut;
 * cutting an already-cut hole is a no-op that returns the same document and
 * the existing cut with `created: false`. Never mutates the input document.
 */
export function addCut(
  doc: VerocadDocument,
  hole: HoleRef,
  options: { id?: string } = {},
): AddCutResult {
  if (!isHoleInBounds(doc.board, hole)) {
    return {
      ok: false,
      error: `Cannot cut strip ${hole.strip}, position ${hole.position}: the hole is outside the board.`,
    };
  }

  const existing = cutCoveringHole(doc.cuts, hole);
  if (existing) {
    return { ok: true, doc, cut: existing, created: false };
  }

  let id: string;
  if (options.id !== undefined) {
    if (doc.cuts.some((cut) => cut.id === options.id)) {
      return { ok: false, error: 'Cut id is already in use.' };
    }
    id = options.id;
  } else {
    id = createUniqueId(
      'k',
      doc.cuts.map((cut) => cut.id),
    );
  }

  const cut: Cut = {
    id,
    strip: hole.strip,
    centre: hole.position,
    extent: AT_HOLE_CUT_EXTENT,
  };
  return {
    ok: true,
    doc: { ...doc, cuts: [...doc.cuts, cut] },
    cut,
    created: true,
  };
}

export type AddCutsResult =
  | { ok: true; doc: VerocadDocument; cuts: Cut[]; added: number }
  | { ok: false; error: string };

/**
 * Add at-hole breaks for a batch of holes (e.g. one painted drag gesture) as a
 * single document edit. Duplicate holes and holes already cut are skipped.
 * Returns the newly created cuts; the input document is untouched. If any
 * hole is outside the board the whole batch is rejected.
 */
export function addCuts(
  doc: VerocadDocument,
  holes: readonly HoleRef[],
): AddCutsResult {
  for (const hole of holes) {
    if (!isHoleInBounds(doc.board, hole)) {
      return {
        ok: false,
        error: `Cannot cut strip ${hole.strip}, position ${hole.position}: the hole is outside the board.`,
      };
    }
  }

  const usedIds = new Set(doc.cuts.map((cut) => cut.id));
  const seenHoles = new Set<string>();
  const created: Cut[] = [];

  for (const hole of holes) {
    const key = holeKey(hole);
    if (seenHoles.has(key)) continue;
    seenHoles.add(key);
    if (cutCoveringHole([...doc.cuts, ...created], hole)) continue;
    const cut: Cut = {
      id: createUniqueId('k', usedIds),
      strip: hole.strip,
      centre: hole.position,
      extent: AT_HOLE_CUT_EXTENT,
    };
    usedIds.add(cut.id);
    created.push(cut);
  }

  if (created.length === 0) {
    return { ok: true, doc, cuts: [], added: 0 };
  }
  return {
    ok: true,
    doc: { ...doc, cuts: [...doc.cuts, ...created] },
    cuts: created,
    added: created.length,
  };
}

export type ToggleCutsResult =
  | { ok: true; doc: VerocadDocument; added: Cut[]; removed: Cut[] }
  | { ok: false; error: string };

/**
 * Toggle at-hole breaks for a batch of holes as a single document edit.
 * Each unique hole is toggled once against the input document: holes that are
 * already cut have the cut covering them removed, and uncut holes get a new
 * at-hole cut. Duplicate holes in the batch are ignored. Returns the cuts that
 * were added and removed; the input document is untouched. If any hole is
 * outside the board the whole batch is rejected.
 */
export function toggleCuts(
  doc: VerocadDocument,
  holes: readonly HoleRef[],
): ToggleCutsResult {
  for (const hole of holes) {
    if (!isHoleInBounds(doc.board, hole)) {
      return {
        ok: false,
        error: `Cannot cut strip ${hole.strip}, position ${hole.position}: the hole is outside the board.`,
      };
    }
  }

  const usedIds = new Set(doc.cuts.map((cut) => cut.id));
  const seenHoles = new Set<string>();
  const removedById = new Map<string, Cut>();
  const added: Cut[] = [];

  for (const hole of holes) {
    const key = holeKey(hole);
    if (seenHoles.has(key)) continue;
    seenHoles.add(key);

    const existing = cutCoveringHole(doc.cuts, hole);
    if (existing) {
      removedById.set(existing.id, existing);
      continue;
    }
    if (cutCoveringHole(added, hole)) continue;
    const cut: Cut = {
      id: createUniqueId('k', usedIds),
      strip: hole.strip,
      centre: hole.position,
      extent: AT_HOLE_CUT_EXTENT,
    };
    usedIds.add(cut.id);
    added.push(cut);
  }

  const removed = [...removedById.values()];
  if (added.length === 0 && removed.length === 0) {
    return { ok: true, doc, added: [], removed: [] };
  }
  const remaining = doc.cuts.filter((cut) => !removedById.has(cut.id));
  return {
    ok: true,
    doc: { ...doc, cuts: [...remaining, ...added] },
    added,
    removed,
  };
}

/**
 * Move a break along its strip to the nearest half-hole slot. The centre is
 * snapped to the 0.5-hole grid and the extent follows automatically (0.5 at a
 * hole, 0.25 between holes), so moving a break half a hole turns an at-hole
 * cut into a between-holes knife cut and vice versa. Moves outside the strip
 * or onto another break's slot are rejected; the input document is untouched.
 */
export function moveCut(
  doc: VerocadDocument,
  cutId: string,
  centre: number,
): EditResult {
  const cut = doc.cuts.find((item) => item.id === cutId);
  if (!cut) return { ok: false, error: 'Break not found.' };
  if (!Number.isFinite(centre)) {
    return { ok: false, error: 'Break position must be a number.' };
  }

  const snapped = snapCutCentre(centre);
  if (!isCutCentreInBounds(doc.board.holesPerStrip, snapped)) {
    return {
      ok: false,
      error: `Cannot move break: position ${snapped} is outside strip ${cut.strip}.`,
    };
  }
  const occupied = doc.cuts.find(
    (item) =>
      item.id !== cut.id &&
      item.strip === cut.strip &&
      Math.abs(item.centre - snapped) < CENTRE_EPS,
  );
  if (occupied) {
    return {
      ok: false,
      error: `Cannot move break: another break is already at strip ${cut.strip}, pos ${snapped}.`,
    };
  }

  const extent = cutExtentForCentre(snapped);
  if (Math.abs(cut.centre - snapped) < CENTRE_EPS && Math.abs(cut.extent - extent) < CENTRE_EPS) {
    return { ok: true, doc };
  }
  const moved: Cut = { ...cut, centre: snapped, extent };
  return {
    ok: true,
    doc: {
      ...doc,
      cuts: doc.cuts.map((item) => (item.id === cutId ? moved : item)),
    },
  };
}

/** Delete a break by id. */
export function deleteCut(doc: VerocadDocument, cutId: string): EditResult {
  if (!doc.cuts.some((cut) => cut.id === cutId)) {
    return { ok: false, error: 'Break not found.' };
  }
  return {
    ok: true,
    doc: { ...doc, cuts: doc.cuts.filter((cut) => cut.id !== cutId) },
  };
}
