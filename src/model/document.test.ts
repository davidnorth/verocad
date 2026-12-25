import { describe, expect, it } from 'vitest';
import {
  createDefaultBoard,
  createEmptyDocument,
  createId,
  DEFAULT_HOLES_PER_STRIP,
  DEFAULT_ORIENTATION,
  DEFAULT_STRIPS,
} from './document';

describe('document factory', () => {
  it('creates a fresh default document: 20 × 30 horizontal, empty', () => {
    const doc = createEmptyDocument();
    expect(doc).toEqual({
      version: 1,
      board: { strips: 20, holesPerStrip: 30, orientation: 'horizontal' },
      components: [],
      wires: [],
      cuts: [],
      nets: [],
    });
    expect(DEFAULT_STRIPS).toBe(20);
    expect(DEFAULT_HOLES_PER_STRIP).toBe(30);
    expect(DEFAULT_ORIENTATION).toBe('horizontal');
  });

  it('does not share mutable state between documents', () => {
    const a = createEmptyDocument();
    const b = createEmptyDocument();
    expect(a).not.toBe(b);
    expect(a.board).not.toBe(b.board);
    expect(a.components).not.toBe(b.components);
    expect(a.wires).not.toBe(b.wires);
    expect(a.cuts).not.toBe(b.cuts);
    expect(a.nets).not.toBe(b.nets);
    expect(a).toEqual(b);
    expect(createDefaultBoard()).toEqual(a.board);
  });

  it('allows overriding board fields', () => {
    const doc = createEmptyDocument({ strips: 5, orientation: 'vertical' });
    expect(doc.board).toEqual({ strips: 5, holesPerStrip: 30, orientation: 'vertical' });
  });
});

describe('createId', () => {
  it('produces short unique ids with the requested prefix and never reuses them', () => {
    const ids = [
      createId('c'),
      createId('c'),
      createId('w'),
      createId('k'),
      createId('n'),
      createId('c'),
    ];
    expect(ids[0]).toMatch(/^c\d+$/);
    expect(ids[2]).toMatch(/^w\d+$/);
    expect(ids[3]).toMatch(/^k\d+$/);
    expect(ids[4]).toMatch(/^n\d+$/);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.every((id) => id.length <= 8)).toBe(true);
  });
});
