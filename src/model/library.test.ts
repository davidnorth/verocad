import { describe, expect, it } from 'vitest';
import { createEmptyDocument } from './document';
import {
  autoRef,
  buildComponent,
  componentPinsInBounds,
  deriveBody,
  describeKind,
  DIP_PIN_COUNT,
  firstOutOfBoundsPin,
  HEADER_1X_PIN_COUNT,
  HEADER_2X_COLUMNS,
  kindFromTemplate,
  pinsForKind,
  refPrefixForKind,
  rotateComponentAboutPin1,
  translateComponent,
  validateKind,
} from './library';
import { pinRefOf } from './refs';
import type { Component, ComponentKind, VerocadDocument } from './types';
import { renderBoardContent } from '../render/svg';

function pinTable(component: Component): [string, number, number][] {
  return component.pins.map((pin) => [pin.name, pin.hole.strip, pin.hole.position]);
}

function docWithRefs(refs: string[]): VerocadDocument {
  const base = createEmptyDocument();
  const components: Component[] = refs.map((ref, index) => ({
    id: `c${index + 1}`,
    ref,
    kind: { type: 'terminal' },
    body: { strip: 0, position: index, width: 0.9, height: 0.9 },
    pins: [{ name: '1', hole: { strip: 0, position: Math.min(index, base.board.holesPerStrip - 1) } }],
  }));
  return { ...base, components };
}

describe('library templates: pin numbering and positions', () => {
  it('builds DIP-N pins along the anchor strip and back along strip s+3', () => {
    const dip8 = buildComponent({ type: 'dip', pinCount: 8 }, { strip: 3, position: 5 }, 'U1', 'c1');
    expect(pinTable(dip8)).toEqual([
      ['1', 3, 5],
      ['2', 3, 6],
      ['3', 3, 7],
      ['4', 3, 8],
      ['5', 6, 8],
      ['6', 6, 7],
      ['7', 6, 6],
      ['8', 6, 5],
    ]);

    const dip14 = buildComponent({ type: 'dip', pinCount: 14 }, { strip: 0, position: 0 }, 'U2', 'c2');
    expect(dip14.pins).toHaveLength(14);
    expect(dip14.pins[0].hole).toEqual({ strip: 0, position: 0 });
    expect(dip14.pins[6].hole).toEqual({ strip: 0, position: 6 });
    expect(dip14.pins[7].hole).toEqual({ strip: 3, position: 6 });
    expect(dip14.pins[13].hole).toEqual({ strip: 3, position: 0 });
    expect(dip14.pins[13].name).toBe('14');

    const dip28 = buildComponent({ type: 'dip', pinCount: 28 }, { strip: 0, position: 0 }, 'U3', 'c3');
    expect(dip28.pins[13].hole).toEqual({ strip: 0, position: 13 });
    expect(dip28.pins[14].hole).toEqual({ strip: 3, position: 13 });
    expect(dip28.pins[27].name).toBe('28');
    expect(dip28.pins[27].hole).toEqual({ strip: 3, position: 0 });
  });

  it('builds 1×N header pins in a row along the anchor strip', () => {
    const header = buildComponent(
      { type: 'header-1x', pinCount: 6 },
      { strip: 8, position: 3 },
      'J1',
      'c1',
    );
    expect(pinTable(header)).toEqual([
      ['1', 8, 3],
      ['2', 8, 4],
      ['3', 8, 5],
      ['4', 8, 6],
      ['5', 8, 7],
      ['6', 8, 8],
    ]);
  });

  it('builds 2×N header pins with odd pins on strip s and even pins on strip s+1', () => {
    const header = buildComponent(
      { type: 'header-2x', pinCount: 10 },
      { strip: 11, position: 15 },
      'J2',
      'c1',
    );
    expect(pinTable(header)).toEqual([
      ['1', 11, 15],
      ['2', 12, 15],
      ['3', 11, 16],
      ['4', 12, 16],
      ['5', 11, 17],
      ['6', 12, 17],
      ['7', 11, 18],
      ['8', 12, 18],
      ['9', 11, 19],
      ['10', 12, 19],
    ]);

    const small = buildComponent({ type: 'header-2x', pinCount: 4 }, { strip: 0, position: 0 }, 'J3', 'c2');
    expect(pinTable(small)).toEqual([
      ['1', 0, 0],
      ['2', 1, 0],
      ['3', 0, 1],
      ['4', 1, 1],
    ]);
  });

  it('builds TO-92 pins down the strip column', () => {
    const to92 = buildComponent({ type: 'to92' }, { strip: 14, position: 22 }, 'Q1', 'c1');
    expect(pinTable(to92)).toEqual([
      ['1', 14, 22],
      ['2', 15, 22],
      ['3', 16, 22],
    ]);
  });

  it('builds a single-pin terminal referenced by its ref alone', () => {
    const terminal = buildComponent({ type: 'terminal' }, { strip: 0, position: 1 }, 'B+', 'c1');
    expect(terminal.pins).toEqual([{ name: '1', hole: { strip: 0, position: 1 } }]);
    expect(pinRefOf(terminal, terminal.pins[0])).toBe('B+');
    expect(terminal.body).toEqual({ strip: -0.45, position: 0.55, width: 0.9, height: 0.9 });
  });

  it('returns no template pins for ad-hoc kinds', () => {
    expect(pinsForKind({ type: 'adhoc' }, { strip: 0, position: 0 })).toEqual([]);
  });
});

