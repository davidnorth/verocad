import { describe, expect, it } from 'vitest';
import {
  checkNets,
  cutCoversPosition,
  cutIntersectsSpan,
  solvePhysical,
} from './solver';
import type {
  CheckWarning,
  PhysicalNet,
  PhysicalSolve,
  SolverWarning,
  UnassignedPinWarning,
} from './solver';
import type {
  Component,
  ComponentKind,
  Cut,
  HoleRef,
  Net,
  VerocadDocument,
  Wire,
} from './types';
import { createEmptyDocument } from './document';
import { holeKey } from './geometry';

function makeDoc(
  board: { strips: number; holesPerStrip: number; orientation?: 'horizontal' | 'vertical' },
  contents: Partial<
    Pick<VerocadDocument, 'components' | 'wires' | 'cuts' | 'nets'>
  > = {},
): VerocadDocument {
  const base = createEmptyDocument(board);
  if (board.orientation) base.board.orientation = board.orientation;
  return { ...base, ...contents };
}

function h(strip: number, position: number): HoleRef {
  return { strip, position };
}

function cut(strip: number, centre: number, extent = 0.5, id = `k-${strip}-${centre}`): Cut {
  return { id, strip, centre, extent };
}

function wire(a: HoleRef, b: HoleRef, id: string): Wire {
  return { id, a, b };
}

let compSeq = 0;
function comp(
  ref: string,
  pins: { name: string; hole: HoleRef }[],
  kind: ComponentKind = { type: 'adhoc' },
): Component {
  compSeq += 1;
  return {
    id: `comp-${compSeq}`,
    ref,
    kind,
    body: { strip: 0, position: 0, width: 1, height: 1 },
    pins,
  };
}

function net(id: string, pins: string[]): Net {
  return { id, name: id.toUpperCase(), pins };
}

function netAt(solve: PhysicalSolve, strip: number, position: number): PhysicalNet | undefined {
  const id = solve.holeNet.get(holeKey(h(strip, position)));
  return solve.nets.find((n) => n.id === id);
}

function netIdAt(solve: PhysicalSolve, strip: number, position: number): string | undefined {
  return solve.holeNet.get(holeKey(h(strip, position)));
}

function sameNet(solve: PhysicalSolve, a: [number, number], b: [number, number]): boolean {
  const idA = netIdAt(solve, a[0], a[1]);
  const idB = netIdAt(solve, b[0], b[1]);
  return idA !== undefined && idA === idB;
}

function netHolesAt(solve: PhysicalSolve, strip: number, position: number): string[] {
  const net = netAt(solve, strip, position);
  return net ? net.holes.map((hole) => holeKey(hole)) : [];
}

