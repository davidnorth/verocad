import { describe, expect, it } from 'vitest';
import { boardExtent } from '../model/geometry';
import {
  FIT_PADDING,
  MAX_SCALE,
  MIN_SCALE,
  fitViewport,
  logicalToScreen,
  panViewport,
  screenToLogical,
  viewportToViewBox,
  zoomViewportAt,
} from './viewport';

const screen = { width: 1000, height: 700 };
const horizontal = { strips: 20, holesPerStrip: 30, orientation: 'horizontal' as const };
const vertical = { strips: 20, holesPerStrip: 30, orientation: 'vertical' as const };

describe('viewport', () => {
  describe('screen ↔ logical round trip', () => {
    it('converts logical points to screen and back', () => {
      const vp = { scale: 23.5, tx: 112.25, ty: -40.5 };
      const logical = { x: 7.125, y: -2.5 };
      const back = screenToLogical(vp, logicalToScreen(vp, logical));
      expect(back.x).toBeCloseTo(logical.x, 10);
      expect(back.y).toBeCloseTo(logical.y, 10);

      const point = { x: 420, y: 310 };
      const roundTrip = logicalToScreen(vp, screenToLogical(vp, point));
      expect(roundTrip.x).toBeCloseTo(point.x, 10);
      expect(roundTrip.y).toBeCloseTo(point.y, 10);
    });
  });

  describe('fitViewport', () => {
    it('fits and centres a horizontal board with padding', () => {
      const extent = boardExtent(horizontal);
      const vp = fitViewport(extent, screen);
      // avail 936 × 636; 936/30 = 31.2, 636/20 = 31.8 → width-limited.
      expect(vp.scale).toBeCloseTo(31.2, 10);
      const center = logicalToScreen(vp, { x: 14.5, y: 9.5 });
      expect(center.x).toBeCloseTo(500, 8);
      expect(center.y).toBeCloseTo(350, 8);

      const topLeft = logicalToScreen(vp, { x: extent.minX, y: extent.minY });
      const bottomRight = logicalToScreen(vp, { x: extent.maxX, y: extent.maxY });
      expect(topLeft.x).toBeGreaterThanOrEqual(FIT_PADDING - 1e-6);
      expect(topLeft.y).toBeGreaterThanOrEqual(FIT_PADDING - 1e-6);
      expect(bottomRight.x).toBeLessThanOrEqual(screen.width - FIT_PADDING + 1e-6);
      expect(bottomRight.y).toBeLessThanOrEqual(screen.height - FIT_PADDING + 1e-6);
      // Width-limited: one axis touches the padding, the other has slack.
      expect(topLeft.x).toBeCloseTo(FIT_PADDING, 8);
    });

    it('fits and centres a vertical board (swapped aspect)', () => {
      const extent = boardExtent(vertical);
      const vp = fitViewport(extent, screen);
      // avail 936 × 636; 936/20 = 46.8, 636/30 = 21.2 → height-limited.
      expect(vp.scale).toBeCloseTo(21.2, 10);
      const center = logicalToScreen(vp, { x: 9.5, y: 14.5 });
      expect(center.x).toBeCloseTo(500, 8);
      expect(center.y).toBeCloseTo(350, 8);
      const topLeft = logicalToScreen(vp, { x: extent.minX, y: extent.minY });
      expect(topLeft.y).toBeCloseTo(FIT_PADDING, 8);
    });

    it('respects a custom padding', () => {
      const extent = boardExtent(horizontal);
      const vp = fitViewport(extent, screen, 50);
      // avail 900 × 600 → 30 both ways.
      expect(vp.scale).toBeCloseTo(30, 10);
      const center = logicalToScreen(vp, { x: 14.5, y: 9.5 });
      expect(center.x).toBeCloseTo(500, 8);
      expect(center.y).toBeCloseTo(350, 8);
    });

    it('clamps scale to MAX_SCALE for a tiny board and still centres it', () => {
      const extent = boardExtent({ strips: 1, holesPerStrip: 1, orientation: 'horizontal' });
      const vp = fitViewport(extent, screen);
      expect(vp.scale).toBe(MAX_SCALE);
      const center = logicalToScreen(vp, { x: 0, y: 0 });
      expect(center.x).toBeCloseTo(500, 8);
      expect(center.y).toBeCloseTo(350, 8);
    });
  });

  describe('zoomViewportAt', () => {
    it('keeps the logical point under the pointer fixed while zooming', () => {
      const vp = fitViewport(boardExtent(horizontal), screen);
      const anchor = { x: 250, y: 420 };
      const before = screenToLogical(vp, anchor);
      const zoomed = zoomViewportAt(vp, anchor, 1.5);
      expect(zoomed.scale).toBeCloseTo(vp.scale * 1.5, 10);
      const after = screenToLogical(zoomed, anchor);
      expect(after.x).toBeCloseTo(before.x, 10);
      expect(after.y).toBeCloseTo(before.y, 10);
      const screenAfter = logicalToScreen(zoomed, before);
      expect(screenAfter.x).toBeCloseTo(anchor.x, 8);
      expect(screenAfter.y).toBeCloseTo(anchor.y, 8);
    });

    it('clamps to MAX_SCALE and MIN_SCALE while preserving the anchor', () => {
      const anchor = { x: 300, y: 200 };

      const nearMax = { scale: 150, tx: 10, ty: 20 };
      const zoomedIn = zoomViewportAt(nearMax, anchor, 10);
      expect(zoomedIn.scale).toBe(MAX_SCALE);
      const beforeIn = screenToLogical(nearMax, anchor);
      const afterIn = screenToLogical(zoomedIn, anchor);
      expect(afterIn.x).toBeCloseTo(beforeIn.x, 10);
      expect(afterIn.y).toBeCloseTo(beforeIn.y, 10);

      const nearMin = { scale: 0.3, tx: 40, ty: 60 };
      const zoomedOut = zoomViewportAt(nearMin, anchor, 0.1);
      expect(zoomedOut.scale).toBe(MIN_SCALE);
      const beforeOut = screenToLogical(nearMin, anchor);
      const afterOut = screenToLogical(zoomedOut, anchor);
      expect(afterOut.x).toBeCloseTo(beforeOut.x, 10);
      expect(afterOut.y).toBeCloseTo(beforeOut.y, 10);
    });

    it('round-trips zoom in then out around the same anchor', () => {
      const vp = fitViewport(boardExtent(horizontal), screen);
      const anchor = { x: 720, y: 180 };
      const zoomed = zoomViewportAt(vp, anchor, 2.5);
      const back = zoomViewportAt(zoomed, anchor, 1 / 2.5);
      expect(back.scale).toBeCloseTo(vp.scale, 10);
      expect(back.tx).toBeCloseTo(vp.tx, 8);
      expect(back.ty).toBeCloseTo(vp.ty, 8);
    });
  });

  describe('panViewport', () => {
    it('shifts the translation without changing scale', () => {
      const vp = { scale: 20, tx: 100, ty: 50 };
      const panned = panViewport(vp, 40, -25);
      expect(panned).toEqual({ scale: 20, tx: 140, ty: 25 });
      expect(vp).toEqual({ scale: 20, tx: 100, ty: 50 });
      const before = screenToLogical(vp, { x: 240, y: 125 });
      const after = screenToLogical(panned, { x: 280, y: 100 });
      expect(after.x).toBeCloseTo(before.x, 10);
      expect(after.y).toBeCloseTo(before.y, 10);
    });
  });

  describe('viewportToViewBox', () => {
    it('covers exactly the screen and matches its aspect ratio', () => {
      const vp = fitViewport(boardExtent(horizontal), screen);
      const box = viewportToViewBox(vp, screen);
      expect(box.width / box.height).toBeCloseTo(screen.width / screen.height, 10);
      expect(box.x + box.width / 2).toBeCloseTo(14.5, 8);
      expect(box.y + box.height / 2).toBeCloseTo(9.5, 8);

      const topLeft = logicalToScreen(vp, { x: box.x, y: box.y });
      const bottomRight = logicalToScreen(vp, {
        x: box.x + box.width,
        y: box.y + box.height,
      });
      expect(topLeft.x).toBeCloseTo(0, 8);
      expect(topLeft.y).toBeCloseTo(0, 8);
      expect(bottomRight.x).toBeCloseTo(screen.width, 8);
      expect(bottomRight.y).toBeCloseTo(screen.height, 8);
    });

    it('stays consistent after pan and zoom', () => {
      const fitted = fitViewport(boardExtent(horizontal), screen);
      const zoomed = zoomViewportAt(fitted, { x: 200, y: 300 }, 2);
      const vp = panViewport(zoomed, 35, -20);
      const box = viewportToViewBox(vp, screen);
      const topLeft = logicalToScreen(vp, { x: box.x, y: box.y });
      const bottomRight = logicalToScreen(vp, {
        x: box.x + box.width,
        y: box.y + box.height,
      });
      expect(topLeft.x).toBeCloseTo(0, 8);
      expect(topLeft.y).toBeCloseTo(0, 8);
      expect(bottomRight.x).toBeCloseTo(screen.width, 8);
      expect(bottomRight.y).toBeCloseTo(screen.height, 8);
    });
  });
});