describe('body derivation', () => {
  it('derives bodies from pin bounds plus template margins', () => {
    const dip8 = buildComponent({ type: 'dip', pinCount: 8 }, { strip: 3, position: 5 }, 'U1', 'c1');
    expect(dip8.body).toEqual({ strip: 2.35, position: 4.35, width: 4.3, height: 4.3 });

    const dip4 = buildComponent({ type: 'dip', pinCount: 4 }, { strip: 0, position: 0 }, 'U2', 'c2');
    expect(dip4.body).toEqual({ strip: -0.65, position: -0.65, width: 2.3, height: 4.3 });

    const header1 = buildComponent(
      { type: 'header-1x', pinCount: 6 },
      { strip: 8, position: 3 },
      'J1',
      'c3',
    );
    expect(header1.body).toEqual({ strip: 7.35, position: 2.5, width: 6, height: 1.3 });

    const header2 = buildComponent(
      { type: 'header-2x', pinCount: 10 },
      { strip: 11, position: 15 },
      'J2',
      'c4',
    );
    expect(header2.body).toEqual({ strip: 10.35, position: 14.35, width: 5.3, height: 2.3 });

    const to92 = buildComponent({ type: 'to92' }, { strip: 14, position: 22 }, 'Q1', 'c5');
    expect(to92.body).toEqual({ strip: 13.6, position: 21.25, width: 1.5, height: 3.8 });
  });

  it('matches the demo fixture body rectangles', () => {
    const dip8 = buildComponent({ type: 'dip', pinCount: 8 }, { strip: 3, position: 5 }, 'U1', 'c1');
    const header1 = buildComponent(
      { type: 'header-1x', pinCount: 6 },
      { strip: 8, position: 3 },
      'J1',
      'c2',
    );
    const header2 = buildComponent(
      { type: 'header-2x', pinCount: 10 },
      { strip: 11, position: 15 },
      'J2',
      'c3',
    );
    const to92 = buildComponent({ type: 'to92' }, { strip: 14, position: 22 }, 'Q1', 'c4');
    expect(dip8.body).toEqual({ strip: 2.35, position: 4.35, width: 4.3, height: 4.3 });
    expect(header1.body).toEqual({ strip: 7.35, position: 2.5, width: 6, height: 1.3 });
    expect(header2.body).toEqual({ strip: 10.35, position: 14.35, width: 5.3, height: 2.3 });
    expect(to92.body).toEqual({ strip: 13.6, position: 21.25, width: 1.5, height: 3.8 });
  });

  it('derives an ad-hoc body from pin bounds with its margins and handles empty pins', () => {
    const pins = [
      { name: '1', hole: { strip: 9, position: 12 } },
      { name: '2', hole: { strip: 12, position: 12 } },
    ];
    expect(deriveBody({ type: 'adhoc' }, pins)).toEqual({
      strip: 8.35,
      position: 11.55,
      width: 0.9,
      height: 4.3,
    });
    expect(
      deriveBody(
        {
          type: 'adhoc',
          bodyMargins: { stripLow: 1, stripHigh: 2, positionLow: 0.5, positionHigh: 1.5 },
        },
        pins,
      ),
    ).toEqual({
      strip: 7.35,
      position: 11.05,
      width: 2.9,
      height: 7.3,
    });
    expect(
      deriveBody(
        {
          type: 'adhoc',
          bodyMargins: { stripLow: -1, stripHigh: 0, positionLow: -0.2, positionHigh: 0 },
        },
        pins,
      ),
    ).toEqual({
      strip: 9.35,
      position: 11.75,
      width: 0.7,
      height: 3.3,
    });
    expect(deriveBody({ type: 'adhoc' }, [])).toEqual({
      strip: 0,
      position: 0,
      width: 0,
      height: 0,
    });
  });
});

