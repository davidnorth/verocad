import { describe, expect, it } from 'vitest';
import { createEmptyDocument } from './document';
import { createDemoDocument } from './demo';
import {
  deleteComponent,
  moveComponent,
  placeComponent,
  renameComponentRef,
  renamePin,
  rotateComponent,
  setComponentColour,
  type PlaceResult,
} from './components';
import type { Component, VerocadDocument } from './types';

function placeOk(
  doc: VerocadDocument,
  kind: Parameters<typeof placeComponent>[1],
  anchor: { strip: number; position: number },
  options?: Parameters<typeof placeComponent>[3],
): PlaceResult & { ok: true } {
  const result = placeComponent(doc, kind, anchor, options);
  if (!result.ok) throw new Error(`Placement failed: ${result.error}`);
  return result;
}

function baseDoc(): VerocadDocument {
  return createEmptyDocument({ strips: 10, holesPerStrip: 20 });
}

/** A 10×20 board with an 8-pin DIP placed at (1,4) with id c1, ref U1. */
function docWithDip(): VerocadDocument {
  const placed = placeOk(
    baseDoc(),
    { type: 'dip', pinCount: 8 },
    { strip: 1, position: 4 },
    { id: 'c1' },
  );
  return {
    ...placed.doc,
    nets: [
      { id: 'n1', name: 'VCC', pins: ['U1.1', 'J1.1'] },
      { id: 'n2', name: 'GND', pins: ['U1.2'] },
      { id: 'n3', name: 'SPARE', pins: [] },
    ],
  };
}

function docWithDipAndTerminal(): VerocadDocument {
  const doc = docWithDip();
  const placed = placeOk(doc, { type: 'terminal' }, { strip: 0, position: 2 }, { id: 'c2' });
  return {
    ...placed.doc,
    nets: [
      { id: 'n1', name: 'VCC', pins: ['U1.1', 'T1', 'J1.1'] },
      { id: 'n2', name: 'GND', pins: ['U1.2'] },
      { id: 'n3', name: 'SPARE', pins: [] },
    ],
  };
}

