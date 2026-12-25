import { describe, expect, it } from 'vitest';
import { createEmptyDocument } from '../model/document';
import {
  addAdhocDraftHole,
  finishAdhocDraft,
  removeLastAdhocDraftHole,
  resolveWireClick,
} from './toolActions';
import type { HoleRef, VerocadDocument } from '../model/types';

function baseDoc(): VerocadDocument {
  return createEmptyDocument({ strips: 10, holesPerStrip: 12 });
}

describe('ad-hoc draft actions', () => {
  it('appends clicked holes in order and removes the last one immutably', () => {
    const empty: HoleRef[] = [];
    const one = addAdhocDraftHole(empty, { strip: 1, position: 2 });
    expect(empty).toEqual([]);
    expect(one).toEqual([{ strip: 1, position: 2 }]);

    const two = addAdhocDraftHole(one, { strip: 4, position: 2 });
    expect(two).toEqual([
      { strip: 1, position: 2 },
      { strip: 4, position: 2 },
    ]);
    expect(one).toHaveLength(1);

    const popped = removeLastAdhocDraftHole(two);
    expect(popped).toEqual(one);
    expect(two).toHaveLength(2);
    expect(removeLastAdhocDraftHole([])).toEqual([]);
  });

  it('finishes a draft into one ad-hoc component with pins in click order', () => {
    const doc = baseDoc();
    const draft = [
      { strip: 1, position: 2 },
      { strip: 5, position: 2 },
      { strip: 5, position: 6 },
    ];
    const result = finishAdhocDraft(doc, draft);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(doc.components).toEqual([]);
    expect(result.doc.components).toHaveLength(1);
    expect(result.component.ref).toBe('X1');
    expect(result.component.pins.map((pin) => pin.name)).toEqual(['1', '2', '3']);
    expect(result.component.pins.map((pin) => pin.hole)).toEqual(draft);
    expect(result.component.body).toEqual({
      strip: 0.35,
      position: 1.55,
      width: 4.9,
      height: 5.3,
    });
  });

  it('rejects finishing an empty draft and keeps the tool reusable for the next part', () => {
    const doc = baseDoc();
    const empty = finishAdhocDraft(doc, []);
    expect(empty.ok).toBe(false);
    if (!empty.ok) expect(empty.error).toContain('at least one');

    const first = finishAdhocDraft(doc, [{ strip: 0, position: 0 }]);
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    const second = finishAdhocDraft(first.doc, [
      { strip: 2, position: 2 },
      { strip: 3, position: 2 },
    ]);
    expect(second.ok).toBe(true);
    if (!second.ok) return;
    expect(second.component.ref).toBe('X2');
  });
});

describe('wire tool click actions', () => {
  it('first click starts a wire without changing the document', () => {
    const doc = baseDoc();
    const outcome = resolveWireClick(doc, null, { strip: 2, position: 5 });
    expect(outcome.start).toEqual({ strip: 2, position: 5 });
    expect(outcome.doc).toBeNull();
    expect(outcome.wire).toBeNull();
    expect(outcome.error).toBeNull();
  });

  it('a valid end click adds exactly one wire and clears the start', () => {
    const doc = baseDoc();
    const started = resolveWireClick(doc, null, { strip: 2, position: 5 });
    const outcome = resolveWireClick(doc, started.start, { strip: 7, position: 5 });
    expect(outcome.error).toBeNull();
    expect(outcome.start).toBeNull();
    expect(outcome.doc).not.toBeNull();
    expect(outcome.wire).not.toBeNull();
    if (!outcome.doc || !outcome.wire) return;
    expect(doc.wires).toEqual([]);
    expect(outcome.doc.wires).toEqual([outcome.wire]);
    expect(outcome.wire.a).toEqual({ strip: 2, position: 5 });
    expect(outcome.wire.b).toEqual({ strip: 7, position: 5 });
  });

  it('rejects a diagonal end and keeps the start so the user can retry', () => {
    const doc = baseDoc();
    const start = { strip: 2, position: 5 };
    const outcome = resolveWireClick(doc, start, { strip: 7, position: 6 });
    expect(outcome.doc).toBeNull();
    expect(outcome.wire).toBeNull();
    expect(outcome.start).toEqual(start);
    expect(outcome.error).toContain('perpendicular to the strips');

    // Retrying from the kept start with a valid hole succeeds.
    const retry = resolveWireClick(doc, outcome.start, { strip: 7, position: 5 });
    expect(retry.error).toBeNull();
    expect(retry.start).toBeNull();
    expect(retry.doc?.wires).toHaveLength(1);
  });

  it('rejects a same-strip end and keeps the start', () => {
    const doc = baseDoc();
    const start = { strip: 2, position: 5 };
    const outcome = resolveWireClick(doc, start, { strip: 2, position: 5 });
    expect(outcome.doc).toBeNull();
    expect(outcome.start).toEqual(start);
    expect(outcome.error).toContain('different strips');
  });

  it('rejects a duplicate wire in either direction and keeps the start', () => {
    const doc = baseDoc();
    const first = resolveWireClick(
      doc,
      { strip: 1, position: 3 },
      { strip: 6, position: 3 },
    );
    expect(first.doc).not.toBeNull();
    if (!first.doc) return;

    const duplicate = resolveWireClick(
      first.doc,
      { strip: 6, position: 3 },
      { strip: 1, position: 3 },
    );
    expect(duplicate.doc).toBeNull();
    expect(duplicate.wire).toBeNull();
    expect(duplicate.start).toEqual({ strip: 6, position: 3 });
    expect(duplicate.error).toContain('already connects');
    expect(first.doc.wires).toHaveLength(1);
  });

  it('after adding a wire the next click starts a fresh wire', () => {
    const doc = baseDoc();
    const first = resolveWireClick(doc, { strip: 0, position: 0 }, { strip: 3, position: 0 });
    if (!first.doc) throw new Error('expected wire');
    const next = resolveWireClick(first.doc, first.start, { strip: 4, position: 1 });
    expect(next.start).toEqual({ strip: 4, position: 1 });
    expect(next.doc).toBeNull();
    expect(next.error).toBeNull();
  });
});
