import { describe, expect, it } from 'vitest';
import { createEmptyDocument } from './document';
import { createDemoDocument } from './demo';
import { addWire, deleteWire, validateWireEndpoints } from './wires';
import type { VerocadDocument } from './types';

function baseDoc(): VerocadDocument {
  return createEmptyDocument({ strips: 10, holesPerStrip: 12 });
}

describe('validateWireEndpoints', () => {
  it('accepts a straight jumper perpendicular to the strips', () => {
    const doc = baseDoc();
    expect(validateWireEndpoints(doc, { strip: 1, position: 4 }, { strip: 6, position: 4 })).toBeNull();
    expect(validateWireEndpoints(doc, { strip: 6, position: 4 }, { strip: 1, position: 4 })).toBeNull();
  });

  it('rejects diagonal ends that do not share a position', () => {
    const doc = baseDoc();
    const error = validateWireEndpoints(
      doc,
      { strip: 1, position: 4 },
      { strip: 6, position: 5 },
    );
    expect(error).toContain('perpendicular to the strips');
    expect(error).toContain('same position');
  });

  it('rejects both endpoints on the same strip', () => {
    const doc = baseDoc();
    const error = validateWireEndpoints(
      doc,
      { strip: 3, position: 4 },
      { strip: 3, position: 4 },
    );
    expect(error).toContain('different strips');
  });

  it('rejects endpoints outside the board and non-integer holes', () => {
    const doc = baseDoc();
    expect(
      validateWireEndpoints(doc, { strip: -1, position: 4 }, { strip: 2, position: 4 }),
    ).toContain('outside the board');
    expect(
      validateWireEndpoints(doc, { strip: 0, position: 4 }, { strip: 10, position: 4 }),
    ).toContain('outside the board');
    expect(
      validateWireEndpoints(doc, { strip: 0, position: 4 }, { strip: 2, position: 12 }),
    ).toContain('outside the board');
    expect(
      validateWireEndpoints(doc, { strip: 0.5, position: 4 }, { strip: 2, position: 4 }),
    ).toContain('outside the board');
  });

  it('rejects duplicate endpoint pairs in either direction', () => {
    const doc = baseDoc();
    const added = addWire(doc, { strip: 1, position: 4 }, { strip: 6, position: 4 });
    expect(added.ok).toBe(true);
    if (!added.ok) return;

    const forward = validateWireEndpoints(
      added.doc,
      { strip: 1, position: 4 },
      { strip: 6, position: 4 },
    );
    expect(forward).toContain('already connects');
    const reverse = validateWireEndpoints(
      added.doc,
      { strip: 6, position: 4 },
      { strip: 1, position: 4 },
    );
    expect(reverse).toContain('already connects');

    // A wire at the same position but a different strip pair is fine.
    expect(
      validateWireEndpoints(added.doc, { strip: 1, position: 4 }, { strip: 5, position: 4 }),
    ).toBeNull();
    // A wire between the same strips at another position is fine.
    expect(
      validateWireEndpoints(added.doc, { strip: 1, position: 5 }, { strip: 6, position: 5 }),
    ).toBeNull();
  });

  it('allows endpoints on cut holes (the solver warns about them)', () => {
    const doc: VerocadDocument = {
      ...baseDoc(),
      cuts: [{ id: 'k1', strip: 2, centre: 4, extent: 0.5 }],
    };
    expect(validateWireEndpoints(doc, { strip: 0, position: 4 }, { strip: 2, position: 4 })).toBeNull();
  });
});

describe('addWire', () => {
  it('adds a wire as a single new document and leaves the input untouched', () => {
    const doc = baseDoc();
    const result = addWire(doc, { strip: 2, position: 3 }, { strip: 7, position: 3 });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.doc).not.toBe(doc);
    expect(doc.wires).toEqual([]);
    expect(result.doc.wires).toEqual([result.wire]);
    expect(result.wire.id).toMatch(/^w\d+$/);
    expect(result.wire.a).toEqual({ strip: 2, position: 3 });
    expect(result.wire.b).toEqual({ strip: 7, position: 3 });
    // Everything else is preserved.
    expect(result.doc.board).toBe(doc.board);
    expect(result.doc.components).toBe(doc.components);
    expect(result.doc.cuts).toBe(doc.cuts);
    expect(result.doc.nets).toBe(doc.nets);
  });

  it('generates ids that do not collide with fixture wire ids such as w1..w6', () => {
    const demo = createDemoDocument();
    const result = addWire(demo, { strip: 0, position: 0 }, { strip: 1, position: 0 });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(demo.wires.some((wire) => wire.id === result.wire.id)).toBe(false);
    expect(result.wire.id).toMatch(/^w\d+$/);
    expect(result.doc.wires).toHaveLength(demo.wires.length + 1);
  });

  it('supports an explicit id and rejects a duplicate id', () => {
    const doc = baseDoc();
    const first = addWire(doc, { strip: 0, position: 1 }, { strip: 2, position: 1 }, { id: 'jx' });
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(first.wire.id).toBe('jx');

    const duplicate = addWire(
      first.doc,
      { strip: 0, position: 2 },
      { strip: 2, position: 2 },
      { id: 'jx' },
    );
    expect(duplicate.ok).toBe(false);
    if (!duplicate.ok) expect(duplicate.error).toContain('Wire id is already in use');
  });

  it('returns the validation error and does not change the document', () => {
    const doc = baseDoc();
    const result = addWire(doc, { strip: 0, position: 1 }, { strip: 0, position: 1 });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain('different strips');
    expect(doc.wires).toEqual([]);
  });
});

describe('deleteWire', () => {
  it('removes only the selected wire and leaves other document fields untouched', () => {
    const doc = createDemoDocument();
    const result = deleteWire(doc, 'w2');
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.doc.wires.map((wire) => wire.id)).toEqual(['w1', 'w3', 'w4', 'w5', 'w6']);
    expect(result.doc.components).toBe(doc.components);
    expect(result.doc.cuts).toBe(doc.cuts);
    expect(result.doc.nets).toBe(doc.nets);
    expect(doc.wires).toHaveLength(6);
  });

  it('reports a missing wire', () => {
    const result = deleteWire(baseDoc(), 'nope');
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain('Wire not found');
  });
});
