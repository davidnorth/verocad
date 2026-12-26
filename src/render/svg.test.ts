import { describe, expect, it } from 'vitest';
import { createEmptyDocument } from '../model/document';
import { createDemoDocument } from '../model/demo';
import type { Component, VerocadDocument } from '../model/types';
import { PALETTE } from './palette';
import { bodyLogicalRect, renderBoardContent, renderBoardSvg } from './svg';

function makeDoc(overrides: Partial<VerocadDocument> = {}): VerocadDocument {
  return { ...createEmptyDocument({ strips: 3, holesPerStrip: 4 }), ...overrides };
}

/** Slice the markup of one layer group, using the next layer marker as the end. */
function layerSlice(content: string, name: string): string {
  const marker = `data-layer="${name}"`;
  const start = content.indexOf(marker);
  expect(start).toBeGreaterThanOrEqual(0);
  const next = content.indexOf('data-layer="', start + marker.length);
  return next === -1 ? content.slice(start) : content.slice(start, next);
}

function countOccurrences(haystack: string, needle: string): number {
  return haystack.split(needle).length - 1;
}

const component: Component = {
  id: 'c1',
  ref: 'R1',
  kind: { type: 'adhoc' },
  body: { strip: 0, position: 0, width: 2.5, height: 1.5 },
  pins: [
    { name: '1', hole: { strip: 0, position: 0 } },
    { name: '2', hole: { strip: 0, position: 2 } },
  ],
};

