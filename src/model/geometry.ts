import type { Board, HoleRef } from './types';

/**
 * The single source of truth for canonical ↔ drawing coordinate mapping.
 *
 * Canonical coordinates are (strip, position) in hole units. Drawing
 * coordinates (x, y) are also in hole units; rendering converts hole units to
 * pixels through the viewport, and PNG export converts them to millimetres or
 * pixels at the edge.
 *
 * horizontal: (s, p) → (x = p, y = s), extent
 *   [-0.5, holesPerStrip − 0.5] × [-0.5, strips − 0.5]
 * vertical (90° clockwise rotation of the whole drawing):
 *   (s, p) → (x = strips − 1 − s, y = p), extent
 *   [-0.5, strips − 0.5] × [-0.5, holesPerStrip − 0.5]
 */

export interface BoardLike {
  strips: number;
  holesPerStrip: number;
  orientation: Board['orientation'];
}

export interface Point {
  x: number;
  y: number;
}

/** Canonical coordinates, not necessarily integers. */
export interface CanonicalPoint {
  strip: number;
  position: number;
}

/** Board outline in drawing coordinates, in hole units. */
export interface Extent {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  width: number;
  height: number;
}

/** Stable string key for a hole, used for lookup maps. */
export function holeKey(hole: HoleRef): string {
  return `${hole.strip},${hole.position}`;
}

export function sameHole(a: HoleRef, b: HoleRef): boolean {
  return a.strip === b.strip && a.position === b.position;
}

/** True when the hole is an integer (strip, position) inside the board. */
export function isHoleInBounds(board: BoardLike, hole: HoleRef): boolean {
  return (
    Number.isInteger(hole.strip) &&
    Number.isInteger(hole.position) &&
    hole.strip >= 0 &&
    hole.strip < board.strips &&
    hole.position >= 0 &&
    hole.position < board.holesPerStrip
  );
}

/** Canonical → drawing coordinates, in hole units. */
export function canonicalToLogical(board: BoardLike, strip: number, position: number): Point {
  if (board.orientation === 'vertical') {
    return { x: board.strips - 1 - strip, y: position };
  }
  return { x: position, y: strip };
}

/** Inverse of canonicalToLogical: drawing coordinates → canonical coordinates. */
export function logicalToCanonical(board: BoardLike, point: Point): CanonicalPoint {
  if (board.orientation === 'vertical') {
    return { strip: board.strips - 1 - point.x, position: point.y };
  }
  return { strip: point.y, position: point.x };
}

/**
 * Convert a delta in drawing coordinates (hole units) to a delta in canonical
 * (strip, position) coordinates. Used when snapping drags to whole-hole moves.
 */
export function logicalDeltaToCanonicalDelta(
  board: BoardLike,
  dx: number,
  dy: number,
): { ds: number; dp: number } {
  if (board.orientation === 'vertical') {
    return { ds: dx === 0 ? 0 : -dx, dp: dy === 0 ? 0 : dy };
  }
  return { ds: dy === 0 ? 0 : dy, dp: dx === 0 ? 0 : dx };
}

/** Drawing coordinates of a hole's centre, in hole units. */
export function holeCenter(board: BoardLike, hole: HoleRef): Point {
  return canonicalToLogical(board, hole.strip, hole.position);
}

/** Board outline in drawing coordinates, in hole units. */
export function boardExtent(board: BoardLike): Extent {
  const width = board.orientation === 'vertical' ? board.strips : board.holesPerStrip;
  const height = board.orientation === 'vertical' ? board.holesPerStrip : board.strips;
  return {
    minX: -0.5,
    minY: -0.5,
    maxX: width - 0.5,
    maxY: height - 0.5,
    width,
    height,
  };
}

/**
 * Nearest hole to a drawing point. Points inside the board outline (including
 * the half-hole margin) snap to the closest in-bounds hole; points outside the
 * board outline return null.
 */
export function holeAtPoint(board: BoardLike, point: Point): HoleRef | null {
  const extent = boardExtent(board);
  if (
    point.x < extent.minX ||
    point.x > extent.maxX ||
    point.y < extent.minY ||
    point.y > extent.maxY
  ) {
    return null;
  }
  const canonical = logicalToCanonical(board, point);
  const strip = clamp(Math.round(canonical.strip), 0, board.strips - 1);
  const position = clamp(Math.round(canonical.position), 0, board.holesPerStrip - 1);
  return { strip, position };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
