/**
 * Core document types for Verocad.
 *
 * All geometry stored in the document is in canonical board coordinates: a hole
 * is (strip, position), 0-based integers. The board's orientation is a view
 * transform only and is applied through src/model/geometry.ts; it is never
 * baked into stored coordinates.
 */

/** How the canonical strip × hole grid is drawn. */
export type Orientation = 'horizontal' | 'vertical';

/** A hole on the stripboard, in canonical coordinates. */
export interface HoleRef {
  /** 0-based copper strip index. */
  strip: number;
  /** 0-based hole index along the strip. */
  position: number;
}

export interface Board {
  /** Number of copper strips. */
  strips: number;
  /** Number of holes along each strip. */
  holesPerStrip: number;
  orientation: Orientation;
}

/**
 * A break in a copper strip, as an interval along the strip in hole units:
 * [centre - extent, centre + extent]. An at-hole cut has an integer centre and
 * extent 0.5; a future between-holes (knife) cut has a half-integer centre and
 * extent 0.25. The solver handles any centre/extent generically.
 */
export interface Cut {
  id: string;
  strip: number;
  centre: number;
  extent: number;
}

/** A straight jumper wire joining exactly its two endpoint holes. */
export interface Wire {
  id: string;
  a: HoleRef;
  b: HoleRef;
}

/**
 * Visual body rectangle in canonical board coordinates.
 * (strip, position) is the corner with the smallest strip and smallest
 * position; width runs along the position axis and height along the strip axis,
 * both in hole units.
 */
export interface BodyRect {
  strip: number;
  position: number;
  width: number;
  height: number;
}

export interface Pin {
  name: string;
  hole: HoleRef;
}

/**
 * Extra body area on each side of an ad-hoc part's pin bounds, in hole units
 * on top of the default ad-hoc margins. Zero means the body auto-fits the pins
 * as usual; negative values pull that side of the body inward, allowing pins
 * to extend out of the body.
 */
export interface BodyMargins {
  stripLow: number;
  stripHigh: number;
  positionLow: number;
  positionHigh: number;
}

/**
 * The kind of a component. Library kinds carry their template parameters so
 * their footprint can be regenerated or validated; ad-hoc parts may carry
 * extra body margins around their pins.
 */
export type ComponentKind =
  | { type: 'dip'; pinCount: number }
  | { type: 'header-1x'; pinCount: number }
  | { type: 'header-2x'; pinCount: number }
  | { type: 'to92' }
  | { type: 'terminal' }
  | { type: 'adhoc'; bodyMargins?: BodyMargins };

export interface Component {
  id: string;
  /** Reference designator, unique across components and free of '.' characters. */
  ref: string;
  kind: ComponentKind;
  /** Optional body colour override (e.g. "#cc3344"); palette default otherwise. */
  colour?: string;
  body: BodyRect;
  pins: Pin[];
}

/**
 * A pin reference: `${ref}.${pinName}`, or just `ref` for a terminal
 * (single-pin part). See src/model/refs.ts.
 */
export type PinRef = string;

/** A user-defined expected net: pins that must be electrically common. */
export interface Net {
  id: string;
  name: string;
  /** Pin references belonging to this net; a pin belongs to at most one net. */
  pins: PinRef[];
}

export interface VerocadDocument {
  version: 1;
  board: Board;
  components: Component[];
  wires: Wire[];
  cuts: Cut[];
  nets: Net[];
}