describe('solvePhysical — strips and cuts', () => {
  it('treats an uncut strip as one net, separate from other strips', () => {
    const solve = solvePhysical(makeDoc({ strips: 2, holesPerStrip: 5 }));
    expect(solve.nets).toHaveLength(2);
    const strip0 = netAt(solve, 0, 0)!;
    expect(strip0.holes).toEqual([h(0, 0), h(0, 1), h(0, 2), h(0, 3), h(0, 4)]);
    expect(strip0.pins).toEqual([]);
    expect(strip0.wires).toEqual([]);
    expect(netAt(solve, 1, 0)).not.toBe(strip0);
    expect(netAt(solve, 1, 4)!.holes).toHaveLength(5);
    expect(sameNet(solve, [0, 4], [1, 0])).toBe(false);
    expect(solve.warnings).toEqual([]);
    expect(solve.holeNet.size).toBe(10);
    expect(solve.pinNet.size).toBe(0);
    expect(solve.wireNet.size).toBe(0);
  });

  it('splits a strip at an at-hole cut (centre k, extent 0.5) and isolates the cut hole', () => {
    const solve = solvePhysical(
      makeDoc({ strips: 1, holesPerStrip: 5 }, { cuts: [cut(0, 2)] }),
    );
    expect(solve.nets).toHaveLength(2);
    expect(netHolesAt(solve, 0, 0)).toEqual(['0,0', '0,1']);
    expect(netHolesAt(solve, 0, 3)).toEqual(['0,3', '0,4']);
    // the cut hole is dead copper and lies on no physical net
    expect(solve.holeNet.has('0,2')).toBe(false);
    expect(netAt(solve, 0, 2)).toBeUndefined();
    expect(solve.nets.flatMap((n) => n.holes)).toHaveLength(4);
    expect(sameNet(solve, [0, 1], [0, 3])).toBe(false);
    expect(solve.warnings).toEqual([]);
  });

  it('handles cuts at the ends of a strip', () => {
    const solve = solvePhysical(
      makeDoc(
        { strips: 1, holesPerStrip: 4 },
        { cuts: [cut(0, 0), cut(0, 3)] },
      ),
    );
    expect(solve.nets).toHaveLength(1);
    expect(solve.nets[0].holes).toEqual([h(0, 1), h(0, 2)]);
    expect(solve.holeNet.has('0,0')).toBe(false);
    expect(solve.holeNet.has('0,3')).toBe(false);
  });

  it('handles a cut on a single-hole strip (no live holes left)', () => {
    const solve = solvePhysical(
      makeDoc({ strips: 1, holesPerStrip: 1 }, { cuts: [cut(0, 0)] }),
    );
    expect(solve.nets).toEqual([]);
    expect(solve.holeNet.size).toBe(0);
  });

  it('handles multiple cuts on one strip', () => {
    const solve = solvePhysical(
      makeDoc(
        { strips: 1, holesPerStrip: 9 },
        { cuts: [cut(0, 2), cut(0, 5)] },
      ),
    );
    expect(solve.nets.map((n) => n.holes)).toEqual([
      [h(0, 0), h(0, 1)],
      [h(0, 3), h(0, 4)],
      [h(0, 6), h(0, 7), h(0, 8)],
    ]);
    expect(solve.holeNet.has('0,2')).toBe(false);
    expect(solve.holeNet.has('0,5')).toBe(false);
  });

  it('handles adjacent cuts (a dead run with no live hole between)', () => {
    const solve = solvePhysical(
      makeDoc(
        { strips: 1, holesPerStrip: 7 },
        { cuts: [cut(0, 2), cut(0, 3)] },
      ),
    );
    expect(solve.nets.map((n) => n.holes)).toEqual([
      [h(0, 0), h(0, 1)],
      [h(0, 4), h(0, 5), h(0, 6)],
    ]);
  });

  it('handles duplicate cuts on the same hole as one cut', () => {
    const solve = solvePhysical(
      makeDoc(
        { strips: 1, holesPerStrip: 5 },
        { cuts: [cut(0, 2), cut(0, 2, 0.5, 'k-duplicate')] },
      ),
    );
    expect(solve.nets.map((n) => n.holes)).toEqual([
      [h(0, 0), h(0, 1)],
      [h(0, 3), h(0, 4)],
    ]);
  });

  it('does not let cuts on one strip interfere with other strips', () => {
    const solve = solvePhysical(
      makeDoc({ strips: 3, holesPerStrip: 5 }, { cuts: [cut(1, 2)] }),
    );
    expect(netAt(solve, 0, 0)!.holes).toHaveLength(5);
    expect(netAt(solve, 2, 0)!.holes).toHaveLength(5);
    expect(netAt(solve, 1, 0)!.holes).toEqual([h(1, 0), h(1, 1)]);
    expect(netAt(solve, 1, 3)!.holes).toEqual([h(1, 3), h(1, 4)]);
  });

  it('supports a future knife cut (centre k+0.5, extent 0.25): it blocks only its span and leaves holes live', () => {
    const knifeAt1 = cut(0, 1.5, 0.25, 'k-knife');
    expect(cutCoversPosition(knifeAt1, 1)).toBe(false);
    expect(cutCoversPosition(knifeAt1, 2)).toBe(false);
    expect(cutIntersectsSpan(knifeAt1, 0)).toBe(false);
    expect(cutIntersectsSpan(knifeAt1, 1)).toBe(true);
    expect(cutIntersectsSpan(knifeAt1, 2)).toBe(false);

    const solve = solvePhysical(
      makeDoc({ strips: 1, holesPerStrip: 6 }, { cuts: [knifeAt1] }),
    );
    expect(solve.nets.map((n) => n.holes)).toEqual([
      [h(0, 0), h(0, 1)],
      [h(0, 2), h(0, 3), h(0, 4), h(0, 5)],
    ]);
    // every hole stays live (no single hole is removed); the span is just split
    expect(solve.holeNet.size).toBe(6);
  });

  it('blocks every span a wider cut interval intersects and kills the holes it covers', () => {
    // interval [1, 3] covers holes 1, 2, 3
    const wide: Cut = { id: 'k-wide', strip: 0, centre: 2, extent: 1 };
    const solve = solvePhysical(
      makeDoc({ strips: 1, holesPerStrip: 6 }, { cuts: [wide] }),
    );
    expect(solve.nets.map((n) => n.holes)).toEqual([
      [h(0, 0)],
      [h(0, 4), h(0, 5)],
    ]);
  });
});

