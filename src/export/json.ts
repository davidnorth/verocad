import type {
  Board,
  BodyMargins,
  BodyRect,
  Component,
  ComponentKind,
  Cut,
  HoleRef,
  Net,
  Orientation,
  Pin,
  VerocadDocument,
  Wire,
} from '../model/types';
import {
  MAX_HOLES_PER_STRIP,
  MAX_STRIPS,
  MIN_HOLES_PER_STRIP,
  MIN_STRIPS,
} from '../model/document';
import { describeKind, validateKind } from '../model/library';
import { pinRefOf } from '../model/refs';

/**
 * Versioned JSON persistence for Verocad documents.
 *
 * `serializeDocument` writes the current format (version 1) as readable JSON.
 * `parseDocument` is a strict, defensive validator: it never mutates its input
 * or trusts parsed JSON shapes, and returns every readable validation error it
 * finds instead of throwing. A parsed document is rebuilt from known fields
 * only, so loading can never smuggle extra properties into model objects.
 */

export const DOCUMENT_VERSION = 1;

const COLOUR_PATTERN = /^#[0-9a-fA-F]{6}$/;
const EPS = 1e-9;

export type ParseDocumentResult =
  | { ok: true; doc: VerocadDocument }
  | { ok: false; errors: string[] };

/** Serialize a document to the version-1 JSON file format. */
export function serializeDocument(doc: VerocadDocument): string {
  return (
    JSON.stringify(
      {
        version: DOCUMENT_VERSION,
        board: doc.board,
        components: doc.components,
        wires: doc.wires,
        cuts: doc.cuts,
        nets: doc.nets,
      },
      null,
      2,
    ) + '\n'
  );
}

/** Human-readable summary of parse errors, suitable for a status message. */
export function formatDocumentErrors(
  errors: readonly string[],
  fileName?: string,
): string {
  const heading = fileName
    ? `Could not open "${fileName}" — the design file is invalid:`
    : 'The design file is invalid:';
  const shown = errors.slice(0, 5);
  const lines = shown.map((error) => `• ${error}`);
  if (errors.length > shown.length) {
    lines.push(`• …and ${errors.length - shown.length} more`);
  }
  return [heading, ...lines].join('\n');
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function describeValue(value: unknown): string {
  if (typeof value === 'string') return JSON.stringify(value);
  if (value === undefined) return 'undefined';
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    return String(value);
  }
}

function readInteger(value: unknown, path: string, errors: string[]): number | null {
  if (!isFiniteNumber(value)) {
    errors.push(`${path}: must be a finite whole number.`);
    return null;
  }
  if (!Number.isInteger(value)) {
    errors.push(`${path}: must be a whole number (got ${value}).`);
    return null;
  }
  return value;
}

function readFinite(value: unknown, path: string, errors: string[]): number | null {
  if (!isFiniteNumber(value)) {
    errors.push(`${path}: must be a finite number.`);
    return null;
  }
  return value;
}

function createIdChecker(errors: string[]) {
  const seen = new Map<string, string>();
  return (value: unknown, path: string): string | null => {
    if (typeof value !== 'string' || value.length === 0) {
      errors.push(`${path}: id must be a non-empty string.`);
      return null;
    }
    const previous = seen.get(value);
    if (previous) {
      errors.push(`${path}: id "${value}" is already used at ${previous}.`);
    } else {
      seen.set(value, path);
    }
    return value;
  };
}

