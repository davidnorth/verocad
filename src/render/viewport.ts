import type { Extent, Point } from '../model/geometry';

/**
 * Viewport maths for the board canvas.
 *
 * Logical coordinates are drawing coordinates in hole units (see
 * src/model/geometry.ts). Screen coordinates are CSS pixels relative to the
 * top-left of the SVG canvas. A viewport maps logical → screen:
 *
 *   screenX = tx + logicalX * scale
 *   screenY = ty + logicalY * scale
 *
 * `scale` is pixels per hole unit (one hole pitch = 2.54 mm).
 */
export interface Viewport {
  scale: number;
  tx: number;
  ty: number;
}

export interface Size {
  width: number;
  height: number;
}

export interface ViewBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Zoom limits, in pixels per hole unit. */
export const MIN_SCALE = 0.2;
export const MAX_SCALE = 200;
/** Space left around the board by zoom-to-fit, in CSS pixels. */
export const FIT_PADDING = 32;

export function clampScale(scale: number, min = MIN_SCALE, max = MAX_SCALE): number {
  return Math.min(max, Math.max(min, scale));
}

/** Logical drawing coordinates → screen pixels. */
export function logicalToScreen(viewport: Viewport, point: Point): Point {
  return {
    x: viewport.tx + point.x * viewport.scale,
    y: viewport.ty + point.y * viewport.scale,
  };
}

/** Screen pixels → logical drawing coordinates. */
export function screenToLogical(viewport: Viewport, point: Point): Point {
  return {
    x: (point.x - viewport.tx) / viewport.scale,
    y: (point.y - viewport.ty) / viewport.scale,
  };
}

/** Viewport that fits the board extent inside the screen with padding, centred. */
export function fitViewport(
  extent: Extent,
  screen: Size,
  padding = FIT_PADDING,
  min = MIN_SCALE,
  max = MAX_SCALE,
): Viewport {
  const availableWidth = Math.max(1, screen.width - 2 * padding);
  const availableHeight = Math.max(1, screen.height - 2 * padding);
  const scale = clampScale(
    Math.min(availableWidth / extent.width, availableHeight / extent.height),
    min,
    max,
  );
  const centerX = (extent.minX + extent.maxX) / 2;
  const centerY = (extent.minY + extent.maxY) / 2;
  return {
    scale,
    tx: screen.width / 2 - centerX * scale,
    ty: screen.height / 2 - centerY * scale,
  };
}

/**
 * Zoom by `factor` around a screen anchor: the logical point under the anchor
 * stays under the anchor. The resulting scale is clamped to [min, max].
 */
export function zoomViewportAt(
  viewport: Viewport,
  anchorScreen: Point,
  factor: number,
  min = MIN_SCALE,
  max = MAX_SCALE,
): Viewport {
  const nextScale = clampScale(viewport.scale * factor, min, max);
  const anchorLogical = screenToLogical(viewport, anchorScreen);
  return {
    scale: nextScale,
    tx: anchorScreen.x - anchorLogical.x * nextScale,
    ty: anchorScreen.y - anchorLogical.y * nextScale,
  };
}

/** Shift the view by a screen-pixel delta. */
export function panViewport(viewport: Viewport, dx: number, dy: number): Viewport {
  return { ...viewport, tx: viewport.tx + dx, ty: viewport.ty + dy };
}

/** SVG viewBox (logical units) covering the screen for this viewport. */
export function viewportToViewBox(viewport: Viewport, screen: Size): ViewBox {
  const topLeft = screenToLogical(viewport, { x: 0, y: 0 });
  const bottomRight = screenToLogical(viewport, { x: screen.width, y: screen.height });
  return {
    x: topLeft.x,
    y: topLeft.y,
    width: Math.max(1e-9, bottomRight.x - topLeft.x),
    height: Math.max(1e-9, bottomRight.y - topLeft.y),
  };
}
