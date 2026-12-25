import { describe, expect, it } from 'vitest';
import { removePinRefs, rewritePinRefs } from './refs';
import type { Net } from './types';

function syntheticNets(): Net[] {
  return [
    { id: 'n1', name: 'VCC', pins: ['U1.1', 'J1.2', 'U1.2'] },
    { id: 'n2', name: 'GND', pins: ['U1.1', 'T1'] },
    { id: 'n3', name: 'SPARE', pins: [] },
  ];
}

describe('rewritePinRefs', () => {
  it('rewrites mapped pinRefs across all nets, preserving net and pin order', () => {
    const nets = syntheticNets();
    const mapping = new Map([
      ['U1.1', 'U9.1'],
      ['U1.2', 'U9.2'],
    ]);
    const next = rewritePinRefs(nets, mapping);
    expect(next).not.toBe(nets);
    expect(next).toEqual([
      { id: 'n1', name: 'VCC', pins: ['U9.1', 'J1.2', 'U9.2'] },
      { id: 'n2', name: 'GND', pins: ['U9.1', 'T1'] },
      { id: 'n3', name: 'SPARE', pins: [] },
    ]);
    // Original untouched.
    expect(nets[0].pins).toEqual(['U1.1', 'J1.2', 'U1.2']);
  });

  it('returns the same array reference when nothing changes', () => {
    const nets = syntheticNets();
    expect(rewritePinRefs(nets, new Map())).toBe(nets);
    expect(rewritePinRefs(nets, new Map([['U9.1', 'U9.2']]))).toBe(nets);
    expect(rewritePinRefs(nets, new Map([['U1.1', 'U1.1']]))).toBe(nets);
  });

  it('only clones nets that actually contain a mapped pinRef', () => {
    const nets = syntheticNets();
    const next = rewritePinRefs(nets, new Map([['J1.2', 'J1.7']]));
    expect(next).not.toBe(nets);
    expect(next[0]).not.toBe(nets[0]);
    expect(next[1]).toBe(nets[1]);
    expect(next[2]).toBe(nets[2]);
    expect(next[0].pins).toEqual(['U1.1', 'J1.7', 'U1.2']);
  });

  it('supports renaming a terminal ref (bare pinRef)', () => {
    const nets = syntheticNets();
    const next = rewritePinRefs(nets, new Map([['T1', 'B+']]));
    expect(next[1].pins).toEqual(['U1.1', 'B+']);
  });
});

describe('removePinRefs', () => {
  it('removes every listed pinRef from all nets and keeps empty nets', () => {
    const nets = syntheticNets();
    const next = removePinRefs(nets, new Set(['U1.1', 'U1.2', 'T1']));
    expect(next).toEqual([
      { id: 'n1', name: 'VCC', pins: ['J1.2'] },
      { id: 'n2', name: 'GND', pins: [] },
      { id: 'n3', name: 'SPARE', pins: [] },
    ]);
  });

  it('returns the same array reference when no pinRef is present', () => {
    const nets = syntheticNets();
    expect(removePinRefs(nets, new Set())).toBe(nets);
    expect(removePinRefs(nets, new Set(['X9.1']))).toBe(nets);
  });
});
