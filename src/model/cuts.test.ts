import { describe, expect, it } from 'vitest';
import { createEmptyDocument } from './document';
import {
  AT_HOLE_CUT_EXTENT,
  BETWEEN_HOLE_CUT_EXTENT,
  addCut,
  addCuts,
  cutCoveringHole,
  cutExtentForCentre,
  deleteCut,
  isHoleCut,
  moveCut,
  snapCutCentre,
  toggleCuts,
} from './cuts';
import type { VerocadDocument } from './types';

function baseDoc(): VerocadDocument {
  return createEmptyDocument({ strips: 6, holesPerStrip: 10 });
}

describe('strip-break edits', () => {
  it('adds an at-hole cut centred on the clicked hole with extent 0.5', () => {
    const doc = baseDoc();
    const result = addCut(doc, { strip: 2, position: 4 });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.created).toBe(true);
    expect(result.doc).not.toBe(doc);
    expect(doc.cuts).toEqual([]);
    expect(result.doc.cuts).toHaveLength(1);
    expect(result.cut).toEqual({
      id: result.cut.id,
      strip: 2,
      centre: 4,
      extent: AT_HOLE_CUT_EXTENT,
    });
    expect(AT_HOLE_CUT_EXTENT).toBe(0.5);
    expect(isHoleCut(result.doc.cuts, { strip: 2, position: 4 })).toBe(true);
    expect(isHoleCut(result.doc.cuts, { strip: 2, position: 5 })).toBe(false);
    expect(cutCoveringHole(result.doc.cuts, { strip: 2, position: 4 })).toEqual(
      result.cut,
    );
  });

  it('treats cutting an already-cut hole as a no-op that keeps the same document', () => {
    const first = addCut(baseDoc(), { strip: 1, position: 3 });
    if (!first.ok) throw new Error('expected cut');
    const duplicate = addCut(first.doc, { strip: 1, position: 3 });
    expect(duplicate.ok).toBe(true);
    if (!duplicate.ok) return;
    expect(duplicate.created).toBe(false);
    expect(duplicate.doc).toBe(first.doc);
    expect(duplicate.cut).toEqual(first.cut);
    expect(duplicate.doc.cuts).toHaveLength(1);
  });

  it('allows multiple cuts on one strip and cuts on other strips independently', () => {
    const first = addCut(baseDoc(), { strip: 1, position: 2 });
    if (!first.ok) throw new Error('expected cut');
    const second = addCut(first.doc, { strip: 1, position: 7 });
    if (!second.ok) throw new Error('expected cut');
    const third = addCut(second.doc, { strip: 3, position: 2 });
    if (!third.ok) throw new Error('expected cut');
    expect(third.doc.cuts).toHaveLength(3);
    expect(new Set(third.doc.cuts.map((cut) => cut.id)).size).toBe(3);
    expect(addCut(third.doc, { strip: 3, position: 2 })).toMatchObject({
      ok: true,
      created: false,
    });
  });

  it('rejects holes outside the board', () => {
    const doc = baseDoc();
    for (const hole of [
      { strip: -1, position: 0 },
      { strip: 6, position: 0 },
      { strip: 0, position: -1 },
      { strip: 0, position: 10 },
    ]) {
      const result = addCut(doc, hole);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error).toContain('outside the board');
    }
  });

  it('adds a batch of painted cuts as one edit, skipping duplicates and existing cuts', () => {
    const initial = addCut(baseDoc(), { strip: 0, position: 1 });
    if (!initial.ok) throw new Error('expected cut');
    const batch = addCuts(initial.doc, [
      { strip: 0, position: 1 }, // already cut
      { strip: 0, position: 2 },
      { strip: 1, position: 2 },
      { strip: 0, position: 2 }, // duplicate within the batch
      { strip: 2, position: 2 },
    ]);
    expect(batch.ok).toBe(true);
    if (!batch.ok) return;
    expect(batch.added).toBe(3);
    expect(batch.cuts.map((cut) => [cut.strip, cut.centre, cut.extent])).toEqual([
      [0, 2, 0.5],
      [1, 2, 0.5],
      [2, 2, 0.5],
    ]);
    expect(initial.doc.cuts).toHaveLength(1);
    expect(batch.doc.cuts).toHaveLength(4);
    const ids = batch.doc.cuts.map((cut) => cut.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('returns the same document when a batch paints only already-cut holes', () => {
    const first = addCut(baseDoc(), { strip: 0, position: 1 });
    if (!first.ok) throw new Error('expected cut');
    const batch = addCuts(first.doc, [{ strip: 0, position: 1 }]);
    expect(batch.ok).toBe(true);
    if (!batch.ok) return;
    expect(batch.added).toBe(0);
    expect(batch.cuts).toEqual([]);
    expect(batch.doc).toBe(first.doc);
  });

  it('rejects a batch containing any off-board hole without changing anything', () => {
    const doc = baseDoc();
    const batch = addCuts(doc, [
      { strip: 0, position: 1 },
      { strip: 9, position: 0 },
    ]);
    expect(batch.ok).toBe(false);
    if (!batch.ok) expect(batch.error).toContain('outside the board');
    expect(doc.cuts).toEqual([]);
  });

  it('toggles a batch: uncut holes are cut and existing breaks are removed as one edit', () => {
    const first = addCut(baseDoc(), { strip: 1, position: 2 });
    if (!first.ok) throw new Error('expected cut');
    const second = addCut(first.doc, { strip: 1, position: 5 });
    if (!second.ok) throw new Error('expected cut');

    const toggled = toggleCuts(second.doc, [
      { strip: 1, position: 2 }, // existing break: remove
      { strip: 1, position: 5 }, // existing break: remove (duplicate below)
      { strip: 1, position: 5 },
      { strip: 2, position: 2 }, // uncut: add
      { strip: 3, position: 5 }, // uncut: add
    ]);
    expect(toggled.ok).toBe(true);
    if (!toggled.ok) return;
    expect(toggled.removed.map((cut) => cut.id).sort()).toEqual(
      [first.cut.id, second.cut.id].sort(),
    );
    expect(toggled.added.map((cut) => [cut.strip, cut.centre, cut.extent])).toEqual([
      [2, 2, AT_HOLE_CUT_EXTENT],
      [3, 5, AT_HOLE_CUT_EXTENT],
    ]);
    expect(toggled.doc).not.toBe(second.doc);
    expect(second.doc.cuts).toHaveLength(2);
    expect(toggled.doc.cuts.map((cut) => [cut.strip, cut.centre])).toEqual([
      [2, 2],
      [3, 5],
    ]);
    const ids = toggled.doc.cuts.map((cut) => cut.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('toggles a single hole on or off and returns the same document for duplicates only', () => {
    const base = baseDoc();
    const on = toggleCuts(base, [{ strip: 2, position: 4 }]);
    expect(on.ok).toBe(true);
    if (!on.ok) return;
    expect(on.added).toHaveLength(1);
    expect(on.removed).toEqual([]);
    expect(on.doc.cuts).toHaveLength(1);

    const off = toggleCuts(on.doc, [{ strip: 2, position: 4 }]);
    expect(off.ok).toBe(true);
    if (!off.ok) return;
    expect(off.added).toEqual([]);
    expect(off.removed).toEqual([on.added[0]]);
    expect(off.doc.cuts).toEqual([]);

    const unchanged = toggleCuts(base, []);
    expect(unchanged.ok).toBe(true);
    if (!unchanged.ok) return;
    expect(unchanged.doc).toBe(base);
    expect(unchanged.added).toEqual([]);
    expect(unchanged.removed).toEqual([]);
  });

  it('rejects a toggle batch containing any off-board hole without changing anything', () => {
    const doc = baseDoc();
    const batch = toggleCuts(doc, [
      { strip: 0, position: 1 },
      { strip: 9, position: 0 },
    ]);
    expect(batch.ok).toBe(false);
    if (!batch.ok) expect(batch.error).toContain('outside the board');
    expect(doc.cuts).toEqual([]);
  });

  it('snaps break centres to half holes and derives the cut extent', () => {
    expect(snapCutCentre(3.24)).toBe(3);
    expect(snapCutCentre(3.26)).toBe(3.5);
    expect(snapCutCentre(3.74)).toBe(3.5);
    expect(snapCutCentre(3.76)).toBe(4);
    expect(cutExtentForCentre(3)).toBe(AT_HOLE_CUT_EXTENT);
    expect(cutExtentForCentre(3.5)).toBe(BETWEEN_HOLE_CUT_EXTENT);
    expect(BETWEEN_HOLE_CUT_EXTENT).toBe(0.25);
  });

  it('moves a break by half a hole between holes and changes its extent', () => {
    const first = addCut(baseDoc(), { strip: 2, position: 4 });
    if (!first.ok) throw new Error('expected cut');
    const moved = moveCut(first.doc, first.cut.id, 3.5);
    expect(moved.ok).toBe(true);
    if (!moved.ok) return;
    expect(moved.doc).not.toBe(first.doc);
    expect(moved.doc.cuts).toEqual([
      { id: first.cut.id, strip: 2, centre: 3.5, extent: BETWEEN_HOLE_CUT_EXTENT },
    ]);
    expect(first.doc.cuts).toEqual([first.cut]);
    // A between-holes break leaves both adjacent holes live.
    expect(isHoleCut(moved.doc.cuts, { strip: 2, position: 3 })).toBe(false);
    expect(isHoleCut(moved.doc.cuts, { strip: 2, position: 4 })).toBe(false);

    // Moving another half hole lands on the next hole and restores extent 0.5.
    const next = moveCut(moved.doc, first.cut.id, 4);
    expect(next.ok).toBe(true);
    if (!next.ok) return;
    expect(next.doc.cuts).toEqual([
      { id: first.cut.id, strip: 2, centre: 4, extent: AT_HOLE_CUT_EXTENT },
    ]);

    // Fractional input is snapped to the nearest half-hole slot.
    const snapped = moveCut(first.doc, first.cut.id, 4.3);
    expect(snapped.ok).toBe(true);
    if (!snapped.ok) return;
    expect(snapped.doc.cuts[0].centre).toBe(4.5);
  });

  it('rejects break moves off the strip or onto another break slot', () => {
    const first = addCut(baseDoc(), { strip: 1, position: 2 });
    if (!first.ok) throw new Error('expected cut');
    const second = addCut(first.doc, { strip: 1, position: 5 });
    if (!second.ok) throw new Error('expected cut');

    const low = moveCut(second.doc, first.cut.id, -0.5);
    expect(low.ok).toBe(false);
    if (!low.ok) expect(low.error).toContain('outside');
    const high = moveCut(second.doc, first.cut.id, 9.5);
    expect(high.ok).toBe(false);
    if (!high.ok) expect(high.error).toContain('outside');

    const collision = moveCut(second.doc, first.cut.id, 5);
    expect(collision.ok).toBe(false);
    if (!collision.ok) expect(collision.error).toContain('already');
    expect(second.doc.cuts).toHaveLength(2);

    const missing = moveCut(second.doc, 'nope', 3);
    expect(missing.ok).toBe(false);

    const same = moveCut(second.doc, first.cut.id, 2);
    expect(same).toEqual({ ok: true, doc: second.doc });
  });

  it('deletes a cut by id and rejects unknown ids', () => {
    const first = addCut(baseDoc(), { strip: 2, position: 4 });
    if (!first.ok) throw new Error('expected cut');
    const second = addCut(first.doc, { strip: 2, position: 6 });
    if (!second.ok) throw new Error('expected cut');
    const deleted = deleteCut(second.doc, first.cut.id);
    expect(deleted.ok).toBe(true);
    if (!deleted.ok) return;
    expect(deleted.doc.cuts).toEqual([second.cut]);
    expect(second.doc.cuts).toHaveLength(2);

    const missing = deleteCut(second.doc, 'nope');
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.error).toContain('not found');
  });
});
