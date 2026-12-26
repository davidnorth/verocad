import type {
  BodyMargins,
  BodyRect,
  Component,
  ComponentKind,
  HoleRef,
  Pin,
  VerocadDocument,
} from './types';
import { isHoleInBounds, type BoardLike } from './geometry';

/**
 * Part library: parameterised footprints, body derivation, auto references and
 * the pure geometry helpers for moving / rotating a component.
 *
 * All templates anchor pin 1 at the clicked hole and build pins in canonical
 * (strip, position) coordinates. Bodies are derived from the pin bounds plus a
 * per-template margin and are recomputed whenever the pins move or rotate.
 */

export type TemplateType = 'dip' | 'header-1x' | 'header-2x' | 'to92' | 'terminal';

export const TEMPLATE_TYPES: readonly TemplateType[] = [
  'dip',
  'header-1x',
  'header-2x',
  'to92',
  'terminal',
];

export interface CountRange {
  min: number;
  max: number;
  step: number;
  default: number;
}

/** DIP-N: N pins, even, 4–28. */
export const DIP_PIN_COUNT: CountRange = { min: 4, max: 28, step: 2, default: 14 };
/** 1×N header: N pins, 1–40. */
export const HEADER_1X_PIN_COUNT: CountRange = { min: 1, max: 40, step: 1, default: 8 };
/** 2×N header: N columns, 2–40 (2N pins in total). */
export const HEADER_2X_COLUMNS: CountRange = { min: 2, max: 40, step: 1, default: 5 };

export type TemplateKindResult =
  | { ok: true; kind: ComponentKind }
  | { ok: false; error: string };

function isWholeInRange(value: number, min: number, max: number): boolean {
  return Number.isInteger(value) && value >= min && value <= max;
}

/** Validate template parameters stored in a component kind. */
export function validateKind(kind: ComponentKind): string | null {
  switch (kind.type) {
    case 'dip':
      if (!isWholeInRange(kind.pinCount, DIP_PIN_COUNT.min, DIP_PIN_COUNT.max) || kind.pinCount % 2 !== 0) {
        return 'DIP pin count must be an even whole number from 4 to 28.';
      }
      return null;
    case 'header-1x':
      if (!isWholeInRange(kind.pinCount, HEADER_1X_PIN_COUNT.min, HEADER_1X_PIN_COUNT.max)) {
        return '1×N header pin count must be a whole number from 1 to 40.';
      }
      return null;
    case 'header-2x': {
      const columns = kind.pinCount / 2;
      if (
        !Number.isInteger(kind.pinCount) ||
        kind.pinCount % 2 !== 0 ||
        !isWholeInRange(columns, HEADER_2X_COLUMNS.min, HEADER_2X_COLUMNS.max)
      ) {
        return '2×N header pin count must be an even whole number from 4 to 80 (2–40 columns).';
      }
      return null;
    }
    case 'to92':
    case 'terminal':
      return null;
    case 'adhoc': {
      if (kind.bodyMargins !== undefined) {
        const values = Object.values(kind.bodyMargins);
        if (values.length !== 4 || values.some((value) => !Number.isFinite(value))) {
          return 'Ad-hoc body margins must be finite numbers.';
        }
      }
      return null;
    }
  }
}

/**
 * Build a component kind from a template picker. For DIP-N and 1×N, `count`
 * is the pin count N; for 2×N it is the column count N (so the stored
 * `pinCount` is 2N). TO-92 and terminal ignore the count.
 */
export function kindFromTemplate(type: TemplateType, count?: number): TemplateKindResult {
  switch (type) {
    case 'dip': {
      const n = count ?? DIP_PIN_COUNT.default;
      if (
        !isWholeInRange(n, DIP_PIN_COUNT.min, DIP_PIN_COUNT.max) ||
        n % 2 !== 0
      ) {
        return { ok: false, error: 'DIP pin count must be an even whole number from 4 to 28.' };
      }
      return { ok: true, kind: { type: 'dip', pinCount: n } };
    }
    case 'header-1x': {
      const n = count ?? HEADER_1X_PIN_COUNT.default;
      if (!isWholeInRange(n, HEADER_1X_PIN_COUNT.min, HEADER_1X_PIN_COUNT.max)) {
        return { ok: false, error: '1×N header pin count must be a whole number from 1 to 40.' };
      }
      return { ok: true, kind: { type: 'header-1x', pinCount: n } };
    }
    case 'header-2x': {
      const columns = count ?? HEADER_2X_COLUMNS.default;
      if (!isWholeInRange(columns, HEADER_2X_COLUMNS.min, HEADER_2X_COLUMNS.max)) {
        return { ok: false, error: '2×N header N must be a whole number from 2 to 40.' };
      }
      return { ok: true, kind: { type: 'header-2x', pinCount: columns * 2 } };
    }
    case 'to92':
      return { ok: true, kind: { type: 'to92' } };
    case 'terminal':
      return { ok: true, kind: { type: 'terminal' } };
  }
}

