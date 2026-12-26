import type {
  BodyMargins,
  Component,
  ComponentKind,
  HoleRef,
  PinRef,
  VerocadDocument,
} from './types';
import { createUniqueId } from './document';
import { isHoleInBounds } from './geometry';
import {
  autoRef,
  buildAdhocComponent,
  buildComponent,
  deriveBody,
  describeKind,
  firstOutOfBoundsPin,
  getAdhocBodyMargins,
  rotateComponentAboutPin1,
  translateComponent,
  validateKind,
} from './library';
import {
  componentPinRefs,
  isTerminal,
  pinRefOf,
  removePinRefs,
  rewritePinRefs,
} from './refs';

/**
 * Pure document-level component edits. Every function returns a new document
 * on success (leaving the input untouched) or an error with a user-facing
 * message. No-op edits return the same document reference so the store can
 * keep them out of undo history.
 */

export type EditResult =
  | { ok: true; doc: VerocadDocument }
  | { ok: false; error: string };

export type PlaceResult =
  | { ok: true; doc: VerocadDocument; component: Component }
  | { ok: false; error: string };

const COLOUR_PATTERN = /^#[0-9a-fA-F]{6}$/;

function replaceComponent(
  doc: VerocadDocument,
  componentId: string,
  update: (component: Component) => Component,
): VerocadDocument {
  return {
    ...doc,
    components: doc.components.map((component) =>
      component.id === componentId ? update(component) : component,
    ),
  };
}

function findComponent(doc: VerocadDocument, componentId: string): Component | null {
  return doc.components.find((component) => component.id === componentId) ?? null;
}

/** Validate and trim a reference input; ignore one component's current ref. */
export function validateRefInput(
  doc: Pick<VerocadDocument, 'components'>,
  rawRef: string,
  ignoreComponentId: string | null = null,
): { ok: true; ref: string } | { ok: false; error: string } {
  const ref = rawRef.trim();
  if (ref === '') {
    return { ok: false, error: 'Reference must not be empty.' };
  }
  if (ref.includes('.')) {
    return { ok: false, error: 'Reference must not contain a "." character.' };
  }
  const duplicate = doc.components.some(
    (component) => component.id !== ignoreComponentId && component.ref === ref,
  );
  if (duplicate) {
    return { ok: false, error: `Reference "${ref}" is already in use.` };
  }
  return { ok: true, ref };
}

function validatePinNameInput(
  component: Component,
  pinIndex: number,
  rawName: string,
): { ok: true; name: string } | { ok: false; error: string } {
  const name = rawName.trim();
  if (name === '') {
    return { ok: false, error: 'Pin name must not be empty.' };
  }
  if (name.includes('.')) {
    return { ok: false, error: 'Pin name must not contain a "." character.' };
  }
  const duplicate = component.pins.some(
    (pin, index) => index !== pinIndex && pin.name === name,
  );
  if (duplicate) {
    return {
      ok: false,
      error: `Pin name "${name}" is already used on ${component.ref}.`,
    };
  }
  return { ok: true, name };
}

function resolvePlacementIdentity(
  doc: VerocadDocument,
  kind: ComponentKind,
  options: { ref?: string; id?: string },
): { ok: true; ref: string; id: string } | { ok: false; error: string } {
  let ref: string;
  if (options.ref !== undefined) {
    const checked = validateRefInput(doc, options.ref);
    if (!checked.ok) return checked;
    ref = checked.ref;
  } else {
    ref = autoRef(doc, kind);
  }

  let id: string;
  if (options.id !== undefined) {
    id = options.id;
    if (doc.components.some((component) => component.id === id)) {
      return { ok: false, error: 'Component id is already in use.' };
    }
  } else {
    id = createUniqueId(
      'c',
      doc.components.map((component) => component.id),
    );
  }
  return { ok: true, ref, id };
}

/**
 * Place a library part anchored at pin 1's hole. Rejects invalid template
 * parameters and any placement whose pins would leave the board.
 */
export function placeComponent(
  doc: VerocadDocument,
  kind: ComponentKind,
  anchor: HoleRef,
  options: { ref?: string; id?: string } = {},
): PlaceResult {
  const kindError = validateKind(kind);
  if (kindError) return { ok: false, error: kindError };
  if (!isHoleInBounds(doc.board, anchor)) {
    return { ok: false, error: 'Anchor hole is outside the board.' };
  }

  const identity = resolvePlacementIdentity(doc, kind, options);
  if (!identity.ok) return identity;

  const component = buildComponent(kind, anchor, identity.ref, identity.id);
  const outPin = firstOutOfBoundsPin(doc.board, component);
  if (outPin) {
    return {
      ok: false,
      error: `Cannot place ${describeKind(kind)} at strip ${anchor.strip}, position ${anchor.position}: pin ${pinRefOf(component, outPin)} would fall outside the board.`,
    };
  }

  return {
    ok: true,
    doc: { ...doc, components: [...doc.components, component] },
    component,
  };
}