describe('placeComponent', () => {
  it('generates an id that does not collide with fixture ids such as c1..c8', () => {
    const demo = createDemoDocument();
    const result = placeOk(demo, { type: 'terminal' }, { strip: 0, position: 0 });
    expect(demo.components.some((component) => component.id === result.component.id)).toBe(false);
    expect(result.component.id).toMatch(/^c\d+$/);
    expect(result.component.ref).toBe('T1');
    expect(result.doc.components).toHaveLength(demo.components.length + 1);
  });

  it('places a library part anchored at pin 1 with an auto ref and body', () => {
    const doc = baseDoc();
    const result = placeOk(doc, { type: 'dip', pinCount: 8 }, { strip: 1, position: 4 }, { id: 'c1' });
    expect(result.doc).not.toBe(doc);
    expect(doc.components).toEqual([]);
    expect(result.component.id).toBe('c1');
    expect(result.component.ref).toBe('U1');
    expect(result.component.kind).toEqual({ type: 'dip', pinCount: 8 });
    expect(result.component.pins[0]).toEqual({ name: '1', hole: { strip: 1, position: 4 } });
    expect(result.component.pins[7]).toEqual({ name: '8', hole: { strip: 4, position: 4 } });
    expect(result.component.body).toEqual({ strip: 0.35, position: 3.35, width: 4.3, height: 4.3 });
    expect(result.doc.components).toEqual([result.component]);
  });

  it('assigns sequential auto refs per prefix across placements', () => {
    let doc = baseDoc();
    const dip1 = placeOk(doc, { type: 'dip', pinCount: 8 }, { strip: 0, position: 0 });
    expect(dip1.component.ref).toBe('U1');
    doc = dip1.doc;
    const dip2 = placeOk(doc, { type: 'dip', pinCount: 14 }, { strip: 4, position: 0 });
    expect(dip2.component.ref).toBe('U2');
    doc = dip2.doc;
    const h1 = placeOk(doc, { type: 'header-1x', pinCount: 4 }, { strip: 6, position: 0 });
    expect(h1.component.ref).toBe('J1');
    doc = h1.doc;
    const h2 = placeOk(doc, { type: 'header-2x', pinCount: 10 }, { strip: 7, position: 0 });
    expect(h2.component.ref).toBe('J2');
    doc = h2.doc;
    const term = placeOk(doc, { type: 'terminal' }, { strip: 0, position: 10 });
    expect(term.component.ref).toBe('T1');
    doc = term.doc;
    const q = placeOk(doc, { type: 'to92' }, { strip: 0, position: 12 });
    expect(q.component.ref).toBe('Q1');
    doc = q.doc;
    expect(doc.components.map((component) => component.ref)).toEqual([
      'U1',
      'U2',
      'J1',
      'J2',
      'T1',
      'Q1',
    ]);
  });

  it('uses unique generated ids when none is supplied', () => {
    const doc = baseDoc();
    const a = placeOk(doc, { type: 'terminal' }, { strip: 0, position: 0 });
    const b = placeOk(a.doc, { type: 'terminal' }, { strip: 0, position: 1 });
    expect(a.component.id).toMatch(/^c\d+$/);
    expect(b.component.id).toMatch(/^c\d+$/);
    expect(a.component.id).not.toBe(b.component.id);
  });

  it('rejects placements whose pins would leave the board, naming the pin', () => {
    const doc = baseDoc();
    const result = placeComponent(doc, { type: 'dip', pinCount: 8 }, { strip: 8, position: 1 });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toContain('Cannot place DIP-8 at strip 8, position 1');
      expect(result.error).toContain('pin U1.5 would fall outside the board');
    }

    const header = placeComponent(doc, { type: 'header-1x', pinCount: 4 }, { strip: 2, position: 18 });
    expect(header.ok).toBe(false);
    if (!header.ok) {
      expect(header.error).toContain('pin J1.3 would fall outside the board');
    }

    const header2 = placeComponent(doc, { type: 'header-2x', pinCount: 4 }, { strip: 9, position: 0 });
    expect(header2.ok).toBe(false);
    if (!header2.ok) {
      expect(header2.error).toContain('pin J1.2 would fall outside the board');
    }

    const to92 = placeComponent(doc, { type: 'to92' }, { strip: 8, position: 0 });
    expect(to92.ok).toBe(false);
    if (!to92.ok) expect(to92.error).toContain('pin Q1.3 would fall outside the board');
  });

  it('rejects invalid kinds, out-of-bounds anchors, duplicate refs and duplicate ids', () => {
    const doc = docWithDip();
    const badKind = placeComponent(doc, { type: 'dip', pinCount: 5 }, { strip: 0, position: 0 });
    expect(badKind.ok).toBe(false);
    if (!badKind.ok) expect(badKind.error).toMatch(/even whole number from 4 to 28/);

    const offAnchor = placeComponent(doc, { type: 'terminal' }, { strip: -1, position: 0 });
    expect(offAnchor.ok).toBe(false);
    if (!offAnchor.ok) expect(offAnchor.error).toContain('Anchor hole is outside the board');

    const dupRef = placeComponent(
      doc,
      { type: 'terminal' },
      { strip: 0, position: 0 },
      { ref: 'U1' },
    );
    expect(dupRef.ok).toBe(false);
    if (!dupRef.ok) expect(dupRef.error).toContain('Reference "U1" is already in use');

    const dupId = placeComponent(
      doc,
      { type: 'terminal' },
      { strip: 0, position: 0 },
      { id: 'c1' },
    );
    expect(dupId.ok).toBe(false);
    if (!dupId.ok) expect(dupId.error).toContain('Component id is already in use');

    const trimmedRef = placeOk(
      doc,
      { type: 'terminal' },
      { strip: 0, position: 0 },
      { ref: '  B+  ' },
    );
    expect(trimmedRef.component.ref).toBe('B+');
  });
});

