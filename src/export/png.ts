import type { Board, VerocadDocument } from '../model/types';
import { boardExtent } from '../model/geometry';
import { renderBoardSvg, type BoardViewOptions } from '../render/svg';
import type { ViewBox } from '../render/viewport';

/**
 * True-scale PNG export.
 *
 * The board is rendered by the same pure SVG renderer used on screen, with
 * document content only (no overlays) on an opaque white background. A hole
 * pitch of 2.54 mm means at `dpi` dots per inch one hole pitch is `dpi / 10`
 * pixels: 300 dpi → 30 px per hole.
 */

export const DEFAULT_EXPORT_DPI = 300;
export const MIN_EXPORT_DPI = 72;
export const MAX_EXPORT_DPI = 1200;
export const EXPORT_DPI_PRESETS = [150, 300, 600] as const;
export const EXPORT_BACKGROUND = '#ffffff';
export const EXPORT_FILENAME = 'verocad-board.png';

export interface ExportDimensions {
  dpi: number;
  /** Pixels per hole pitch (2.54 mm). */
  pxPerHole: number;
  /** Output canvas / SVG pixel width. */
  width: number;
  /** Output canvas / SVG pixel height. */
  height: number;
  /** Logical board width in holes (orientation-aware). */
  widthInHoles: number;
  /** Logical board height in holes (orientation-aware). */
  heightInHoles: number;
  /** Export viewBox in hole units, with 0.5-hole margin on every side. */
  viewBox: ViewBox;
}

export type DpiValidation =
  | { ok: true; dpi: number }
  | { ok: false; error: string };

/** Pixels per hole pitch at the given print resolution. */
export function pxPerHole(dpi: number): number {
  return dpi / 10;
}

/**
 * ViewBox covered by the export: the board outline plus a 0.5-hole margin on
 * each side so the outline stroke is not clipped.
 */
export function exportViewBox(board: Board): ViewBox {
  const extent = boardExtent(board);
  // The board outline spans extent.minX..extent.maxX; add a 0.5-hole margin on
  // every side by expanding the viewBox by 0.5 hole units in each direction.
  return {
    x: extent.minX - 0.5,
    y: extent.minY - 0.5,
    width: extent.width + 1,
    height: extent.height + 1,
  };
}

/**
 * Pixel dimensions for the export canvas. Canvas dimensions must be integers;
 * at the standard presets (150/300/600 dpi) the formula is exact.
 */
export function exportDimensions(board: Board, dpi: number): ExportDimensions {
  const extent = boardExtent(board);
  const perHole = pxPerHole(dpi);
  const widthInHoles = extent.width;
  const heightInHoles = extent.height;
  return {
    dpi,
    pxPerHole: perHole,
    width: Math.round((widthInHoles + 1) * perHole),
    height: Math.round((heightInHoles + 1) * perHole),
    widthInHoles,
    heightInHoles,
    viewBox: exportViewBox(board),
  };
}

/** Validate a DPI input value (string from an input or a number). */
export function validateExportDpi(raw: string | number): DpiValidation {
  const text = typeof raw === 'number' ? String(raw) : raw.trim();
  const dpi = text === '' ? Number.NaN : Number(text);
  if (!Number.isFinite(dpi)) {
    return {
      ok: false,
      error: `DPI must be a number between ${MIN_EXPORT_DPI} and ${MAX_EXPORT_DPI}.`,
    };
  }
  if (dpi < MIN_EXPORT_DPI || dpi > MAX_EXPORT_DPI) {
    return {
      ok: false,
      error: `DPI must be between ${MIN_EXPORT_DPI} and ${MAX_EXPORT_DPI}.`,
    };
  }
  return { ok: true, dpi };
}

/**
 * Self-contained export SVG: document content only, opaque white background,
 * current orientation, inline palette colours, no overlays. View options carry
 * the screen's X-ray and copper-side modes into the export.
 */
export function buildExportSvg(
  doc: VerocadDocument,
  dpi: number,
  view: BoardViewOptions = {},
): string {
  const dims = exportDimensions(doc.board, dpi);
  return renderBoardSvg(doc, {
    viewBox: dims.viewBox,
    width: dims.width,
    height: dims.height,
    background: EXPORT_BACKGROUND,
    transparentBodies: view.transparentBodies === true,
    copperSide: view.copperSide === true,
  });
}

/**
 * Rasterize an SVG string to a PNG Blob via an Image and a sized canvas.
 * Rejects with a readable Error if loading, drawing or PNG encoding fails.
 */
export async function rasterizeSvgToPng(
  svgMarkup: string,
  width: number,
  height: number,
): Promise<Blob> {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    throw new Error('The export has invalid pixel dimensions.');
  }
  const svgBlob = new Blob([svgMarkup], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(svgBlob);
  try {
    const image = new Image();
    image.decoding = 'async';
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error('Could not load the rendered SVG image.'));
      image.src = url;
    });

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) {
      throw new Error('Canvas 2D drawing is not available in this browser.');
    }
    context.drawImage(image, 0, 0, width, height);

    return await new Promise<Blob>((resolve, reject) => {
      try {
        canvas.toBlob((blob) => {
          if (blob) resolve(blob);
          else reject(new Error('The browser could not encode the PNG image.'));
        }, 'image/png');
      } catch {
        reject(new Error('The browser could not encode the PNG image.'));
      }
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Render and rasterize the document to a true-scale PNG at `dpi`. */
export async function renderPng(
  doc: VerocadDocument,
  dpi: number,
  view: BoardViewOptions = {},
): Promise<{ blob: Blob; dimensions: ExportDimensions }> {
  const validation = validateExportDpi(dpi);
  if (!validation.ok) throw new Error(validation.error);
  const dimensions = exportDimensions(doc.board, validation.dpi);
  const svg = buildExportSvg(doc, validation.dpi, view);
  const blob = await rasterizeSvgToPng(svg, dimensions.width, dimensions.height);
  return { blob, dimensions };
}
