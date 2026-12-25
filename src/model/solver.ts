import type { Cut, HoleRef, PinRef, VerocadDocument } from './types';
import { holeKey } from './geometry';
import { pinRefOf } from './refs';

/**
 * Connectivity solver — pure, deterministic, UI-independent.
 *
 * Physical model
 * --------------
 * - A hole is live copper unless a cut on its strip covers its position.
 * - Adjacent live holes p and p+1 on one strip are joined iff no cut interval
 *   on that strip intersects the span [p, p+1].
 * - A wire joins its two endpoint holes iff both are live. A wire endpoint on a
 *   cut hole connects nothing and raises `wire-endpoint-on-cut-hole`.
 * - Each pin joins the physical net of its hole iff the hole is live. A pin on
 *   a cut hole joins nothing and raises `pin-on-cut-hole`.
 * - Components never connect their own pins.
 * - A physical net is a connected group of live holes plus the pins and wires
 *   attached to them. Dead (cut) holes belong to no physical net.
 * - Physical net ids are deterministic: `p1`, `p2`, … numbered in canonical
 *   hole order (strip ascending, then position ascending) of each net's first
 *   live hole. Holes are listed in canonical order; pins in document order
 *   (component order, then pin order); wires in document order.
 *
 * Checking against defined nets (`checkNets`)
 * -------------------------------------------
 * - `empty`: the net has no pins (never open/shorted, raises no warnings).
 * - `shorted`: some physical net holds pins from two or more defined nets;
 *   every involved net is flagged and `shortedWith` names the other nets.
 *   Shorted takes precedence over open.
 * - `open`: the net is not shorted and its pins do not all sit on one live
 *   physical net (a pin on a cut hole belongs to no physical net, reported as a
 *   group with `physicalNetId: null`).
 * - `fulfilled`: all of the net's pins are on one physical net.
 * - `unassigned-pin-on-defined-net`: a pin that belongs to no defined net sits
 *   on a physical net that carries pins of a defined net. One warning is
 *   emitted per (unassigned pin, defined net on that copper) pair.
 * - Extra copper and unassigned pins not touching a defined net are fine.
 */

const EPS = 1e-9;

/** Whether a cut's interval covers a hole position (making that hole dead). */
export function cutCoversPosition(cut: Cut, position: number): boolean {
  const lo = cut.centre - cut.extent;
  const hi = cut.centre + cut.extent;
  return position >= lo - EPS && position <= hi + EPS;
}

/**
 * Whether a cut's interval intersects the copper span between adjacent holes
 * `position` and `position + 1` (i.e. the closed span [position, position + 1]).
 */
export function cutIntersectsSpan(cut: Cut, position: number): boolean {
  const lo = cut.centre - cut.extent;
  const hi = cut.centre + cut.extent;
  return lo <= position + 1 + EPS && hi >= position - EPS;
}

export interface PhysicalNet {
  id: string;
  /** Live holes in this net, canonical order. */
  holes: HoleRef[];
  /** Pin references on this net, document order. */
  pins: PinRef[];
  /** Wires joining holes within this net, document order. */
  wires: string[];
}

export type SolverWarning =
  | {
      type: 'pin-on-cut-hole';
      pin: PinRef;
      componentId: string;
      hole: HoleRef;
    }
  | {
      type: 'wire-endpoint-on-cut-hole';
      wireId: string;
      endpoint: 'a' | 'b';
      hole: HoleRef;
    };

export interface PhysicalSolve {
  nets: PhysicalNet[];
  /** holeKey → physical net id, for live holes only. */
  holeNet: Map<string, string>;
  /** pinRef → physical net id, for pins on live holes only. */
  pinNet: Map<PinRef, string>;
  /** wireId → physical net id, for wires with two live endpoints. */
  wireNet: Map<string, string>;
  warnings: SolverWarning[];
}

/**
 * Solve copper continuity: groups live holes, wires and pins into physical
 * nets and reports pins / wire endpoints sitting on cut holes.
 */