describe('moveComponent', () => {
  it('translates pins and body by whole-hole offsets in one edit', () => {
    const doc = docWithDip();
    const result = moveComponent(doc, 'c1', 2, -1);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.doc).not.toBe(doc);
    const moved = result.doc.components[0];
    expect(moved.pins[0].hole).toEqual({ strip: 3, position: 3 });
    expect(moved.pins[7].hole).toEqual({ strip: 6, position: 3 });
    expect(moved.body).toEqual({ strip: 2.35, position: 2.35, width: 4.3, height: 4.3 });
    expect(result.doc.nets).toBe(doc.nets);
    // Original untouched.
    expect(doc.components[0].pins[0].hole).toEqual({ strip: 1, position: 4 });
  });

  it('treats a zero offset as a no-op and rejects non-integer offsets', () => {
    const doc = docWithDip();
    const zero = moveComponent(doc, 'c1', 0, 0);
    expect(zero).toEqual({ ok: true, doc });
    if (zero.ok) expect(zero.doc).toBe(doc);

    const fractional = moveComponent(doc, 'c1', 0.5, 0);
    expect(fractional.ok).toBe(false);
    if (!fractional.ok) expect(fractional.error).toContain('whole hole steps');
  });

  it('rejects moves that would take any pin off the board with a visible message', () => {
    const doc = docWithDip();
    const right = moveComponent(doc, 'c1', 6, 0);
    expect(right.ok).toBe(false);
    if (!right.ok) {
      expect(right.error).toBe('Cannot move U1: pin U1.5 would leave the board.');
    }

    const up = moveComponent(doc, 'c1', -2, 0);
    expect(up.ok).toBe(false);
    if (!up.ok) {
      expect(up.error).toBe('Cannot move U1: pin U1.1 would leave the board.');
    }

    const left = moveComponent(doc, 'c1', 0, -5);
    expect(left.ok).toBe(false);
    if (!left.ok) expect(left.error).toBe('Cannot move U1: pin U1.1 would leave the board.');
  });

  it('reports a missing component', () => {
    const result = moveComponent(docWithDip(), 'nope', 1, 0);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain('Component not found');
  });
});

describe('rotateComponent', () => {
  it('rotates 90° clockwise about pin 1 and recomputes the body', () => {
    const doc = docWithDip();
    const result = rotateComponent(doc, 'c1');
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const rotated = result.doc.components[0];
    expect(rotated.pins.map((pin) => [pin.name, pin.hole.strip, pin.hole.position])).toEqual([
      ['1', 1, 4],
      ['2', 2, 4],
      ['3', 3, 4],
      ['4', 4, 4],
      ['5', 4, 1],
      ['6', 3, 1],
      ['7', 2, 1],
      ['8', 1, 1],
    ]);
    expect(rotated.body).toEqual({ strip: 0.35, position: 0.35, width: 4.3, height: 4.3 });
    // Nets keyed by pinRef are unaffected by rotation.
    expect(result.doc.nets).toBe(doc.nets);
    expect(doc.components[0].pins[1].hole).toEqual({ strip: 1, position: 5 });
  });

  it('returns to the original geometry after four rotations', () => {
    // Anchor well inside the 10×20 board so all four orientations fit.
    let doc = placeOk(
      baseDoc(),
      { type: 'dip', pinCount: 8 },
      { strip: 3, position: 4 },
      { id: 'c1' },
    ).doc;
    const original = doc.components[0];
    for (let i = 0; i < 4; i++) {
      const result = rotateComponent(doc, 'c1');
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      doc = result.doc;
    }
    expect(doc.components[0].pins).toEqual(original.pins);
    expect(doc.components[0].body).toEqual(original.body);
  });

  it('rejects rotations that would take any pin off the board', () => {
    // Header along strip 7 rotates into strips 7..10, off a 10-strip board.
    const headerDoc = placeOk(
      baseDoc(),
      { type: 'header-1x', pinCount: 4 },
      { strip: 7, position: 0 },
      { id: 'c9' },
    ).doc;
    const result = rotateComponent(headerDoc, 'c9');
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toBe('Cannot rotate J1: pin J1.4 would leave the board.');
    }

    // DIP anchored too close to position 0 rotates pin 5 to position -2.
    const tightDoc = placeOk(
      baseDoc(),
      { type: 'dip', pinCount: 8 },
      { strip: 1, position: 1 },
      { id: 'c8' },
    ).doc;
    const negative = rotateComponent(tightDoc, 'c8');
    expect(negative.ok).toBe(false);
    if (!negative.ok) {
      expect(negative.error).toBe('Cannot rotate U1: pin U1.5 would leave the board.');
    }
  });

  it('treats rotating a terminal as a no-op and reports missing components', () => {
    const placed = placeOk(
      baseDoc(),
      { type: 'terminal' },
      { strip: 0, position: 2 },
      { id: 'c2' },
    );
    const result = rotateComponent(placed.doc, 'c2');
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.doc).toBe(placed.doc);

    const missing = rotateComponent(placed.doc, 'nope');
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.error).toContain('Component not found');
  });
});

