import { describe, expect, it } from 'vitest';
import { createDemoDocument } from '../model/demo';
import { createEmptyDocument } from '../model/document';
import { placeAdhocComponent, setAdhocBodyMargins } from '../model/components';
import type { VerocadDocument } from '../model/types';
import {
  DOCUMENT_VERSION,
  formatDocumentErrors,
  parseDocument,
  serializeDocument,
  type ParseDocumentResult,
} from './json';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Raw = any;

function demoRaw(): Raw {
  return JSON.parse(serializeDocument(createDemoDocument())) as Raw;
}

function parseRaw(raw: unknown): ParseDocumentResult {
  return parseDocument(JSON.stringify(raw));
}

function expectError(result: ParseDocumentResult, pattern: RegExp): void {
  expect(result.ok).toBe(false);
  if (!result.ok) {
    expect(result.errors.length).toBeGreaterThan(0);
    expect(result.errors.join('\n')).toMatch(pattern);
  }
}

function edgeDocument(): VerocadDocument {
  return {
    version: 1,
    board: { strips: 4, holesPerStrip: 8, orientation: 'vertical' },
    components: [
      {
        id: 'c1',
        ref: 'B+',
        kind: { type: 'terminal' },
        colour: '#AbCdEf',
        body: { strip: -0.45, position: -0.45, width: 0.9, height: 0.9 },
        pins: [{ name: '1', hole: { strip: 0, position: 0 } }],
      },
      {
        id: 'c2',
        ref: 'X1',
        kind: { type: 'adhoc' },
        // Bodies may overhang the board outline at the edge, like the UI draws them.
        body: { strip: -0.65, position: -0.65, width: 1.9, height: 3.3 },
        pins: [
          { name: '1', hole: { strip: 0, position: 0 } },
          { name: '2', hole: { strip: 2, position: 1 } },
        ],
      },
      {
        id: 'c3',
        ref: 'U1',
        kind: { type: 'dip', pinCount: 4 },
        body: { strip: -0.65, position: 3.35, width: 2.3, height: 4.3 },
        pins: [
          { name: '1', hole: { strip: 0, position: 4 } },
          { name: '2', hole: { strip: 0, position: 5 } },
          { name: '3', hole: { strip: 3, position: 5 } },
          { name: '4', hole: { strip: 3, position: 4 } },
        ],
      },
    ],
    wires: [
      { id: 'w1', a: { strip: 0, position: 7 }, b: { strip: 3, position: 7 } },
    ],
    cuts: [
      { id: 'k1', strip: 1, centre: 2.5, extent: 0.25 },
      { id: 'k2', strip: 2, centre: 7, extent: 0.5 },
    ],
    nets: [
      { id: 'n1', name: 'A', pins: ['B+', 'X1.1', 'X1.2'] },
      { id: 'n2', name: 'B', pins: [] },
    ],
  };
}

describe('serializeDocument', () => {
  it('writes version 1 JSON with the document collections', () => {
    const demo = createDemoDocument();
    const text = serializeDocument(demo);
    const parsed = JSON.parse(text) as Record<string, unknown>;
    expect(parsed.version).toBe(DOCUMENT_VERSION);
    expect(parsed.version).toBe(1);
    expect(parsed.board).toEqual(demo.board);
    expect(parsed.components).toEqual(demo.components);
    expect(parsed.wires).toEqual(demo.wires);
    expect(parsed.cuts).toEqual(demo.cuts);
    expect(parsed.nets).toEqual(demo.nets);
  });

  it('round-trips the demo fixture exactly', () => {
    const demo = createDemoDocument();
    const result = parseDocument(serializeDocument(demo));
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.doc).toEqual(demo);
      // Re-serializing the parsed document is stable.
      expect(serializeDocument(result.doc)).toBe(serializeDocument(demo));
    }
  });

  it('round-trips edge documents: empty, vertical, future knife cut, colours', () => {
    const empty = createEmptyDocument({ strips: 1, holesPerStrip: 1 });
    const emptyResult = parseDocument(serializeDocument(empty));
    expect(emptyResult).toEqual({ ok: true, doc: empty });

    const edge = edgeDocument();
    const result = parseDocument(serializeDocument(edge));
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.doc).toEqual(edge);
  });

  it('round-trips positive and negative ad-hoc body margins', () => {
    const placed = placeAdhocComponent(
      createEmptyDocument({ strips: 6, holesPerStrip: 10 }),
      [
        { strip: 1, position: 2 },
        { strip: 4, position: 6 },
      ],
    );
    expect(placed.ok).toBe(true);
    if (!placed.ok) return;
    const expanded = setAdhocBodyMargins(placed.doc, placed.component.id, {
      stripLow: -1.25,
      stripHigh: 2,
      positionLow: 0.5,
      positionHigh: -0.25,
    });
    expect(expanded.ok).toBe(true);
    if (!expanded.ok) return;
    const result = parseDocument(serializeDocument(expanded.doc));
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.doc).toEqual(expanded.doc);
      expect(serializeDocument(result.doc)).toBe(serializeDocument(expanded.doc));
    }
  });
});

