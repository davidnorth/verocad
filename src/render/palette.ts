/**
 * Single source of truth for board rendering colours.
 *
 * The renderer writes these colours as inline SVG attributes so exported SVG
 * is self-contained; styles.css mirrors the canvas colour via a CSS custom
 * property set at startup.
 */
export const PALETTE = {
  /** Page / canvas background behind the board. */
  canvas: '#e8ecf1',
  /** Board substrate. */
  boardBase: '#d9c79b',
  boardOutline: '#8a7952',
  /** Copper strips. */
  copper: '#c97a2b',
  copperEdge: '#9a5a1c',
  /** Drilled holes. */
  hole: '#2b2118',
  /** Strip break marks. */
  break: '#d62839',
  /** Jumper wires and their endpoint pads. */
  wire: '#2563eb',
  wireEndpoint: '#1e3a8a',
  /** Component bodies and their details. */
  body: '#475569',
  bodyStroke: '#1e293b',
  bodyDetail: '#eef2f7',
  /** Component pins. */
  pin: '#f5b301',
  pinStroke: '#7a5800',
  /** Overlay / probe highlight colour. */
  highlight: '#0d9488',
  /** Focused pin: white halo separating it from the board and net highlights. */
  focusHalo: '#ffffff',
  /** Focused pin: dark outline around the saturated highlight ring. */
  focusStroke: '#083b38',
  /** Shorted copper overlay. */
  short: '#ff2b2b',
  /** Selection outline. */
  selection: '#7c3aed',
  /** Tool ghost / preview. */
  ghost: '#64748b',
  /** Warning accent. */
  warning: '#f59e0b',
  /** Hovered/pinned warning target highlight. */
  warningFocus: '#ff2b2b',
} as const;

export type Palette = typeof PALETTE;
export type PaletteKey = keyof Palette;
