import { beforeEach, describe, expect, it } from 'vitest';
import { createEmptyDocument } from '../model/document';
import { createDemoDocument } from '../model/demo';
import { holeKey } from '../model/geometry';
import { formatWarning, warningKey } from '../model/report';
import { checkNets, type CheckWarning } from '../model/solver';
import type { VerocadDocument } from '../model/types';
import {
  checkResultFor,
  probeHighlights,
  resetCheckCache,
  shortHighlights,
  warningHighlights,
  warningOverlayData,
} from './selectors';

beforeEach(() => {
  resetCheckCache();
});

describe('memoized check selector', () => {
  it('returns the same result for the same document and recomputes after an edit', () => {
    const doc = createEmptyDocument({ strips: 2, holesPerStrip: 4 });
    const first = checkResultFor(doc);
    const second = checkResultFor(doc);
    expect(second).toBe(first);

    const edited: VerocadDocument = {
      ...doc,
      cuts: [{ id: 'k1', strip: 0, centre: 2, extent: 0.5 }],
    };
    const next = checkResultFor(edited);
    expect(next).not.toBe(first);
    expect(next).toEqual(checkNets(edited));
  });
});

describe('short, probe and warning highlights', () => {
  it('collects every hole and wire of shorted physical nets from the demo', () => {
    const doc = createDemoDocument();
    const check = checkResultFor(doc);
    expect(check.shortedPhysicalNetIds.length).toBeGreaterThan(0);
    const shorts = shortHighlights(check);
    for (const netId of check.shortedPhysicalNetIds) {
      const net = check.physical.nets.find((item) => item.id === netId)!;
      for (const hole of net.holes) expect(shorts.holes.has(holeKey(hole))).toBe(true);
      for (const wireId of net.wires) expect(shorts.wires.has(wireId)).toBe(true);
    }
    expect(shorts.wires.has('w2')).toBe(true);
  });

  it('probes a pin across wire jumps and stops at cuts', () => {
    const doc = createDemoDocument();
    const check = checkResultFor(doc);
    const probe = probeHighlights(check, 'B+')!;
    expect(probe).not.toBeNull();
    // Pin B+ is on strip 0, position 1; the strip is cut at position 15.
    expect(probe.holes.has(holeKey({ strip: 0, position: 1 }))).toBe(true);
    expect(probe.holes.has(holeKey({ strip: 0, position: 14 }))).toBe(true);
    expect(probe.holes.has(holeKey({ strip: 0, position: 16 }))).toBe(false);
    // w1 jumps from strip 0 to strip 6, joining another strip's copper.
    expect(probe.wires.has('w1')).toBe(true);
    expect(probe.holes.has(holeKey({ strip: 6, position: 5 }))).toBe(true);
    expect(probe.pins.has('U1.5')).toBe(true);
    expect(probe.pins.has('B+')).toBe(true);
  });

  it('does not probe a pin on a cut hole (warning styling only)', () => {
    const doc = createDemoDocument();
    const check = checkResultFor(doc);
    // J2.8 sits on a cut hole on strip 12.
    expect(probeHighlights(check, 'J2.8')).toBeNull();
    expect(probeHighlights(check, null)).toBeNull();
    expect(probeHighlights(check, 'NO_SUCH_PIN')).toBeNull();
  });

  it('recomputes probe, short and warning highlights after document edits', () => {
    const base = createEmptyDocument({ strips: 2, holesPerStrip: 5 });
    const doc: VerocadDocument = {
      ...base,
      components: [
        {
          id: 'c1',
          ref: 'R1',
          kind: { type: 'adhoc' },
          body: { strip: 0, position: 0, width: 4, height: 1 },
          pins: [
            { name: '1', hole: { strip: 0, position: 1 } },
            { name: '2', hole: { strip: 0, position: 3 } },
          ],
        },
      ],
      nets: [
        { id: 'n1', name: 'A', pins: ['R1.1'] },
        { id: 'n2', name: 'B', pins: ['R1.2'] },
      ],
    };

    const before = checkResultFor(doc);
    expect(before.shortedPhysicalNetIds).toHaveLength(1);
    const probeBefore = probeHighlights(before, 'R1.1')!;
    expect(probeBefore.holes.has(holeKey({ strip: 0, position: 3 }))).toBe(true);

    // Cutting between the two pins and through the second pin splits the
    // strip, resolves the short, narrows the probe to the first copper segment
    // and turns the cut-hole pin into a warning-only pin.
    const edited: VerocadDocument = {
      ...doc,
      cuts: [
        { id: 'k1', strip: 0, centre: 2, extent: 0.5 },
        { id: 'k2', strip: 0, centre: 3, extent: 0.5 },
      ],
    };
    const after = checkResultFor(edited);
    expect(after).not.toBe(before);
    expect(after.shortedPhysicalNetIds).toEqual([]);
    expect(shortHighlights(after).holes.size).toBe(0);
    const probeAfter = probeHighlights(after, 'R1.1')!;
    expect(probeAfter.holes.has(holeKey({ strip: 0, position: 1 }))).toBe(true);
    expect(probeAfter.holes.has(holeKey({ strip: 0, position: 3 }))).toBe(false);
    // A cut-hole pin no longer probes.
    expect(probeHighlights(after, 'R1.2')).toBeNull();
  });

  it('maps each warning type to its board highlight and persistent warning styling', () => {
    const base = createEmptyDocument({ strips: 2, holesPerStrip: 5 });
    const doc: VerocadDocument = {
      ...base,
      cuts: [{ id: 'k1', strip: 0, centre: 2, extent: 0.5 }],
      components: [
        {
          id: 'c1',
          ref: 'R1',
          kind: { type: 'adhoc' },
          body: { strip: 0, position: 0, width: 1, height: 1 },
          pins: [
            { name: '1', hole: { strip: 0, position: 2 } }, // cut hole
            { name: '2', hole: { strip: 1, position: 0 } },
          ],
        },
        {
          id: 'c2',
          ref: 'R2',
          kind: { type: 'adhoc' },
          body: { strip: 1, position: 1, width: 2, height: 1 },
          pins: [
            { name: '1', hole: { strip: 1, position: 1 } },
            { name: '2', hole: { strip: 1, position: 3 } },
          ],
        },
      ],
      wires: [
        { id: 'w1', a: { strip: 1, position: 2 }, b: { strip: 0, position: 2 } },
      ],
      nets: [{ id: 'n1', name: 'VCC', pins: ['R1.2', 'R2.1'] }],
    };
    const check = checkResultFor(doc);
    const warnings = check.warnings;
    const pinWarn = warnings.find((w) => w.type === 'pin-on-cut-hole')!;
    const wireWarn = warnings.find((w) => w.type === 'wire-endpoint-on-cut-hole')!;
    const unassignedWarn = warnings.find(
      (w) => w.type === 'unassigned-pin-on-defined-net',
    )!;
    expect(pinWarn).toBeDefined();
    expect(wireWarn).toBeDefined();
    expect(unassignedWarn).toBeDefined();

    const netNames = new Map(doc.nets.map((net) => [net.id, net.name] as const));
    // Every warning formats to non-empty readable text.
    for (const warning of warnings) {
      expect(formatWarning(warning, netNames).length).toBeGreaterThan(10);
    }

    const pinHighlight = warningHighlights(check, warningKey(pinWarn))!;
    expect([...pinHighlight.pins]).toEqual(['R1.1']);
    expect([...pinHighlight.holes]).toEqual(['0,2']);

    const wireHighlight = warningHighlights(check, warningKey(wireWarn))!;
    expect([...wireHighlight.wires]).toEqual(['w1']);
    expect([...wireHighlight.holes]).toEqual(['0,2']);

    const unassignedHighlight = warningHighlights(check, warningKey(unassignedWarn))!;
    expect([...unassignedHighlight.pins]).toEqual(['R2.2']);
    expect(unassignedHighlight.holes.size).toBe(0);
    expect(unassignedHighlight.wires.size).toBe(0);

    expect(warningHighlights(check, null)).toBeNull();
    expect(warningHighlights(check, 'missing-key')).toBeNull();

    const overlay = warningOverlayData(check);
    expect([...overlay.pins].sort()).toEqual(['R1.1', 'R2.2']);
    expect(overlay.wireEndpoints).toEqual([
      { wireId: 'w1', endpoint: 'b', hole: { strip: 0, position: 2 } },
    ]);

    // Sanity: only the expected warning variants were exercised.
    const types = new Set<CheckWarning['type']>(warnings.map((w) => w.type));
    expect([...types].sort()).toEqual([
      'pin-on-cut-hole',
      'unassigned-pin-on-defined-net',
      'wire-endpoint-on-cut-hole',
    ]);
  });
});
