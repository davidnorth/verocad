import { describe, expect, it } from 'vitest';
import { createEmptyDocument } from './document';
import { createDemoDocument } from './demo';
import { buildAdhocComponent, getAdhocBodyMargins } from './library';
import {
  moveComponent,
  placeAdhocComponent,
  rotateComponent,
  setAdhocBodyMargins,
} from './components';
import type { VerocadDocument } from './types';

function baseDoc(): VerocadDocument {
  return createEmptyDocument({ strips: 12, holesPerStrip: 20 });
}

describe('buildAdhocComponent', () => {
  it('numbers pins in click order and fits the body to the pin bounds', () => {
    const component = buildAdhocComponent(
      [
        { strip: 9, position: 12 },
        { strip: 12, position: 12 },
      ],
      'X1',
      'c1',
    );
    expect(component.kind).toEqual({ type: 'adhoc' });
    expect(component.ref).toBe('X1');
    expect(component.pins).toEqual([
      { name: '1', hole: { strip: 9, position: 12 } },
      { name: '2', hole: { strip: 12, position: 12 } },
    ]);
    // Ad-hoc margins: 0.65 strips each side, 0.45 positions each side.
    expect(component.body).toEqual({
      strip: 8.35,
      position: 11.55,
      width: 0.9,
      height: 4.3,
    });
  });

  it('handles a single pin and widely spread multi-pin bounds', () => {
    const single = buildAdhocComponent([{ strip: 3, position: 5 }], 'X1', 'c1');
    expect(single.pins).toEqual([{ name: '1', hole: { strip: 3, position: 5 } }]);
    expect(single.body).toEqual({ strip: 2.35, position: 4.55, width: 0.9, height: 1.3 });

    const spread = buildAdhocComponent(
      [
        { strip: 1, position: 3 },
        { strip: 5, position: 3 },
        { strip: 5, position: 1 },
        { strip: 1, position: 1 },
      ],
      'X2',
      'c2',
    );
    expect(spread.pins.map((pin) => pin.name)).toEqual(['1', '2', '3', '4']);
    expect(spread.body).toEqual({
      strip: 0.35,
      position: 0.55,
      width: 2.9,
      height: 5.3,
    });
  });
});

