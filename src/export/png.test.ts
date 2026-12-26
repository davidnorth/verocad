import { describe, expect, it } from 'vitest';
import { createEmptyDocument } from '../model/document';
import { createDemoDocument } from '../model/demo';
import type { VerocadDocument } from '../model/types';
import {
  buildExportSvg,
  EXPORT_BACKGROUND,
  exportDimensions,
  exportViewBox,
  pxPerHole,
  validateExportDpi,
} from './png';

function boardDoc(
  strips: number,
  holesPerStrip: number,
  orientation: 'horizontal' | 'vertical' = 'horizontal',
): VerocadDocument {
  return {
    ...createEmptyDocument({ strips, holesPerStrip }),
    board: { strips, holesPerStrip, orientation },
  };
}

describe('true-scale PNG export helpers', () => {
  it('computes pixels per hole pitch from DPI', () => {
    expect(pxPerHole(300)).toBe(30);
    expect(pxPerHole(150)).toBe(15);
    expect(pxPerHole(600)).toBe(60);
    expect(pxPerHole(72)).toBeCloseTo(7.2);
    expect(pxPerHole(1200)).toBe(120);
  });

  it('computes export dimensions with 0.5-hole margin on each side', () => {
    const doc = boardDoc(20, 30);
    const dims = exportDimensions(doc.board, 300);
    expect(dims.viewBox).toEqual({ x: -1, y: -1, width: 31, height: 21 });
    expect(dims.widthInHoles).toBe(30);
    expect(dims.heightInHoles).toBe(20);
    expect(dims.width).toBe(31 * 30);
    expect(dims.height).toBe(21 * 30);
    expect(dims.pxPerHole).toBe(30);

    const at150 = exportDimensions(doc.board, 150);
    expect(at150.width).toBe(31 * 15);
    expect(at150.height).toBe(21 * 15);

    const at600 = exportDimensions(doc.board, 600);
    expect(at600.width).toBe(31 * 60);
    expect(at600.height).toBe(21 * 60);
  });

  it('swaps export dimensions in vertical orientation', () => {
    const horizontal = boardDoc(20, 30, 'horizontal');
    const vertical = boardDoc(20, 30, 'vertical');
    expect(exportViewBox(vertical.board)).toEqual({
      x: -1,
      y: -1,
      width: 21,
      height: 31,
    });
    const hDims = exportDimensions(horizontal.board, 300);
    const vDims = exportDimensions(vertical.board, 300);
    expect(vDims.width).toBe(hDims.height);
    expect(vDims.height).toBe(hDims.width);
  });

  it('rounds pixel dimensions for DPI values that give fractional pixels', () => {
    const doc = boardDoc(2, 2);
    // (2 + 1) * 7.2 = 21.6 -> 22 px.
    const dims = exportDimensions(doc.board, 72);
    expect(dims.width).toBe(22);
    expect(dims.height).toBe(22);
  });

  it('validates DPI range and non-numeric input', () => {
    expect(validateExportDpi('300')).toEqual({ ok: true, dpi: 300 });
    expect(validateExportDpi('72')).toEqual({ ok: true, dpi: 72 });
    expect(validateExportDpi('1200')).toEqual({ ok: true, dpi: 1200 });
    expect(validateExportDpi(600)).toEqual({ ok: true, dpi: 600 });
    expect(validateExportDpi('150.5')).toEqual({ ok: true, dpi: 150.5 });

    expect(validateExportDpi('').ok).toBe(false);
    expect(validateExportDpi('   ').ok).toBe(false);
    expect(validateExportDpi('abc').ok).toBe(false);
    expect(validateExportDpi('71').ok).toBe(false);
    expect(validateExportDpi('71.9').ok).toBe(false);
    expect(validateExportDpi('1201').ok).toBe(false);
    expect(validateExportDpi(Number.NaN).ok).toBe(false);
    expect(validateExportDpi(Infinity).ok).toBe(false);
  });

  it('builds a self-contained export SVG with no overlay layers or UI state', () => {
    const doc = createDemoDocument();
    const svg = buildExportSvg(doc, 300);
    const dims = exportDimensions(doc.board, 300);
    expect(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"')).toBe(true);
    expect(svg).toContain(
      `viewBox="${dims.viewBox.x} ${dims.viewBox.y} ${dims.viewBox.width} ${dims.viewBox.height}"`,
    );
    expect(svg).toContain(`width="${dims.width}" height="${dims.height}"`);
    expect(svg).not.toContain('<style');
    expect(svg).not.toContain('href=');
    expect(svg).not.toContain('@import');
    expect(svg).not.toContain('data-layer="overlays"');
    expect(svg).not.toContain('data-highlight');
    expect(svg).not.toContain('data-short');
    expect(svg).not.toContain('data-selected');
    expect(svg).not.toContain('data-ghost');
    expect(svg).not.toContain('data-warning');
    expect(svg).not.toContain('data-wire-preview');
    expect(svg).not.toContain('data-break-preview');
    // Export defaults to the opaque component-side view when no view options are given.
    expect(svg).not.toContain('data-xray');
    expect(svg).not.toContain('fill-opacity="0.18"');
    for (const layer of ['board', 'strips', 'holes', 'breaks', 'wires', 'bodies', 'pins']) {
      expect(svg).toContain(`data-layer="${layer}"`);
    }
  });

  it('exports X-ray view with translucent component bodies when active', () => {
    const doc = createDemoDocument();
    const svg = buildExportSvg(doc, 300, { transparentBodies: true });
    expect(svg).toContain('data-xray="true"');
    expect(svg).toContain('fill-opacity="0.18"');
    expect(svg).toContain('stroke-opacity="0.75"');
    expect(svg).not.toContain('data-layer="overlays"');

    const off = buildExportSvg(doc, 300, { transparentBodies: false });
    expect(off).not.toContain('data-xray');
  });

  it('exports copper-side view mirrored with only board, strips, holes and breaks', () => {
    const doc = createDemoDocument();
    const svg = buildExportSvg(doc, 300, { copperSide: true });
    for (const layer of ['board', 'strips', 'holes', 'breaks']) {
      expect(svg).toContain(`data-layer="${layer}"`);
    }
    for (const layer of ['wires', 'bodies', 'pins', 'overlays']) {
      expect(svg).not.toContain(`data-layer="${layer}"`);
    }
    // Copper side mirrors the board but keeps the same pixel dimensions.
    const dims = exportDimensions(doc.board, 300);
    expect(svg).toContain(`width="${dims.width}" height="${dims.height}"`);
    const componentSide = buildExportSvg(doc, 300);
    expect(svg).not.toBe(componentSide);
    expect(svg).toContain('data-hole=');
  });

  it('centres the board with equal 0.5-hole margins on all sides', () => {
    const doc = boardDoc(3, 4);
    const view = exportViewBox(doc.board);
    const board = { minX: -0.5, minY: -0.5, maxX: 3.5, maxY: 2.5 };
    expect(board.minX - view.x).toBe(0.5);
    expect(view.x + view.width - board.maxX).toBe(0.5);
    expect(board.minY - view.y).toBe(0.5);
    expect(view.y + view.height - board.maxY).toBe(0.5);
  });

  it('draws an opaque white background first', () => {
    const svg = buildExportSvg(boardDoc(3, 4), 300);
    const background = `<rect x="-1" y="-1" width="5" height="4" fill="${EXPORT_BACKGROUND}"/>`;
    expect(svg).toContain(background);
    expect(svg.indexOf(background)).toBeLessThan(svg.indexOf('data-layer="board"'));
  });

  it('exports the current orientation rotated', () => {
    const horizontal = createDemoDocument();
    const vertical: VerocadDocument = {
      ...horizontal,
      board: { ...horizontal.board, orientation: 'vertical' },
    };
    const hSvg = buildExportSvg(horizontal, 300);
    const vSvg = buildExportSvg(vertical, 300);
    const hDims = exportDimensions(horizontal.board, 300);
    const vDims = exportDimensions(vertical.board, 300);
    expect(hDims.width).not.toBe(vDims.width);
    expect(hSvg).toContain(`width="${hDims.width}" height="${hDims.height}"`);
    expect(vSvg).toContain(`width="${vDims.width}" height="${vDims.height}"`);
    expect(vSvg).toContain(`viewBox="-1 -1 ${vDims.viewBox.width} ${vDims.viewBox.height}"`);
  });
});