export function solvePhysical(doc: VerocadDocument): PhysicalSolve {
  const { strips, holesPerStrip } = doc.board;
  const total = strips * holesPerStrip;
  const warnings: SolverWarning[] = [];

  // Group cuts by strip; cuts on strips outside the board are ignored.
  const cutsByStrip = new Map<number, Cut[]>();
  for (const cut of doc.cuts) {
    const list = cutsByStrip.get(cut.strip);
    if (list) list.push(cut);
    else cutsByStrip.set(cut.strip, [cut]);
  }

  // Hole liveness: live[i] === 1 for live copper.
  const live = new Uint8Array(total);
  for (let strip = 0; strip < strips; strip++) {
    const cuts = cutsByStrip.get(strip) ?? [];
    for (let position = 0; position < holesPerStrip; position++) {
      const dead = cuts.some((cut) => cutCoversPosition(cut, position));
      live[strip * holesPerStrip + position] = dead ? 0 : 1;
    }
  }

  const indexOf = (hole: HoleRef): number => hole.strip * holesPerStrip + hole.position;
  const isLive = (hole: HoleRef): boolean => {
    if (!Number.isInteger(hole.strip) || !Number.isInteger(hole.position)) return false;
    if (hole.strip < 0 || hole.strip >= strips) return false;
    if (hole.position < 0 || hole.position >= holesPerStrip) return false;
    return live[indexOf(hole)] === 1;
  };

  // Adjacency between live holes: uncut strip spans and valid wires.
  const neighbors: number[][] = Array.from({ length: total }, () => []);
  const connect = (a: number, b: number): void => {
    if (a === b) return;
    neighbors[a].push(b);
    neighbors[b].push(a);
  };

  for (let strip = 0; strip < strips; strip++) {
    const cuts = cutsByStrip.get(strip) ?? [];
    for (let position = 0; position + 1 < holesPerStrip; position++) {
      const a = strip * holesPerStrip + position;
      const b = a + 1;
      if (live[a] !== 1 || live[b] !== 1) continue;
      if (cuts.some((cut) => cutIntersectsSpan(cut, position))) continue;
      connect(a, b);
    }
  }

  // Pins: attach to their hole's copper, or warn when the hole is dead.
  const pinsAt: PinRef[][] = Array.from({ length: total }, () => []);
  const pinsInOrder: { pinRef: PinRef; index: number }[] = [];
  for (const component of doc.components) {
    for (const pin of component.pins) {
      const pinRef = pinRefOf(component, pin);
      if (isLive(pin.hole)) {
        const index = indexOf(pin.hole);
        pinsAt[index].push(pinRef);
        pinsInOrder.push({ pinRef, index });
      } else {
        warnings.push({
          type: 'pin-on-cut-hole',
          pin: pinRef,
          componentId: component.id,
          hole: { ...pin.hole },
        });
      }
    }
  }

  // Wires: join their endpoints iff both are live; warn for every dead endpoint.
  const validWires: { id: string; index: number }[] = [];
  for (const wire of doc.wires) {
    const aLive = isLive(wire.a);
    const bLive = isLive(wire.b);
    if (!aLive) {
      warnings.push({
        type: 'wire-endpoint-on-cut-hole',
        wireId: wire.id,
        endpoint: 'a',
        hole: { ...wire.a },
      });
    }
    if (!bLive) {
      warnings.push({
        type: 'wire-endpoint-on-cut-hole',
        wireId: wire.id,
        endpoint: 'b',
        hole: { ...wire.b },
      });
    }
    if (aLive && bLive) {
      connect(indexOf(wire.a), indexOf(wire.b));
      validWires.push({ id: wire.id, index: indexOf(wire.a) });
    }
  }

  // Connected components over live holes, visited in canonical hole order.
  const netIdByIndex = new Map<number, string>();
  const holeNet = new Map<string, string>();
  const nets: PhysicalNet[] = [];
  let nextNetNumber = 1;

  for (let start = 0; start < total; start++) {
    if (live[start] !== 1 || netIdByIndex.has(start)) continue;
    const id = `p${nextNetNumber}`;
    nextNetNumber += 1;
    const net: PhysicalNet = { id, holes: [], pins: [], wires: [] };
    const queue: number[] = [start];
    netIdByIndex.set(start, id);

    for (let head = 0; head < queue.length; head++) {
      const index = queue[head];
      const hole: HoleRef = {
        strip: Math.floor(index / holesPerStrip),
        position: index % holesPerStrip,
      };
      net.holes.push(hole);
      holeNet.set(holeKey(hole), id);
      for (const neighbor of neighbors[index]) {
        if (!netIdByIndex.has(neighbor)) {
          netIdByIndex.set(neighbor, id);
          queue.push(neighbor);
        }
      }
    }

    net.holes.sort((a, b) => a.strip - b.strip || a.position - b.position);
    nets.push(net);
  }

  const netById = new Map(nets.map((net) => [net.id, net] as const));

  const pinNet = new Map<PinRef, string>();
  for (const { pinRef, index } of pinsInOrder) {
    const id = netIdByIndex.get(index);
    const net = id === undefined ? undefined : netById.get(id);
    if (!net) continue;
    pinNet.set(pinRef, net.id);
    net.pins.push(pinRef);
  }

  const wireNet = new Map<string, string>();
  for (const wire of validWires) {
    const id = netIdByIndex.get(wire.index);
    const net = id === undefined ? undefined : netById.get(id);
    if (!net) continue;
    wireNet.set(wire.id, net.id);
    net.wires.push(wire.id);
  }

  return { nets, holeNet, pinNet, wireNet, warnings };
}

export type NetStatus = 'fulfilled' | 'open' | 'shorted' | 'empty';

/** A net's pins that sit on one physical net (or on none, when `physicalNetId` is null). */
export interface PinGroup {
  physicalNetId: string | null;
  pins: PinRef[];
}

export type UnassignedPinWarning = {
  type: 'unassigned-pin-on-defined-net';
  pin: PinRef;
  /** Defined net whose copper this unassigned pin touches. */
  netId: string;
  physicalNetId: string;
};

export type CheckWarning = SolverWarning | UnassignedPinWarning;