describe('template validation and kindFromTemplate', () => {
  it('exposes the locked ranges and defaults', () => {
    expect(DIP_PIN_COUNT).toMatchObject({ min: 4, max: 28, step: 2 });
    expect(HEADER_1X_PIN_COUNT).toMatchObject({ min: 1, max: 40 });
    expect(HEADER_2X_COLUMNS).toMatchObject({ min: 2, max: 40 });
    expect(DIP_PIN_COUNT.default % 2).toBe(0);
  });

  it('builds valid kinds from picker inputs and rejects out-of-range values', () => {
    expect(kindFromTemplate('dip')).toEqual({ ok: true, kind: { type: 'dip', pinCount: 14 } });
    expect(kindFromTemplate('dip', 4)).toEqual({ ok: true, kind: { type: 'dip', pinCount: 4 } });
    expect(kindFromTemplate('dip', 28)).toEqual({ ok: true, kind: { type: 'dip', pinCount: 28 } });
    for (const bad of [2, 3, 13, 29, 30, 4.5, Number.NaN]) {
      const result = kindFromTemplate('dip', bad);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error).toMatch(/even whole number from 4 to 28/);
    }

    expect(kindFromTemplate('header-1x', 1)).toEqual({
      ok: true,
      kind: { type: 'header-1x', pinCount: 1 },
    });
    expect(kindFromTemplate('header-1x', 40)).toEqual({
      ok: true,
      kind: { type: 'header-1x', pinCount: 40 },
    });
    for (const bad of [0, 41, 2.5, Number.NaN]) {
      const result = kindFromTemplate('header-1x', bad);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error).toMatch(/from 1 to 40/);
    }

    // For 2×N, the input N is the column count and pinCount is 2N.
    expect(kindFromTemplate('header-2x', 5)).toEqual({
      ok: true,
      kind: { type: 'header-2x', pinCount: 10 },
    });
    expect(kindFromTemplate('header-2x')).toEqual({
      ok: true,
      kind: { type: 'header-2x', pinCount: HEADER_2X_COLUMNS.default * 2 },
    });
    expect(kindFromTemplate('header-2x', 2)).toEqual({
      ok: true,
      kind: { type: 'header-2x', pinCount: 4 },
    });
    expect(kindFromTemplate('header-2x', 40)).toEqual({
      ok: true,
      kind: { type: 'header-2x', pinCount: 80 },
    });
    for (const bad of [1, 41, 3.5, Number.NaN]) {
      const result = kindFromTemplate('header-2x', bad);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error).toMatch(/from 2 to 40/);
    }

    expect(kindFromTemplate('to92')).toEqual({ ok: true, kind: { type: 'to92' } });
    expect(kindFromTemplate('terminal')).toEqual({ ok: true, kind: { type: 'terminal' } });
  });

  it('validateKind enforces the stored kind parameter ranges', () => {
    const valid: ComponentKind[] = [
      { type: 'dip', pinCount: 4 },
      { type: 'dip', pinCount: 28 },
      { type: 'header-1x', pinCount: 1 },
      { type: 'header-1x', pinCount: 40 },
      { type: 'header-2x', pinCount: 4 },
      { type: 'header-2x', pinCount: 10 },
      { type: 'header-2x', pinCount: 80 },
      { type: 'to92' },
      { type: 'terminal' },
      { type: 'adhoc' },
      {
        type: 'adhoc',
        bodyMargins: { stripLow: 0, stripHigh: 2, positionLow: 0.5, positionHigh: 1 },
      },
      {
        type: 'adhoc',
        bodyMargins: { stripLow: -1, stripHigh: 0, positionLow: -0.25, positionHigh: 0.5 },
      },
    ];
    for (const kind of valid) expect(validateKind(kind)).toBeNull();

    const invalid: ComponentKind[] = [
      { type: 'dip', pinCount: 2 },
      { type: 'dip', pinCount: 5 },
      { type: 'dip', pinCount: 30 },
      { type: 'header-1x', pinCount: 0 },
      { type: 'header-1x', pinCount: 41 },
      { type: 'header-2x', pinCount: 2 },
      { type: 'header-2x', pinCount: 5 },
      { type: 'header-2x', pinCount: 82 },
      {
        type: 'adhoc',
        bodyMargins: { stripLow: Number.NaN, stripHigh: 0, positionLow: 0, positionHigh: 0 },
      },
    ];
    for (const kind of invalid) expect(validateKind(kind)).not.toBeNull();
  });

  it('describes kinds and maps reference prefixes', () => {
    expect(describeKind({ type: 'dip', pinCount: 14 })).toBe('DIP-14');
    expect(describeKind({ type: 'header-1x', pinCount: 8 })).toBe('1×8 header');
    expect(describeKind({ type: 'header-2x', pinCount: 10 })).toBe('2×5 header');
    expect(describeKind({ type: 'to92' })).toBe('TO-92');
    expect(describeKind({ type: 'terminal' })).toBe('Terminal');
    expect(describeKind({ type: 'adhoc' })).toBe('Ad-hoc part');
    expect(refPrefixForKind({ type: 'dip', pinCount: 8 })).toBe('U');
    expect(refPrefixForKind({ type: 'header-1x', pinCount: 4 })).toBe('J');
    expect(refPrefixForKind({ type: 'header-2x', pinCount: 10 })).toBe('J');
    expect(refPrefixForKind({ type: 'to92' })).toBe('Q');
    expect(refPrefixForKind({ type: 'terminal' })).toBe('T');
    expect(refPrefixForKind({ type: 'adhoc' })).toBe('X');
  });
});