describe('solvePhysical — wires', () => {
  it('joins its two endpoint holes and does not connect crossed strips', () => {
    const doc = makeDoc(
      { strips: 3, holesPerStrip: 4 },
      { wires: [wire(h(0, 1), h(2, 1), 'w-jump')] },
    );
    const solve = solvePhysical(doc);
    expect(solve.nets).toHaveLength(2); // strips 0 and 2 joined by the wire; strip 1 separate
    const joined = netAt(solve, 0, 1)!;
    expect(joined.holes).toEqual([
      h(0, 0),
      h(0, 1),
      h(0, 2),
      h(0, 3),
      h(2, 0),
      h(2, 1),
      h(2, 2),
      h(2, 3),
    ]);
    expect(joined.wires).toEqual(['w-jump']);
    expect(solve.wireNet.get('w-jump')).toBe(joined.id);
    // the crossed intermediate strip is untouched
    const crossed = netAt(solve, 1, 0)!;
    expect(crossed.id).not.toBe(joined.id);
    expect(crossed.holes).toEqual([h(1, 0), h(1, 1), h(1, 2), h(1, 3)]);
    expect(crossed.wires).toEqual([]);
    expect(sameNet(solve, [1, 1], [0, 1])).toBe(false);
    expect(solve.warnings).toEqual([]);
  });

  it('connects two wires sharing an endpoint hole', () => {
    const doc = makeDoc(
      { strips: 3, holesPerStrip: 4 },
      {
        wires: [
          wire(h(0, 0), h(1, 0), 'w1'),
          wire(h(1, 0), h(2, 0), 'w2'),
        ],
      },
    );
    const solve = solvePhysical(doc);
    expect(solve.nets).toHaveLength(1);
    const joined = solve.nets[0];
    expect(joined.holes).toHaveLength(12);
    expect(joined.wires).toEqual(['w1', 'w2']);
    expect(sameNet(solve, [0, 3], [2, 3])).toBe(true);
    expect(solve.wireNet.size).toBe(2);
    expect(solve.warnings).toEqual([]);
  });

  it('reconnects strip segments split by a cut when a wire bridges them', () => {
    const doc = makeDoc(
      { strips: 2, holesPerStrip: 5 },
      {
        cuts: [cut(0, 2)],
        wires: [
          wire(h(0, 1), h(1, 1), 'w-bridge'),
          wire(h(1, 1), h(0, 3), 'w-back'),
        ],
      },
    );
    const solve = solvePhysical(doc);
    const bridge = netAt(solve, 0, 0)!;
    expect(bridge.holes).toEqual([
      h(0, 0),
      h(0, 1),
      h(0, 3),
      h(0, 4),
      h(1, 0),
      h(1, 1),
      h(1, 2),
      h(1, 3),
      h(1, 4),
    ]);
    expect(bridge.wires).toEqual(['w-bridge', 'w-back']);
    expect(solve.holeNet.has('0,2')).toBe(false);
  });

  it('leaves the live endpoint on its own strip when the other endpoint is on a cut hole, and warns', () => {
    const doc = makeDoc(
      { strips: 3, holesPerStrip: 4 },
      {
        cuts: [cut(0, 1)],
        wires: [wire(h(0, 1), h(2, 1), 'w-cut')],
      },
    );
    const solve = solvePhysical(doc);
    expect(solve.warnings).toEqual<SolverWarning[]>([
      { type: 'wire-endpoint-on-cut-hole', wireId: 'w-cut', endpoint: 'a', hole: h(0, 1) },
    ]);
    expect(solve.wireNet.has('w-cut')).toBe(false);
    expect(solve.nets.flatMap((n) => n.wires)).toEqual([]);
    // strip 2 is not joined to anything by the wire
    const strip2 = netAt(solve, 2, 0)!;
    expect(strip2.holes).toEqual([h(2, 0), h(2, 1), h(2, 2), h(2, 3)]);
    expect(strip2.wires).toEqual([]);
    expect(sameNet(solve, [0, 0], [2, 1])).toBe(false);
    // strip 0's cut still splits it
    expect(netHolesAt(solve, 0, 0)).toEqual(['0,0']);
    expect(netHolesAt(solve, 0, 3)).toEqual(['0,2', '0,3']);
  });

  it('warns for each endpoint of a wire whose both endpoints are cut holes', () => {
    const doc = makeDoc(
      { strips: 3, holesPerStrip: 3 },
      {
        cuts: [cut(0, 1), cut(2, 1)],
        wires: [wire(h(0, 1), h(2, 1), 'w-both')],
      },
    );
    const solve = solvePhysical(doc);
    expect(solve.warnings).toEqual<SolverWarning[]>([
      { type: 'wire-endpoint-on-cut-hole', wireId: 'w-both', endpoint: 'a', hole: h(0, 1) },
      { type: 'wire-endpoint-on-cut-hole', wireId: 'w-both', endpoint: 'b', hole: h(2, 1) },
    ]);
    expect(solve.wireNet.has('w-both')).toBe(false);
  });

  it('warns when only the b endpoint is on a cut hole', () => {
    const doc = makeDoc(
      { strips: 2, holesPerStrip: 3 },
      {
        cuts: [cut(1, 0)],
        wires: [wire(h(0, 0), h(1, 0), 'w-b')],
      },
    );
    const solve = solvePhysical(doc);
    expect(solve.warnings).toEqual<SolverWarning[]>([
      { type: 'wire-endpoint-on-cut-hole', wireId: 'w-b', endpoint: 'b', hole: h(1, 0) },
    ]);
    expect(solve.wireNet.has('w-b')).toBe(false);
  });
});