/**
 * Place an ad-hoc multi-pin part from holes clicked in pin order. Pins become
 * "1".."n", the ref auto-assigns as X{n} unless supplied, and the body
 * auto-fits the pin bounds. At least one pin is required.
 */
export function placeAdhocComponent(
  doc: VerocadDocument,
  holes: readonly HoleRef[],
  options: { ref?: string; id?: string } = {},
): PlaceResult {
  if (holes.length === 0) {
    return { ok: false, error: 'An ad-hoc part needs at least one pin.' };
  }
  for (let index = 0; index < holes.length; index++) {
    const hole = holes[index];
    if (!isHoleInBounds(doc.board, hole)) {
      return {
        ok: false,
        error: `Cannot place ad-hoc part: pin ${index + 1} at strip ${hole.strip}, position ${hole.position} would fall outside the board.`,
      };
    }
  }

  const kind: ComponentKind = { type: 'adhoc' };
  const identity = resolvePlacementIdentity(doc, kind, options);
  if (!identity.ok) return identity;

  const component = buildAdhocComponent(holes, identity.ref, identity.id);
  return {
    ok: true,
    doc: { ...doc, components: [...doc.components, component] },
    component,
  };
}

/** Translate a component by a whole-hole offset, rejecting off-board moves. */
export function moveComponent(
  doc: VerocadDocument,
  componentId: string,
  ds: number,
  dp: number,
): EditResult {
  const component = findComponent(doc, componentId);
  if (!component) return { ok: false, error: 'Component not found.' };
  if (!Number.isInteger(ds) || !Number.isInteger(dp)) {
    return { ok: false, error: 'Move offset must be whole hole steps.' };
  }
  if (ds === 0 && dp === 0) return { ok: true, doc };

  const next = translateComponent(component, ds, dp);
  const outPin = firstOutOfBoundsPin(doc.board, next);
  if (outPin) {
    return {
      ok: false,
      error: `Cannot move ${component.ref}: pin ${pinRefOf(next, outPin)} would leave the board.`,
    };
  }
  return { ok: true, doc: replaceComponent(doc, componentId, () => next) };
}

function sameGeometry(a: Component, b: Component): boolean {
  if (
    a.body.strip !== b.body.strip ||
    a.body.position !== b.body.position ||
    a.body.width !== b.body.width ||
    a.body.height !== b.body.height
  ) {
    return false;
  }
  if (a.pins.length !== b.pins.length) return false;
  for (let i = 0; i < a.pins.length; i++) {
    const ha = a.pins[i].hole;
    const hb = b.pins[i].hole;
    if (ha.strip !== hb.strip || ha.position !== hb.position) return false;
    if (a.pins[i].name !== b.pins[i].name) return false;
  }
  return true;
}

/** Rotate a component 90° clockwise about pin 1, rejecting off-board results. */
export function rotateComponent(doc: VerocadDocument, componentId: string): EditResult {
  const component = findComponent(doc, componentId);
  if (!component) return { ok: false, error: 'Component not found.' };

  const next = rotateComponentAboutPin1(component);
  const outPin = firstOutOfBoundsPin(doc.board, next);
  if (outPin) {
    return {
      ok: false,
      error: `Cannot rotate ${component.ref}: pin ${pinRefOf(next, outPin)} would leave the board.`,
    };
  }
  if (sameGeometry(component, next)) return { ok: true, doc };
  return { ok: true, doc: replaceComponent(doc, componentId, () => next) };
}

/** Delete a component and remove all of its pinRefs from every net. */
export function deleteComponent(doc: VerocadDocument, componentId: string): EditResult {
  const component = findComponent(doc, componentId);
  if (!component) return { ok: false, error: 'Component not found.' };
  const removed = new Set<PinRef>(componentPinRefs(component));
  return {
    ok: true,
    doc: {
      ...doc,
      components: doc.components.filter((item) => item.id !== componentId),
      nets: removePinRefs(doc.nets, removed),
    },
  };
}

/**
 * Rename a component's reference. Validates (trimmed, non-empty, no ".", unique
 * across components) and atomically rewrites its pinRefs in every net in the
 * same edit. Terminals are referenced by their ref alone.
 */
export function renameComponentRef(
  doc: VerocadDocument,
  componentId: string,
  rawRef: string,
): EditResult {
  const component = findComponent(doc, componentId);
  if (!component) return { ok: false, error: 'Component not found.' };
  const checked = validateRefInput(doc, rawRef, componentId);
  if (!checked.ok) return checked;
  const newRef = checked.ref;
  if (newRef === component.ref) return { ok: true, doc };

  const mapping = new Map<PinRef, PinRef>();
  for (const pin of component.pins) {
    const from = pinRefOf(component, pin);
    const to = isTerminal(component) ? newRef : `${newRef}.${pin.name}`;
    if (from !== to) mapping.set(from, to);
  }
  const nets = rewritePinRefs(doc.nets, mapping);
  const updated: Component = { ...component, ref: newRef };
  return {
    ok: true,
    doc: {
      ...replaceComponent(doc, componentId, () => updated),
      nets,
    },
  };
}