describe('auto references', () => {
  it('picks the smallest positive integer not in use with the kind prefix', () => {
    const doc = docWithRefs(['U1', 'U3', 'J1', 'J2', 'Q1', 'T1', 'X1']);
    expect(autoRef(doc, { type: 'dip', pinCount: 8 })).toBe('U2');
    expect(autoRef(doc, { type: 'header-1x', pinCount: 4 })).toBe('J3');
    expect(autoRef(doc, { type: 'header-2x', pinCount: 10 })).toBe('J3');
    expect(autoRef(doc, { type: 'to92' })).toBe('Q2');
    expect(autoRef(doc, { type: 'terminal' })).toBe('T2');
    expect(autoRef(doc, { type: 'adhoc' })).toBe('X2');
  });

  it('starts at 1 on an empty document and skips occupied runs', () => {
    const empty = createEmptyDocument();
    expect(autoRef(empty, { type: 'dip', pinCount: 8 })).toBe('U1');
    expect(autoRef(empty, { type: 'terminal' })).toBe('T1');

    const filled = docWithRefs(['U1', 'U2', 'U4']);
    expect(autoRef(filled, { type: 'dip', pinCount: 8 })).toBe('U3');
    const run = docWithRefs(['U1', 'U2', 'U3']);
    expect(autoRef(run, { type: 'dip', pinCount: 28 })).toBe('U4');
  });

  it('ignores refs with other prefixes and is case-sensitive', () => {
    const doc = docWithRefs(['u1', 'R1']);
    expect(autoRef(doc, { type: 'dip', pinCount: 8 })).toBe('U1');
  });
});