function parseBoard(value: unknown, errors: string[]): Board | null {
  if (!isPlainObject(value)) {
    errors.push('board: must be an object.');
    return null;
  }

  let ok = true;

  const strips = readInteger(value.strips, 'board.strips', errors);
  if (strips === null) {
    ok = false;
  } else if (strips < MIN_STRIPS || strips > MAX_STRIPS) {
    errors.push(
      `board.strips: must be between ${MIN_STRIPS} and ${MAX_STRIPS} (got ${strips}).`,
    );
    ok = false;
  }

  const holesPerStrip = readInteger(value.holesPerStrip, 'board.holesPerStrip', errors);
  if (holesPerStrip === null) {
    ok = false;
  } else if (
    holesPerStrip < MIN_HOLES_PER_STRIP ||
    holesPerStrip > MAX_HOLES_PER_STRIP
  ) {
    errors.push(
      `board.holesPerStrip: must be between ${MIN_HOLES_PER_STRIP} and ${MAX_HOLES_PER_STRIP} (got ${holesPerStrip}).`,
    );
    ok = false;
  }

  const orientation = value.orientation;
  if (orientation !== 'horizontal' && orientation !== 'vertical') {
    errors.push('board.orientation: must be "horizontal" or "vertical".');
    ok = false;
  }

  if (!ok || strips === null || holesPerStrip === null) return null;
  return {
    strips,
    holesPerStrip,
    orientation: orientation as Orientation,
  };
}

function parseHole(
  value: unknown,
  path: string,
  board: Board,
  errors: string[],
): HoleRef | null {
  if (!isPlainObject(value)) {
    errors.push(`${path}: must be an object with "strip" and "position".`);
    return null;
  }

  const strip = readInteger(value.strip, `${path}.strip`, errors);
  let stripOk = strip !== null;
  if (strip !== null && (strip < 0 || strip >= board.strips)) {
    errors.push(
      `${path}.strip: must be a strip index from 0 to ${board.strips - 1} (got ${strip}).`,
    );
    stripOk = false;
  }

  const position = readInteger(value.position, `${path}.position`, errors);
  let positionOk = position !== null;
  if (position !== null && (position < 0 || position >= board.holesPerStrip)) {
    errors.push(
      `${path}.position: must be a hole position from 0 to ${board.holesPerStrip - 1} (got ${position}).`,
    );
    positionOk = false;
  }

  if (!stripOk || !positionOk || strip === null || position === null) return null;
  return { strip, position };
}

function parseBodyMargins(
  value: unknown,
  path: string,
  errors: string[],
): BodyMargins | null {
  if (!isPlainObject(value)) {
    errors.push(`${path}: must be an object with stripLow, stripHigh, positionLow and positionHigh.`);
    return null;
  }
  let ok = true;
  const read = (field: keyof BodyMargins): number | null => {
    const result = readFinite(value[field], `${path}.${field}`, errors);
    if (result === null) {
      ok = false;
      return null;
    }
    return result;
  };
  const stripLow = read('stripLow');
  const stripHigh = read('stripHigh');
  const positionLow = read('positionLow');
  const positionHigh = read('positionHigh');
  if (!ok || stripLow === null || stripHigh === null || positionLow === null || positionHigh === null) {
    return null;
  }
  return { stripLow, stripHigh, positionLow, positionHigh };
}

function parseKind(
  value: unknown,
  path: string,
  errors: string[],
): ComponentKind | null {
  if (!isPlainObject(value)) {
    errors.push(`${path}: must be an object.`);
    return null;
  }

  const type = value.type;
  switch (type) {
    case 'dip':
    case 'header-1x':
    case 'header-2x': {
      const pinCount = value.pinCount;
      if (!isFiniteNumber(pinCount) || !Number.isInteger(pinCount)) {
        errors.push(`${path}.pinCount: must be a finite whole number.`);
        return null;
      }
      const kind: ComponentKind =
        type === 'dip'
          ? { type, pinCount }
          : type === 'header-1x'
            ? { type, pinCount }
            : { type, pinCount };
      const problem = validateKind(kind);
      if (problem) {
        errors.push(`${path}: ${problem}`);
        return null;
      }
      return kind;
    }
    case 'to92':
      return { type: 'to92' };
    case 'terminal':
      return { type: 'terminal' };
    case 'adhoc': {
      if (value.bodyMargins === undefined) return { type: 'adhoc' };
      const bodyMargins = parseBodyMargins(
        value.bodyMargins,
        `${path}.bodyMargins`,
        errors,
      );
      if (bodyMargins === null) return null;
      return { type: 'adhoc', bodyMargins };
    }
    default:
      errors.push(`${path}.type: unknown component kind ${describeValue(type)}.`);
      return null;
  }
}