describe('deleteComponent', () => {
  it('removes the component and cleans its pinRefs from every net', () => {
    const doc = docWithDipAndTerminal();
    const result = deleteComponent(doc, 'c1');
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.doc.components.map((component) => component.id)).toEqual(['c2']);
    expect(result.doc.nets).toEqual([
      { id: 'n1', name: 'VCC', pins: ['T1', 'J1.1'] },
      { id: 'n2', name: 'GND', pins: [] },
      { id: 'n3', name: 'SPARE', pins: [] },
    ]);
    // Original untouched.
    expect(doc.components).toHaveLength(2);
    expect(doc.nets[0].pins).toEqual(['U1.1', 'T1', 'J1.1']);
  });

  it('removes a terminal by its bare ref from nets', () => {
    const doc = docWithDipAndTerminal();
    const result = deleteComponent(doc, 'c2');
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.doc.components.map((component) => component.ref)).toEqual(['U1']);
    expect(result.doc.nets[0].pins).toEqual(['U1.1', 'J1.1']);
  });

  it('reports a missing component', () => {
    const result = deleteComponent(docWithDip(), 'nope');
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain('Component not found');
  });
});

describe('renameComponentRef', () => {
  it('rewrites every net pinRef atomically when a non-terminal ref is renamed', () => {
    const doc = docWithDip();
    const result = renameComponentRef(doc, 'c1', 'U7');
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.doc).not.toBe(doc);
    expect(result.doc.components[0].ref).toBe('U7');
    expect(result.doc.nets).toEqual([
      { id: 'n1', name: 'VCC', pins: ['U7.1', 'J1.1'] },
      { id: 'n2', name: 'GND', pins: ['U7.2'] },
      { id: 'n3', name: 'SPARE', pins: [] },
    ]);
    // Original doc and nets untouched.
    expect(doc.components[0].ref).toBe('U1');
    expect(doc.nets[0].pins).toEqual(['U1.1', 'J1.1']);
  });

  it('rewrites the bare ref when a terminal is renamed', () => {
    const doc = docWithDipAndTerminal();
    const result = renameComponentRef(doc, 'c2', 'B+');
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.doc.components[1].ref).toBe('B+');
    expect(result.doc.nets[0].pins).toEqual(['U1.1', 'B+', 'J1.1']);
  });

  it('trims input and treats a rename to the same ref as a no-op', () => {
    const doc = docWithDip();
    const trimmed = renameComponentRef(doc, 'c1', '  U7  ');
    expect(trimmed.ok).toBe(true);
    if (trimmed.ok) expect(trimmed.doc.components[0].ref).toBe('U7');

    const same = renameComponentRef(doc, 'c1', '  U1  ');
    expect(same.ok).toBe(true);
    if (same.ok) expect(same.doc).toBe(doc);
  });

  it('rejects empty, dotted and duplicate refs with visible messages', () => {
    const doc = docWithDipAndTerminal();
    const empty = renameComponentRef(doc, 'c1', '   ');
    expect(empty.ok).toBe(false);
    if (!empty.ok) expect(empty.error).toBe('Reference must not be empty.');

    const dotted = renameComponentRef(doc, 'c1', 'U.1');
    expect(dotted.ok).toBe(false);
    if (!dotted.ok) expect(dotted.error).toContain('must not contain a "."');

    const duplicate = renameComponentRef(doc, 'c1', 'T1');
    expect(duplicate.ok).toBe(false);
    if (!duplicate.ok) expect(duplicate.error).toBe('Reference "T1" is already in use.');
  });

  it('reports a missing component', () => {
    const result = renameComponentRef(docWithDip(), 'nope', 'U2');
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain('Component not found');
  });

  it('accepts very long references and rewrites nets atomically', () => {
    const doc = docWithDip();
    const longRef = `U${'LONGREF'.repeat(20)}`;
    const result = renameComponentRef(doc, 'c1', longRef);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.doc.components[0].ref).toBe(longRef);
    expect(result.doc.nets[0].pins).toEqual([`${longRef}.1`, 'J1.1']);
    expect(result.doc.nets[1].pins).toEqual([`${longRef}.2`]);
    // Still a valid document for persistence round-trips.
    expect(JSON.stringify(result.doc).length).toBeGreaterThan(longRef.length);
  });
});