describe('solvePhysical — pins', () => {
  it('joins a pin to the physical net of its hole', () => {
    const r1 = comp('R1', [
      { name: '1', hole: h(0, 1) },
      { name: '2', hole: h(1, 1) },
    ]);
    const solve = solvePhysical(
      makeDoc({ strips: 2, holesPerStrip: 4 }, { components: [r1] }),
    );
    const net0 = netAt(solve, 0, 1)!;
    expect(net0.pins).toEqual(['R1.1']);
    expect(solve.pinNet.get('R1.1')).toBe(net0.id);
    expect(solve.pinNet.get('R1.2')).toBe(netAt(solve, 1, 1)!.id);
    expect(netAt(solve, 0, 0)!.pins).toEqual(['R1.1']);
    expect(netAt(solve, 0, 3)!.pins).toEqual(['R1.1']); // same strip, same physical net
    expect(netAt(solve, 1, 3)!.pins).toEqual(['R1.2']); // strip 1 carries only R1.2
    expect(solve.warnings).toEqual([]);
  });

  it('connects two pins placed on the same hole, and components do not connect their own pins', () => {
    const r1 = comp('R1', [
      { name: '1', hole: h(0, 0) },
      { name: '2', hole: h(0, 3) },
    ]);
    const d1 = comp('D1', [
      { name: 'A', hole: h(0, 0) },
      { name: 'K', hole: h(0, 3) },
    ]);
    const solve = solvePhysical(
      makeDoc({ strips: 1, holesPerStrip: 4 }, { components: [r1, d1] }),
    );
    expect(solve.nets).toHaveLength(1);
    expect(solve.nets[0].pins).toEqual(['R1.1', 'R1.2', 'D1.A', 'D1.K']);
    expect(solve.pinNet.get('R1.1')).toBe(solve.pinNet.get('D1.A'));
    expect(solve.pinNet.get('R1.2')).toBe(solve.pinNet.get('D1.K'));
  });

  it('warns for a pin on a cut hole and leaves it unconnected', () => {
    const r1 = comp('R1', [
      { name: '1', hole: h(0, 0) },
      { name: '2', hole: h(0, 2) },
    ]);
    const solve = solvePhysical(
      makeDoc(
        { strips: 1, holesPerStrip: 4 },
        { components: [r1], cuts: [cut(0, 2)] },
      ),
    );
    expect(solve.warnings).toEqual<SolverWarning[]>([
      { type: 'pin-on-cut-hole', pin: 'R1.2', componentId: r1.id, hole: h(0, 2) },
    ]);
    expect(solve.pinNet.has('R1.2')).toBe(false);
    expect(solve.pinNet.get('R1.1')).toBe(netAt(solve, 0, 0)!.id);
    expect(solve.nets.flatMap((n) => n.pins)).toEqual(['R1.1']);
  });

  it('refers to a terminal by its ref alone', () => {
    const battery = comp('B+', [{ name: '1', hole: h(0, 0) }], { type: 'terminal' });
    const r1 = comp('R1', [{ name: '1', hole: h(0, 0) }]);
    const solve = solvePhysical(
      makeDoc({ strips: 1, holesPerStrip: 3 }, { components: [battery, r1] }),
    );
    expect(solve.pinNet.get('B+')).toBe(netAt(solve, 0, 0)!.id);
    expect(solve.pinNet.has('B+.1')).toBe(false);
    expect(solve.nets[0].pins).toEqual(['B+', 'R1.1']);
  });

  it('orders physical net pins and wires by document order regardless of hole order', () => {
    // R1.1 is on a higher hole of the same net than R1.2; pins still follow document order.
    const r1 = comp('R1', [
      { name: '1', hole: h(0, 3) },
      { name: '2', hole: h(0, 0) },
    ]);
    const solve = solvePhysical(
      makeDoc({ strips: 1, holesPerStrip: 4 }, { components: [r1] }),
    );
    expect(solve.nets[0].pins).toEqual(['R1.1', 'R1.2']);
    expect(solve.nets[0].holes).toEqual([h(0, 0), h(0, 1), h(0, 2), h(0, 3)]);
  });
});