function parseBody(
  value: unknown,
  path: string,
  errors: string[],
): BodyRect | null {
  if (!isPlainObject(value)) {
    errors.push(`${path}: must be an object with strip, position, width and height.`);
    return null;
  }

  let ok = true;
  const strip = readFinite(value.strip, `${path}.strip`, errors);
  if (strip === null) ok = false;
  const position = readFinite(value.position, `${path}.position`, errors);
  if (position === null) ok = false;

  const width = readFinite(value.width, `${path}.width`, errors);
  if (width === null) {
    ok = false;
  } else if (width <= 0) {
    errors.push(`${path}.width: must be greater than 0 (got ${width}).`);
    ok = false;
  }

  const height = readFinite(value.height, `${path}.height`, errors);
  if (height === null) {
    ok = false;
  } else if (height <= 0) {
    errors.push(`${path}.height: must be greater than 0 (got ${height}).`);
    ok = false;
  }

  if (!ok || strip === null || position === null || width === null || height === null) {
    return null;
  }
  return { strip, position, width, height };
}

interface ParseContext {
  board: Board;
  errors: string[];
  checkId: (value: unknown, path: string) => string | null;
  seenRefs: Map<string, string>;
  seenNetNames: Map<string, string>;
  knownPinRefs: Set<string>;
  pinOwner: Map<string, string>;
  wirePairs: Map<string, string>;
  cutIntervals: Map<string, string>;
  checkPinExistence: boolean;
}

function parsePin(
  value: unknown,
  path: string,
  board: Board,
  pinNames: Map<string, string>,
  errors: string[],
): Pin | null {
  if (!isPlainObject(value)) {
    errors.push(`${path}: must be an object with "name" and "hole".`);
    return null;
  }

  let ok = true;
  const name = value.name;
  if (typeof name !== 'string' || name.trim() === '') {
    errors.push(`${path}.name: pin name must be a non-empty string.`);
    ok = false;
  } else if (name !== name.trim()) {
    errors.push(`${path}.name: pin name must not have leading or trailing whitespace.`);
    ok = false;
  } else if (name.includes('.')) {
    errors.push(`${path}.name: pin name must not contain "." (got ${describeValue(name)}).`);
    ok = false;
  } else {
    const previous = pinNames.get(name);
    if (previous) {
      errors.push(`${path}.name: pin name "${name}" is already used at ${previous}.`);
      ok = false;
    } else {
      pinNames.set(name, path);
    }
  }

  const hole = parseHole(value.hole, `${path}.hole`, board, errors);
  if (hole === null) ok = false;

  if (!ok || typeof name !== 'string' || hole === null) return null;
  return { name, hole };
}

function expectedPinBounds(kind: ComponentKind): { min: number; max: number } {
  switch (kind.type) {
    case 'dip':
    case 'header-1x':
    case 'header-2x':
      return { min: kind.pinCount, max: kind.pinCount };
    case 'to92':
      return { min: 3, max: 3 };
    case 'terminal':
      return { min: 1, max: 1 };
    case 'adhoc':
      return { min: 1, max: Number.POSITIVE_INFINITY };
  }
}

