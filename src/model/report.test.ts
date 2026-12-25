import { describe, expect, it } from 'vitest';
import type { CheckWarning, PinGroup } from './solver';
import {
  formatNetGroups,
  formatShortedWith,
  formatWarning,
  netStatusLabel,
  warningKey,
  warningTypeLabel,
} from './report';

describe('net status formatting', () => {
  it('labels every net status', () => {
    expect(netStatusLabel('fulfilled')).toBe('Fulfilled');
    expect(netStatusLabel('open')).toBe('Open');
    expect(netStatusLabel('shorted')).toBe('Shorted');
    expect(netStatusLabel('empty')).toBe('Empty');
  });

  it('formats open-net groups, including multi-pin groups', () => {
    const groups: PinGroup[] = [
      { physicalNetId: 'p1', pins: ['R1.2'] },
      { physicalNetId: 'p2', pins: ['LED1.A'] },
    ];
    expect(formatNetGroups(groups)).toBe('R1.2 | LED1.A');

    const split: PinGroup[] = [
      { physicalNetId: 'p1', pins: ['J2.1', 'J2.5'] },
      { physicalNetId: null, pins: ['Q1.2'] },
    ];
    expect(formatNetGroups(split)).toBe('J2.1, J2.5 | Q1.2');
    expect(formatNetGroups([])).toBe('');
  });

  it('formats shorted-with lists by resolving net names', () => {
    const names = new Map([
      ['n1', 'VCC'],
      ['n4', 'AUX'],
    ]);
    expect(formatShortedWith(['n4'], names)).toBe('Shorted with AUX');
    expect(formatShortedWith(['n4', 'missing'], names)).toBe('Shorted with AUX, missing');
    expect(formatShortedWith([], names)).toBe('');
  });
});

describe('warning formatting', () => {
  const names = new Map([['n1', 'VCC']]);

  const pinOnCut: CheckWarning = {
    type: 'pin-on-cut-hole',
    pin: 'J2.8',
    componentId: 'c3',
    hole: { strip: 12, position: 18 },
  };
  const wireOnCut: CheckWarning = {
    type: 'wire-endpoint-on-cut-hole',
    wireId: 'w6',
    endpoint: 'b',
    hole: { strip: 16, position: 25 },
  };
  const unassigned: CheckWarning = {
    type: 'unassigned-pin-on-defined-net',
    pin: 'J1.5',
    netId: 'n1',
    physicalNetId: 'p4',
  };

  it('gives each warning type a readable label and stable unique key', () => {
    expect(warningTypeLabel(pinOnCut)).toBe('Pin on cut hole');
    expect(warningTypeLabel(wireOnCut)).toBe('Wire endpoint on cut hole');
    expect(warningTypeLabel(unassigned)).toBe('Unassigned pin on defined net');

    const keys = [warningKey(pinOnCut), warningKey(wireOnCut), warningKey(unassigned)];
    expect(keys.every((key) => key.length > 0)).toBe(true);
    expect(new Set(keys).size).toBe(3);
    // Same warning produces the same key.
    expect(warningKey({ ...wireOnCut })).toBe(warningKey(wireOnCut));
    // Different endpoint of the same wire is a different warning.
    expect(warningKey({ ...wireOnCut, endpoint: 'a' })).not.toBe(warningKey(wireOnCut));
  });

  it('formats warning messages with holes and resolved net names', () => {
    expect(formatWarning(pinOnCut, names)).toBe(
      'Pin J2.8 sits on cut hole (strip 12, position 18) and connects to nothing.',
    );
    expect(formatWarning(wireOnCut, names)).toBe(
      'Wire w6 endpoint B sits on cut hole (strip 16, position 25) and connects to nothing.',
    );
    expect(formatWarning(unassigned, names)).toBe('Unassigned pin J1.5 touches VCC copper.');
    // Unknown net ids fall back to the id rather than blank text.
    expect(formatWarning(unassigned, new Map())).toBe(
      'Unassigned pin J1.5 touches n1 copper.',
    );
  });
});