/**
 * Rename one pin of a component. Validates (trimmed, non-empty, no ".",
 * unique within the component) and atomically rewrites that pin's pinRef in
 * every net. Terminal pin names do not change the terminal's pinRef.
 */
export function renamePin(
  doc: VerocadDocument,
  componentId: string,
  pinIndex: number,
  rawName: string,
): EditResult {
  const component = findComponent(doc, componentId);
  if (!component) return { ok: false, error: 'Component not found.' };
  if (!Number.isInteger(pinIndex) || pinIndex < 0 || pinIndex >= component.pins.length) {
    return { ok: false, error: 'Pin not found.' };
  }
  const checked = validatePinNameInput(component, pinIndex, rawName);
  if (!checked.ok) return checked;
  const newName = checked.name;
  const oldName = component.pins[pinIndex].name;
  if (newName === oldName) return { ok: true, doc };

  const mapping = new Map<PinRef, PinRef>();
  if (!isTerminal(component)) {
    mapping.set(`${component.ref}.${oldName}`, `${component.ref}.${newName}`);
  }
  const pins = component.pins.map((pin, index) =>
    index === pinIndex ? { ...pin, name: newName } : pin,
  );
  const nets = rewritePinRefs(doc.nets, mapping);
  const updated: Component = { ...component, pins };
  return {
    ok: true,
    doc: {
      ...replaceComponent(doc, componentId, () => updated),
      nets,
    },
  };
}

/**
 * Set or clear (undefined) a component's body colour override. Colours are
 * six-digit hex strings like "#cc3344".
 */
export function setComponentColour(
  doc: VerocadDocument,
  componentId: string,
  colour: string | undefined,
): EditResult {
  const component = findComponent(doc, componentId);
  if (!component) return { ok: false, error: 'Component not found.' };

  if (colour === undefined) {
    if (component.colour === undefined) return { ok: true, doc };
    return {
      ok: true,
      doc: replaceComponent(doc, componentId, (current) => {
        const updated: Component = { ...current };
        delete updated.colour;
        return updated;
      }),
    };
  }

  if (!COLOUR_PATTERN.test(colour)) {
    return { ok: false, error: 'Colour must be a six-digit hex value like #475569.' };
  }
  if (component.colour === colour) return { ok: true, doc };
  return {
    ok: true,
    doc: replaceComponent(doc, componentId, (current) => ({ ...current, colour })),
  };
}

function roundMargin(value: number): number {
  const rounded = Number(value.toFixed(4));
  return Object.is(rounded, -0) ? 0 : rounded;
}

/**
 * Set the extra body margins (in hole units) around an ad-hoc part's pins.
 * Margins must be finite and leave a positive body width and height; negative
 * values shrink the body inside the pin bounds so pins can extend out of its
 * sides. All-zero clears the override so the body returns to its auto-fitted
 * size.
 */
export function setAdhocBodyMargins(
  doc: VerocadDocument,
  componentId: string,
  margins: BodyMargins,
): EditResult {
  const component = findComponent(doc, componentId);
  if (!component) return { ok: false, error: 'Component not found.' };
  if (component.kind.type !== 'adhoc') {
    return { ok: false, error: 'Body margins can only be edited on an ad-hoc part.' };
  }

  const rawValues = [
    margins.stripLow,
    margins.stripHigh,
    margins.positionLow,
    margins.positionHigh,
  ];
  if (rawValues.some((value) => typeof value !== 'number' || !Number.isFinite(value))) {
    return { ok: false, error: 'Body margins must be finite numbers.' };
  }
  const next: BodyMargins = {
    stripLow: roundMargin(margins.stripLow),
    stripHigh: roundMargin(margins.stripHigh),
    positionLow: roundMargin(margins.positionLow),
    positionHigh: roundMargin(margins.positionHigh),
  };
  const current = getAdhocBodyMargins(component.kind);
  if (
    current.stripLow === next.stripLow &&
    current.stripHigh === next.stripHigh &&
    current.positionLow === next.positionLow &&
    current.positionHigh === next.positionHigh
  ) {
    return { ok: true, doc };
  }

  const allZero =
    next.stripLow === 0 &&
    next.stripHigh === 0 &&
    next.positionLow === 0 &&
    next.positionHigh === 0;
  const kind: ComponentKind = allZero ? { type: 'adhoc' } : { type: 'adhoc', bodyMargins: next };
  const body = deriveBody(kind, component.pins);
  if (body.width <= 0 || body.height <= 0) {
    return { ok: false, error: 'Body margins must leave a positive body width and height.' };
  }
  const updated: Component = {
    ...component,
    kind,
    body,
  };
  return { ok: true, doc: replaceComponent(doc, componentId, () => updated) };
}