function parseComponent(
  value: unknown,
  index: number,
  ctx: ParseContext,
): Component | null {
  const path = `components[${index}]`;
  if (!isPlainObject(value)) {
    ctx.errors.push(`${path}: must be an object.`);
    return null;
  }

  const errorCountBefore = ctx.errors.length;
  const id = ctx.checkId(value.id, `${path}.id`);

  let ref: string | null = null;
  const rawRef = value.ref;
  if (typeof rawRef !== 'string' || rawRef.trim() === '') {
    ctx.errors.push(`${path}.ref: reference must be a non-empty string.`);
  } else if (rawRef !== rawRef.trim()) {
    ctx.errors.push(`${path}.ref: reference must not have leading or trailing whitespace.`);
  } else if (rawRef.includes('.')) {
    ctx.errors.push(`${path}.ref: reference must not contain "." (got ${describeValue(rawRef)}).`);
  } else {
    const previous = ctx.seenRefs.get(rawRef);
    if (previous) {
      ctx.errors.push(`${path}.ref: reference "${rawRef}" is already used at ${previous}.`);
    } else {
      ctx.seenRefs.set(rawRef, path);
      ref = rawRef;
    }
  }

  const kind = parseKind(value.kind, `${path}.kind`, ctx.errors);

  let colour: string | undefined;
  if (value.colour !== undefined) {
    if (typeof value.colour !== 'string' || !COLOUR_PATTERN.test(value.colour)) {
      ctx.errors.push(
        `${path}.colour: must be a six-digit hex colour like "#475569" (got ${describeValue(value.colour)}).`,
      );
    } else {
      colour = value.colour;
    }
  }

  const body = parseBody(value.body, `${path}.body`, ctx.errors);

  let pins: Pin[] | null = null;
  if (!Array.isArray(value.pins)) {
    ctx.errors.push(`${path}.pins: must be an array.`);
  } else {
    const pinNames = new Map<string, string>();
    const parsedPins: Pin[] = [];
    let pinsOk = true;
    value.pins.forEach((pinValue, pinIndex) => {
      const pin = parsePin(
        pinValue,
        `${path}.pins[${pinIndex}]`,
        ctx.board,
        pinNames,
        ctx.errors,
      );
      if (pin === null) pinsOk = false;
      else parsedPins.push(pin);
    });

    if (kind) {
      const bounds = expectedPinBounds(kind);
      const count = value.pins.length;
      if (count < bounds.min || count > bounds.max) {
        if (bounds.min === bounds.max) {
          ctx.errors.push(
            `${path}.pins: ${describeKind(kind)} requires exactly ${bounds.min} pin${bounds.min === 1 ? '' : 's'} (found ${count}).`,
          );
        } else {
          ctx.errors.push(
            `${path}.pins: an ad-hoc part needs at least ${bounds.min} pin (found ${count}).`,
          );
        }
        pinsOk = false;
      }
    }

    if (pinsOk) pins = parsedPins;
  }

  if (
    ctx.errors.length > errorCountBefore ||
    id === null ||
    ref === null ||
    kind === null ||
    body === null ||
    pins === null
  ) {
    return null;
  }

  const component: Component = {
    id,
    ref,
    kind: { ...kind },
    ...(colour !== undefined ? { colour } : {}),
    body,
    pins,
  };
  for (const pin of component.pins) {
    ctx.knownPinRefs.add(pinRefOf(component, pin));
  }
  return component;
}

function wirePairKey(a: HoleRef, b: HoleRef): string {
  const aFirst =
    a.strip < b.strip || (a.strip === b.strip && a.position <= b.position);
  const first = aFirst ? a : b;
  const second = aFirst ? b : a;
  return `${first.strip},${first.position}|${second.strip},${second.position}`;
}

function parseWire(
  value: unknown,
  index: number,
  ctx: ParseContext,
): Wire | null {
  const path = `wires[${index}]`;
  if (!isPlainObject(value)) {
    ctx.errors.push(`${path}: must be an object.`);
    return null;
  }

  const errorCountBefore = ctx.errors.length;
  const id = ctx.checkId(value.id, `${path}.id`);
  const a = parseHole(value.a, `${path}.a`, ctx.board, ctx.errors);
  const b = parseHole(value.b, `${path}.b`, ctx.board, ctx.errors);

  if (a !== null && b !== null) {
    let geometryOk = true;
    if (a.position !== b.position) {
      ctx.errors.push(
        `${path}: wire endpoints must share the same position (perpendicular to the strips).`,
      );
      geometryOk = false;
    }
    if (a.strip === b.strip) {
      ctx.errors.push(`${path}: wire endpoints must be on two different strips.`);
      geometryOk = false;
    }
    if (geometryOk) {
      const key = wirePairKey(a, b);
      const previous = ctx.wirePairs.get(key);
      if (previous) {
        ctx.errors.push(
          `${path}: duplicate wire between strip ${a.strip}, position ${a.position} and strip ${b.strip}, position ${b.position} (already at ${previous}).`,
        );
      } else {
        ctx.wirePairs.set(key, path);
      }
    }
  }

  if (
    ctx.errors.length > errorCountBefore ||
    id === null ||
    a === null ||
    b === null
  ) {
    return null;
  }
  return { id, a, b };
}

