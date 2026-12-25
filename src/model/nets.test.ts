import { describe, expect, it } from 'vitest';
import { createEmptyDocument } from './document';
import { placeAdhocComponent, placeComponent } from './components';
import {
  assignPinToNet,
  autoNetName,
  createNet,
  deleteNet,
  findNetForPin,
  movePinBetweenNets,
  renameNet,
  resolvePinClick,
  unassignPinFromNet,
  validateNetName,
} from './nets';
import type { VerocadDocument } from './types';

/** 6×10 board with R1 (R1.1, R1.2), terminal B+, and U1 (U1.1..U1.8). */
function baseDoc(): VerocadDocument {
  let doc = createEmptyDocument({ strips: 6, holesPerStrip: 10 });
  const r = placeAdhocComponent(
    doc,
    [
      { strip: 0, position: 0 },
      { strip: 2, position: 2 },
    ],
    { ref: 'R1', id: 'c1' },
  );
  if (!r.ok) throw new Error(r.error);
  doc = r.doc;
  const t = placeComponent(doc, { type: 'terminal' }, { strip: 0, position: 3 }, { ref: 'B+', id: 'c2' });
  if (!t.ok) throw new Error(t.error);
  doc = t.doc;
  const u = placeComponent(doc, { type: 'dip', pinCount: 8 }, { strip: 1, position: 4 }, { ref: 'U1', id: 'c3' });
  if (!u.ok) throw new Error(u.error);
  return u.doc;
}

function docWithNets(): VerocadDocument {
  const doc = baseDoc();
  return {
    ...doc,
    nets: [
      { id: 'n1', name: 'VCC', pins: ['R1.1', 'B+'] },
      { id: 'n2', name: 'GND', pins: ['R1.2'] },
      { id: 'n3', name: 'SPARE', pins: [] },
    ],
  };
}

describe('net name validation and creation', () => {
  it('trims, rejects empty and rejects duplicate names (ignoring the renamed net)', () => {
    const doc = docWithNets();
    expect(validateNetName(doc, '  SIGNAL  ')).toEqual({ ok: true, name: 'SIGNAL' });
    expect(validateNetName(doc, '   ')).toEqual({
      ok: false,
      error: 'Net name must not be empty.',
    });
    expect(validateNetName(doc, 'VCC')).toEqual({
      ok: false,
      error: 'Net name "VCC" is already in use.',
    });
    expect(validateNetName(doc, 'VCC', 'n1')).toEqual({ ok: true, name: 'VCC' });
  });

  it('auto-names the smallest unused Net number', () => {
    const doc = docWithNets();
    expect(autoNetName(doc)).toBe('Net1');
    expect(autoNetName({ ...doc, nets: [{ id: 'n1', name: 'Net1', pins: [] }, { id: 'n2', name: 'Net3', pins: [] }] })).toBe(
      'Net2',
    );
  });

  it('creates auto-named and explicitly named empty nets without mutating the input', () => {
    const doc = docWithNets();
    const first = createNet(doc, undefined, { id: 'n9' });
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(first.net).toEqual({ id: 'n9', name: 'Net1', pins: [] });
    expect(first.doc.nets).toHaveLength(4);
    expect(doc.nets).toHaveLength(3);

    const second = createNet(first.doc, '  SIGNAL  ', { id: 'n10' });
    expect(second.ok).toBe(true);
    if (!second.ok) return;
    expect(second.net.name).toBe('SIGNAL');
    expect(createNet(first.doc, '   ').ok).toBe(false);
    expect(createNet(first.doc, 'GND').ok).toBe(false);
    expect(createNet(doc, 'X', { id: 'n1' }).ok).toBe(false);
  });

  it('generates unique net ids that avoid existing fixture ids and never reuse them', () => {
    const doc = docWithNets();
    const a = createNet(doc);
    const b = createNet(a.ok ? a.doc : doc);
    expect(a.ok && b.ok).toBe(true);
    if (!a.ok || !b.ok) return;
    expect(a.net.id).not.toBe(b.net.id);
    expect(doc.nets.some((net) => net.id === a.net.id)).toBe(false);
    expect(a.doc.nets.some((net) => net.id === b.net.id)).toBe(false);
  });
});