describe('parseDocument validation', () => {
  it('rejects malformed JSON and non-object roots', () => {
    expectError(parseDocument('{ not json'), /not valid JSON/i);
    expectError(parseDocument(''), /not valid JSON/i);
    expectError(parseDocument('[]'), /JSON object/i);
    expectError(parseDocument('null'), /JSON object/i);
    expectError(parseDocument('"hello"'), /JSON object/i);
  });

  it('rejects missing, wrong and non-numeric versions', () => {
    const missing = demoRaw();
    delete missing.version;
    expectError(parseRaw(missing), /missing "version"/);

    const future = demoRaw();
    future.version = 2;
    expectError(parseRaw(future), /Unsupported document version 2; expected version 1/);

    const text = demoRaw();
    text.version = '1';
    expectError(parseRaw(text), /"version" must be 1/);
  });

  it('rejects invalid board fields', () => {
    const badStrips = demoRaw();
    badStrips.board.strips = 0;
    expectError(parseRaw(badStrips), /board\.strips: must be between 1 and 100/);

    const tooMany = demoRaw();
    tooMany.board.holesPerStrip = 201;
    expectError(parseRaw(tooMany), /board\.holesPerStrip: must be between 1 and 200/);

    const fractional = demoRaw();
    fractional.board.strips = 12.5;
    expectError(parseRaw(fractional), /board\.strips: must be a whole number/);

    const nullDim = demoRaw();
    nullDim.board.strips = null;
    expectError(parseRaw(nullDim), /board\.strips: must be a finite whole number/);

    const badOrientation = demoRaw();
    badOrientation.board.orientation = 'diagonal';
    expectError(parseRaw(badOrientation), /board\.orientation: must be "horizontal" or "vertical"/);

    const missingBoard = demoRaw();
    delete missingBoard.board;
    expectError(parseRaw(missingBoard), /board: must be an object/);
  });

  it('rejects non-finite numbers that JSON can express (e.g. 1e999)', () => {
    const text =
      '{"version":1,"board":{"strips":4,"holesPerStrip":6,"orientation":"horizontal"},' +
      '"components":[],"wires":[],"cuts":[{"id":"k1","strip":0,"centre":1e999,"extent":0.5}],"nets":[]}';
    expectError(parseDocument(text), /cuts\[0\]\.centre: must be a finite number/);

    const text2 =
      '{"version":1,"board":{"strips":4,"holesPerStrip":6,"orientation":"horizontal"},' +
      '"components":[{"id":"c1","ref":"X1","kind":{"type":"terminal"},"body":{"strip":0,"position":0,"width":1e999,"height":1},"pins":[{"name":"1","hole":{"strip":0,"position":0}}]}],"wires":[],"cuts":[],"nets":[]}';
    expectError(parseDocument(text2), /components\[0\]\.body\.width: must be a finite number/);
  });

  it('rejects missing or non-array collections', () => {
    for (const field of ['components', 'wires', 'cuts', 'nets'] as const) {
      const raw = demoRaw();
      raw[field] = {};
      expectError(parseRaw(raw), new RegExp(`${field}: must be an array`));
    }
    const raw = demoRaw();
    delete raw.components;
    expectError(parseRaw(raw), /components: must be an array/);
  });

  it('rejects invalid components: shape, ids, refs, kinds, pins, body, colour', () => {
    const notObject = demoRaw();
    notObject.components[0] = 5;
    expectError(parseRaw(notObject), /components\[0\]: must be an object/);

    const missingId = demoRaw();
    missingId.components[0].id = '';
    expectError(parseRaw(missingId), /components\[0\]\.id: id must be a non-empty string/);

    const duplicateId = demoRaw();
    duplicateId.wires[0].id = duplicateId.components[0].id;
    expectError(parseRaw(duplicateId), /wires\[0\]\.id: id "c1" is already used/);

    const duplicateRef = demoRaw();
    duplicateRef.components[1].ref = 'U1';
    expectError(parseRaw(duplicateRef), /components\[1\]\.ref: reference "U1" is already used/);

    const emptyRef = demoRaw();
    emptyRef.components[0].ref = '   ';
    expectError(parseRaw(emptyRef), /components\[0\]\.ref: reference must be a non-empty string/);

    const dottedRef = demoRaw();
    dottedRef.components[0].ref = 'U.1';
    expectError(parseRaw(dottedRef), /components\[0\]\.ref: reference must not contain "\."/);

    const spacedRef = demoRaw();
    spacedRef.components[0].ref = ' U1 ';
    expectError(parseRaw(spacedRef), /leading or trailing whitespace/);

    const unknownKind = demoRaw();
    unknownKind.components[0].kind = { type: 'magic' };
    expectError(parseRaw(unknownKind), /unknown component kind "magic"/);

    const oddDip = demoRaw();
    oddDip.components[0].kind.pinCount = 7;
    expectError(parseRaw(oddDip), /DIP pin count must be an even whole number from 4 to 28/);

    const badHeader = demoRaw();
    badHeader.components[2].kind.pinCount = 82;
    expectError(parseRaw(badHeader), /2×N header pin count/);

    const missingPins = demoRaw();
    missingPins.components[0].pins.pop();
    expectError(parseRaw(missingPins), /DIP-8 requires exactly 8 pins \(found 7\)/);

    const missingTerminalPin = demoRaw();
    missingTerminalPin.components[4].pins = [];
    expectError(parseRaw(missingTerminalPin), /Terminal requires exactly 1 pin \(found 0\)/);

    const emptyAdhoc = demoRaw();
    emptyAdhoc.components[6].pins = [];
    expectError(parseRaw(emptyAdhoc), /ad-hoc part needs at least 1 pin/);

    const nonFiniteMargin = demoRaw();
    nonFiniteMargin.components[6].kind.bodyMargins = {
      stripLow: '0.5',
      stripHigh: 1,
      positionLow: 0,
      positionHigh: 2,
    };
    expectError(
      parseRaw(nonFiniteMargin),
      /components\[6\]\.kind\.bodyMargins\.stripLow: must be a finite number/,
    );

    const malformedMargins = demoRaw();
    malformedMargins.components[6].kind.bodyMargins = 3;
    expectError(
      parseRaw(malformedMargins),
      /components\[6\]\.kind\.bodyMargins: must be an object/,
    );

    const emptyPinName = demoRaw();
    emptyPinName.components[0].pins[0].name = '';
    expectError(parseRaw(emptyPinName), /components\[0\]\.pins\[0\]\.name: pin name must be a non-empty string/);

    const dottedPinName = demoRaw();
    dottedPinName.components[0].pins[0].name = '1.2';
    expectError(parseRaw(dottedPinName), /pin name must not contain "\."/);

    const duplicatePinName = demoRaw();
    duplicatePinName.components[0].pins[1].name = '1';
    expectError(parseRaw(duplicatePinName), /pin name "1" is already used at components\[0\]\.pins\[0\]/);

    const negativePin = demoRaw();
    negativePin.components[0].pins[0].hole.strip = -1;
    expectError(parseRaw(negativePin), /components\[0\]\.pins\[0\]\.hole\.strip: must be a strip index from 0 to 19/);

    const pastEdgePin = demoRaw();
    pastEdgePin.components[0].pins[0].hole.position = 30;
    expectError(parseRaw(pastEdgePin), /components\[0\]\.pins\[0\]\.hole\.position: must be a hole position from 0 to 29/);

    const fractionalPin = demoRaw();
    fractionalPin.components[0].pins[0].hole.position = 5.5;
    expectError(parseRaw(fractionalPin), /hole\.position: must be a whole number/);

    const zeroWidth = demoRaw();
    zeroWidth.components[0].body.width = 0;
    expectError(parseRaw(zeroWidth), /components\[0\]\.body\.width: must be greater than 0/);

    const negativeHeight = demoRaw();
    negativeHeight.components[0].body.height = -2;
    expectError(parseRaw(negativeHeight), /components\[0\]\.body\.height: must be greater than 0/);

    const badBody = demoRaw();
    badBody.components[0].body = { strip: 0, position: 0, width: 1 };
    expectError(parseRaw(badBody), /components\[0\]\.body\.height: must be a finite number/);

    const badColour = demoRaw();
    badColour.components[7].colour = 'orange';
    expectError(parseRaw(badColour), /components\[7\]\.colour: must be a six-digit hex colour/);

    const shortColour = demoRaw();
    shortColour.components[7].colour = '#fff';
    expectError(parseRaw(shortColour), /components\[7\]\.colour: must be a six-digit hex colour/);
  });

  it('rejects invalid wires: bounds, perpendicularity, duplicate pairs', () => {
    const outOfBounds = demoRaw();
    outOfBounds.wires[0].a.position = 30;
    expectError(parseRaw(outOfBounds), /wires\[0\]\.a\.position: must be a hole position from 0 to 29/);

    const diagonal = demoRaw();
    diagonal.wires[0].b.position = 6;
    expectError(parseRaw(diagonal), /wires\[0\]: wire endpoints must share the same position/);

    const sameStrip = demoRaw();
    sameStrip.wires[0].b.strip = sameStrip.wires[0].a.strip;
    expectError(parseRaw(sameStrip), /wires\[0\]: wire endpoints must be on two different strips/);

    const duplicate = demoRaw();
    const first = duplicate.wires[0];
    duplicate.wires.push({
      id: 'w99',
      a: { ...first.b },
      b: { ...first.a },
    });
    expectError(parseRaw(duplicate), /wires\[6\]: duplicate wire/);

    const badId = demoRaw();
    badId.wires[0].id = 3;
    expectError(parseRaw(badId), /wires\[0\]\.id: id must be a non-empty string/);
  });

  it('rejects invalid cuts: strip, extent and interval outside the board', () => {
    const badStrip = demoRaw();
    badStrip.cuts[0].strip = 20;
    expectError(parseRaw(badStrip), /cuts\[0\]\.strip: must be a strip index from 0 to 19/);

    const nonIntegerStrip = demoRaw();
    nonIntegerStrip.cuts[0].strip = 1.5;
    expectError(parseRaw(nonIntegerStrip), /cuts\[0\]\.strip: must be a whole number/);

    const zeroExtent = demoRaw();
    zeroExtent.cuts[0].extent = 0;
    expectError(parseRaw(zeroExtent), /cuts\[0\]\.extent: must be greater than 0/);

    const negativeExtent = demoRaw();
    negativeExtent.cuts[0].extent = -0.5;
    expectError(parseRaw(negativeExtent), /cuts\[0\]\.extent: must be greater than 0/);

    const pastEdge = demoRaw();
    pastEdge.cuts[0] = { id: 'k9', strip: 0, centre: 29.5, extent: 1 };
    expectError(parseRaw(pastEdge), /cuts\[0\]: cut interval .* outside the board's strip length/);

    const beforeStart = demoRaw();
    beforeStart.cuts[0] = { id: 'k9', strip: 0, centre: 0, extent: 1 };
    expectError(parseRaw(beforeStart), /cuts\[0\]: cut interval .* outside the board's strip length/);

    const duplicate = demoRaw();
    duplicate.cuts.push({ id: 'k99', strip: 0, centre: 15, extent: 0.5 });
    expectError(
      parseRaw(duplicate),
      /cuts\[5\]: duplicate cut on strip 0 at centre 15 with extent 0\.5 \(already at cuts\[0\]\)/,
    );

    // Cuts on the same strip at different centres are independent.
    const sameStrip = demoRaw();
    sameStrip.cuts.push({ id: 'k99', strip: 0, centre: 20, extent: 0.5 });
    expect(parseRaw(sameStrip).ok).toBe(true);
  });

  it('rejects invalid nets: names, missing pinRefs, duplicate assignment', () => {
    const emptyName = demoRaw();
    emptyName.nets[0].name = '  ';
    expectError(parseRaw(emptyName), /nets\[0\]\.name: net name must be a non-empty string/);

    const duplicateName = demoRaw();
    duplicateName.nets[1].name = 'VCC';
    expectError(parseRaw(duplicateName), /nets\[1\]\.name: net name "VCC" is already used/);

    const missingPin = demoRaw();
    missingPin.nets[0].pins.push('U9.1');
    expectError(parseRaw(missingPin), /nets\[0\]\.pins\[7\]: pin "U9\.1" does not exist/);

    const twoNets = demoRaw();
    twoNets.nets[1].pins.push('U1.5');
    expectError(parseRaw(twoNets), /pin "U1\.5" is already assigned to nets\[0\]/);

    const listedTwice = demoRaw();
    listedTwice.nets[0].pins.push('U1.5');
    expectError(parseRaw(listedTwice), /pin "U1\.5" is listed more than once in this net/);

    const badPins = demoRaw();
    badPins.nets[0].pins = 'U1.5';
    expectError(parseRaw(badPins), /nets\[0\]\.pins: must be an array/);

    const badPinRef = demoRaw();
    badPinRef.nets[0].pins[0] = 42;
    expectError(parseRaw(badPinRef), /nets\[0\]\.pins\[0\]: pin reference must be a non-empty string/);

    const duplicateId = demoRaw();
    duplicateId.nets[1].id = duplicateId.nets[0].id;
    expectError(parseRaw(duplicateId), /nets\[1\]\.id: id "n1" is already used/);
  });

  it('collects multiple errors rather than stopping at the first', () => {
    const raw = demoRaw();
    raw.wires[0].a.position = 99;
    raw.cuts[0].strip = 99;
    raw.nets[0].name = '';
    const result = parseRaw(raw);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors.length).toBeGreaterThanOrEqual(3);
      const joined = result.errors.join('\n');
      expect(joined).toMatch(/wires\[0\]/);
      expect(joined).toMatch(/cuts\[0\]/);
      expect(joined).toMatch(/nets\[0\]/);
    }
  });

  it('does not mutate or trust extra fields, and rebuilds clean objects', () => {
    const raw = demoRaw();
    raw.extra = { injected: true };
    raw.board.extra = true;
    raw.components[0].kind.extra = 'x';
    const result = parseRaw(raw);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect('extra' in result.doc).toBe(false);
      expect('extra' in result.doc.board).toBe(false);
      expect('extra' in result.doc.components[0].kind).toBe(false);
    }
  });
});

describe('formatDocumentErrors', () => {
  it('summarises errors with the file name and truncates long lists', () => {
    const message = formatDocumentErrors(['first error', 'second error'], 'design.json');
    expect(message).toContain('design.json');
    expect(message).toContain('• first error');
    expect(message).toContain('• second error');

    const many = formatDocumentErrors(['a', 'b', 'c', 'd', 'e', 'f']);
    expect(many).toContain('• a');
    expect(many).toContain('…and 1 more');
    expect(many).not.toContain('• f');
  });
});