describe('placeAdhocComponent', () => {
  it('places a part with pins in click order, auto ref X{n} and an auto-fitted body', () => {
    const doc = baseDoc();
    const result = placeAdhocComponent(doc, [
      { strip: 2, position: 4 },
      { strip: 7, position: 4 },
    ]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(doc.components).toEqual([]);
    expect(result.doc.components).toEqual([result.component]);
    expect(result.component.ref).toBe('X1');
    expect(result.component.id).toMatch(/^c\d+$/);
    expect(result.component.pins).toEqual([
      { name: '1', hole: { strip: 2, position: 4 } },
      { name: '2', hole: { strip: 7, position: 4 } },
    ]);
    expect(result.component.body).toEqual({
      strip: 1.35,
      position: 3.55,
      width: 0.9,
      height: 6.3,
    });
  });

  it('auto-assigns sequential ad-hoc refs and avoids fixture ids and refs', () => {
    const demo = createDemoDocument();
    const first = placeAdhocComponent(demo, [{ strip: 0, position: 0 }]);
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(first.component.ref).toBe('X2');
    expect(demo.components.some((component) => component.id === first.component.id)).toBe(false);

    const second = placeAdhocComponent(first.doc, [
      { strip: 1, position: 1 },
      { strip: 2, position: 2 },
    ]);
    expect(second.ok).toBe(true);
    if (!second.ok) return;
    expect(second.component.ref).toBe('X3');
  });

  it('accepts a custom trimmed ref and validates duplicate/dotted refs and ids', () => {
    const doc = baseDoc();
    const custom = placeAdhocComponent(doc, [{ strip: 0, position: 0 }], { ref: '  LED1  ' });
    expect(custom.ok).toBe(true);
    if (!custom.ok) return;
    expect(custom.component.ref).toBe('LED1');

    const dotted = placeAdhocComponent(custom.doc, [{ strip: 1, position: 1 }], { ref: 'A.1' });
    expect(dotted.ok).toBe(false);
    if (!dotted.ok) expect(dotted.error).toContain('must not contain a "."');

    const duplicateRef = placeAdhocComponent(custom.doc, [{ strip: 1, position: 1 }], {
      ref: 'LED1',
    });
    expect(duplicateRef.ok).toBe(false);
    if (!duplicateRef.ok) expect(duplicateRef.error).toContain('already in use');

    const duplicateId = placeAdhocComponent(custom.doc, [{ strip: 1, position: 1 }], {
      id: custom.component.id,
    });
    expect(duplicateId.ok).toBe(false);
    if (!duplicateId.ok) expect(duplicateId.error).toContain('Component id is already in use');
  });

  it('rejects an empty draft and any off-board pin with a visible message', () => {
    const doc = baseDoc();
    const empty = placeAdhocComponent(doc, []);
    expect(empty.ok).toBe(false);
    if (!empty.ok) expect(empty.error).toContain('at least one pin');

    const offBoard = placeAdhocComponent(doc, [
      { strip: 1, position: 1 },
      { strip: 12, position: 1 },
    ]);
    expect(offBoard.ok).toBe(false);
    if (!offBoard.ok) {
      expect(offBoard.error).toContain('pin 2');
      expect(offBoard.error).toContain('would fall outside the board');
    }
    expect(doc.components).toEqual([]);
  });

  it('keeps the body auto-fitted through move and rotate', () => {
    const placed = placeAdhocComponent(baseDoc(), [
      { strip: 2, position: 4 },
      { strip: 7, position: 4 },
    ]);
    expect(placed.ok).toBe(true);
    if (!placed.ok) return;

    const moved = moveComponent(placed.doc, placed.component.id, 1, 2);
    expect(moved.ok).toBe(true);
    if (!moved.ok) return;
    expect(moved.doc.components[0].body).toEqual({
      strip: 2.35,
      position: 5.55,
      width: 0.9,
      height: 6.3,
    });

    const rotated = rotateComponent(moved.doc, placed.component.id);
    expect(rotated.ok).toBe(true);
    if (!rotated.ok) return;
    const component = rotated.doc.components[0];
    // Pin 1 stays at (3, 6); the other pin swings from (8, 6) to (3, 1).
    expect(component.pins).toEqual([
      { name: '1', hole: { strip: 3, position: 6 } },
      { name: '2', hole: { strip: 3, position: 1 } },
    ]);
    expect(component.body).toEqual({
      strip: 2.35,
      position: 0.55,
      width: 5.9,
      height: 1.3,
    });
  });
});

describe('setAdhocBodyMargins', () => {
  function placed() {
    const result = placeAdhocComponent(baseDoc(), [
      { strip: 2, position: 4 },
      { strip: 7, position: 4 },
    ]);
    if (!result.ok) throw new Error(result.error);
    return result;
  }

  it('expands the body beyond the pin bounds and clears back to auto-fit', () => {
    const { doc, component } = placed();
    const expanded = setAdhocBodyMargins(doc, component.id, {
      stripLow: 1,
      stripHigh: 2,
      positionLow: 0.5,
      positionHigh: 1.5,
    });
    expect(expanded.ok).toBe(true);
    if (!expanded.ok) return;
    const updated = expanded.doc.components[0];
    expect(updated.kind).toEqual({
      type: 'adhoc',
      bodyMargins: { stripLow: 1, stripHigh: 2, positionLow: 0.5, positionHigh: 1.5 },
    });
    expect(getAdhocBodyMargins(updated.kind)).toEqual({
      stripLow: 1,
      stripHigh: 2,
      positionLow: 0.5,
      positionHigh: 1.5,
    });
    expect(updated.body).toEqual({
      strip: 0.35,
      position: 3.05,
      width: 2.9,
      height: 9.3,
    });

    const cleared = setAdhocBodyMargins(expanded.doc, component.id, {
      stripLow: 0,
      stripHigh: 0,
      positionLow: 0,
      positionHigh: 0,
    });
    expect(cleared.ok).toBe(true);
    if (!cleared.ok) return;
    expect(cleared.doc.components[0].kind).toEqual({ type: 'adhoc' });
    expect(cleared.doc.components[0].body).toEqual(component.body);
  });

  it('keeps margins through moves and rotates them with the part', () => {
    const { doc, component } = placed();
    const expanded = setAdhocBodyMargins(doc, component.id, {
      stripLow: 1,
      stripHigh: 2,
      positionLow: 0.5,
      positionHigh: 1.5,
    });
    if (!expanded.ok) throw new Error(expanded.error);

    const moved = moveComponent(expanded.doc, component.id, 1, 2);
    expect(moved.ok).toBe(true);
    if (!moved.ok) return;
    expect(moved.doc.components[0].kind).toEqual(expanded.doc.components[0].kind);
    expect(moved.doc.components[0].body).toEqual({
      strip: 1.35,
      position: 5.05,
      width: 2.9,
      height: 9.3,
    });

    const rotated = rotateComponent(moved.doc, component.id);
    expect(rotated.ok).toBe(true);
    if (!rotated.ok) return;
    const rotatedComponent = rotated.doc.components[0];
    // Old position sides become new strip sides; old strip sides become the
    // opposite new position sides.
    expect(rotatedComponent.kind).toEqual({
      type: 'adhoc',
      bodyMargins: { stripLow: 0.5, stripHigh: 1.5, positionLow: 2, positionHigh: 1 },
    });
    expect(rotatedComponent.pins.map((pin) => pin.hole)).toEqual([
      { strip: 3, position: 6 },
      { strip: 3, position: 1 },
    ]);
    expect(rotatedComponent.body).toEqual({
      strip: 1.85,
      position: -1.45,
      width: 8.9,
      height: 3.3,
    });
  });

  it('allows negative margins to shrink the body inside the pin bounds', () => {
    const { doc, component } = placed();
    const shrunk = setAdhocBodyMargins(doc, component.id, {
      stripLow: -1,
      stripHigh: -2,
      positionLow: -0.2,
      positionHigh: -0.2,
    });
    expect(shrunk.ok).toBe(true);
    if (!shrunk.ok) return;
    const updated = shrunk.doc.components[0];
    expect(updated.kind).toEqual({
      type: 'adhoc',
      bodyMargins: { stripLow: -1, stripHigh: -2, positionLow: -0.2, positionHigh: -0.2 },
    });
    expect(updated.body).toEqual({
      strip: 2.35,
      position: 3.75,
      width: 0.5,
      height: 3.3,
    });
    // Both pins now extend beyond the body's strip edges.
    expect(updated.pins[0].hole.strip).toBeLessThan(updated.body.strip);
    expect(updated.pins[1].hole.strip).toBeGreaterThan(updated.body.strip + updated.body.height);
  });

  it('rejects non-finite, body-collapsing margins, non-ad-hoc parts and no-ops', () => {
    const { doc, component } = placed();
    const nan = setAdhocBodyMargins(doc, component.id, {
      stripLow: Number.NaN,
      stripHigh: 0,
      positionLow: 0,
      positionHigh: 0,
    });
    expect(nan.ok).toBe(false);
    if (!nan.ok) expect(nan.error).toMatch(/finite numbers/);

    const collapsed = setAdhocBodyMargins(doc, component.id, {
      stripLow: 0,
      stripHigh: 0,
      positionLow: -0.45,
      positionHigh: -0.45,
    });
    expect(collapsed.ok).toBe(false);
    if (!collapsed.ok) expect(collapsed.error).toMatch(/positive body width and height/);

    const zero = setAdhocBodyMargins(doc, component.id, {
      stripLow: 0,
      stripHigh: 0,
      positionLow: 0,
      positionHigh: 0,
    });
    expect(zero.ok).toBe(true);
    if (zero.ok) expect(zero.doc).toBe(doc);

    const library = buildAdhocComponent([{ strip: 1, position: 1 }], 'X1', 'c1');
    const nonAdhocDoc: VerocadDocument = {
      ...doc,
      components: [
        {
          ...library,
          kind: { type: 'terminal' },
          pins: [{ name: '1', hole: { strip: 1, position: 1 } }],
        },
      ],
    };
    const nonAdhoc = setAdhocBodyMargins(nonAdhocDoc, 'c1', {
      stripLow: 1,
      stripHigh: 0,
      positionLow: 0,
      positionHigh: 0,
    });
    expect(nonAdhoc.ok).toBe(false);
    if (!nonAdhoc.ok) expect(nonAdhoc.error).toMatch(/ad-hoc/);
  });
});