function parseCut(value: unknown, index: number, ctx: ParseContext): Cut | null {
  const path = `cuts[${index}]`;
  if (!isPlainObject(value)) {
    ctx.errors.push(`${path}: must be an object.`);
    return null;
  }

  const errorCountBefore = ctx.errors.length;
  const id = ctx.checkId(value.id, `${path}.id`);

  const strip = readInteger(value.strip, `${path}.strip`, ctx.errors);
  if (strip !== null && (strip < 0 || strip >= ctx.board.strips)) {
    ctx.errors.push(
      `${path}.strip: must be a strip index from 0 to ${ctx.board.strips - 1} (got ${strip}).`,
    );
  }

  const centre = readFinite(value.centre, `${path}.centre`, ctx.errors);
  const extent = readFinite(value.extent, `${path}.extent`, ctx.errors);
  if (extent !== null && extent <= 0) {
    ctx.errors.push(`${path}.extent: must be greater than 0 (got ${extent}).`);
  }

  if (
    strip !== null &&
    centre !== null &&
    extent !== null &&
    extent > 0 &&
    strip >= 0 &&
    strip < ctx.board.strips
  ) {
    const lo = centre - extent;
    const hi = centre + extent;
    if (lo < -0.5 - EPS || hi > ctx.board.holesPerStrip - 0.5 + EPS) {
      ctx.errors.push(
        `${path}: cut interval [${lo}, ${hi}] lies outside the board's strip length (${ctx.board.holesPerStrip} holes).`,
      );
    } else {
      const key = `${strip}|${centre}|${extent}`;
      const previous = ctx.cutIntervals.get(key);
      if (previous) {
        ctx.errors.push(
          `${path}: duplicate cut on strip ${strip} at centre ${centre} with extent ${extent} (already at ${previous}).`,
        );
      } else {
        ctx.cutIntervals.set(key, path);
      }
    }
  }

  if (
    ctx.errors.length > errorCountBefore ||
    id === null ||
    strip === null ||
    centre === null ||
    extent === null
  ) {
    return null;
  }
  return { id, strip, centre, extent };
}

function parseNet(value: unknown, index: number, ctx: ParseContext): Net | null {
  const path = `nets[${index}]`;
  if (!isPlainObject(value)) {
    ctx.errors.push(`${path}: must be an object.`);
    return null;
  }

  const errorCountBefore = ctx.errors.length;
  const id = ctx.checkId(value.id, `${path}.id`);

  let name: string | null = null;
  const rawName = value.name;
  if (typeof rawName !== 'string' || rawName.trim() === '') {
    ctx.errors.push(`${path}.name: net name must be a non-empty string.`);
  } else if (rawName !== rawName.trim()) {
    ctx.errors.push(`${path}.name: net name must not have leading or trailing whitespace.`);
  } else {
    const previous = ctx.seenNetNames.get(rawName);
    if (previous) {
      ctx.errors.push(`${path}.name: net name "${rawName}" is already used at ${previous}.`);
    } else {
      ctx.seenNetNames.set(rawName, path);
      name = rawName;
    }
  }

  let pins: string[] | null = null;
  if (!Array.isArray(value.pins)) {
    ctx.errors.push(`${path}.pins: must be an array.`);
  } else {
    const parsedPins: string[] = [];
    let pinsOk = true;
    value.pins.forEach((pinRef, pinIndex) => {
      const pinPath = `${path}.pins[${pinIndex}]`;
      if (typeof pinRef !== 'string' || pinRef.length === 0) {
        ctx.errors.push(`${pinPath}: pin reference must be a non-empty string.`);
        pinsOk = false;
        return;
      }
      if (ctx.checkPinExistence && !ctx.knownPinRefs.has(pinRef)) {
        ctx.errors.push(`${pinPath}: pin "${pinRef}" does not exist in the document.`);
        pinsOk = false;
      }
      const owner = ctx.pinOwner.get(pinRef);
      if (owner) {
        if (owner === path) {
          ctx.errors.push(`${pinPath}: pin "${pinRef}" is listed more than once in this net.`);
        } else {
          ctx.errors.push(
            `${pinPath}: pin "${pinRef}" is already assigned to ${owner}; a pin may belong to at most one net.`,
          );
        }
        pinsOk = false;
      } else {
        ctx.pinOwner.set(pinRef, path);
      }
      parsedPins.push(pinRef);
    });
    if (pinsOk) pins = parsedPins;
  }

  if (
    ctx.errors.length > errorCountBefore ||
    id === null ||
    name === null ||
    pins === null
  ) {
    return null;
  }
  return { id, name, pins };
}