describe('renamePin', () => {
  it('rewrites only that pinRef in nets and keeps pin order', () => {
    const doc = docWithDip();
    const result = renamePin(doc, 'c1', 0, 'A');
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.doc.components[0].pins[0].name).toBe('A');
    expect(result.doc.components[0].pins[1].name).toBe('2');
    expect(result.doc.nets).toEqual([
      { id: 'n1', name: 'VCC', pins: ['U1.A', 'J1.1'] },
      { id: 'n2', name: 'GND', pins: ['U1.2'] },
      { id: 'n3', name: 'SPARE', pins: [] },
    ]);
    // Original untouched.
    expect(doc.components[0].pins[0].name).toBe('1');
    expect(doc.nets[0].pins).toEqual(['U1.1', 'J1.1']);
  });

  it('trims input and treats the same name as a no-op', () => {
    const doc = docWithDip();
    const trimmed = renamePin(doc, 'c1', 1, '  K  ');
    expect(trimmed.ok).toBe(true);
    if (trimmed.ok) expect(trimmed.doc.components[0].pins[1].name).toBe('K');

    const same = renamePin(doc, 'c1', 1, ' 2 ');
    expect(same.ok).toBe(true);
    if (same.ok) expect(same.doc).toBe(doc);
  });

  it('rejects empty, dotted, duplicate and missing pins with messages', () => {
    const doc = docWithDip();
    const empty = renamePin(doc, 'c1', 0, '');
    expect(empty.ok).toBe(false);
    if (!empty.ok) expect(empty.error).toBe('Pin name must not be empty.');

    const dotted = renamePin(doc, 'c1', 0, 'A.1');
    expect(dotted.ok).toBe(false);
    if (!dotted.ok) expect(dotted.error).toContain('must not contain a "."');

    const duplicate = renamePin(doc, 'c1', 0, '2');
    expect(duplicate.ok).toBe(false);
    if (!duplicate.ok) expect(duplicate.error).toBe('Pin name "2" is already used on U1.');

    const missing = renamePin(doc, 'c1', 99, 'Z');
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.error).toContain('Pin not found');
  });

  it('renames terminal pin names without changing net references', () => {
    const doc = docWithDipAndTerminal();
    const result = renamePin(doc, 'c2', 0, 'anode');
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.doc.components[1].pins[0].name).toBe('anode');
    // Terminal pinRef is its ref alone, so nets keep "T1".
    expect(result.doc.nets[0].pins).toEqual(['U1.1', 'T1', 'J1.1']);
  });
});

