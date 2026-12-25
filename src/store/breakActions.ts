import type { HoleRef, VerocadDocument } from '../model/types';
import type { BoardLike, Point } from '../model/geometry';
import { holeAtPoint, holeKey } from '../model/geometry';
import { isHoleCut } from '../model/cuts';

/**
 * Pure break-gesture painting actions.
 *
 * The break tool snaps pointer positions to holes through the inverse geometry
 * mapping (`holeAtPoint`), so the same path-painting logic works in both
 * orientations. A drag gesture collects the holes it passes over without
 * touching the document; the UI commits them as one history entry on release
 * and discards them on Esc. Holes already cut are skipped.
 */

/** Sample step along a drag segment, in hole units (well under one hole). */
const PATH_STEP = 0.2;

/**
 * Holes passed over along a straight pointer segment in drawing coordinates,
 * in encounter order and without duplicates. Points outside the board outline
 * are ignored. Sampling at a fraction of a hole guarantees no hole is skipped
 * even when the pointer jumps several holes in one event.
 */
export function holesAlongBreakPath(
  board: BoardLike,
  from: Point,
  to: Point,
): HoleRef[] {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const distance = Math.hypot(dx, dy);
  const steps = Math.max(1, Math.ceil(distance / PATH_STEP));
  const holes: HoleRef[] = [];
  const seen = new Set<string>();

  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const hole = holeAtPoint(board, {
      x: from.x + dx * t,
      y: from.y + dy * t,
    });
    if (!hole) continue;
    const key = holeKey(hole);
    if (seen.has(key)) continue;
    seen.add(key);
    holes.push(hole);
  }
  return holes;
}

function uncutHoles(
  cuts: VerocadDocument['cuts'],
  candidates: readonly HoleRef[],
): HoleRef[] {
  return candidates.filter((hole) => !isHoleCut(cuts, hole));
}

/**
 * Holes to paint when a break gesture starts at `point`: the snapped hole
 * under the pointer unless it is already cut (or the point is off board).
 */
export function beginBreakPaint(
  doc: Pick<VerocadDocument, 'board' | 'cuts'>,
  point: Point,
): HoleRef[] {
  return uncutHoles(
    doc.cuts,
    holesAlongBreakPath(doc.board, point, point),
  );
}

/**
 * Extend an in-progress break gesture with the path from `from` to `to`.
 * Returns a new list containing the previously painted holes plus any new
 * uncut holes entered along the segment; already-cut and already-painted holes
 * are skipped. The input list is never mutated.
 */
export function extendBreakPaint(
  doc: Pick<VerocadDocument, 'board' | 'cuts'>,
  painted: readonly HoleRef[],
  from: Point,
  to: Point,
): HoleRef[] {
  const result = painted.map((hole) => ({
    strip: hole.strip,
    position: hole.position,
  }));
  const seen = new Set(result.map(holeKey));
  for (const hole of holesAlongBreakPath(doc.board, from, to)) {
    if (isHoleCut(doc.cuts, hole)) continue;
    const key = holeKey(hole);
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(hole);
  }
  return result;
}
