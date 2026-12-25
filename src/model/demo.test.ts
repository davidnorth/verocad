import { describe, expect, it } from 'vitest';
import { createDemoDocument } from './demo';
import { isHoleInBounds } from './geometry';
import { findPin } from './refs';
import { checkNets } from './solver';
import type { ComponentKind } from './types';

const ALL_KINDS: ComponentKind['type'][] = [
  'dip',
  'header-1x',
  'header-2x',
  'to92',
  'terminal',
  'adhoc',
];

describe('createDemoDocument', () => {
  const doc = createDemoDocument();

  it('is a rich default-board fixture with every component kind', () => {
    expect(doc.version).toBe(1);
    expect(doc.board).toEqual({ strips: 20, holesPerStrip: 30, orientation: 'horizontal' });
    const kinds = new Set(doc.components.map((component) => component.kind.type));
    for (const kind of ALL_KINDS) expect(kinds.has(kind)).toBe(true);
    expect(doc.components.some((component) => component.colour)).toBe(true);
    expect(doc.wires.length).toBeGreaterThanOrEqual(4);
    expect(doc.cuts.length).toBeGreaterThanOrEqual(4);
    expect(doc.nets.length).toBeGreaterThanOrEqual(4);
  });

  it('keeps every pin, wire endpoint, cut and body on the board', () => {
    const { board } = doc;
    for (const component of doc.components) {
      for (const pin of component.pins) {
        expect(isHoleInBounds(board, pin.hole)).toBe(true);
      }
      const { body } = component;
      expect(body.width).toBeGreaterThan(0);
      expect(body.height).toBeGreaterThan(0);
      expect(body.strip).toBeGreaterThanOrEqual(-0.5);
      expect(body.position).toBeGreaterThanOrEqual(-0.5);
      expect(body.strip + body.height).toBeLessThanOrEqual(board.strips - 0.5);
      expect(body.position + body.width).toBeLessThanOrEqual(board.holesPerStrip - 0.5);
    }
    for (const wire of doc.wires) {
      expect(isHoleInBounds(board, wire.a)).toBe(true);
      expect(isHoleInBounds(board, wire.b)).toBe(true);
    }
    for (const cut of doc.cuts) {
      expect(Number.isInteger(cut.strip)).toBe(true);
      expect(cut.strip).toBeGreaterThanOrEqual(0);
      expect(cut.strip).toBeLessThan(board.strips);
      expect(Number.isInteger(cut.centre)).toBe(true);
      expect(cut.centre).toBeGreaterThanOrEqual(0);
      expect(cut.centre).toBeLessThan(board.holesPerStrip);
      expect(cut.extent).toBe(0.5);
    }
  });

  it('keeps wires straight, perpendicular to the strips', () => {
    const pairs = new Set<string>();
    for (const wire of doc.wires) {
      expect(wire.a.position).toBe(wire.b.position);
      expect(wire.a.strip).not.toBe(wire.b.strip);
      const key = [wire.a, wire.b]
        .map((hole) => `${hole.strip},${hole.position}`)
        .sort()
        .join('|');
      expect(pairs.has(key)).toBe(false);
      pairs.add(key);
    }
  });

  it('has unique ids/refs, valid pin names and nets referencing existing pins', () => {
    const ids = [
      ...doc.components.map((component) => component.id),
      ...doc.wires.map((wire) => wire.id),
      ...doc.cuts.map((cut) => cut.id),
      ...doc.nets.map((net) => net.id),
    ];
    expect(new Set(ids).size).toBe(ids.length);

    const refs = new Set<string>();
    for (const component of doc.components) {
      expect(component.ref.length).toBeGreaterThan(0);
      expect(component.ref).not.toContain('.');
      expect(refs.has(component.ref)).toBe(false);
      refs.add(component.ref);

      const pinNames = new Set<string>();
      for (const pin of component.pins) {
        expect(pin.name.length).toBeGreaterThan(0);
        expect(pin.name).not.toContain('.');
        expect(pinNames.has(pin.name)).toBe(false);
        pinNames.add(pin.name);
      }
    }

    const assigned = new Set<string>();
    for (const net of doc.nets) {
      expect(net.name.length).toBeGreaterThan(0);
      for (const pinRef of net.pins) {
        expect(findPin(doc, pinRef)).not.toBeNull();
        expect(assigned.has(pinRef)).toBe(false);
        assigned.add(pinRef);
      }
    }
  });

  it('exercises fulfilled, open, shorted and empty nets plus solver warnings', () => {
    const result = checkNets(doc);
    const byName = new Map(result.nets.map((net) => [net.name, net] as const));
    expect(byName.get('VCC')?.status).toBe('shorted');
    expect(byName.get('AUX')?.status).toBe('shorted');
    expect(byName.get('GND')?.status).toBe('fulfilled');
    expect(byName.get('SIG')?.status).toBe('open');
    expect(byName.get('SPARE')?.status).toBe('empty');

    const vcc = byName.get('VCC');
    const aux = byName.get('AUX');
    expect(vcc?.shortedWith).toEqual(['n4']);
    expect(aux?.shortedWith).toEqual(['n1']);

    const sig = byName.get('SIG');
    expect(sig?.groups.map((group) => group.pins)).toEqual([
      ['J2.1', 'J2.5'],
      ['Q1.2'],
    ]);

    expect(
      result.warnings.some(
        (warning) => warning.type === 'pin-on-cut-hole' && warning.pin === 'J2.8',
      ),
    ).toBe(true);
    expect(
      result.warnings.some(
        (warning) =>
          warning.type === 'wire-endpoint-on-cut-hole' &&
          warning.wireId === 'w6' &&
          warning.endpoint === 'b',
      ),
    ).toBe(true);
    expect(result.shortedPhysicalNetIds.length).toBeGreaterThanOrEqual(1);
  });
});