/** Auto-reference prefix per component kind (locked conventions). */
export function refPrefixForKind(kind: ComponentKind): string {
  switch (kind.type) {
    case 'dip':
      return 'U';
    case 'header-1x':
    case 'header-2x':
      return 'J';
    case 'to92':
      return 'Q';
    case 'terminal':
      return 'T';
    case 'adhoc':
      return 'X';
  }
}

/** Short human-readable label for a kind, e.g. "DIP-14" or "2×5 header". */
export function describeKind(kind: ComponentKind): string {
  switch (kind.type) {
    case 'dip':
      return `DIP-${kind.pinCount}`;
    case 'header-1x':
      return `1×${kind.pinCount} header`;
    case 'header-2x':
      return `2×${kind.pinCount / 2} header`;
    case 'to92':
      return 'TO-92';
    case 'terminal':
      return 'Terminal';
    case 'adhoc':
      return 'Ad-hoc part';
  }
}

/** Smallest positive integer not already used with the kind's prefix. */
export function autoRef(doc: Pick<VerocadDocument, 'components'>, kind: ComponentKind): string {
  const prefix = refPrefixForKind(kind);
  const used = new Set(doc.components.map((component) => component.ref));
  let n = 1;
  while (used.has(`${prefix}${n}`)) n += 1;
  return `${prefix}${n}`;
}

export const ZERO_BODY_MARGINS: BodyMargins = {
  stripLow: 0,
  stripHigh: 0,
  positionLow: 0,
  positionHigh: 0,
};

/** Extra body margins for an ad-hoc part, or zeros when none are set. */
export function getAdhocBodyMargins(kind: ComponentKind): BodyMargins {
  if (kind.type !== 'adhoc' || kind.bodyMargins === undefined) {
    return { ...ZERO_BODY_MARGINS };
  }
  return { ...kind.bodyMargins };
}

/** Per-template body margins around the pin bounding box, in hole units. */
function bodyMarginsForKind(kind: ComponentKind): BodyMargins {
  switch (kind.type) {
    case 'dip':
      return { stripLow: 0.65, stripHigh: 0.65, positionLow: 0.65, positionHigh: 0.65 };
    case 'header-1x':
      return { stripLow: 0.65, stripHigh: 0.65, positionLow: 0.5, positionHigh: 0.5 };
    case 'header-2x':
      return { stripLow: 0.65, stripHigh: 0.65, positionLow: 0.65, positionHigh: 0.65 };
    case 'to92':
      return { stripLow: 0.4, stripHigh: 1.4, positionLow: 0.75, positionHigh: 0.75 };
    case 'terminal':
      return { stripLow: 0.45, stripHigh: 0.45, positionLow: 0.45, positionHigh: 0.45 };
    case 'adhoc': {
      const extra = getAdhocBodyMargins(kind);
      return {
        stripLow: 0.65 + extra.stripLow,
        stripHigh: 0.65 + extra.stripHigh,
        positionLow: 0.45 + extra.positionLow,
        positionHigh: 0.45 + extra.positionHigh,
      };
    }
  }
}

function round4(value: number): number {
  const rounded = Number(value.toFixed(4));
  return Object.is(rounded, -0) ? 0 : rounded;
}

/**
 * Body rectangle derived from the bounds of the component's pins plus the
 * template's margin. Recomputed on move/rotate. An empty pin list yields a
 * zero-sized body (ad-hoc parts always have at least one pin).
 */
export function deriveBody(kind: ComponentKind, pins: readonly Pin[]): BodyRect {
  if (pins.length === 0) {
    return { strip: 0, position: 0, width: 0, height: 0 };
  }
  let minStrip = Infinity;
  let maxStrip = -Infinity;
  let minPosition = Infinity;
  let maxPosition = -Infinity;
  for (const pin of pins) {
    minStrip = Math.min(minStrip, pin.hole.strip);
    maxStrip = Math.max(maxStrip, pin.hole.strip);
    minPosition = Math.min(minPosition, pin.hole.position);
    maxPosition = Math.max(maxPosition, pin.hole.position);
  }
  const margins = bodyMarginsForKind(kind);
  return {
    strip: round4(minStrip - margins.stripLow),
    position: round4(minPosition - margins.positionLow),
    width: round4(maxPosition - minPosition + margins.positionLow + margins.positionHigh),
    height: round4(maxStrip - minStrip + margins.stripLow + margins.stripHigh),
  };
}

/**
 * Pins for a template anchored at `anchor` (pin 1's hole). The kind must be
 * valid (see validateKind); `adhoc` has no template pins and returns [].
 */