/**
 * Parse and validate a saved design file. Returns the rebuilt document when
 * every check passes, or a list of readable errors leaving the caller's
 * current design untouched.
 */
export function parseDocument(text: string): ParseDocumentResult {
  if (typeof text !== 'string') {
    return { ok: false, errors: ['Design file must be text.'] };
  }

  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    return { ok: false, errors: [`Design file is not valid JSON: ${detail}`] };
  }

  if (!isPlainObject(raw)) {
    return { ok: false, errors: ['Design file must contain a JSON object.'] };
  }

  if (raw.version !== DOCUMENT_VERSION) {
    let message: string;
    if (raw.version === undefined) {
      message = `Design file is missing "version" (expected ${DOCUMENT_VERSION}).`;
    } else if (isFiniteNumber(raw.version)) {
      message = `Unsupported document version ${raw.version}; expected version ${DOCUMENT_VERSION}.`;
    } else {
      message = `Document "version" must be ${DOCUMENT_VERSION} (got ${describeValue(raw.version)}).`;
    }
    return { ok: false, errors: [message] };
  }

  const errors: string[] = [];
  const board = parseBoard(raw.board, errors);
  if (board === null) return { ok: false, errors };

  const ctx: ParseContext = {
    board,
    errors,
    checkId: createIdChecker(errors),
    seenRefs: new Map<string, string>(),
    seenNetNames: new Map<string, string>(),
    knownPinRefs: new Set<string>(),
    pinOwner: new Map<string, string>(),
    wirePairs: new Map<string, string>(),
    cutIntervals: new Map<string, string>(),
    checkPinExistence: true,
  };

  const components: Component[] = [];
  if (!Array.isArray(raw.components)) {
    errors.push('components: must be an array.');
    ctx.checkPinExistence = false;
  } else {
    const before = errors.length;
    for (let index = 0; index < raw.components.length; index++) {
      const component = parseComponent(raw.components[index], index, ctx);
      if (component) components.push(component);
    }
    // Skip cascading "unknown pin" errors when a component itself was invalid.
    ctx.checkPinExistence = errors.length === before;
  }

  const wires: Wire[] = [];
  if (!Array.isArray(raw.wires)) {
    errors.push('wires: must be an array.');
  } else {
    for (let index = 0; index < raw.wires.length; index++) {
      const wire = parseWire(raw.wires[index], index, ctx);
      if (wire) wires.push(wire);
    }
  }

  const cuts: Cut[] = [];
  if (!Array.isArray(raw.cuts)) {
    errors.push('cuts: must be an array.');
  } else {
    for (let index = 0; index < raw.cuts.length; index++) {
      const cut = parseCut(raw.cuts[index], index, ctx);
      if (cut) cuts.push(cut);
    }
  }

  const nets: Net[] = [];
  if (!Array.isArray(raw.nets)) {
    errors.push('nets: must be an array.');
  } else {
    for (let index = 0; index < raw.nets.length; index++) {
      const net = parseNet(raw.nets[index], index, ctx);
      if (net) nets.push(net);
    }
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  return {
    ok: true,
    doc: {
      version: DOCUMENT_VERSION,
      board,
      components,
      wires,
      cuts,
      nets,
    },
  };
}