export interface NetResult {
  netId: string;
  name: string;
  status: NetStatus;
  /** The net's pins grouped by physical net, in first-pin order. */
  groups: PinGroup[];
  /** Other defined nets sharing a physical net with this one; non-empty iff shorted. */
  shortedWith: string[];
  /** Warnings attributed to this net (unassigned pins touching this net's copper). */
  warnings: UnassignedPinWarning[];
}

export interface CheckResult {
  physical: PhysicalSolve;
  nets: NetResult[];
  /** Set of physical net ids involved in a short, in physical net order. */
  shortedPhysicalNetIds: string[];
  /** All warnings: solver warnings followed by unassigned-pin warnings. */
  warnings: CheckWarning[];
  /** Convenience lookup from defined net id to its result. */
  netById: Map<string, NetResult>;
}

/**
 * Check the document's defined nets against physical continuity.
 */
export function checkNets(doc: VerocadDocument): CheckResult {
  const physical = solvePhysical(doc);

  // Regardless of document validity, a pin is claimed by the first net listing it.
  const definedNetByPin = new Map<PinRef, string>();
  for (const net of doc.nets) {
    for (const pinRef of net.pins) {
      if (!definedNetByPin.has(pinRef)) definedNetByPin.set(pinRef, net.id);
    }
  }

  // Defined nets represented on each physical net, in document net order.
  const definedNetsByPhysical = new Map<string, string[]>();
  for (const net of doc.nets) {
    const seenPhysical = new Set<string>();
    for (const pinRef of net.pins) {
      const physicalNetId = physical.pinNet.get(pinRef);
      if (physicalNetId === undefined || seenPhysical.has(physicalNetId)) continue;
      seenPhysical.add(physicalNetId);
      const list = definedNetsByPhysical.get(physicalNetId);
      if (list) {
        if (!list.includes(net.id)) list.push(net.id);
      } else {
        definedNetsByPhysical.set(physicalNetId, [net.id]);
      }
    }
  }

  // Shorts: physical nets holding pins from two or more defined nets.
  const shortedWithByNet = new Map<string, string[]>();
  const shortedPhysicalNetIds: string[] = [];
  for (const physicalNet of physical.nets) {
    const involved = definedNetsByPhysical.get(physicalNet.id);
    if (!involved || involved.length < 2) continue;
    shortedPhysicalNetIds.push(physicalNet.id);
    for (const netId of involved) {
      const list = shortedWithByNet.get(netId) ?? [];
      for (const other of involved) {
        if (other !== netId && !list.includes(other)) list.push(other);
      }
      shortedWithByNet.set(netId, list);
    }
  }

  // Groups per defined net: pins grouped by physical net (null = not on live copper).
  const groupsByNet = new Map<string, PinGroup[]>();
  for (const net of doc.nets) {
    const groups: PinGroup[] = [];
    const groupIndex = new Map<string, number>();
    for (const pinRef of net.pins) {
      const physicalNetId = physical.pinNet.get(pinRef) ?? null;
      const key = physicalNetId === null ? '\u0000none' : physicalNetId;
      let index = groupIndex.get(key);
      if (index === undefined) {
        index = groups.length;
        groupIndex.set(key, index);
        groups.push({ physicalNetId, pins: [] });
      }
      groups[index].pins.push(pinRef);
    }
    groupsByNet.set(net.id, groups);
  }

  // Unassigned pins sitting on copper that carries a defined net.
  const unassignedWarnings: UnassignedPinWarning[] = [];
  const warningsByNet = new Map<string, UnassignedPinWarning[]>();
  for (const physicalNet of physical.nets) {
    const definedNets = definedNetsByPhysical.get(physicalNet.id);
    if (!definedNets || definedNets.length === 0) continue;
    for (const pinRef of physicalNet.pins) {
      if (definedNetByPin.has(pinRef)) continue;
      for (const netId of definedNets) {
        const warning: UnassignedPinWarning = {
          type: 'unassigned-pin-on-defined-net',
          pin: pinRef,
          netId,
          physicalNetId: physicalNet.id,
        };
        unassignedWarnings.push(warning);
        const list = warningsByNet.get(netId);
        if (list) list.push(warning);
        else warningsByNet.set(netId, [warning]);
      }
    }
  }

  const nets: NetResult[] = doc.nets.map((net) => {
    const groups = groupsByNet.get(net.id) ?? [];
    const shortedWith = shortedWithByNet.get(net.id) ?? [];
    let status: NetStatus;
    if (net.pins.length === 0) {
      status = 'empty';
    } else if (shortedWith.length > 0) {
      status = 'shorted';
    } else if (groups.length === 1 && groups[0].physicalNetId !== null) {
      status = 'fulfilled';
    } else {
      status = 'open';
    }
    return {
      netId: net.id,
      name: net.name,
      status,
      groups,
      shortedWith,
      warnings: warningsByNet.get(net.id) ?? [],
    };
  });

  return {
    physical,
    nets,
    shortedPhysicalNetIds,
    warnings: [...physical.warnings, ...unassignedWarnings],
    netById: new Map(nets.map((net) => [net.netId, net] as const)),
  };
}
