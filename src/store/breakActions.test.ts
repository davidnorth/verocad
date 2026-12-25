import { describe, expect, it } from 'vitest';
import { createEmptyDocument } from '../model/document';
import { addCut } from '../model/cuts';
import type { VerocadDocument } from '../model/types';
import {
  beginBreakPaint,
  extendBreakPaint,
  holesAlongBreakPath,
} from './breakActions';

function doc(overrides: Partial<VerocadDocument> = {}): VerocadDocument {
  return { ...createEmptyDocument({ strips: 8, holesPerStrip: 10 }), ...overrides };
}

describe('drag-path hole painting', () => {
  it('paints every hole along a fast vertical drag in horizontal orientation', () => {
    const board = doc().board;
    // Horizontal: (strip, position) → (x = position, y = strip).
    const holes = holesAlongBreakPath(
      board,
      { x: 3, y: 1 },
      { x: 3, y: 5 },
    );
    expect(holes).toEqual([
      { strip: 1, position: 3 },
      { strip: 2, position: 3 },
      { strip: 3, position: 3 },
      { strip: 4, position: 3 },
      { strip: 5, position: 3 },
    ]);
  });

  it('works in vertical orientation through the inverse geometry mapping', () => {
    const board = {
      strips: 8,
      holesPerStrip: 10,
      orientation: 'vertical' as const,
    };
    // Vertical: (strip, position) → (x = strips − 1 − strip, y = position).
    // Dragging in screen-y walks along the strip (position axis).
    const alongStrip = holesAlongBreakPath(board, { x: 2, y: 2 }, { x: 2, y: 5 });
    expect(alongStrip).toEqual([
      { strip: 5, position: 2 },
      { strip: 5, position: 3 },
      { strip: 5, position: 4 },
      { strip: 5, position: 5 },
    ]);

    // Dragging in screen-x crosses strips: canonical strip 1..4 at position 4
    // map to x = 8 − 1 − s = 6, 5, 4, 3.
    const acrossStrips = holesAlongBreakPath(
      board,
      { x: 6, y: 4 },
      { x: 3, y: 4 },
    );
    expect(acrossStrips).toEqual([
      { strip: 1, position: 4 },
      { strip: 2, position: 4 },
      { strip: 3, position: 4 },
      { strip: 4, position: 4 },
    ]);
  });

  it('deduplicates holes and ignores segments outside the board outline', () => {
    const board = doc().board;
    const jitter = holesAlongBreakPath(board, { x: 2.1, y: 3 }, { x: 2.3, y: 3.2 });
    expect(jitter).toEqual([{ strip: 3, position: 2 }]);

    // Starting outside the board and entering it paints only in-board holes.
    const entering = holesAlongBreakPath(board, { x: 3, y: -2 }, { x: 3, y: 1 });
    expect(entering).toEqual([
      { strip: 0, position: 3 },
      { strip: 1, position: 3 },
    ]);

    // Entirely outside: nothing.
    expect(holesAlongBreakPath(board, { x: -5, y: -5 }, { x: -3, y: -2 })).toEqual(
      [],
    );
  });

  it('paints diagonal paths across the nearest holes in order without skips', () => {
    const board = doc().board;
    const holes = holesAlongBreakPath(board, { x: 1, y: 1 }, { x: 4, y: 4 });
    expect(holes[0]).toEqual({ strip: 1, position: 1 });
    expect(holes[holes.length - 1]).toEqual({ strip: 4, position: 4 });
    // Consecutive steps must stay adjacent (no skipped holes on a fast move).
    for (let i = 1; i < holes.length; i++) {
      const ds = Math.abs(holes[i].strip - holes[i - 1].strip);
      const dp = Math.abs(holes[i].position - holes[i - 1].position);
      expect(Math.max(ds, dp)).toBeLessThanOrEqual(1);
    }
  });
});

describe('break gesture paint actions', () => {
  it('starts with the clicked hole, whether uncut or already cut', () => {
    const base = doc();
    expect(beginBreakPaint(base, { x: 4, y: 2 })).toEqual([
      { strip: 2, position: 4 },
    ]);

    const cut = addCut(base, { strip: 2, position: 4 });
    if (!cut.ok) throw new Error('expected cut');
    expect(beginBreakPaint(cut.doc, { x: 4, y: 2 })).toEqual([
      { strip: 2, position: 4 },
    ]);
    expect(beginBreakPaint(base, { x: -10, y: -10 })).toEqual([]);
  });

  it('extends painted holes along the path, skipping duplicates but including existing cuts', () => {
    const base = doc();
    const cut = addCut(base, { strip: 2, position: 3 });
    if (!cut.ok) throw new Error('expected cut');
    const start = beginBreakPaint(cut.doc, { x: 3, y: 1 });
    expect(start).toEqual([{ strip: 1, position: 3 }]);

    const next = extendBreakPaint(
      cut.doc,
      start,
      { x: 3, y: 1 },
      { x: 3, y: 4 },
    );
    expect(next).toEqual([
      { strip: 1, position: 3 },
      { strip: 2, position: 3 },
      { strip: 3, position: 3 },
      { strip: 4, position: 3 },
    ]);
    // Input list is untouched.
    expect(start).toEqual([{ strip: 1, position: 3 }]);

    // Extending within an already-painted area adds nothing, so a gesture
    // never toggles the same hole twice.
    const again = extendBreakPaint(
      cut.doc,
      next,
      { x: 3, y: 4 },
      { x: 3.2, y: 3.8 },
    );
    expect(again).toEqual(next);
  });

  it('paints a whole column in one gesture regardless of event granularity', () => {
    const base = doc();
    // Simulate two coalesced pointer moves across the same column.
    let painted = beginBreakPaint(base, { x: 5, y: 0 });
    painted = extendBreakPaint(base, painted, { x: 5, y: 0 }, { x: 5, y: 4 });
    painted = extendBreakPaint(base, painted, { x: 5, y: 4 }, { x: 5, y: 7 });
    expect(painted.map((hole) => hole.strip)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    expect(painted.every((hole) => hole.position === 5)).toBe(true);
  });
});