describe('setComponentColour', () => {
  it('sets a hex body colour override and resets it to the default', () => {
    const doc = docWithDip();
    const set = setComponentColour(doc, 'c1', '#123456');
    expect(set.ok).toBe(true);
    if (!set.ok) return;
    expect(set.doc.components[0].colour).toBe('#123456');
    expect(doc.components[0].colour).toBeUndefined();

    const reset = setComponentColour(set.doc, 'c1', undefined);
    expect(reset.ok).toBe(true);
    if (!reset.ok) return;
    expect('colour' in reset.doc.components[0]).toBe(false);
  });

  it('treats setting the same colour or resetting an unset colour as no-ops', () => {
    const doc = docWithDip();
    const unset = setComponentColour(doc, 'c1', undefined);
    expect(unset.ok).toBe(true);
    if (unset.ok) expect(unset.doc).toBe(doc);

    const set = setComponentColour(doc, 'c1', '#aabbcc');
    expect(set.ok).toBe(true);
    if (!set.ok) return;
    const same = setComponentColour(set.doc, 'c1', '#aabbcc');
    expect(same.ok).toBe(true);
    if (same.ok) expect(same.doc).toBe(set.doc);
  });

  it('rejects malformed colours and missing components', () => {
    const doc = docWithDip();
    for (const bad of ['red', '#12345', '#1234567', '#gggggg', '']) {
      const result = setComponentColour(doc, 'c1', bad);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error).toContain('six-digit hex');
    }
    const missing = setComponentColour(doc, 'nope', '#123456');
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.error).toContain('Component not found');
  });
});

describe('combined pinRef bookkeeping', () => {
  it('keeps nets consistent across rename ref, rename pin and delete', () => {
    let doc = docWithDip();
    const renamedRef = renameComponentRef(doc, 'c1', 'U9');
    expect(renamedRef.ok).toBe(true);
    if (!renamedRef.ok) return;
    doc = renamedRef.doc;

    const renamedPin = renamePin(doc, 'c1', 0, 'VCC');
    expect(renamedPin.ok).toBe(true);
    if (!renamedPin.ok) return;
    doc = renamedPin.doc;
    expect(doc.nets[0].pins).toEqual(['U9.VCC', 'J1.1']);
    expect(doc.nets[1].pins).toEqual(['U9.2']);

    const deleted = deleteComponent(doc, 'c1');
    expect(deleted.ok).toBe(true);
    if (!deleted.ok) return;
    expect(deleted.doc.components).toEqual([]);
    expect(deleted.doc.nets).toEqual([
      { id: 'n1', name: 'VCC', pins: ['J1.1'] },
      { id: 'n2', name: 'GND', pins: [] },
      { id: 'n3', name: 'SPARE', pins: [] },
    ]);
    // No stale pinRefs remain anywhere.
    const remaining = deleted.doc.nets.flatMap((net) => net.pins);
    expect(remaining.every((pinRef) => !pinRef.startsWith('U1.') && !pinRef.startsWith('U9.'))).toBe(true);
  });

  it('does not mutate component objects shared with the previous document', () => {
    const doc = docWithDip();
    const originalComponent: Component = doc.components[0];
    const result = renameComponentRef(doc, 'c1', 'U9');
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(originalComponent.ref).toBe('U1');
    expect(result.doc.components[0]).not.toBe(originalComponent);
  });
});
