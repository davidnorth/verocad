import type { Cut } from './types';
import type { BoardLike } from './geometry';

/**
 * Copper-strip geometry helper shared by the renderer and tests.
 *
 * A strip spans [-0.5, holesPerStrip − 0.5] in hole units along its position
 * axis. Each cut occupies [centre − extent, centre + extent] and removes the
 * copper there, leaving a real gap. The complement of the merged gaps gives
 * the visible copper segments. This agrees with the solver: a live hole always
 * lies inside a segment, and two adjacent live holes are connected along the
 * strip iff they lie in the same segment.
 */

const EPS = 1e-9;

export interface StripSegment {
  strip: number;
  /** Start along the position axis, in hole units. */
  start: number;
  /** End along the position axis, in hole units. */
  end: number;
}

/** Visible copper segments on one strip, in ascending order along the strip. */
export function copperSegmentsForStrip(
  strip: number,
  holesPerStrip: number,
  cuts: readonly Cut[],
): { start: number; end: number }[] {
  const boardLo = -0.5;
  const boardHi = holesPerStrip - 0.5;

  const gaps: { lo: number; hi: number }[] = [];
  for (const cut of cuts) {
    if (cut.strip !== strip) continue;
    const lo = Math.max(boardLo, cut.centre - cut.extent);
    const hi = Math.min(boardHi, cut.centre + cut.extent);
    if (hi > lo + EPS) gaps.push({ lo, hi });
  }
  gaps.sort((a, b) => a.lo - b.lo || a.hi - b.hi);

  const merged: { lo: number; hi: number }[] = [];
  for (const gap of gaps) {
    const last = merged[merged.length - 1];
    if (last && gap.lo <= last.hi + EPS) {
      last.hi = Math.max(last.hi, gap.hi);
    } else {
      merged.push({ ...gap });
    }
  }

  const segments: { start: number; end: number }[] = [];
  let cursor = boardLo;
  for (const gap of merged) {
    if (gap.lo > cursor + EPS) segments.push({ start: cursor, end: gap.lo });
    cursor = Math.max(cursor, gap.hi);
  }
  if (boardHi > cursor + EPS) segments.push({ start: cursor, end: boardHi });
  return segments;
}

/** Visible copper segments for every strip of the board, strip then start order. */
export function stripSegments(board: BoardLike, cuts: readonly Cut[]): StripSegment[] {
  const segments: StripSegment[] = [];
  for (let strip = 0; strip < board.strips; strip++) {
    for (const segment of copperSegmentsForStrip(strip, board.holesPerStrip, cuts)) {
      segments.push({ strip, ...segment });
    }
  }
  return segments;
}
