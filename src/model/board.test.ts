import { describe, expect, it } from 'vitest';
import { createEmptyDocument } from './document';
import { resizeBoard, validateBoardSize, withOrientation } from './board';
import type { VerocadDocument } from './types';

function docWithContent(): VerocadDocument {
  const doc = createEmptyDocument({ strips: 10, holesPerStrip: 20 });
  return {
    ...doc,
    components: [
      {
        id: 'c1',
        ref: 'R1',
        kind: { type: 'adhoc' },
        body: { strip: 1, position: 1, width: 2, height: 2 },
        pins: [
          { name: '1', hole: { strip: 3, position: 5 } },
          { name: '2', hole: { strip: 6, position: 15 } },
        ],
      },
    ],
    wires: [{ id: 'w1', a: { strip: 0, position: 0 }, b: { strip: 9, position: 19 } }],
    cuts: [{ id: 'k1', strip: 8, centre: 12, extent: 0.5 }],
  };
}

describe('validateBoardSize / resizeBoard', () => {
  it('accepts growing and shrinking within content bounds', () => {
    const doc = docWithContent();
    expect(validateBoardSize(doc, 20, 30)).toEqual({ ok: true });
    expect(validateBoardSize(doc, 10, 20)).toEqual({ ok: true });

    const result = resizeBoard(doc, 10, 20);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.doc.board).toEqual({ strips: 10, holesPerStrip: 20, orientation: 'horizontal' });
      expect(result.doc.components).toBe(doc.components);
      expect(result.doc.wires).toBe(doc.wires);
      expect(result.doc.cuts).toBe(doc.cuts);
    }
  });

  it('returns the same document for a no-op resize so history stays clean', () => {
    const doc = docWithContent();
    const result = resizeBoard(doc, doc.board.strips, doc.board.holesPerStrip);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.doc).toBe(doc);
  });

  it('preserves orientation and all content when resizing', () => {
    const doc = withOrientation(docWithContent(), 'vertical');
    const result = resizeBoard(doc, 12, 24);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.doc.board).toEqual({
        strips: 12,
        holesPerStrip: 24,
        orientation: 'vertical',
      });
      expect(result.doc.components).toEqual(doc.components);
      expect(result.doc.wires).toEqual(doc.wires);
      expect(result.doc.cuts).toEqual(doc.cuts);
    }
  });

  it('accepts boundary sizes and content exactly at the edge', () => {
    const empty = createEmptyDocument();
    expect(validateBoardSize(empty, 1, 1)).toEqual({ ok: true });
    expect(validateBoardSize(empty, 100, 200)).toEqual({ ok: true });

    const edgeDoc: VerocadDocument = {
      ...createEmptyDocument({ strips: 4, holesPerStrip: 6 }),
      components: [
        {
          id: 'c1',
          ref: 'J1',
          kind: { type: 'adhoc' },
          body: { strip: 0, position: 0, width: 1, height: 1 },
          pins: [{ name: '1', hole: { strip: 3, position: 5 } }],
        },
      ],
      cuts: [{ id: 'k1', strip: 0, centre: 0, extent: 0.5 }],
    };
    expect(resizeBoard(edgeDoc, 4, 6).ok).toBe(true);
    expect(resizeBoard(edgeDoc, 3, 6).ok).toBe(false);
    expect(resizeBoard(edgeDoc, 4, 5).ok).toBe(false);
  });

  it('rejects non-integer, non-finite and out-of-range sizes with messages', () => {
    const doc = createEmptyDocument();
    for (const [strips, holes] of [
      [10.5, 20],
      [10, 20.5],
      [Number.NaN, 20],
      [10, Number.POSITIVE_INFINITY],
    ] as const) {
      const result = validateBoardSize(doc, strips, holes);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error).toMatch(/whole numbers/);
    }

    for (const strips of [0, -1, 101]) {
      const result = validateBoardSize(doc, strips, 20);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error).toMatch(/Strips must be between 1 and 100/);
    }
    for (const holes of [0, -1, 201]) {
      const result = validateBoardSize(doc, 10, holes);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error).toMatch(/Holes per strip must be between 1 and 200/);
    }
  });

  it('rejects shrinking when a pin would fall outside, naming it', () => {
    const doc = docWithContent();
    const result = resizeBoard(doc, 6, 20);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toContain('Cannot resize board to 6 × 20');
      expect(result.error).toContain('pin R1.2 at strip 6, position 15');
      expect(result.error).toContain('would fall outside');
    }
  });

  it('rejects shrinking when a wire endpoint would fall outside', () => {
    const doc = docWithContent();
    const byStrip = resizeBoard(doc, 9, 20);
    expect(byStrip.ok).toBe(false);
    if (!byStrip.ok) {
      expect(byStrip.error).toContain('wire w1 endpoint b at strip 9, position 19');
    }
    const byPosition = resizeBoard(doc, 10, 19);
    expect(byPosition.ok).toBe(false);
    if (!byPosition.ok) {
      expect(byPosition.error).toContain('endpoint b at strip 9, position 19');
    }
  });

  it('rejects shrinking when a cut would fall outside, including its extent', () => {
    const doc = docWithContent();
    // Cut k1 is at strip 8 position 12 with extent 0.5 (interval [11.5, 12.5]).
    const byStrip = resizeBoard(doc, 8, 20);
    expect(byStrip.ok).toBe(false);
    if (!byStrip.ok) expect(byStrip.error).toContain('cut k1 on strip 8 at position 12');

    const byPosition = resizeBoard(doc, 10, 12);
    expect(byPosition.ok).toBe(false);
    if (!byPosition.ok) expect(byPosition.error).toContain('cut k1 on strip 8 at position 12');

    // A knife cut whose interval would spill past the new edge.
    const knifeDoc: VerocadDocument = {
      ...createEmptyDocument({ strips: 5, holesPerStrip: 10 }),
      cuts: [{ id: 'k2', strip: 1, centre: 9.5, extent: 0.25 }],
    };
    // Interval [9.25, 9.75] fits within [-0.5, 9.5]? No, 9.75 > 9.5.
    const rejected = resizeBoard(knifeDoc, 5, 10);
    expect(rejected.ok).toBe(false);
    if (!rejected.ok) expect(rejected.error).toContain('cut k2');
    expect(resizeBoard(knifeDoc, 5, 11).ok).toBe(true);
  });

  it('lists several offenders and summarises overflow beyond three', () => {
    const doc = docWithContent();
    const result = resizeBoard(doc, 10, 12);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toContain('pin R1.2');
      expect(result.error).toContain('wire w1 endpoint b');
      expect(result.error).toContain('cut k1');
    }

    const many: VerocadDocument = {
      ...createEmptyDocument({ strips: 10, holesPerStrip: 20 }),
      components: [
        {
          id: 'c1',
          ref: 'J1',
          kind: { type: 'adhoc' },
          body: { strip: 0, position: 0, width: 1, height: 1 },
          pins: [5, 6, 7, 8, 9].map((position) => ({ name: String(position), hole: { strip: 4, position } })),
        },
      ],
    };
    const errorResult = resizeBoard(many, 10, 5);
    expect(errorResult.ok).toBe(false);
    if (!errorResult.ok) {
      expect(errorResult.error).toContain('pin J1.5');
      expect(errorResult.error).toContain('pin J1.6');
      expect(errorResult.error).toContain('pin J1.7');
      expect(errorResult.error).not.toContain('pin J1.8');
      expect(errorResult.error).toContain('and 2 more');
    }
  });
});

describe('withOrientation', () => {
  it('flips only board.orientation and leaves canonical content untouched', () => {
    const doc = docWithContent();
    const vertical = withOrientation(doc, 'vertical');
    expect(vertical).not.toBe(doc);
    expect(vertical.board).toEqual({ strips: 10, holesPerStrip: 20, orientation: 'vertical' });
    expect(doc.board.orientation).toBe('horizontal');
    expect(vertical.components).toBe(doc.components);
    expect(vertical.wires).toBe(doc.wires);
    expect(vertical.cuts).toBe(doc.cuts);
    expect(vertical.nets).toBe(doc.nets);
    expect(vertical.components).toEqual(doc.components);
  });

  it('returns the same document when the orientation is unchanged', () => {
    const doc = docWithContent();
    expect(withOrientation(doc, 'horizontal')).toBe(doc);
  });
});