describe('SVG board renderer', () => {
  it('renders a standalone, self-contained SVG with layers back to front', () => {
    const doc = makeDoc({
      components: [component],
      wires: [{ id: 'w1', a: { strip: 0, position: 1 }, b: { strip: 2, position: 3 } }],
      cuts: [{ id: 'k1', strip: 0, centre: 1, extent: 0.5 }],
    });
    const svg = renderBoardSvg(doc, {
      viewBox: { x: -1, y: -1, width: 6, height: 4 },
      width: 600,
      height: 400,
    });
    expect(
      svg.startsWith(
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="-1 -1 6 4" width="600" height="400">',
      ),
    ).toBe(true);
    expect(svg.endsWith('</svg>')).toBe(true);
    expect(svg).not.toContain('<style');
    expect(svg).not.toContain('href=');
    expect(svg).not.toContain('@import');

    const order = ['board', 'strips', 'holes', 'breaks', 'wires', 'bodies', 'pins'].map(
      (name) => svg.indexOf(`data-layer="${name}"`),
    );
    expect(order.every((index) => index >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(svg).not.toContain('data-layer="overlays"');

    // Inline palette colours rather than CSS classes for the core layers.
    expect(svg).toContain(`fill="${PALETTE.boardBase}"`);
    expect(svg).toContain(`fill="${PALETTE.copper}"`);
    expect(svg).toContain(`fill="${PALETTE.hole}"`);
    expect(svg).toContain(`stroke="${PALETTE.break}"`);
    expect(svg).toContain(`stroke="${PALETTE.wire}"`);
    expect(svg).toContain(`fill="${PALETTE.pin}"`);
  });

  it('draws the board base at the geometry extent for both orientations', () => {
    const horizontal = renderBoardContent(makeDoc());
    expect(layerSlice(horizontal, 'board')).toContain(
      '<rect x="-0.5" y="-0.5" width="4" height="3"',
    );
    const vertical = renderBoardContent({
      ...makeDoc(),
      board: { strips: 3, holesPerStrip: 4, orientation: 'vertical' },
    });
    expect(layerSlice(vertical, 'board')).toContain(
      '<rect x="-0.5" y="-0.5" width="3" height="4"',
    );
  });

  it('adds an opaque background rect first when requested', () => {
    const doc = makeDoc();
    const svg = renderBoardSvg(doc, {
      viewBox: { x: -1, y: -1, width: 6, height: 4 },
      width: 600,
      height: 400,
      background: '#ffffff',
    });
    const background = '<rect x="-1" y="-1" width="6" height="4" fill="#ffffff"/>';
    expect(svg).toContain(background);
    expect(svg.indexOf(background)).toBeLessThan(svg.indexOf('data-layer="board"'));
  });

  it('draws copper strips with real gaps at cuts while keeping the hole', () => {
    const doc = makeDoc({
      board: { strips: 1, holesPerStrip: 5, orientation: 'horizontal' },
      cuts: [{ id: 'k1', strip: 0, centre: 2, extent: 0.5 }],
    });
    const content = renderBoardContent(doc);
    const strips = layerSlice(content, 'strips');
    expect(countOccurrences(strips, '<rect')).toBe(2);
    expect(strips).toContain('data-segment-start="-0.5" data-segment-end="1.5"');
    expect(strips).toContain('data-segment-start="2.5" data-segment-end="4.5"');
    expect(strips).not.toContain('data-segment-start="-0.5" data-segment-end="4.5"');

    const holes = layerSlice(content, 'holes');
    expect(countOccurrences(holes, '<circle')).toBe(5);

    const breaks = layerSlice(content, 'breaks');
    expect(breaks).toContain('data-cut-id="k1"');
    expect(breaks).toContain('data-cut-hit="true"');
    expect(countOccurrences(breaks, '<line')).toBe(2);
  });

  it('draws a between-holes break in the gap while keeping both adjacent holes', () => {
    const doc = makeDoc({
      board: { strips: 1, holesPerStrip: 5, orientation: 'horizontal' },
      cuts: [{ id: 'k1', strip: 0, centre: 2.5, extent: 0.25 }],
    });
    const content = renderBoardContent(doc);
    const strips = layerSlice(content, 'strips');
    expect(countOccurrences(strips, '<rect')).toBe(2);
    expect(strips).toContain('data-segment-start="-0.5" data-segment-end="2.25"');
    expect(strips).toContain('data-segment-start="2.75" data-segment-end="4.5"');
    expect(countOccurrences(layerSlice(content, 'holes'), '<circle')).toBe(5);

    const breaks = layerSlice(content, 'breaks');
    expect(breaks).toContain('data-cut-id="k1"');
    expect(breaks).toContain('between positions 2 and 3');
    expect(breaks).toContain('r="0.36"');
  });

  it('draws wires with endpoint markers', () => {
    const doc = makeDoc({
      wires: [{ id: 'w1', a: { strip: 0, position: 1 }, b: { strip: 2, position: 3 } }],
    });
    const wires = layerSlice(renderBoardContent(doc), 'wires');
    expect(wires).toContain('data-wire-id="w1"');
    expect(wires).toContain(
      `<line x1="1" y1="0" x2="3" y2="2" stroke="${PALETTE.wire}" stroke-width="0.13"`,
    );
    expect(countOccurrences(wires, `fill="${PALETTE.wireEndpoint}"`)).toBe(2);
  });

  it('draws component bodies with labels, pin-1 marker and colour override', () => {
    const doc = makeDoc({ components: [component] });
    const bodies = layerSlice(renderBoardContent(doc), 'bodies');
    expect(bodies).toContain(
      `<rect x="0" y="0" width="2.5" height="1.5" rx="0.26" fill="${PALETTE.body}"`,
    );
    expect(bodies).toContain('data-body-label="true">R1</text>');
    expect(bodies).toContain('data-pin1-marker="true"');

    const coloured = makeDoc({
      components: [{ ...component, colour: '#123456' }],
    });
    const colouredBodies = layerSlice(renderBoardContent(coloured), 'bodies');
    expect(colouredBodies).toContain('fill="#123456"');
    expect(colouredBodies).not.toContain(`fill="${PALETTE.body}"`);
  });

  it('renders translucent X-ray bodies so wires underneath stay visible', () => {
    const doc = makeDoc({
      components: [component, { ...component, id: 'c2', ref: 'R2', colour: '#123456' }],
      wires: [{ id: 'w1', a: { strip: 0, position: 1 }, b: { strip: 2, position: 1 } }],
    });
    const solid = layerSlice(renderBoardContent(doc), 'bodies');
    expect(solid).not.toContain('fill-opacity');
    expect(solid).not.toContain('stroke-opacity');
    expect(solid).not.toContain('data-xray="true"');
    expect(solid).toContain(`fill="${PALETTE.bodyDetail}"`);

    const xrayContent = renderBoardContent(doc, undefined, { transparentBodies: true });
    const xray = layerSlice(xrayContent, 'bodies');
    expect(xray).toContain('data-xray="true"');
    expect(xray).toContain(`fill="${PALETTE.body}" fill-opacity="0.18"`);
    expect(xray).toContain(`fill="#123456" fill-opacity="0.18"`);
    expect(xray).toContain('stroke-opacity="0.75"');
    // The translucent fill is click-through so underlying breaks and wires can
    // be picked; only the outline still selects the body.
    expect(xray).toContain('pointer-events="stroke"');
    expect(solid).not.toContain('pointer-events="stroke"');
    // Labels and pin-1 markers switch to dark ink on the light see-through body.
    expect(xray).toContain(`fill="${PALETTE.bodyStroke}"`);
    expect(xray).not.toContain(`fill="${PALETTE.bodyDetail}"`);
    // Wires are drawn beneath the translucent bodies.
    expect(xrayContent.indexOf('data-layer="wires"')).toBeLessThan(
      xrayContent.indexOf('data-layer="bodies"'),
    );

    const svg = renderBoardSvg(doc, {
      viewBox: { x: -1, y: -1, width: 6, height: 4 },
      width: 600,
      height: 400,
      transparentBodies: true,
    });
    expect(svg).toContain('fill-opacity="0.18"');
  });


  it('renders the copper-side view mirrored with only board, strips, holes and breaks', () => {
    const doc = makeDoc({
      board: { strips: 2, holesPerStrip: 4, orientation: 'horizontal' },
      components: [component],
      wires: [{ id: 'w1', a: { strip: 0, position: 1 }, b: { strip: 1, position: 1 } }],
      cuts: [{ id: 'k1', strip: 0, centre: 2, extent: 0.5 }],
    });
    const content = renderBoardContent(doc, undefined, { copperSide: true });
    for (const name of ['board', 'strips', 'holes', 'breaks']) {
      expect(content).toContain(`data-layer="${name}"`);
    }
    for (const name of ['wires', 'bodies', 'pins']) {
      expect(content).not.toContain(`data-layer="${name}"`);
    }
    // Break at position 2 on a 4-hole board mirrors to x = 3 − 2 = 1.
    const breaks = layerSlice(content, 'breaks');
    expect(breaks).toContain('<circle cx="1" cy="0" r="0.5"');
    expect(countOccurrences(layerSlice(content, 'strips'), '<rect')).toBe(3);
    expect(layerSlice(content, 'strips')).toContain(
      'data-segment-start="-0.5" data-segment-end="1.5"',
    );
    expect(layerSlice(content, 'holes')).toContain('cx="3" cy="0"');
    expect(countOccurrences(layerSlice(content, 'holes'), '<circle')).toBe(8);

    const vertical = {
      ...doc,
      board: { strips: 2, holesPerStrip: 4, orientation: 'vertical' as const },
    };
    const verticalContent = renderBoardContent(vertical, undefined, { copperSide: true });
    // Vertical rotation maps cut on strip 0 to x = 1, then mirroring gives x = 0.
    expect(layerSlice(verticalContent, 'breaks')).toContain('<circle cx="0" cy="2" r="0.5"');
  });

  it('hides component/wire overlays in copper-side view but keeps break feedback', () => {
    const doc = makeDoc({
      components: [component],
      wires: [{ id: 'w1', a: { strip: 1, position: 1 }, b: { strip: 2, position: 3 } }],
      cuts: [{ id: 'k1', strip: 0, centre: 1, extent: 0.5 }],
    });
    const content = renderBoardContent(
      doc,
      {
        highlightHoles: new Set(['0,1']),
        highlightPins: new Set(['R1.1']),
        focusPin: 'R1.1',
        highlightWires: new Set(['w1']),
        shortWires: new Set(['w1']),
        warningPins: new Set(['R1.1']),
        ghost: { component, valid: true },
        wirePreview: { a: { strip: 0, position: 1 }, b: { strip: 2, position: 1 }, valid: true },
        breakPreview: [{ strip: 0, position: 1 }],
        selected: { kind: 'component', id: 'c1' },
      },
      { copperSide: true },
    );
    const overlays = content.slice(content.indexOf('data-layer="overlays"'));
    expect(overlays).toContain('data-highlight-hole="0,1"');
    expect(overlays).toContain('data-break-preview-layer="true"');
    expect(overlays).not.toContain('data-highlight-pin');
    expect(overlays).not.toContain('data-highlight-pin-focus');
    expect(overlays).not.toContain('data-highlight-wire');
    expect(overlays).not.toContain('data-short-wire');
    expect(overlays).not.toContain('data-warning-pin');
    expect(overlays).not.toContain('data-ghost');
    expect(overlays).not.toContain('data-wire-preview');
    expect(overlays).not.toContain('data-selected-component');

    const cutSelected = renderBoardContent(
      doc,
      { selected: { kind: 'cut', id: 'k1' } },
      { copperSide: true },
    );
    expect(cutSelected).toContain('data-selected-cut="k1"');
  });

  it('keeps export on the component side with full layers', () => {
    const doc = makeDoc({
      components: [component],
      wires: [{ id: 'w1', a: { strip: 0, position: 1 }, b: { strip: 2, position: 3 } }],
      cuts: [{ id: 'k1', strip: 0, centre: 1, extent: 0.5 }],
    });
    const svg = renderBoardSvg(doc, {
      viewBox: { x: -1, y: -1, width: 6, height: 4 },
      width: 600,
      height: 400,
    });
    for (const name of ['board', 'strips', 'holes', 'breaks', 'wires', 'bodies', 'pins']) {
      expect(svg).toContain(`data-layer="${name}"`);
    }
  });

  it('squeezes very long component labels so they stay inside the body', () => {
    const longRef = `U${'X'.repeat(120)}`;
    const doc = makeDoc({ components: [{ ...component, ref: longRef }] });
    const bodies = layerSlice(renderBoardContent(doc), 'bodies');
    expect(bodies).toContain(`data-body-label="true">${longRef}</text>`);
    expect(bodies).toContain('textLength=');
    expect(bodies).toContain('lengthAdjust="spacingAndGlyphs"');

    // Short labels are left untouched.
    const shortBodies = layerSlice(
      renderBoardContent(makeDoc({ components: [component] })),
      'bodies',
    );
    expect(shortBodies).not.toContain('textLength=');
    expect(shortBodies).not.toContain('lengthAdjust=');
  });

  it('omits the label and pin-1 marker for a terminal', () => {
    const terminal: Component = {
      id: 'c9',
      ref: 'B+',
      kind: { type: 'terminal' },
      body: { strip: -0.4, position: 0.55, width: 0.9, height: 0.9 },
      pins: [{ name: '1', hole: { strip: 0, position: 1 } }],
    };
    const doc = makeDoc({ components: [terminal] });
    const bodies = layerSlice(renderBoardContent(doc), 'bodies');
    expect(bodies).not.toContain('data-body-label');
    expect(bodies).not.toContain('data-pin1-marker');
    const pins = layerSlice(renderBoardContent(doc), 'pins');
    expect(pins).toContain('data-pin-ref="B+"');
  });

  it('draws pins for every pin with escaped pin refs', () => {
    const doc = makeDoc({
      components: [{ ...component, ref: 'A&B' }],
    });
    const content = renderBoardContent(doc);
    const pins = layerSlice(content, 'pins');
    expect(pins).toContain('data-pin-ref="A&amp;B.1"');
    expect(pins).toContain('data-pin-ref="A&amp;B.2"');
    expect(pins).toContain('<title>A&amp;B.1</title>');
    expect(content).not.toContain('data-pin-ref="A&B');
    expect(countOccurrences(pins, `fill="${PALETTE.pin}"`)).toBe(2);
  });

  it('rotates bodies and pins rigidly in vertical orientation via geometry', () => {
    const rotatedComponent: Component = {
      id: 'c1',
      ref: 'R1',
      kind: { type: 'adhoc' },
      body: { strip: 1, position: 2, width: 3, height: 1 },
      pins: [{ name: '1', hole: { strip: 1, position: 5 } }],
    };
    const base = createEmptyDocument({ strips: 4, holesPerStrip: 6 });
    const hDoc: VerocadDocument = { ...base, components: [rotatedComponent] };
    const vDoc: VerocadDocument = {
      ...base,
      board: { strips: 4, holesPerStrip: 6, orientation: 'vertical' },
      components: [rotatedComponent],
    };
    const hBodies = layerSlice(renderBoardContent(hDoc), 'bodies');
    const hPins = layerSlice(renderBoardContent(hDoc), 'pins');
    expect(hBodies).toContain('<rect x="2" y="1" width="3" height="1"');
    expect(hPins).toContain('<circle cx="5" cy="1" r="0.28"');

    const vBodies = layerSlice(renderBoardContent(vDoc), 'bodies');
    const vPins = layerSlice(renderBoardContent(vDoc), 'pins');
    expect(vBodies).toContain('<rect x="1" y="2" width="1" height="3"');
    expect(vPins).toContain('<circle cx="2" cy="5" r="0.28"');

    expect(bodyLogicalRect(hDoc.board, rotatedComponent.body)).toEqual({
      x: 2,
      y: 1,
      w: 3,
      h: 1,
    });
    expect(bodyLogicalRect(vDoc.board, rotatedComponent.body)).toEqual({
      x: 1,
      y: 2,
      w: 1,
      h: 3,
    });
  });

  it('renders overlay hooks only when supplied', () => {
    const doc = makeDoc({
      components: [component],
      wires: [{ id: 'w1', a: { strip: 1, position: 1 }, b: { strip: 2, position: 3 } }],
      cuts: [{ id: 'k1', strip: 0, centre: 1, extent: 0.5 }],
    });

    expect(renderBoardContent(doc)).not.toContain('data-layer="overlays"');
    expect(renderBoardContent(doc, {})).not.toContain('data-layer="overlays"');
    expect(
      renderBoardContent(doc, {
        highlightHoles: new Set(),
        highlightPins: new Set(),
        highlightWires: new Set(),
        selected: null,
      }),
    ).not.toContain('data-layer="overlays"');

    const content = renderBoardContent(doc, {
      highlightHoles: new Set(['0,1']),
      highlightPins: new Set(['R1.1']),
      highlightWires: new Set(['w1']),
      shortHoles: new Set(['1,2']),
      shortWires: new Set(['w1']),
      selected: { kind: 'component', id: 'c1' },
    });
    const overlaysStart = content.indexOf('data-layer="overlays"');
    expect(overlaysStart).toBeGreaterThan(content.indexOf('data-layer="pins"'));
    expect(overlaysStart).toBeGreaterThan(content.indexOf('data-layer="bodies"'));
    const overlays = content.slice(overlaysStart);
    expect(overlays).toContain('pointer-events="none"');
    expect(overlays).toContain('data-highlight-hole="0,1"');
    expect(overlays).toContain('data-highlight-pin="R1.1"');
    expect(overlays).toContain('data-highlight-wire="w1"');
    expect(overlays).toContain('data-short-hole="1,2"');
    expect(overlays).toContain('data-short-wire="w1"');
    expect(overlays).toContain('data-selected-component="c1"');
    expect(overlays).toContain(`stroke="${PALETTE.selection}"`);

    const wireSelected = renderBoardContent(doc, { selected: { kind: 'wire', id: 'w1' } });
    expect(wireSelected).toContain('data-selected-wire="w1"');
    const cutSelected = renderBoardContent(doc, { selected: { kind: 'cut', id: 'k1' } });
    expect(cutSelected).toContain('data-selected-cut="k1"');
  });

  it('renders a distinct focus marker for the hovered pin over net highlights', () => {
    const doc = makeDoc({ components: [component] });
    const content = renderBoardContent(doc, {
      highlightPins: new Set(['R1.1', 'R1.2']),
      focusPin: 'R1.1',
    });
    const overlays = content.slice(content.indexOf('data-layer="overlays"'));
    expect(overlays).toContain('data-highlight-pin="R1.1"');
    expect(overlays).toContain('data-highlight-pin="R1.2"');
    expect(overlays).toContain('data-highlight-pin-focus="R1.1"');
    expect(overlays).not.toContain('data-highlight-pin-focus="R1.2"');
    expect(overlays).toContain(`stroke="${PALETTE.focusHalo}"`);
    expect(overlays).toContain(`stroke="${PALETTE.focusStroke}"`);
    expect(overlays.indexOf('data-highlight-pin-focus')).toBeGreaterThan(
      overlays.indexOf('data-highlight-pin="R1.2"'),
    );

    // A focused pin is still drawn when no probed net is supplied.
    const focusOnly = renderBoardContent(doc, { focusPin: 'R1.1' });
    expect(focusOnly).toContain('data-highlight-pin-focus="R1.1"');
  });

  it('renders warning styling for pins and cut-hole wire endpoints', () => {
    const doc = makeDoc({
      components: [component],
      wires: [{ id: 'w1', a: { strip: 1, position: 1 }, b: { strip: 2, position: 3 } }],
    });
    const content = renderBoardContent(doc, {
      warningPins: new Set(['R1.1']),
      warningWireEndpoints: [
        { wireId: 'w1', endpoint: 'b', hole: { strip: 2, position: 3 } },
      ],
    });
    const overlays = content.slice(content.indexOf('data-layer="overlays"'));
    expect(overlays).toContain('data-warning-pin="R1.1"');
    expect(overlays).not.toContain('data-warning-pin="R1.2"');
    expect(overlays).toContain('data-warning-wire-endpoint="w1:b"');
    expect(overlays).toContain(`stroke="${PALETTE.warning}"`);
  });

  it('highlights the warning target in red when its warning is hovered or pinned', () => {
    const doc = makeDoc({
      board: { strips: 3, holesPerStrip: 4, orientation: 'horizontal' },
      components: [component],
      wires: [{ id: 'w1', a: { strip: 1, position: 1 }, b: { strip: 2, position: 3 } }],
    });
    const content = renderBoardContent(doc, {
      warningPins: new Set(['R1.2']),
      warningFocus: {
        pins: new Set(['R1.2']),
        holes: new Set(['0,2', '2,3']),
        wires: new Set(['w1']),
      },
    });
    const overlays = content.slice(content.indexOf('data-layer="overlays"'));
    expect(overlays).toContain('data-warning-focus-pin="R1.2"');
    expect(overlays).not.toContain('data-warning-focus-pin="R1.1"');
    expect(overlays).toContain('data-warning-focus-hole="0,2"');
    expect(overlays).toContain('data-warning-focus-hole="2,3"');
    expect(overlays).toContain('data-warning-focus-wire="w1"');
    expect(overlays).toContain(`stroke="${PALETTE.warningFocus}"`);
    expect(overlays).toContain(`fill="${PALETTE.warningFocus}"`);
    // Focused target is drawn over the persistent amber warning styling.
    expect(overlays.indexOf('data-warning-focus-pin')).toBeGreaterThan(
      overlays.indexOf('data-warning-pin="R1.2"'),
    );

    // In copper-side view the red hole highlight still shows, while pins and
    // wires stay hidden with the component side.
    const copperSide = renderBoardContent(
      doc,
      {
        warningFocus: {
          pins: new Set(['R1.2']),
          holes: new Set(['0,2']),
          wires: new Set(['w1']),
        },
      },
      { copperSide: true },
    );
    const copperOverlays = copperSide.slice(copperSide.indexOf('data-layer="overlays"'));
    expect(copperOverlays).toContain('data-warning-focus-hole="0,2"');
    expect(copperOverlays).not.toContain('data-warning-focus-pin');
    expect(copperOverlays).not.toContain('data-warning-focus-wire');
  });

  it('renders live break previews in the overlays layer without changing base cuts', () => {
    const doc = makeDoc();
    expect(renderBoardContent(doc, { breakPreview: [] })).not.toContain(
      'data-layer="overlays"',
    );
    expect(renderBoardContent(doc, { breakPreview: null })).not.toContain(
      'data-layer="overlays"',
    );

    const content = renderBoardContent(doc, {
      breakPreview: [
        { strip: 0, position: 1 },
        { strip: 1, position: 1 },
      ],
    });
    const overlaysStart = content.indexOf('data-layer="overlays"');
    expect(overlaysStart).toBeGreaterThan(content.indexOf('data-layer="pins"'));
    const overlays = content.slice(overlaysStart);
    expect(overlays).toContain('data-break-preview-layer="true"');
    expect(overlays).toContain('data-break-preview="0,1"');
    expect(overlays).toContain('data-break-preview="1,1"');
    expect(overlays).toContain(`stroke="${PALETTE.break}"`);
    expect(overlays).not.toContain('data-cut-id=');
    expect(overlays).not.toContain('data-cut-hit=');
  });

  it('renders a distinct removal preview for breaks that the Break tool will remove', () => {
    const doc = makeDoc();
    const content = renderBoardContent(doc, {
      breakRemovePreview: [{ strip: 0, position: 1 }],
    });
    const overlays = content.slice(content.indexOf('data-layer="overlays"'));
    expect(overlays).toContain('data-break-remove-preview-layer="true"');
    expect(overlays).toContain('data-break-remove-preview="0,1"');
    expect(overlays).toContain('stroke-dasharray="0.14 0.12"');
    expect(overlays).toContain(`stroke="${PALETTE.break}"`);
    expect(overlays).not.toContain('data-break-preview-layer="true"');
  });

  it('renders a live wire preview in the wire colour when valid and short colour when invalid', () => {
    const doc = makeDoc();

    expect(renderBoardContent(doc, { wirePreview: null })).not.toContain('data-layer="overlays"');

    const valid = renderBoardContent(doc, {
      wirePreview: {
        a: { strip: 0, position: 1 },
        b: { strip: 2, position: 1 },
        valid: true,
      },
    });
    const validOverlays = valid.slice(valid.indexOf('data-layer="overlays"'));
    expect(validOverlays).toContain('data-wire-preview="valid"');
    expect(validOverlays).toContain(`stroke="${PALETTE.wire}"`);
    expect(validOverlays).not.toContain(`stroke="${PALETTE.short}"`);
    expect(validOverlays).toContain('stroke-dasharray');
    expect(valid.indexOf('data-wire-preview')).toBeGreaterThan(
      valid.indexOf('data-layer="pins"'),
    );

    const invalid = renderBoardContent(doc, {
      wirePreview: {
        a: { strip: 0, position: 1 },
        // Fractional canonical pointer position off the snapped holes.
        b: { strip: 2.25, position: 1.5 },
        valid: false,
      },
    });
    const invalidOverlays = invalid.slice(invalid.indexOf('data-layer="overlays"'));
    expect(invalidOverlays).toContain('data-wire-preview="invalid"');
    expect(invalidOverlays).toContain(`stroke="${PALETTE.short}"`);
    expect(invalidOverlays).not.toContain(`stroke="${PALETTE.wire}"`);
    // Both endpoint markers are drawn.
    expect(countOccurrences(invalidOverlays, '<circle')).toBe(2);
  });

  it('renders ghost previews in the overlays layer, in ghost or short colour', () => {
    const doc = makeDoc();
    const ghostComponent: Component = {
      id: 'ghost',
      ref: 'U1',
      kind: { type: 'dip', pinCount: 4 },
      body: { strip: 0.35, position: 0.35, width: 2.3, height: 2.3 },
      pins: [
        { name: '1', hole: { strip: 1, position: 1 } },
        { name: '2', hole: { strip: 1, position: 2 } },
        { name: '3', hole: { strip: 2, position: 2 } },
        { name: '4', hole: { strip: 2, position: 1 } },
      ],
    };

    expect(renderBoardContent(doc, { ghost: null })).not.toContain('data-layer="overlays"');

    const valid = renderBoardContent(doc, {
      ghost: { component: ghostComponent, valid: true },
    });
    const overlaysStart = valid.indexOf('data-layer="overlays"');
    expect(overlaysStart).toBeGreaterThan(valid.indexOf('data-layer="pins"'));
    const overlays = valid.slice(overlaysStart);
    expect(overlays).toContain('data-ghost="valid"');
    expect(overlays).toContain('data-ghost-ref="U1"');
    expect(overlays).toContain(`fill="${PALETTE.ghost}"`);
    expect(overlays).not.toContain(`stroke="${PALETTE.short}"`);
    // Four ghost pins plus the ghost body rect and label.
    expect(countOccurrences(overlays, '<circle')).toBe(4);
    expect(overlays).toContain('stroke-dasharray');

    const invalid = renderBoardContent(doc, {
      ghost: { component: ghostComponent, valid: false },
    });
    const invalidOverlays = invalid.slice(invalid.indexOf('data-layer="overlays"'));
    expect(invalidOverlays).toContain('data-ghost="invalid"');
    expect(invalidOverlays).toContain(`fill="${PALETTE.short}"`);
    expect(invalidOverlays).toContain(`stroke="${PALETTE.short}"`);
    expect(invalidOverlays).not.toContain(`fill="${PALETTE.ghost}"`);

    // A ghost can appear without a selection and a selection without a ghost.
    const both = renderBoardContent(makeDoc({ components: [component] }), {
      selected: { kind: 'component', id: 'c1' },
      ghost: { component: ghostComponent, valid: true },
    });
    expect(both).toContain('data-selected-component="c1"');
    expect(both).toContain('data-ghost="valid"');

    // Terminals have no ghost label.
    const terminalGhost: Component = {
      id: 'ghost',
      ref: 'T1',
      kind: { type: 'terminal' },
      body: { strip: 0.55, position: 1.55, width: 0.9, height: 0.9 },
      pins: [{ name: '1', hole: { strip: 1, position: 2 } }],
    };
    const terminalOverlays = renderBoardContent(doc, {
      ghost: { component: terminalGhost, valid: true },
    });
    const terminalSlice = terminalOverlays.slice(terminalOverlays.indexOf('data-layer="overlays"'));
    expect(terminalSlice).toContain('data-ghost-ref="T1"');
    expect(terminalSlice).not.toContain('font-weight="600"');
  });

  it('renders the demo fixture with every layer and no overlays', () => {
    const content = renderBoardContent(createDemoDocument());
    for (const name of ['board', 'strips', 'holes', 'breaks', 'wires', 'bodies', 'pins']) {
      expect(content).toContain(`data-layer="${name}"`);
    }
    expect(content).not.toContain('data-layer="overlays"');
    expect(content).toContain('data-component-id="c8"');
    expect(content).toContain('fill="#d97706"');
    expect(countOccurrences(content, 'data-cut-id=')).toBe(5);
    expect(countOccurrences(content, 'data-wire-id=')).toBe(6);
  });
});