describe('renameNet / deleteNet', () => {
  it('renames a net trimmed and treats an unchanged name as a no-op', () => {
    const doc = docWithNets();
    const renamed = renameNet(doc, 'n1', '  3V3  ');
    expect(renamed.ok).toBe(true);
    if (!renamed.ok) return;
    expect(renamed.doc.nets[0].name).toBe('3V3');
    expect(renamed.doc.nets[0].pins).toEqual(['R1.1', 'B+']);
    expect(doc.nets[0].name).toBe('VCC');
    expect(renameNet(renamed.doc, 'n1', '3V3')).toEqual({ ok: true, doc: renamed.doc });
    expect(renameNet(doc, 'n1', 'GND').ok).toBe(false);
    expect(renameNet(doc, 'missing', 'X')).toEqual({ ok: false, error: 'Net not found.' });
  });

  it('deletes a net so its pins become unassigned, keeping other nets', () => {
    const doc = docWithNets();
    const result = deleteNet(doc, 'n2');
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.doc.nets.map((net) => net.id)).toEqual(['n1', 'n3']);
    expect(findNetForPin(result.doc, 'R1.2')).toBeNull();
    expect(doc.nets).toHaveLength(3);
    expect(deleteNet(doc, 'missing')).toEqual({ ok: false, error: 'Net not found.' });
  });
});

describe('pin assignment helpers', () => {
  it('assigns pins in order, supports terminals, and rejects duplicate/unknown pins', () => {
    const doc = docWithNets();
    expect(findNetForPin(doc, 'R1.1')?.id).toBe('n1');
    expect(findNetForPin(doc, 'U1.8')).toBeNull();

    const assigned = assignPinToNet(doc, 'n3', 'U1.8');
    expect(assigned.ok).toBe(true);
    if (!assigned.ok) return;
    expect(assigned.doc.nets[2].pins).toEqual(['U1.8']);
    const assignedAgain = assignPinToNet(assigned.doc, 'n3', 'U1.1');
    expect(assignedAgain.ok).toBe(true);
    if (!assignedAgain.ok) return;
    expect(assignedAgain.doc.nets[2].pins).toEqual(['U1.8', 'U1.1']);
    expect(assignedAgain.doc.nets[0].pins).toEqual(['R1.1', 'B+']);

    // Already on this net: no-op same document reference.
    expect(assignPinToNet(doc, 'n1', 'R1.1')).toEqual({ ok: true, doc });

    // Already on another net: rejected, original untouched.
    const conflict = assignPinToNet(doc, 'n3', 'R1.1');
    expect(conflict).toEqual({
      ok: false,
      error: 'Pin R1.1 is already assigned to net "VCC".',
    });

    expect(assignPinToNet(doc, 'n3', 'R9.9')).toEqual({
      ok: false,
      error: 'Pin "R9.9" does not exist.',
    });
    expect(assignPinToNet(doc, 'missing', 'R1.1')).toEqual({
      ok: false,
      error: 'Net not found.',
    });
  });

  it('unassigns a pin while preserving the remaining pin order and keeps empty nets', () => {
    const doc = docWithNets();
    const first = unassignPinFromNet(doc, 'n1', 'R1.1');
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(first.doc.nets[0]).toEqual({ id: 'n1', name: 'VCC', pins: ['B+'] });

    const second = unassignPinFromNet(first.doc, 'n1', 'B+');
    expect(second.ok).toBe(true);
    if (!second.ok) return;
    expect(second.doc.nets.map((net) => net.id)).toEqual(['n1', 'n2', 'n3']);
    expect(second.doc.nets[0].pins).toEqual([]);

    // Removing an absent pin is a no-op; original doc unchanged.
    expect(unassignPinFromNet(doc, 'n3', 'R1.1')).toEqual({ ok: true, doc });
    expect(unassignPinFromNet(doc, 'n3', 'R1.1').ok).toBe(true);
    expect(doc.nets[0].pins).toEqual(['R1.1', 'B+']);
    expect(unassignPinFromNet(doc, 'missing', 'R1.1').ok).toBe(false);
  });

  it('moves a pin between nets atomically in one edit', () => {
    const doc = docWithNets();
    const result = movePinBetweenNets(doc, 'n2', 'n3', 'R1.2');
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.doc.nets).toEqual([
      { id: 'n1', name: 'VCC', pins: ['R1.1', 'B+'] },
      { id: 'n2', name: 'GND', pins: [] },
      { id: 'n3', name: 'SPARE', pins: ['R1.2'] },
    ]);
    expect(findNetForPin(result.doc, 'R1.2')?.id).toBe('n3');
    // Input untouched.
    expect(doc.nets[1].pins).toEqual(['R1.2']);
    expect(doc.nets[2].pins).toEqual([]);
  });

  it('rejects invalid moves', () => {
    const doc = docWithNets();
    expect(movePinBetweenNets(doc, 'n1', 'n1', 'R1.1')).toEqual({
      ok: false,
      error: 'Source and destination nets must differ.',
    });
    expect(movePinBetweenNets(doc, 'missing', 'n1', 'R1.1').ok).toBe(false);
    expect(movePinBetweenNets(doc, 'n1', 'missing', 'R1.1').ok).toBe(false);
    expect(movePinBetweenNets(doc, 'n1', 'n2', 'R1.2').ok).toBe(false);
    expect(movePinBetweenNets(doc, 'n1', 'n2', 'R9.9').ok).toBe(false);
  });

  it('maintains the one-net-per-pin invariant across mixed edits', () => {
    let doc = docWithNets();
    const a = assignPinToNet(doc, 'n3', 'U1.1');
    if (!a.ok) throw new Error(a.error);
    doc = a.doc;
    const b = movePinBetweenNets(doc, 'n1', 'n2', 'B+');
    if (!b.ok) throw new Error(b.error);
    doc = b.doc;
    const c = unassignPinFromNet(doc, 'n1', 'R1.1');
    if (!c.ok) throw new Error(c.error);
    doc = c.doc;
    const all = doc.nets.flatMap((net) => net.pins);
    expect(new Set(all).size).toBe(all.length);
    expect(doc.nets).toEqual([
      { id: 'n1', name: 'VCC', pins: [] },
      { id: 'n2', name: 'GND', pins: ['R1.2', 'B+'] },
      { id: 'n3', name: 'SPARE', pins: ['U1.1'] },
    ]);
  });
});