describe('checkNets', () => {
  it('reports a fulfilled net when all its pins share one physical net', () => {
    const r1 = comp('R1', [
      { name: '1', hole: h(0, 0) },
      { name: '2', hole: h(0, 3) },
    ]);
    const led = comp('LED1', [{ name: 'A', hole: h(0, 1) }]);
    const doc = makeDoc(
      { strips: 2, holesPerStrip: 5 },
      {
        components: [r1, led],
        nets: [net('n1', ['R1.2', 'LED1.A', 'R1.1'])],
      },
    );
    const result = checkNets(doc);
    const n1 = result.netById.get('n1')!;
    expect(n1.netId).toBe('n1');
    expect(n1.name).toBe('N1');
    expect(n1.status).toBe('fulfilled');
    expect(n1.shortedWith).toEqual([]);
    expect(n1.warnings).toEqual([]);
    const physicalNetId = result.physical.pinNet.get('R1.2')!;
    expect(n1.groups).toEqual([{ physicalNetId, pins: ['R1.2', 'LED1.A', 'R1.1'] }]);
    expect(result.warnings).toEqual([]);
    expect(result.shortedPhysicalNetIds).toEqual([]);
    expect(result.nets.map((n) => n.netId)).toEqual(['n1']);
  });

  it('reports an open net split across physical nets, with groups in pin order', () => {
    const r1 = comp('R1', [
      { name: '1', hole: h(0, 0) },
      { name: '2', hole: h(0, 2) },
    ]);
    const batt = comp('B+', [{ name: '1', hole: h(1, 0) }], { type: 'terminal' });
    const doc = makeDoc(
      { strips: 3, holesPerStrip: 4 },
      {
        components: [r1, batt],
        nets: [net('n1', ['R1.1', 'R1.2', 'B+'])],
      },
    );
    const result = checkNets(doc);
    const n1 = result.netById.get('n1')!;
    expect(n1.status).toBe('open');
    const strip0Net = result.physical.pinNet.get('R1.1')!;
    const strip1Net = result.physical.pinNet.get('B+')!;
    expect(strip0Net).not.toBe(strip1Net);
    expect(n1.groups).toEqual([
      { physicalNetId: strip0Net, pins: ['R1.1', 'R1.2'] },
      { physicalNetId: strip1Net, pins: ['B+'] },
    ]);
    expect(n1.shortedWith).toEqual([]);
    expect(result.warnings).toEqual([]);
    expect(result.shortedPhysicalNetIds).toEqual([]);
  });

  it('treats a net whose pins are separated by a cut as open', () => {
    const r1 = comp('R1', [
      { name: '1', hole: h(0, 0) },
      { name: '2', hole: h(0, 3) },
    ]);
    const doc = makeDoc(
      { strips: 1, holesPerStrip: 5 },
      {
        components: [r1],
        cuts: [cut(0, 2)],
        nets: [net('n1', ['R1.1', 'R1.2'])],
      },
    );
    const result = checkNets(doc);
    const n1 = result.netById.get('n1')!;
    expect(n1.status).toBe('open');
    expect(n1.groups).toEqual([
      { physicalNetId: result.physical.pinNet.get('R1.1')!, pins: ['R1.1'] },
      { physicalNetId: result.physical.pinNet.get('R1.2')!, pins: ['R1.2'] },
    ]);
    expect(n1.groups[0].physicalNetId).not.toBe(n1.groups[1].physicalNetId);
    expect(result.warnings).toEqual([]);
  });

  it('puts a pin on a cut hole in a null physical-net group and makes the net open', () => {
    const r1 = comp('R1', [
      { name: '1', hole: h(0, 0) },
      { name: '2', hole: h(0, 3) },
    ]);
    const r2 = comp('R2', [{ name: '1', hole: h(0, 2) }]);
    const doc = makeDoc(
      { strips: 1, holesPerStrip: 5 },
      {
        components: [r1, r2],
        cuts: [cut(0, 2)],
        nets: [net('n1', ['R1.1', 'R1.2', 'R2.1'])],
      },
    );
    const result = checkNets(doc);
    const n1 = result.netById.get('n1')!;
    expect(n1.status).toBe('open');
    expect(n1.groups).toEqual([
      { physicalNetId: result.physical.pinNet.get('R1.1')!, pins: ['R1.1'] },
      { physicalNetId: result.physical.pinNet.get('R1.2')!, pins: ['R1.2'] },
      { physicalNetId: null, pins: ['R2.1'] },
    ]);
    expect(result.warnings).toEqual<CheckWarning[]>([
      { type: 'pin-on-cut-hole', pin: 'R2.1', componentId: r2.id, hole: h(0, 2) },
    ]);
  });

  it('treats a single pin on a cut hole as open (unconnected), not fulfilled', () => {
    const r1 = comp('R1', [{ name: '1', hole: h(0, 2) }]);
    const doc = makeDoc(
      { strips: 1, holesPerStrip: 4 },
      {
        components: [r1],
        cuts: [cut(0, 2)],
        nets: [net('n1', ['R1.1'])],
      },
    );
    const n1 = checkNets(doc).netById.get('n1')!;
    expect(n1.status).toBe('open');
    expect(n1.groups).toEqual([{ physicalNetId: null, pins: ['R1.1'] }]);
  });

  it('flags every net involved in a short, and shorted takes precedence over open', () => {
    const r1 = comp('R1', [
      { name: '1', hole: h(0, 0) },
      { name: '2', hole: h(0, 2) },
    ]);
    const r2 = comp('R2', [
      { name: '1', hole: h(0, 1) },
      { name: '2', hole: h(1, 1) },
    ]);
    const doc = makeDoc(
      { strips: 2, holesPerStrip: 4 },
      {
        components: [r1, r2],
        nets: [net('n1', ['R1.1', 'R1.2']), net('n2', ['R2.1', 'R2.2'])],
      },
    );
    const result = checkNets(doc);
    const n1 = result.netById.get('n1')!;
    const n2 = result.netById.get('n2')!;
    const sharedPhysical = result.physical.pinNet.get('R1.1')!;
    // n1's pins are both on strip 0, n2's R2.1 is also there; n2's R2.2 is on strip 1
    expect(n1.status).toBe('shorted');
    expect(n2.status).toBe('shorted');
    expect(n1.shortedWith).toEqual(['n2']);
    expect(n2.shortedWith).toEqual(['n1']);
    expect(result.shortedPhysicalNetIds).toEqual([sharedPhysical]);
    expect(n1.groups).toEqual([{ physicalNetId: sharedPhysical, pins: ['R1.1', 'R1.2'] }]);
    expect(n2.groups).toEqual([
      { physicalNetId: sharedPhysical, pins: ['R2.1'] },
      { physicalNetId: result.physical.pinNet.get('R2.2')!, pins: ['R2.2'] },
    ]);
    expect(result.warnings).toEqual([]);
  });

  it('flags nets shorted by a wire bridging their strips', () => {
    const a = comp('A1', [{ name: '1', hole: h(0, 0) }]);
    const b = comp('B1', [{ name: '1', hole: h(1, 0) }]);
    const doc = makeDoc(
      { strips: 2, holesPerStrip: 3 },
      {
        components: [a, b],
        wires: [wire(h(0, 1), h(1, 1), 'w-short')],
        nets: [net('n1', ['A1.1']), net('n2', ['B1.1'])],
      },
    );
    const result = checkNets(doc);
    expect(result.netById.get('n1')!.status).toBe('shorted');
    expect(result.netById.get('n2')!.status).toBe('shorted');
    expect(result.netById.get('n1')!.shortedWith).toEqual(['n2']);
    expect(result.netById.get('n2')!.shortedWith).toEqual(['n1']);
    expect(result.shortedPhysicalNetIds).toEqual([result.physical.pinNet.get('A1.1')!]);
    expect(result.warnings).toEqual([]);
  });

  it('lists every other net involved in a multi-net short', () => {
    const c1 = comp('U1', [{ name: '1', hole: h(0, 0) }]);
    const c2 = comp('U2', [{ name: '1', hole: h(0, 1) }]);
    const c3 = comp('U3', [{ name: '1', hole: h(0, 2) }]);
    const doc = makeDoc(
      { strips: 1, holesPerStrip: 3 },
      {
        components: [c1, c2, c3],
        nets: [net('n1', ['U1.1']), net('n2', ['U2.1']), net('n3', ['U3.1'])],
      },
    );
    const result = checkNets(doc);
    expect(result.netById.get('n1')!.shortedWith).toEqual(['n2', 'n3']);
    expect(result.netById.get('n2')!.shortedWith).toEqual(['n1', 'n3']);
    expect(result.netById.get('n3')!.shortedWith).toEqual(['n1', 'n2']);
    expect(result.shortedPhysicalNetIds).toEqual(['p1']);
  });

  it('reports an empty net as empty, never open or shorted, with no warnings', () => {
    const r1 = comp('R1', [{ name: '1', hole: h(0, 0) }]);
    const doc = makeDoc(
      { strips: 1, holesPerStrip: 3 },
      {
        components: [r1],
        nets: [net('n-empty', []), net('n1', ['R1.1'])],
      },
    );
    const result = checkNets(doc);
    const empty = result.netById.get('n-empty')!;
    expect(empty.status).toBe('empty');
    expect(empty.groups).toEqual([]);
    expect(empty.shortedWith).toEqual([]);
    expect(empty.warnings).toEqual([]);
    // the empty net owns no copper, so the pin on strip 0 is not on "its" copper
    expect(result.netById.get('n1')!.status).toBe('fulfilled');
    expect(result.warnings).toEqual([]);
  });

  it("warns for an unassigned pin on a defined net's copper and attributes the warning per net", () => {
    const r1 = comp('R1', [
      { name: '1', hole: h(0, 0) },
      { name: '2', hole: h(0, 4) },
    ]);
    const led = comp('LED1', [{ name: 'A', hole: h(0, 2) }]);
    const doc = makeDoc(
      { strips: 2, holesPerStrip: 5 },
      {
        components: [r1, led],
        nets: [net('n1', ['R1.2', 'LED1.A'])],
      },
    );
    const result = checkNets(doc);
    const n1 = result.netById.get('n1')!;
    expect(n1.status).toBe('fulfilled');
    const physicalNetId = result.physical.pinNet.get('R1.2')!;
    const expected: UnassignedPinWarning = {
      type: 'unassigned-pin-on-defined-net',
      pin: 'R1.1',
      netId: 'n1',
      physicalNetId,
    };
    expect(result.warnings).toEqual([expected]);
    expect(n1.warnings).toEqual([expected]);
    expect(n1.groups).toEqual([{ physicalNetId, pins: ['R1.2', 'LED1.A'] }]);
  });

  it('does not warn for an unassigned pin on unused copper', () => {
    const r1 = comp('R1', [
      { name: '1', hole: h(0, 0) },
      { name: '2', hole: h(1, 0) },
    ]);
    const doc = makeDoc(
      { strips: 3, holesPerStrip: 4 },
      {
        components: [r1],
        cuts: [cut(0, 2)],
        nets: [net('n1', ['R1.1'])],
      },
    );
    const result = checkNets(doc);
    expect(result.netById.get('n1')!.status).toBe('fulfilled');
    // R1.2 sits on strip 1, which carries no defined net; cut strip 2 has no pins
    expect(result.warnings).toEqual([]);
    expect(result.netById.get('n1')!.warnings).toEqual([]);
  });

  it('does not treat a pin on a cut hole as an unassigned pin on defined-net copper', () => {
    const r1 = comp('R1', [{ name: '1', hole: h(0, 0) }]);
    const r2 = comp('R2', [{ name: '1', hole: h(0, 2) }]);
    const doc = makeDoc(
      { strips: 1, holesPerStrip: 4 },
      {
        components: [r1, r2],
        cuts: [cut(0, 2)],
        nets: [net('n1', ['R1.1'])],
      },
    );
    const result = checkNets(doc);
    expect(result.netById.get('n1')!.status).toBe('fulfilled');
    expect(result.warnings).toEqual<CheckWarning[]>([
      { type: 'pin-on-cut-hole', pin: 'R2.1', componentId: r2.id, hole: h(0, 2) },
    ]);
  });

  it('emits one unassigned warning per defined net on shared shorted copper', () => {
    const r1 = comp('R1', [{ name: '1', hole: h(0, 0) }]);
    const r2 = comp('R2', [{ name: '1', hole: h(0, 1) }]);
    const u1 = comp('U1', [{ name: '1', hole: h(0, 2) }]);
    const doc = makeDoc(
      { strips: 1, holesPerStrip: 3 },
      {
        components: [r1, r2, u1],
        nets: [net('n1', ['R1.1']), net('n2', ['R2.1'])],
      },
    );
    const result = checkNets(doc);
    const w1: UnassignedPinWarning = {
      type: 'unassigned-pin-on-defined-net',
      pin: 'U1.1',
      netId: 'n1',
      physicalNetId: 'p1',
    };
    const w2: UnassignedPinWarning = { ...w1, netId: 'n2' };
    expect(result.warnings).toEqual([w1, w2]);
    expect(result.netById.get('n1')!.warnings).toEqual([w1]);
    expect(result.netById.get('n2')!.warnings).toEqual([w2]);
  });

  it('allows extra copper: only pin membership matters', () => {
    const r1 = comp('R1', [
      { name: '1', hole: h(0, 0) },
      { name: '2', hole: h(0, 3) },
    ]);
    const doc = makeDoc(
      { strips: 4, holesPerStrip: 6 },
      {
        components: [r1],
        wires: [wire(h(0, 2), h(3, 2), 'w-extra')],
        cuts: [cut(2, 4)],
        nets: [net('n1', ['R1.1', 'R1.2'])],
      },
    );
    const result = checkNets(doc);
    expect(result.netById.get('n1')!.status).toBe('fulfilled');
    expect(result.warnings).toEqual([]);
    expect(result.shortedPhysicalNetIds).toEqual([]);
    expect(result.physical.nets.length).toBeGreaterThanOrEqual(3);
  });

  it('orders warnings: pin-cut, then wire-cut, then unassigned-pin warnings', () => {
    const r1 = comp('R1', [
      { name: '1', hole: h(0, 1) }, // on a cut hole
      { name: '2', hole: h(0, 0) },
    ]);
    const r2 = comp('R2', [{ name: '1', hole: h(0, 0) }]); // unassigned on n1's copper
    const doc = makeDoc(
      { strips: 2, holesPerStrip: 4 },
      {
        components: [r1, r2],
        cuts: [cut(0, 1, 0.5, 'k1'), cut(1, 3, 0.5, 'k2')],
        wires: [wire(h(0, 0), h(1, 3), 'w-cut')],
        nets: [net('n1', ['R1.2'])],
      },
    );
    const result = checkNets(doc);
    expect(result.warnings).toEqual<CheckWarning[]>([
      { type: 'pin-on-cut-hole', pin: 'R1.1', componentId: r1.id, hole: h(0, 1) },
      { type: 'wire-endpoint-on-cut-hole', wireId: 'w-cut', endpoint: 'b', hole: h(1, 3) },
      {
        type: 'unassigned-pin-on-defined-net',
        pin: 'R2.1',
        netId: 'n1',
        physicalNetId: result.physical.pinNet.get('R1.2')!,
      },
    ]);
    expect(result.netById.get('n1')!.status).toBe('fulfilled');
    expect(result.netById.get('n1')!.warnings).toHaveLength(1);
  });

  it('produces identical physical and net-check results in both orientations', () => {
    const build = (orientation: 'horizontal' | 'vertical'): VerocadDocument => {
      const r1 = comp('R1', [
        { name: '1', hole: h(0, 0) },
        { name: '2', hole: h(0, 3) },
      ]);
      const led = comp('LED1', [
        { name: 'A', hole: h(1, 0) },
        { name: 'K', hole: h(1, 2) },
      ]);
      const u1 = comp('U1', [{ name: '1', hole: h(1, 1) }]);
      return makeDoc(
        { strips: 3, holesPerStrip: 5, orientation },
        {
          components: [r1, led, u1],
          cuts: [cut(0, 2, 0.5, 'k1')],
          wires: [wire(h(0, 1), h(2, 1), 'w1')],
          nets: [net('n1', ['R1.1', 'R1.2', 'LED1.A']), net('n2', ['LED1.K'])],
        },
      );
    };
    const horizontal = checkNets(build('horizontal'));
    const vertical = checkNets(build('vertical'));

    expect(vertical.physical.nets).toEqual(horizontal.physical.nets);
    expect([...vertical.physical.holeNet]).toEqual([...horizontal.physical.holeNet]);
    expect([...vertical.physical.pinNet]).toEqual([...horizontal.physical.pinNet]);
    expect([...vertical.physical.wireNet]).toEqual([...horizontal.physical.wireNet]);
    expect(vertical.physical.warnings).toEqual(horizontal.physical.warnings);
    expect(vertical.nets).toEqual(horizontal.nets);
    expect(vertical.warnings).toEqual(horizontal.warnings);
    expect(vertical.shortedPhysicalNetIds).toEqual(horizontal.shortedPhysicalNetIds);

    // sanity: this scenario actually exercises open, short and unassigned warnings
    expect(horizontal.netById.get('n1')!.status).toBe('shorted');
    expect(horizontal.netById.get('n2')!.status).toBe('shorted');
    expect(horizontal.warnings.filter((w) => w.type === 'unassigned-pin-on-defined-net')).toHaveLength(2);
  });
});