describe('move and rotate helpers', () => {
  it('translates all pins and recomputes the body without mutating the input', () => {
    const dip8 = buildComponent({ type: 'dip', pinCount: 8 }, { strip: 3, position: 5 }, 'U1', 'c1');
    const moved = translateComponent(dip8, 2, 3);
    expect(moved).not.toBe(dip8);
    expect(moved.pins[0].hole).toEqual({ strip: 5, position: 8 });
    expect(moved.pins[4].hole).toEqual({ strip: 8, position: 11 });
    expect(moved.body).toEqual({ strip: 4.35, position: 7.35, width: 4.3, height: 4.3 });
    expect(dip8.pins[0].hole).toEqual({ strip: 3, position: 5 });
    expect(dip8.body.strip).toBe(2.35);
    expect(translateComponent(dip8, 0, 0)).toBe(dip8);
  });

  it('rotates 90° clockwise about pin 1 using (ds, dp) → (dp, −ds)', () => {
    const dip8 = buildComponent({ type: 'dip', pinCount: 8 }, { strip: 3, position: 5 }, 'U1', 'c1');
    const rotated = rotateComponentAboutPin1(dip8);
    expect(pinTable(rotated)).toEqual([
      ['1', 3, 5],
      ['2', 4, 5],
      ['3', 5, 5],
      ['4', 6, 5],
      ['5', 6, 2],
      ['6', 5, 2],
      ['7', 4, 2],
      ['8', 3, 2],
    ]);
    expect(rotated.body).toEqual({ strip: 2.35, position: 1.35, width: 4.3, height: 4.3 });
    // Original untouched.
    expect(dip8.pins[1].hole).toEqual({ strip: 3, position: 6 });

    // Rotating a single-row header turns it into a column from the anchor.
    const header = buildComponent({ type: 'header-1x', pinCount: 3 }, { strip: 1, position: 1 }, 'J1', 'c2');
    const headerRotated = rotateComponentAboutPin1(header);
    expect(pinTable(headerRotated)).toEqual([
      ['1', 1, 1],
      ['2', 2, 1],
      ['3', 3, 1],
    ]);
    expect(headerRotated.body).toEqual({ strip: 0.35, position: 0.5, width: 1, height: 3.3 });
  });

  it('returns to the original geometry after four rotations', () => {
    const original = buildComponent({ type: 'to92' }, { strip: 14, position: 22 }, 'Q1', 'c1');
    let current = original;
    for (let i = 0; i < 4; i++) current = rotateComponentAboutPin1(current);
    expect(current.pins).toEqual(original.pins);
    expect(current.body).toEqual(original.body);
  });

  it('leaves a terminal unchanged by rotation', () => {
    const terminal = buildComponent({ type: 'terminal' }, { strip: 0, position: 4 }, 'T1', 'c1');
    const rotated = rotateComponentAboutPin1(terminal);
    expect(rotated.pins).toEqual(terminal.pins);
    expect(rotated.body).toEqual(terminal.body);
  });
});

describe('bounds helpers', () => {
  it('detects the first pin that falls outside the board', () => {
    const board = createEmptyDocument({ strips: 20, holesPerStrip: 30 }).board;
    const fits = buildComponent({ type: 'dip', pinCount: 8 }, { strip: 16, position: 0 }, 'U1', 'c1');
    expect(componentPinsInBounds(board, fits)).toBe(true);
    expect(firstOutOfBoundsPin(board, fits)).toBeNull();

    // DIP pin 5 sits on strip s+3 = 20, just off a 20-strip board.
    const overflows = buildComponent({ type: 'dip', pinCount: 8 }, { strip: 17, position: 0 }, 'U2', 'c2');
    expect(componentPinsInBounds(board, overflows)).toBe(false);
    expect(firstOutOfBoundsPin(board, overflows)?.name).toBe('5');
  });
});

describe('pin-1 marker rendering', () => {
  it('renders a pin-1 marker and both end pins for a library-built part', () => {
    const dip8 = buildComponent({ type: 'dip', pinCount: 8 }, { strip: 3, position: 5 }, 'U1', 'c1');
    const doc: VerocadDocument = {
      ...createEmptyDocument({ strips: 20, holesPerStrip: 30 }),
      components: [dip8],
    };
    const content = renderBoardContent(doc);
    expect(content).toContain('data-pin1-marker="true"');
    expect(content).toContain('data-pin-ref="U1.1"');
    expect(content).toContain('data-pin-ref="U1.8"');
    expect(content).toContain('data-body-label="true">U1</text>');
  });
});
