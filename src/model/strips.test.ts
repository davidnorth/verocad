import { describe, expect, it } from 'vitest';
import { copperSegmentsForStrip, stripSegments } from './strips';
import { createEmptyDocument } from './document';
import { cutCoversPosition, solvePhysical } from './solver';
import { holeKey } from './geometry';
import type { Board, Cut, VerocadDocument } from './types';

const baseBoard: Board = { strips: 3, holesPerStrip: 8, orientation: 'horizontal' };

function cut(id: string, strip: number, centre: number, extent = 0.5): Cut {
  return { id, strip, centre, extent };
}

function docWithCuts(board: Board, cuts: Cut[]): VerocadDocument {
  return { ...createEmptyDocument(board), cuts };
}

describe('copperSegmentsForStrip', () => {
  it('returns one full segment when there are no cuts', () => {
    expect(copperSegmentsForStrip(0, 5, [])).toEqual([{ start: -0.5, end: 4.5 }]);
  });

  it('opens a real gap for an at-hole cut', () => {
    expect(copperSegmentsForStrip(0, 5, [cut('k1', 0, 2)])).toEqual([
      { start: -0.5, end: 1.5 },
      { start: 2.5, end: 4.5 },
    ]);
  });

  it('handles cuts at the first and last hole without zero-length segments', () => {
    expect(copperSegmentsForStrip(0, 3, [cut('k1', 0, 0)])).toEqual([
      { start: 0.5, end: 2.5 },
    ]);
    expect(copperSegmentsForStrip(0, 3, [cut('k1', 0, 2)])).toEqual([
      { start: -0.5, end: 1.5 },
    ]);
    expect(
      copperSegmentsForStrip(0, 3, [cut('k1', 0, 0), cut('k2', 0, 2)]),
    ).toEqual([{ start: 0.5, end: 1.5 }]);
    expect(copperSegmentsForStrip(0, 1, [cut('k1', 0, 0)])).toEqual([]);
  });

  it('splits a strip at every cut, in order', () => {
    expect(
      copperSegmentsForStrip(0, 8, [cut('k2', 0, 5), cut('k1', 0, 2)]),
    ).toEqual([
      { start: -0.5, end: 1.5 },
      { start: 2.5, end: 4.5 },
      { start: 5.5, end: 7.5 },
    ]);
  });

  it('ignores cuts on other strips', () => {
    const cuts = [cut('k1', 1, 2)];
    expect(copperSegmentsForStrip(0, 5, cuts)).toEqual([{ start: -0.5, end: 4.5 }]);
    expect(copperSegmentsForStrip(2, 5, cuts)).toEqual([{ start: -0.5, end: 4.5 }]);
    expect(stripSegments(baseBoard, cuts)).toEqual([
      { strip: 0, start: -0.5, end: 7.5 },
      { strip: 1, start: -0.5, end: 1.5 },
      { strip: 1, start: 2.5, end: 7.5 },
      { strip: 2, start: -0.5, end: 7.5 },
    ]);
  });

  it('renders a narrow gap for a future knife cut', () => {
    expect(copperSegmentsForStrip(0, 5, [cut('k1', 0, 2.5, 0.25)])).toEqual([
      { start: -0.5, end: 2.25 },
      { start: 2.75, end: 4.5 },
    ]);
  });

  it('merges overlapping and touching gaps', () => {
    expect(
      copperSegmentsForStrip(0, 6, [cut('k1', 0, 2), cut('k2', 0, 2.5, 0.5)]),
    ).toEqual([
      { start: -0.5, end: 1.5 },
      { start: 3, end: 5.5 },
    ]);
    expect(
      copperSegmentsForStrip(0, 6, [cut('k1', 0, 2), cut('k2', 0, 3)]),
    ).toEqual([
      { start: -0.5, end: 1.5 },
      { start: 3.5, end: 5.5 },
    ]);
  });

  it('ignores cuts entirely outside the board and clips partial overlap', () => {
    expect(copperSegmentsForStrip(0, 5, [cut('k1', 0, 10)])).toEqual([
      { start: -0.5, end: 4.5 },
    ]);
    expect(copperSegmentsForStrip(0, 5, [cut('k1', 0, -2, 0.5)])).toEqual([
      { start: -0.5, end: 4.5 },
    ]);
    expect(copperSegmentsForStrip(0, 5, [cut('k1', 0, 0, 1.5)])).toEqual([
      { start: 1.5, end: 4.5 },
    ]);
  });

  it('returns no segments when cuts cover the whole strip', () => {
    expect(
      copperSegmentsForStrip(0, 4, [
        cut('k1', 0, 0, 1.5),
        cut('k2', 0, 3, 1.5),
      ]),
    ).toEqual([]);
  });
});

describe('strip segments agree with the solver', () => {
  const board: Board = { strips: 3, holesPerStrip: 10, orientation: 'horizontal' };

  const cases: { name: string; cuts: Cut[] }[] = [
    { name: 'no cuts', cuts: [] },
    { name: 'single at-hole cut', cuts: [cut('k1', 0, 4)] },
    { name: 'multiple at-hole cuts', cuts: [cut('k1', 0, 2), cut('k2', 0, 7)] },
    { name: 'knife cut', cuts: [cut('k1', 1, 4.5, 0.25)] },
    {
      name: 'mixed at-hole and knife cuts',
      cuts: [
        cut('k1', 0, 1),
        cut('k2', 0, 5.5, 0.25),
        cut('k3', 1, 8),
        cut('k4', 2, 0),
        cut('k5', 2, 9),
      ],
    },
    {
      name: 'cuts on every span',
      cuts: [
        cut('k1', 1, 0.5, 0.25),
        cut('k2', 1, 1.5, 0.25),
        cut('k3', 1, 2.5, 0.25),
        cut('k4', 1, 3.5, 0.25),
        cut('k5', 1, 4.5, 0.25),
        cut('k6', 1, 5.5, 0.25),
        cut('k7', 1, 6.5, 0.25),
        cut('k8', 1, 7.5, 0.25),
        cut('k9', 1, 8.5, 0.25),
      ],
    },
  ];

  for (const testCase of cases) {
    it(testCase.name, () => {
      const doc = docWithCuts(board, testCase.cuts);
      const solve = solvePhysical(doc);
      const segments = stripSegments(board, testCase.cuts);

      for (let strip = 0; strip < board.strips; strip++) {
        const stripSegs = segments.filter((segment) => segment.strip === strip);
        const cutsOnStrip = testCase.cuts.filter((item) => item.strip === strip);
        const isLive = (position: number): boolean =>
          !cutsOnStrip.some((item) => cutCoversPosition(item, position));
        const segmentIndex = (position: number): number =>
          stripSegs.findIndex(
            (segment) => position >= segment.start - 1e-9 && position <= segment.end + 1e-9,
          );

        for (let position = 0; position < board.holesPerStrip; position++) {
          const live = isLive(position);
          expect(segmentIndex(position) >= 0).toBe(live);
          const hole = holeKey({ strip, position });
          expect(solve.holeNet.has(hole)).toBe(live);
        }

        for (let position = 0; position + 1 < board.holesPerStrip; position++) {
          if (!isLive(position) || !isLive(position + 1)) continue;
          const joinedBySolver =
            solve.holeNet.get(holeKey({ strip, position })) ===
            solve.holeNet.get(holeKey({ strip, position: position + 1 }));
          const joinedBySegment = segmentIndex(position) === segmentIndex(position + 1);
          expect(joinedBySegment).toBe(joinedBySolver);
        }
      }
    });
  }
});