export function pinsForKind(kind: ComponentKind, anchor: HoleRef): Pin[] {
  const strip = anchor.strip;
  const position = anchor.position;
  const pin = (name: string, holeStrip: number, holePosition: number): Pin => ({
    name,
    hole: { strip: holeStrip, position: holePosition },
  });

  switch (kind.type) {
    case 'dip': {
      const half = Math.floor(kind.pinCount / 2);
      const pins: Pin[] = [];
      // Pins 1..N/2 along the anchor strip, increasing position.
      for (let i = 0; i < half; i++) {
        pins.push(pin(String(i + 1), strip, position + i));
      }
      // Pins N/2+1..N on strip s+3 running back, so pin N sits at (s+3, p).
      for (let i = 0; i < half; i++) {
        pins.push(pin(String(half + i + 1), strip + 3, position + (half - 1 - i)));
      }
      return pins;
    }
    case 'header-1x': {
      const pins: Pin[] = [];
      for (let i = 0; i < kind.pinCount; i++) {
        pins.push(pin(String(i + 1), strip, position + i));
      }
      return pins;
    }
    case 'header-2x': {
      const columns = Math.floor(kind.pinCount / 2);
      const pins: Pin[] = [];
      for (let i = 0; i < columns; i++) {
        pins.push(pin(String(2 * i + 1), strip, position + i));
        pins.push(pin(String(2 * i + 2), strip + 1, position + i));
      }
      return pins;
    }
    case 'to92':
      return [
        pin('1', strip, position),
        pin('2', strip + 1, position),
        pin('3', strip + 2, position),
      ];
    case 'terminal':
      return [pin('1', strip, position)];
    case 'adhoc':
      return [];
  }
}

/** Build a component from a template kind, anchor hole, reference and id. */
export function buildComponent(
  kind: ComponentKind,
  anchor: HoleRef,
  ref: string,
  id: string,
): Component {
  const pins = pinsForKind(kind, anchor);
  return {
    id,
    ref,
    kind: { ...kind },
    body: deriveBody(kind, pins),
    pins,
  };
}

/**
 * Build an ad-hoc multi-pin part from clicked holes in pin order. Pins become
 * "1".."n" and the body auto-fits the pin bounds with the ad-hoc margins.
 */
export function buildAdhocComponent(
  holes: readonly HoleRef[],
  ref: string,
  id: string,
): Component {
  const kind: ComponentKind = { type: 'adhoc' };
  const pins: Pin[] = holes.map((hole, index) => ({
    name: String(index + 1),
    hole: { strip: hole.strip, position: hole.position },
  }));
  return {
    id,
    ref,
    kind,
    body: deriveBody(kind, pins),
    pins,
  };
}

/** Translate all pins by an integer hole offset and recompute the body. */
export function translateComponent(component: Component, ds: number, dp: number): Component {
  if (ds === 0 && dp === 0) return component;
  const pins = component.pins.map((pin) => ({
    ...pin,
    hole: { strip: pin.hole.strip + ds, position: pin.hole.position + dp },
  }));
  return {
    ...component,
    pins,
    body: deriveBody(component.kind, pins),
  };
}

/**
 * Rotate an ad-hoc kind's extra body margins with its pins. Under
 * (ds, dp) → (dp, −ds), old position sides become new strip sides and old
 * strip sides become the opposite new position sides.
 */
function rotateKindAboutPin1(kind: ComponentKind): ComponentKind {
  if (kind.type !== 'adhoc' || kind.bodyMargins === undefined) return kind;
  const margins = kind.bodyMargins;
  return {
    type: 'adhoc',
    bodyMargins: {
      stripLow: margins.positionLow,
      stripHigh: margins.positionHigh,
      positionLow: margins.stripHigh,
      positionHigh: margins.stripLow,
    },
  };
}

/**
 * Rotate 90° clockwise in horizontal view about pin 1: each pin offset
 * (ds, dp) from pin 1 becomes (dp, −ds). Pin 1 stays fixed; the body is
 * recomputed from the rotated pin bounds (extra ad-hoc margins rotate too).
 */
export function rotateComponentAboutPin1(component: Component): Component {
  if (component.pins.length === 0) return component;
  const origin = component.pins[0].hole;
  const pins = component.pins.map((pin) => {
    const ds = pin.hole.strip - origin.strip;
    const dp = pin.hole.position - origin.position;
    return {
      ...pin,
      hole: { strip: origin.strip + dp, position: origin.position - ds },
    };
  });
  const kind = rotateKindAboutPin1(component.kind);
  return {
    ...component,
    kind,
    pins,
    body: deriveBody(kind, pins),
  };
}

/** First pin of the component that would fall outside the board, or null. */
export function firstOutOfBoundsPin(board: BoardLike, component: Component): Pin | null {
  for (const pin of component.pins) {
    if (!isHoleInBounds(board, pin.hole)) return pin;
  }
  return null;
}

/** True when every pin of the component lies on an in-bounds hole. */
export function componentPinsInBounds(board: BoardLike, component: Component): boolean {
  return firstOutOfBoundsPin(board, component) === null;
}
