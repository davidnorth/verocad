import type { BodyRect, Component, HoleRef, VerocadDocument } from '../model/types';
import type { BoardLike, Point } from '../model/geometry';
import {
  boardExtent,
  boardForView,
  canonicalToLogical,
  holeCenter,
  holeKey,
} from '../model/geometry';
import { pinRefOf } from '../model/refs';
import { stripSegments } from '../model/strips';
import { PALETTE } from './palette';
import type { ViewBox } from './viewport';

/**
 * Pure SVG board renderer.
 *
 * Works from a document plus view options only; selection, hover and probe
 * highlights are optional overlay inputs. All colours are inline attributes
 * from the palette, so the output is self-contained and can be reused for
 * PNG export. Layers are emitted back to front:
 *   board → strips → holes → breaks → wires → bodies → pins → overlays.
 * Nothing here touches the DOM: both live UI and export consume the strings.
 */

const COPPER_THICKNESS = 0.62;
const HOLE_RADIUS = 0.16;
const BREAK_ARM = 0.3;
const WIRE_WIDTH = 0.13;
const WIRE_ENDPOINT_RADIUS = 0.2;
const PIN_RADIUS = 0.28;
const PIN_INNER_RADIUS = 0.1;
const BODY_RADIUS = 0.26;
const BODY_XRAY_FILL_OPACITY = 0.18;
const BODY_XRAY_STROKE_OPACITY = 0.75;
const FONT_FAMILY = "system-ui, -apple-system, 'Segoe UI', sans-serif";

export interface SelectionRef {
  kind: 'component' | 'wire' | 'cut';
  id: string;
}

/** Tool ghost / drag preview showing where a component would be placed. */
export interface GhostPreview {
  component: Component;
  valid: boolean;
}

/**
 * Live preview of the straight wire being drawn. Endpoint b may be a
 * fractional canonical point (the raw pointer) when it is not snapped to a
 * hole; valid=false draws it in the invalid/short colour.
 */
export interface WirePreviewState {
  a: HoleRef;
  b: { strip: number; position: number };
  valid: boolean;
}

/**
 * Optional overlay inputs. Every field is a hook for later phases; when no
 * overlay input is supplied the overlays layer is omitted entirely.
 */
export interface OverlayState {
  /** Hole keys ("strip,position") to highlight, e.g. continuity probe. */
  highlightHoles?: ReadonlySet<string>;
  /** Pin refs to highlight as part of a probed net. */
  highlightPins?: ReadonlySet<string>;
  /**
   * Pin ref currently hovered (in the editor or the net list). Drawn with a
   * strong halo and saturated ring so it stands out from the other pins in
   * the probed net.
   */
  focusPin?: string | null;
  /** Wire ids to highlight. */
  highlightWires?: ReadonlySet<string>;
  /** Hole keys belonging to shorted physical nets. */
  shortHoles?: ReadonlySet<string>;
  /** Wire ids belonging to shorted physical nets. */
  shortWires?: ReadonlySet<string>;
  /** Pin refs with warnings (pin on cut hole, unassigned pin on defined net). */
  warningPins?: ReadonlySet<string>;
  /** Wire endpoints sitting on cut holes. */
  warningWireEndpoints?: readonly {
    wireId: string;
    endpoint: 'a' | 'b';
    hole: HoleRef;
  }[];
  /**
   * Offending pins, wires and holes of the warning row currently hovered or
   * pinned in a sidebar list. Drawn in red so the warning target stands out
   * from ordinary teal probe highlights.
   */
  warningFocus?: {
    holes: ReadonlySet<string>;
    pins: ReadonlySet<string>;
    wires: ReadonlySet<string>;
  } | null;
  /** Current selection outline. */
  selected?: SelectionRef | null;
  /** Ghost preview for a placement tool or a component drag. */
  ghost?: GhostPreview | null;
  /** Live preview of a wire being drawn with the wire tool. */
  wirePreview?: WirePreviewState | null;
  /**
   * Holes that the Break tool is about to cut (hover preview, or the holes
   * painted so far by a press-drag gesture). Drawn as live break marks in the
   * overlays layer; the document is only changed on release.
   */
  breakPreview?: readonly HoleRef[] | null;
  /**
   * Holes whose existing breaks the Break tool is about to remove (hover
   * preview or toggled-off holes in a press-drag gesture). Drawn as dashed
   * break marks so removals are distinct from live cuts.
   */
  breakRemovePreview?: readonly HoleRef[] | null;
}