describe('resolvePinClick', () => {
  it('returns a hint when no active net (or an unknown active net) is selected', () => {
    const doc = docWithNets();
    expect(resolvePinClick(doc, null, 'R1.1')).toEqual({ type: 'no-active-net' });
    expect(resolvePinClick(doc, 'nope', 'R1.1')).toEqual({ type: 'no-active-net' });
  });

  it('assigns an unassigned pin to the active net', () => {
    const doc = docWithNets();
    const result = resolvePinClick(doc, 'n3', 'U1.1');
    expect(result.type).toBe('assign');
    if (result.type !== 'assign') return;
    expect(result.netId).toBe('n3');
    expect(result.doc.nets[2].pins).toEqual(['U1.1']);
  });

  it('unassigns a pin already on the active net', () => {
    const doc = docWithNets();
    const result = resolvePinClick(doc, 'n1', 'R1.1');
    expect(result.type).toBe('unassign');
    if (result.type !== 'unassign') return;
    expect(result.doc.nets[0].pins).toEqual(['B+']);
  });

  it('requests a move (without editing) when the pin belongs to another net', () => {
    const doc = docWithNets();
    expect(resolvePinClick(doc, 'n3', 'R1.1')).toEqual({
      type: 'needs-move',
      netId: 'n3',
      netName: 'SPARE',
      fromNetId: 'n1',
      fromNetName: 'VCC',
      pinRef: 'R1.1',
    });
  });

  it('reports an error for an unknown pin', () => {
    const doc = docWithNets();
    expect(resolvePinClick(doc, 'n1', 'R9.9')).toEqual({
      type: 'error',
      error: 'Pin "R9.9" does not exist.',
    });
  });
});
