import type { HoleRef, VerocadDocument } from '../model/types';
import type { BoardLike, Point } from '../model/geometry';
import { holeAtPoint, holeKey } from '../model/geometry';

/**
 * Pure break-gesture painting actions.
 *
 * The break tool snaps pointer positions to holes through the inverse geometry
 * mapping (`holeAtPoint`), so the same path-painting logic works in both
 * orientations. A drag gesture collects the holes it passes over without
 * touching the document; the UI toggles them as one history entry on release
 * and discards them on Esc. Every visited hole is toggled once: uncut holes
 * gain a break and holes already cut have their break removed.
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

/**
 * Holes to toggle when a break gesture starts at `point`: the snapped hole
 * under the pointer, whether or not it is already cut (or nothing off board).
 */
export function beginBreakPaint(
  doc: Pick<VerocadDocument, 'board'>,
  point: Point,
): HoleRef[] {
  return holesAlongBreakPath(doc.board, point, point);
}

/**
 * Extend an in-progress break gesture with the path from `from` to `to`.
 * Returns a new list containing the previously toggled holes plus any new
 * holes entered along the segment; duplicates and already-toggled holes are
 * skipped. The input list is never mutated.
 */
export function extendBreakPaint(
  doc: Pick<VerocadDocument, 'board'>,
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
    const key = holeKey(hole);
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(hole);
  }
  return result;
}