/** Screen-only view options for the board renderer. */
export interface BoardViewOptions {
  /**
   * X-ray view: draw component bodies translucent so wires, strips and holes
   * underneath stay visible. Off by default for printing/export.
   */
  transparentBodies?: boolean;
  /**
   * Copper-side view: mirror the board horizontally (as seen from underneath)
   * and show only the board, copper strips, holes and breaks. Components,
   * wires, pins and their overlays are hidden. Off by default for export.
   */
  copperSide?: boolean;
}

export interface BoardSvgOptions extends BoardViewOptions {
  viewBox: ViewBox;
  /** Output pixel width / height of the SVG element. */
  width: number;
  height: number;
  background?: string;
  overlays?: OverlayState;
}

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/** Compact, deterministic number formatting for SVG attributes. */
function num(value: number): string {
  if (!Number.isFinite(value)) return '0';
  const rounded = Number(value.toFixed(4));
  return Object.is(rounded, -0) ? '0' : String(rounded);
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Logical bounding rect of a canonical body rectangle, in both orientations. */
export function bodyLogicalRect(board: BoardLike, body: BodyRect): Rect {
  const corners: Point[] = [
    canonicalToLogical(board, body.strip, body.position),
    canonicalToLogical(board, body.strip, body.position + body.width),
    canonicalToLogical(board, body.strip + body.height, body.position),
    canonicalToLogical(board, body.strip + body.height, body.position + body.width),
  ];
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const corner of corners) {
    minX = Math.min(minX, corner.x);
    minY = Math.min(minY, corner.y);
    maxX = Math.max(maxX, corner.x);
    maxY = Math.max(maxY, corner.y);
  }
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

/** Logical rect for a copper segment on a strip, via the geometry mapping. */
function stripSegmentRect(board: BoardLike, strip: number, start: number, end: number): Rect {
  const a = canonicalToLogical(board, strip, start);
  const b = canonicalToLogical(board, strip, end);
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  const w = Math.abs(b.x - a.x);
  const h = Math.abs(b.y - a.y);
  if (w >= h) {
    return { x, y: y - COPPER_THICKNESS / 2, w, h: COPPER_THICKNESS };
  }
  return { x: x - COPPER_THICKNESS / 2, y, w: COPPER_THICKNESS, h };
}

interface LabelLayout {
  center: Point;
  fontSize: number;
  rotate: boolean;
  /** Width to squeeze into with textLength when a very long ref still overflows. */
  squeezeWidth: number | null;
}

function labelLayout(board: BoardLike, component: Component, rect: Rect): LabelLayout {
  const center = canonicalToLogical(
    board,
    component.body.strip + component.body.height / 2,
    component.body.position + component.body.width / 2,
  );
  const textLength = Math.max(1, component.ref.length);
  let fontSize = clamp(Math.min(rect.w, rect.h) * 0.38, 0.24, 0.5);
  const estimatedWidth = (size: number): number => textLength * size * 0.62;
  const fitsHorizontal = estimatedWidth(fontSize) <= rect.w - 0.16;
  const rotate = !fitsHorizontal && rect.h > rect.w;
  const available = Math.max(0.1, (rotate ? rect.h : rect.w) - 0.16);
  if (estimatedWidth(fontSize) > available) {
    fontSize = Math.max(0.16, available / (textLength * 0.62));
  }
  // Very long references can still overflow at the minimum font size; squeeze
  // them to the available length so labels never spill across the board.
  const squeezeWidth = estimatedWidth(fontSize) > available + 1e-6 ? available : null;
  return { center, fontSize, rotate, squeezeWidth };
}

function labelMarkup(
  board: BoardLike,
  component: Component,
  rect: Rect,
  fill: string,
  dataAttribute: string,
): string {
  const layout = labelLayout(board, component, rect);
  const transform = layout.rotate
    ? ` transform="rotate(-90 ${num(layout.center.x)} ${num(layout.center.y)})"`
    : '';
  const squeeze =
    layout.squeezeWidth === null
      ? ''
      : ` textLength="${num(layout.squeezeWidth)}" lengthAdjust="spacingAndGlyphs"`;
  return `<text x="${num(layout.center.x)}" y="${num(layout.center.y)}" fill="${escapeXml(fill)}" font-family="${FONT_FAMILY}" font-size="${num(layout.fontSize)}" font-weight="600" text-anchor="middle" dominant-baseline="central"${transform}${squeeze} ${dataAttribute}>${escapeXml(component.ref)}</text>`;
}

function componentLabel(
  board: BoardLike,
  component: Component,
  rect: Rect,
  fill: string = PALETTE.bodyDetail,
): string {
  if (component.kind.type === 'terminal') return '';
  return labelMarkup(board, component, rect, fill, 'data-body-label="true"');
}

function renderOverlays(
  doc: VerocadDocument,
  overlays: OverlayState | undefined,
  board = doc.board,
  copperSide = false,
): string {
  if (!overlays) return '';
  const parts: string[] = [];

  if (!copperSide && overlays.highlightWires && overlays.highlightWires.size > 0) {
    for (const wire of doc.wires) {
      if (!overlays.highlightWires.has(wire.id)) continue;
      const a = holeCenter(board, wire.a);
      const b = holeCenter(board, wire.b);
      parts.push(
        `<line x1="${num(a.x)}" y1="${num(a.y)}" x2="${num(b.x)}" y2="${num(b.y)}" stroke="${PALETTE.highlight}" stroke-width="0.26" stroke-linecap="round" stroke-opacity="0.5" data-highlight-wire="${escapeXml(wire.id)}"/>`,
      );
    }
  }

  if (overlays.highlightHoles && overlays.highlightHoles.size > 0) {
    for (let strip = 0; strip < board.strips; strip++) {
      for (let position = 0; position < board.holesPerStrip; position++) {
        const hole = { strip, position };
        if (!overlays.highlightHoles.has(holeKey(hole))) continue;
        const c = holeCenter(board, hole);
        parts.push(
          `<circle cx="${num(c.x)}" cy="${num(c.y)}" r="0.36" fill="${PALETTE.highlight}" fill-opacity="0.3" stroke="${PALETTE.highlight}" stroke-width="0.06" stroke-opacity="0.85" data-highlight-hole="${holeKey(hole)}"/>`,
        );
      }
    }
  }

  if (!copperSide && overlays.highlightPins && overlays.highlightPins.size > 0) {
    for (const component of doc.components) {
      for (const pin of component.pins) {
        const ref = pinRefOf(component, pin);
        if (!overlays.highlightPins.has(ref)) continue;
        const c = holeCenter(board, pin.hole);
        parts.push(
          `<circle cx="${num(c.x)}" cy="${num(c.y)}" r="0.43" fill="${PALETTE.highlight}" fill-opacity="0.16" stroke="${PALETTE.highlight}" stroke-width="0.08" data-highlight-pin="${escapeXml(ref)}"/>`,
        );
      }
    }
  }

  if (!copperSide && overlays.focusPin) {
    for (const component of doc.components) {
      for (const pin of component.pins) {
        const ref = pinRefOf(component, pin);
        if (ref !== overlays.focusPin) continue;
        const c = holeCenter(board, pin.hole);
        parts.push(
          `<g data-highlight-pin-focus="${escapeXml(ref)}">` +
            `<circle cx="${num(c.x)}" cy="${num(c.y)}" r="0.57" fill="none" stroke="${PALETTE.focusHalo}" stroke-width="0.17"/>` +
            `<circle cx="${num(c.x)}" cy="${num(c.y)}" r="0.46" fill="${PALETTE.highlight}" fill-opacity="0.92" stroke="${PALETTE.focusStroke}" stroke-width="0.09"/>` +
            `</g>`,
        );
      }
    }
  }

  if (!copperSide && overlays.shortWires && overlays.shortWires.size > 0) {
    for (const wire of doc.wires) {
      if (!overlays.shortWires.has(wire.id)) continue;
      const a = holeCenter(board, wire.a);
      const b = holeCenter(board, wire.b);
      parts.push(
        `<line x1="${num(a.x)}" y1="${num(a.y)}" x2="${num(b.x)}" y2="${num(b.y)}" stroke="${PALETTE.short}" stroke-width="0.28" stroke-linecap="round" stroke-opacity="0.6" data-short-wire="${escapeXml(wire.id)}"/>`,
      );
    }
  }

  if (overlays.shortHoles && overlays.shortHoles.size > 0) {
    for (let strip = 0; strip < board.strips; strip++) {
      for (let position = 0; position < board.holesPerStrip; position++) {
        const hole = { strip, position };
        if (!overlays.shortHoles.has(holeKey(hole))) continue;
        const c = holeCenter(board, hole);
        parts.push(
          `<circle cx="${num(c.x)}" cy="${num(c.y)}" r="0.38" fill="${PALETTE.short}" fill-opacity="0.55" stroke="${PALETTE.short}" stroke-width="0.07" data-short-hole="${holeKey(hole)}"/>`,
        );
      }
    }
  }

  if (!copperSide && overlays.warningPins && overlays.warningPins.size > 0) {
    for (const component of doc.components) {
      for (const pin of component.pins) {
        const ref = pinRefOf(component, pin);
        if (!overlays.warningPins.has(ref)) continue;
        const c = holeCenter(board, pin.hole);
        parts.push(
          `<circle cx="${num(c.x)}" cy="${num(c.y)}" r="0.42" fill="${PALETTE.warning}" fill-opacity="0.16" stroke="${PALETTE.warning}" stroke-width="0.09" stroke-dasharray="0.2 0.12" data-warning-pin="${escapeXml(ref)}"/>`,
        );
      }
    }
  }

  if (
    !copperSide &&
    overlays.warningWireEndpoints &&
    overlays.warningWireEndpoints.length > 0
  ) {
    for (const endpoint of overlays.warningWireEndpoints) {
      const c = holeCenter(board, endpoint.hole);
      parts.push(
        `<circle cx="${num(c.x)}" cy="${num(c.y)}" r="0.32" fill="${PALETTE.warning}" fill-opacity="0.2" stroke="${PALETTE.warning}" stroke-width="0.09" stroke-dasharray="0.16 0.1" data-warning-wire-endpoint="${escapeXml(endpoint.wireId)}:${endpoint.endpoint}"/>`,
      );
    }
  }

  if (overlays.warningFocus) {
    const focus = overlays.warningFocus;
    if (!copperSide && focus.wires.size > 0) {
      for (const wire of doc.wires) {
        if (!focus.wires.has(wire.id)) continue;
        const a = holeCenter(board, wire.a);
        const b = holeCenter(board, wire.b);
        parts.push(
          `<line x1="${num(a.x)}" y1="${num(a.y)}" x2="${num(b.x)}" y2="${num(b.y)}" stroke="${PALETTE.warningFocus}" stroke-width="0.3" stroke-linecap="round" stroke-opacity="0.7" data-warning-focus-wire="${escapeXml(wire.id)}"/>`,
        );
      }
    }
    if (focus.holes.size > 0) {
      for (let strip = 0; strip < board.strips; strip++) {
        for (let position = 0; position < board.holesPerStrip; position++) {
          const hole = { strip, position };
          if (!focus.holes.has(holeKey(hole))) continue;
          const c = holeCenter(board, hole);
          parts.push(
            `<circle cx="${num(c.x)}" cy="${num(c.y)}" r="0.5" fill="${PALETTE.warningFocus}" fill-opacity="0.28" stroke="${PALETTE.warningFocus}" stroke-width="0.1" data-warning-focus-hole="${holeKey(hole)}"/>`,
          );
        }
      }
    }
    if (!copperSide && focus.pins.size > 0) {
      for (const component of doc.components) {
        for (const pin of component.pins) {
          const ref = pinRefOf(component, pin);
          if (!focus.pins.has(ref)) continue;
          const c = holeCenter(board, pin.hole);
          parts.push(
            `<g data-warning-focus-pin="${escapeXml(ref)}">` +
              `<circle cx="${num(c.x)}" cy="${num(c.y)}" r="0.57" fill="none" stroke="${PALETTE.focusHalo}" stroke-width="0.14"/>` +
              `<circle cx="${num(c.x)}" cy="${num(c.y)}" r="0.47" fill="${PALETTE.warningFocus}" fill-opacity="0.32" stroke="${PALETTE.warningFocus}" stroke-width="0.13"/>` +
              `</g>`,
          );
        }
      }
    }
  }

  if (!copperSide && overlays.ghost) {
    const { component, valid } = overlays.ghost;
    const colour = valid ? PALETTE.ghost : PALETTE.short;
    const rect = bodyLogicalRect(board, component.body);
    const ghostParts: string[] = [
      `<rect x="${num(rect.x)}" y="${num(rect.y)}" width="${num(rect.w)}" height="${num(rect.h)}" rx="${BODY_RADIUS}" fill="${colour}" fill-opacity="0.16" stroke="${colour}" stroke-width="0.08" stroke-dasharray="0.22 0.14"/>`,
    ];
    for (const pin of component.pins) {
      const c = holeCenter(board, pin.hole);
      ghostParts.push(
        `<circle cx="${num(c.x)}" cy="${num(c.y)}" r="${PIN_RADIUS}" fill="${colour}" fill-opacity="0.35" stroke="${colour}" stroke-width="0.06" stroke-dasharray="0.14 0.1"/>`,
      );
    }
    if (component.kind.type !== 'terminal') {
      ghostParts.push(
        labelMarkup(board, component, rect, colour, 'data-ghost-label="true"'),
      );
    }
    parts.push(
      `<g data-ghost="${valid ? 'valid' : 'invalid'}" data-ghost-ref="${escapeXml(component.ref)}">${ghostParts.join('')}</g>`,
    );
  }

  if (overlays.breakPreview && overlays.breakPreview.length > 0) {
    const previewParts: string[] = [];
    for (const hole of overlays.breakPreview) {
      const c = holeCenter(board, hole);
      previewParts.push(
        `<g data-break-preview="${holeKey(hole)}" stroke="${PALETTE.break}" stroke-width="0.09" stroke-linecap="round">` +
          `<title>Cut strip ${hole.strip} at position ${hole.position}</title>` +
          `<circle cx="${num(c.x)}" cy="${num(c.y)}" r="0.48" fill="${PALETTE.break}" fill-opacity="0.2" stroke="none"/>` +
          `<line x1="${num(c.x - BREAK_ARM)}" y1="${num(c.y - BREAK_ARM)}" x2="${num(c.x + BREAK_ARM)}" y2="${num(c.y + BREAK_ARM)}"/>` +
          `<line x1="${num(c.x - BREAK_ARM)}" y1="${num(c.y + BREAK_ARM)}" x2="${num(c.x + BREAK_ARM)}" y2="${num(c.y - BREAK_ARM)}"/>` +
          `</g>`,
      );
    }
    parts.push(`<g data-break-preview-layer="true">${previewParts.join('')}</g>`);
  }

  if (overlays.breakRemovePreview && overlays.breakRemovePreview.length > 0) {
    const previewParts: string[] = [];
    for (const hole of overlays.breakRemovePreview) {
      const c = holeCenter(board, hole);
      previewParts.push(
        `<g data-break-remove-preview="${holeKey(hole)}" stroke="${PALETTE.break}" stroke-width="0.09" stroke-linecap="round" stroke-dasharray="0.14 0.12" stroke-opacity="0.8">` +
          `<title>Remove break on strip ${hole.strip} at position ${hole.position}</title>` +
          `<circle cx="${num(c.x)}" cy="${num(c.y)}" r="0.48" fill="${PALETTE.break}" fill-opacity="0.12" stroke="none"/>` +
          `<line x1="${num(c.x - BREAK_ARM)}" y1="${num(c.y - BREAK_ARM)}" x2="${num(c.x + BREAK_ARM)}" y2="${num(c.y + BREAK_ARM)}"/>` +
          `<line x1="${num(c.x - BREAK_ARM)}" y1="${num(c.y + BREAK_ARM)}" x2="${num(c.x + BREAK_ARM)}" y2="${num(c.y - BREAK_ARM)}"/>` +
          `</g>`,
      );
    }
    parts.push(
      `<g data-break-remove-preview-layer="true">${previewParts.join('')}</g>`,
    );
  }

  if (!copperSide && overlays.wirePreview) {
    const { a, b, valid } = overlays.wirePreview;
    const p1 = holeCenter(board, a);
    const p2 = holeCenter(board, b);
    const colour = valid ? PALETTE.wire : PALETTE.short;
    const previewParts = [
      `<line x1="${num(p1.x)}" y1="${num(p1.y)}" x2="${num(p2.x)}" y2="${num(p2.y)}" stroke="${colour}" stroke-width="0.17" stroke-linecap="round" stroke-dasharray="0.26 0.14" stroke-opacity="0.85"/>`,
      `<circle cx="${num(p1.x)}" cy="${num(p1.y)}" r="0.22" fill="${colour}" fill-opacity="0.28" stroke="${colour}" stroke-width="0.06"/>`,
      `<circle cx="${num(p2.x)}" cy="${num(p2.y)}" r="0.22" fill="${colour}" fill-opacity="0.28" stroke="${colour}" stroke-width="0.06" stroke-dasharray="0.12 0.08"/>`,
    ];
    parts.push(
      `<g data-wire-preview="${valid ? 'valid' : 'invalid'}" pointer-events="none">${previewParts.join('')}</g>`,
    );
  }

  const selected = overlays.selected;
  if (selected) {
    if (selected.kind === 'component') {
      const component = copperSide
        ? undefined
        : doc.components.find((item) => item.id === selected.id);
      if (component) {
        const rect = bodyLogicalRect(board, component.body);
        parts.push(
          `<rect x="${num(rect.x - 0.13)}" y="${num(rect.y - 0.13)}" width="${num(rect.w + 0.26)}" height="${num(rect.h + 0.26)}" rx="0.34" fill="none" stroke="${PALETTE.selection}" stroke-width="0.09" stroke-dasharray="0.3 0.18" data-selected-component="${escapeXml(component.id)}"/>`,
        );
      }
    } else if (selected.kind === 'wire') {
      const wire = copperSide
        ? undefined
        : doc.wires.find((item) => item.id === selected.id);
      if (wire) {
        const a = holeCenter(board, wire.a);
        const b = holeCenter(board, wire.b);
        parts.push(
          `<line x1="${num(a.x)}" y1="${num(a.y)}" x2="${num(b.x)}" y2="${num(b.y)}" stroke="${PALETTE.selection}" stroke-width="0.4" stroke-linecap="round" stroke-opacity="0.45" data-selected-wire="${escapeXml(wire.id)}"/>`,
        );
      }
    } else {
      const cut = doc.cuts.find((item) => item.id === selected.id);
      if (cut) {
        const c = canonicalToLogical(board, cut.strip, cut.centre);
        parts.push(
          `<circle cx="${num(c.x)}" cy="${num(c.y)}" r="0.52" fill="none" stroke="${PALETTE.selection}" stroke-width="0.08" stroke-dasharray="0.24 0.16" data-selected-cut="${escapeXml(cut.id)}"/>`,
        );
      }
    }
  }

  if (parts.length === 0) return '';
  return `<g data-layer="overlays" pointer-events="none">${parts.join('')}</g>`;
}

/**
 * Overlay layer markup only (empty string when there is nothing to draw).
 * The live canvas updates just this layer while hovering or dragging; the
 * full layer stack in renderBoardContent includes the same markup.
 */
export function renderOverlayLayer(
  doc: VerocadDocument,
  overlays: OverlayState | undefined,
  view: BoardViewOptions = {},
): string {
  const copperSide = view.copperSide === true;
  return renderOverlays(
    doc,
    overlays,
    boardForView(doc.board, copperSide),
    copperSide,
  );
}

/**
 * Inner SVG markup for the board (all layers, no outer <svg> element).
 * Used directly inside the live canvas <svg>.
 */
export function renderBoardContent(
  doc: VerocadDocument,
  overlays?: OverlayState,
  view: BoardViewOptions = {},
): string {
  const transparentBodies = view.transparentBodies === true;
  const copperSide = view.copperSide === true;
  const board = boardForView(doc.board, copperSide);
  const layers: string[] = [];

  // 1. Board base.
  const extent = boardExtent(board);
  layers.push(
    `<g data-layer="board">` +
      `<rect x="${num(extent.minX)}" y="${num(extent.minY)}" width="${num(extent.width)}" height="${num(extent.height)}" rx="0.35" fill="${PALETTE.boardBase}" stroke="${PALETTE.boardOutline}" stroke-width="0.08"/>` +
      `</g>`,
  );

  // 2. Copper strips, drawn with real gaps across cut intervals.
  const stripParts: string[] = [];
  for (const segment of stripSegments(board, doc.cuts)) {
    const rect = stripSegmentRect(board, segment.strip, segment.start, segment.end);
    stripParts.push(
      `<rect x="${num(rect.x)}" y="${num(rect.y)}" width="${num(rect.w)}" height="${num(rect.h)}" rx="0.05" fill="${PALETTE.copper}" stroke="${PALETTE.copperEdge}" stroke-width="0.03" data-strip="${segment.strip}" data-segment-start="${num(segment.start)}" data-segment-end="${num(segment.end)}"/>`,
    );
  }
  layers.push(`<g data-layer="strips">${stripParts.join('')}</g>`);

  // 3. Holes (including holes inside a cut gap: the drill hole remains).
  const holeParts: string[] = [];
  for (let strip = 0; strip < board.strips; strip++) {
    for (let position = 0; position < board.holesPerStrip; position++) {
      const c = holeCenter(board, { strip, position });
      holeParts.push(
        `<circle cx="${num(c.x)}" cy="${num(c.y)}" r="${HOLE_RADIUS}" fill="${PALETTE.hole}" data-hole="${strip},${position}"/>`,
      );
    }
  }
  layers.push(`<g data-layer="holes">${holeParts.join('')}</g>`);

  // 4. Break marks, centred on each cut interval. Between-holes breaks use a
  // slightly smaller mark so it stays inside the narrower copper gap.
  const breakParts: string[] = [];
  for (const cut of doc.cuts) {
    const c = canonicalToLogical(board, cut.strip, cut.centre);
    const atHole = Math.abs(cut.centre - Math.round(cut.centre)) < 1e-9;
    const arm = atHole ? BREAK_ARM : 0.22;
    const hitRadius = atHole ? 0.5 : 0.36;
    const location = atHole
      ? `at position ${num(cut.centre)}`
      : `between positions ${Math.floor(cut.centre)} and ${Math.ceil(cut.centre)}`;
    breakParts.push(
      `<g data-cut-id="${escapeXml(cut.id)}" stroke="${PALETTE.break}" stroke-width="0.09" stroke-linecap="round">` +
        `<title>Break on strip ${cut.strip} ${location}</title>` +
        `<circle cx="${num(c.x)}" cy="${num(c.y)}" r="${hitRadius}" fill="transparent" stroke="none" pointer-events="all" data-cut-hit="true"/>` +
        `<line x1="${num(c.x - arm)}" y1="${num(c.y - arm)}" x2="${num(c.x + arm)}" y2="${num(c.y + arm)}"/>` +
        `<line x1="${num(c.x - arm)}" y1="${num(c.y + arm)}" x2="${num(c.x + arm)}" y2="${num(c.y - arm)}"/>` +
        `</g>`,
    );
  }
  layers.push(`<g data-layer="breaks">${breakParts.join('')}</g>`);

  if (!copperSide) {
    // 5. Wires with endpoint markers.
    const wireParts: string[] = [];
    for (const wire of doc.wires) {
      const a = holeCenter(board, wire.a);
      const b = holeCenter(board, wire.b);
      wireParts.push(
        `<g data-wire-id="${escapeXml(wire.id)}">` +
          `<line x1="${num(a.x)}" y1="${num(a.y)}" x2="${num(b.x)}" y2="${num(b.y)}" stroke="transparent" stroke-width="0.5" pointer-events="stroke" data-wire-hit="true"/>` +
          `<line x1="${num(a.x)}" y1="${num(a.y)}" x2="${num(b.x)}" y2="${num(b.y)}" stroke="${PALETTE.wire}" stroke-width="${WIRE_WIDTH}" stroke-linecap="round"/>` +
          `<circle cx="${num(a.x)}" cy="${num(a.y)}" r="${WIRE_ENDPOINT_RADIUS}" fill="${PALETTE.wireEndpoint}" stroke="${PALETTE.wire}" stroke-width="0.04"/>` +
          `<circle cx="${num(b.x)}" cy="${num(b.y)}" r="${WIRE_ENDPOINT_RADIUS}" fill="${PALETTE.wireEndpoint}" stroke="${PALETTE.wire}" stroke-width="0.04"/>` +
          `</g>`,
      );
    }
    layers.push(`<g data-layer="wires">${wireParts.join('')}</g>`);
  }

  if (!copperSide) {
    // 6. Component bodies (colour override respected), pin-1 marker and label.
    // In X-ray view the bodies are translucent and their details switch to dark
    // ink so wires underneath and the labels both remain legible.
    const bodyParts: string[] = [];
    const detailFill = transparentBodies ? PALETTE.bodyStroke : PALETTE.bodyDetail;
    for (const component of doc.components) {
      const rect = bodyLogicalRect(board, component.body);
      const fill = component.colour ?? PALETTE.body;
      const bodyAppearance = transparentBodies
        ? `fill="${escapeXml(fill)}" fill-opacity="${BODY_XRAY_FILL_OPACITY}" stroke="${PALETTE.bodyStroke}" stroke-width="0.09" stroke-opacity="${BODY_XRAY_STROKE_OPACITY}" pointer-events="stroke"`
        : `fill="${escapeXml(fill)}" stroke="${PALETTE.bodyStroke}" stroke-width="0.09"`;
      let markup =
        `<g data-component-id="${escapeXml(component.id)}" data-ref="${escapeXml(component.ref)}">` +
        `<rect x="${num(rect.x)}" y="${num(rect.y)}" width="${num(rect.w)}" height="${num(rect.h)}" rx="${BODY_RADIUS}" ${bodyAppearance}/>`;
      if (component.kind.type !== 'terminal' && component.pins.length > 0) {
        const pin1 = holeCenter(board, component.pins[0].hole);
        const center = canonicalToLogical(
          board,
          component.body.strip + component.body.height / 2,
          component.body.position + component.body.width / 2,
        );
        const dx = center.x - pin1.x;
        const dy = center.y - pin1.y;
        const length = Math.hypot(dx, dy);
        if (length > 0.01) {
          const mx = pin1.x + (dx / length) * 0.34;
          const my = pin1.y + (dy / length) * 0.34;
          markup += `<circle cx="${num(mx)}" cy="${num(my)}" r="0.1" fill="${detailFill}" stroke="${PALETTE.bodyStroke}" stroke-width="0.03" data-pin1-marker="true"/>`;
        }
      }
      markup += componentLabel(board, component, rect, detailFill);
      markup += `</g>`;
      bodyParts.push(markup);
    }
    layers.push(
      `<g data-layer="bodies"${transparentBodies ? ' data-xray="true"' : ''}>${bodyParts.join('')}</g>`,
    );

    // 7. Pins (drawn over bodies and holes).
    const pinParts: string[] = [];
    for (const component of doc.components) {
      for (const pin of component.pins) {
        const c = holeCenter(board, pin.hole);
        const ref = pinRefOf(component, pin);
        pinParts.push(
          `<g data-pin-ref="${escapeXml(ref)}" data-component-id="${escapeXml(component.id)}" data-pin-name="${escapeXml(pin.name)}" data-strip="${pin.hole.strip}" data-position="${pin.hole.position}">` +
            `<title>${escapeXml(ref)}</title>` +
            `<circle cx="${num(c.x)}" cy="${num(c.y)}" r="${PIN_RADIUS}" fill="${PALETTE.pin}" stroke="${PALETTE.pinStroke}" stroke-width="0.055"/>` +
            `<circle cx="${num(c.x)}" cy="${num(c.y)}" r="${PIN_INNER_RADIUS}" fill="${PALETTE.hole}" pointer-events="none"/>` +
            `</g>`,
        );
      }
    }
    layers.push(`<g data-layer="pins">${pinParts.join('')}</g>`);
  }

  // 8. Optional overlays (omitted entirely when empty).
  const overlaysMarkup = renderOverlays(doc, overlays, board, copperSide);
  if (overlaysMarkup) layers.push(overlaysMarkup);

  return layers.join('');
}

/** Complete standalone SVG document for the board, reusing the same layers. */
export function renderBoardSvg(doc: VerocadDocument, options: BoardSvgOptions): string {
  const { viewBox, width, height } = options;
  const viewBoxAttr = `${num(viewBox.x)} ${num(viewBox.y)} ${num(viewBox.width)} ${num(viewBox.height)}`;
  const background = options.background
    ? `<rect x="${num(viewBox.x)}" y="${num(viewBox.y)}" width="${num(viewBox.width)}" height="${num(viewBox.height)}" fill="${escapeXml(options.background)}"/>`
    : '';
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBoxAttr}" width="${num(width)}" height="${num(height)}">` +
    background +
    renderBoardContent(doc, options.overlays, {
      transparentBodies: options.transparentBodies,
      copperSide: options.copperSide,
    }) +
    `</svg>`
  );
}
