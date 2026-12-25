import { describe, expect, it } from 'vitest';
import type { Board } from './types';
import {
  boardExtent,
  boardForView,
  canonicalToLogical,
  holeAtPoint,
  holeCenter,
  holeKey,
  isHoleInBounds,
  logicalDeltaToCanonicalDelta,
  logicalToCanonical,
  sameHole,
} from './geometry';

const horizontal: Board = { strips: 20, holesPerStrip: 30, orientation: 'horizontal' };
const vertical: Board = { strips: 20, holesPerStrip: 30, orientation: 'vertical' };
const smallH: Board = { strips: 7, holesPerStrip: 11, orientation: 'horizontal' };
const smallV: Board = { strips: 7, holesPerStrip: 11, orientation: 'vertical' };

describe('geometry', () => {
  describe('holeCenter', () => {
    it('maps (strip, position) to (x = position, y = strip) in horizontal orientation', () => {
      expect(holeCenter(horizontal, { strip: 0, position: 0 })).toEqual({ x: 0, y: 0 });
      expect(holeCenter(horizontal, { strip: 2, position: 5 })).toEqual({ x: 5, y: 2 });
      expect(holeCenter(horizontal, { strip: 19, position: 29 })).toEqual({ x: 29, y: 19 });
    });

    it('rotates 90° clockwise in vertical orientation: (x = strips − 1 − strip, y = position)', () => {
      expect(holeCenter(vertical, { strip: 0, position: 0 })).toEqual({ x: 19, y: 0 });
      expect(holeCenter(vertical, { strip: 19, position: 0 })).toEqual({ x: 0, y: 0 });
      expect(holeCenter(vertical, { strip: 2, position: 5 })).toEqual({ x: 17, y: 5 });
      expect(holeCenter(vertical, { strip: 0, position: 29 })).toEqual({ x: 19, y: 29 });
    });
  });

  describe('logicalToCanonical (inverse mapping)', () => {
    it('inverts holeCenter in horizontal orientation', () => {
      const hole = { strip: 3, position: 8 };
      expect(logicalToCanonical(horizontal, holeCenter(horizontal, hole))).toEqual(hole);
      expect(logicalToCanonical(horizontal, { x: 7.25, y: 4.75 })).toEqual({
        strip: 4.75,
        position: 7.25,
      });
    });

    it('inverts holeCenter in vertical orientation', () => {
      const hole = { strip: 3, position: 8 };
      expect(logicalToCanonical(vertical, holeCenter(vertical, hole))).toEqual(hole);
      // vertical: strip = strips − 1 − x, position = y
      expect(logicalToCanonical(vertical, { x: 2, y: 4 })).toEqual({ strip: 17, position: 4 });
    });

    it('round-trips every hole in both orientations', () => {
      for (const board of [smallH, smallV]) {
        for (let strip = 0; strip < board.strips; strip++) {
          for (let position = 0; position < board.holesPerStrip; position++) {
            const hole = { strip, position };
            expect(logicalToCanonical(board, holeCenter(board, hole))).toEqual(hole);
          }
        }
      }
    });

    it('round-trips non-integer canonical points in both orientations', () => {
      const point = { strip: 2.25, position: 4.75 };
      for (const board of [smallH, smallV]) {
        const back = logicalToCanonical(board, holeCenter(board, point));
        expect(back.strip).toBeCloseTo(point.strip, 10);
        expect(back.position).toBeCloseTo(point.position, 10);
      }
    });
  });

  describe('boardExtent', () => {
    it('is [-0.5, holesPerStrip − 0.5] × [-0.5, strips − 0.5] horizontally', () => {
      expect(boardExtent(horizontal)).toEqual({
        minX: -0.5,
        minY: -0.5,
        maxX: 29.5,
        maxY: 19.5,
        width: 30,
        height: 20,
      });
      expect(boardExtent(smallH)).toEqual({
        minX: -0.5,
        minY: -0.5,
        maxX: 10.5,
        maxY: 6.5,
        width: 11,
        height: 7,
      });
    });

    it('swaps width and height vertically', () => {
      expect(boardExtent(vertical)).toEqual({
        minX: -0.5,
        minY: -0.5,
        maxX: 19.5,
        maxY: 29.5,
        width: 20,
        height: 30,
      });
      expect(boardExtent(smallV)).toEqual({
        minX: -0.5,
        minY: -0.5,
        maxX: 6.5,
        maxY: 10.5,
        width: 7,
        height: 11,
      });
    });
  });

  describe('holeAtPoint', () => {
    it('snaps to the nearest hole in horizontal orientation', () => {
      expect(holeAtPoint(smallH, { x: 2.2, y: 3.4 })).toEqual({ strip: 3, position: 2 });
      expect(holeAtPoint(smallH, { x: -0.4, y: -0.4 })).toEqual({ strip: 0, position: 0 });
      expect(holeAtPoint(smallH, { x: 10.4, y: 6.4 })).toEqual({ strip: 6, position: 10 });
    });

    it('snaps through the inverse mapping in vertical orientation', () => {
      // vertical: (strip 2, position 5) → (x = 7 − 1 − 2 = 4, y = 5)
      expect(holeAtPoint(smallV, { x: 4.2, y: 4.8 })).toEqual({ strip: 2, position: 5 });
      expect(holeAtPoint(smallV, { x: 0, y: 0 })).toEqual({ strip: 6, position: 0 });
      expect(holeAtPoint(smallV, { x: 6, y: 10 })).toEqual({ strip: 0, position: 10 });
    });

    it('is consistent with holeCenter in both orientations', () => {
      for (const board of [smallH, smallV]) {
        for (let strip = 0; strip < board.strips; strip++) {
          for (let position = 0; position < board.holesPerStrip; position++) {
            const hole = { strip, position };
            const center = holeCenter(board, hole);
            expect(holeAtPoint(board, center)).toEqual(hole);
            expect(holeAtPoint(board, { x: center.x + 0.2, y: center.y - 0.2 })).toEqual(hole);
          }
        }
      }
    });

    it('returns null outside the board outline', () => {
      expect(holeAtPoint(smallH, { x: -0.6, y: 0 })).toBeNull();
      expect(holeAtPoint(smallH, { x: 10.6, y: 0 })).toBeNull();
      expect(holeAtPoint(smallH, { x: 0, y: -0.6 })).toBeNull();
      expect(holeAtPoint(smallH, { x: 0, y: 6.6 })).toBeNull();
      expect(holeAtPoint(smallV, { x: 0, y: -0.6 })).toBeNull();
      expect(holeAtPoint(smallV, { x: 6.6, y: 0 })).toBeNull();
      expect(holeAtPoint(smallV, { x: 0, y: 10.6 })).toBeNull();
    });
  });

  describe('logicalDeltaToCanonicalDelta', () => {
    it('maps drawing deltas to canonical (strip, position) deltas horizontally', () => {
      // Horizontal: x = position, y = strip.
      expect(logicalDeltaToCanonicalDelta(horizontal, 3, 0)).toEqual({ ds: 0, dp: 3 });
      expect(logicalDeltaToCanonicalDelta(horizontal, 0, 2)).toEqual({ ds: 2, dp: 0 });
      expect(logicalDeltaToCanonicalDelta(horizontal, -1.5, 4)).toEqual({ ds: 4, dp: -1.5 });
    });

    it('inverts the x axis vertically: x = strips − 1 − strip, y = position', () => {
      expect(logicalDeltaToCanonicalDelta(vertical, 3, 0)).toEqual({ ds: -3, dp: 0 });
      expect(logicalDeltaToCanonicalDelta(vertical, 0, 2)).toEqual({ ds: 0, dp: 2 });
      expect(logicalDeltaToCanonicalDelta(vertical, -2, -5)).toEqual({ ds: 2, dp: -5 });
    });

    it('agrees with logicalToCanonical on finite moves in both orientations', () => {
      for (const board of [smallH, smallV]) {
        const start = { strip: 2, position: 3 };
        const startLogical = holeCenter(board, start);
        const target = { strip: 5, position: 6 };
        const targetLogical = holeCenter(board, target);
        const delta = logicalDeltaToCanonicalDelta(
          board,
          targetLogical.x - startLogical.x,
          targetLogical.y - startLogical.y,
        );
        expect(delta).toEqual({ ds: target.strip - start.strip, dp: target.position - start.position });
        const moved = canonicalToLogical(
          board,
          start.strip + delta.ds,
          start.position + delta.dp,
        );
        expect(moved.x).toBeCloseTo(targetLogical.x, 10);
        expect(moved.y).toBeCloseTo(targetLogical.y, 10);
      }
    });
  });


  describe('copper-side mirrored view (flipped)', () => {
    it('mirrors the drawing horizontally in both orientations', () => {
      const hFlipped = boardForView(smallH, true);
      // horizontal: width = 11, x → 10 − x
      expect(holeCenter(hFlipped, { strip: 0, position: 0 })).toEqual({ x: 10, y: 0 });
      expect(holeCenter(hFlipped, { strip: 3, position: 2 })).toEqual({ x: 8, y: 3 });
      const vFlipped = boardForView(smallV, true);
      // vertical: width = 7, x = strips − 1 − strip then mirrored → x = strip
      expect(holeCenter(vFlipped, { strip: 0, position: 0 })).toEqual({ x: 0, y: 0 });
      expect(holeCenter(vFlipped, { strip: 2, position: 5 })).toEqual({ x: 2, y: 5 });
    });

    it('round-trips flipped coordinates and pointer snapping', () => {
      for (const board of [smallH, smallV]) {
        const flipped = boardForView(board, true);
        for (let strip = 0; strip < board.strips; strip++) {
          for (let position = 0; position < board.holesPerStrip; position++) {
            const hole = { strip, position };
            const center = holeCenter(flipped, hole);
            expect(logicalToCanonical(flipped, center)).toEqual(hole);
            expect(holeAtPoint(flipped, center)).toEqual(hole);
          }
        }
      }
    });

    it('inverts drag deltas on the mirrored axis', () => {
      expect(logicalDeltaToCanonicalDelta(boardForView(smallH, true), 3, 2)).toEqual({
        ds: 2,
        dp: -3,
      });
      expect(logicalDeltaToCanonicalDelta(boardForView(smallV, true), 3, 2)).toEqual({
        ds: 3,
        dp: 2,
      });
    });

    it('restores the unflipped geometry when the view is turned off', () => {
      expect(boardForView(boardForView(smallH, true), false)).toEqual({
        ...smallH,
        flipped: false,
      });
      expect(boardForView(smallH, false)).toBe(smallH);
    });
  });

  describe('hole helpers', () => {
    it('builds stable keys and compares holes', () => {
      expect(holeKey({ strip: 2, position: 13 })).toBe('2,13');
      expect(sameHole({ strip: 1, position: 2 }, { strip: 1, position: 2 })).toBe(true);
      expect(sameHole({ strip: 1, position: 2 }, { strip: 2, position: 1 })).toBe(false);
    });

    it('checks bounds including integral coordinates', () => {
      expect(isHoleInBounds(smallH, { strip: 0, position: 0 })).toBe(true);
      expect(isHoleInBounds(smallH, { strip: 6, position: 10 })).toBe(true);
      expect(isHoleInBounds(smallH, { strip: 7, position: 0 })).toBe(false);
      expect(isHoleInBounds(smallH, { strip: 0, position: 11 })).toBe(false);
      expect(isHoleInBounds(smallH, { strip: -1, position: 0 })).toBe(false);
      expect(isHoleInBounds(smallH, { strip: 0.5, position: 0 })).toBe(false);
      expect(isHoleInBounds(smallH, { strip: 0, position: 2.5 })).toBe(false);
    });
  });
});
