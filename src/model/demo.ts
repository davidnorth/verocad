import type { Component, Pin, VerocadDocument } from './types';

/**
 * Rich demo fixture: a 20 × 30 board with every component kind (DIP, 1×N and
 * 2×N headers, TO-92, terminals, ad-hoc parts), jumper wires, strip breaks and
 * defined nets. Loaded only via `?demo=1`; a normal start is an empty board.
 *
 * The fixture is deliberately varied so later phases have material to show:
 * - VCC and AUX are shorted together through J1.5 on VCC copper,
 * - GND is fulfilled,
 * - SIG is open (J2.1 + J2.5 | Q1.2),
 * - SPARE is empty,
 * - J2.8 sits on a cut hole and wire w6 ends on that cut hole,
 * - several unassigned pins sit on defined-net copper.
 */
export function createDemoDocument(): VerocadDocument {
  const pin = (name: string, strip: number, position: number): Pin => ({
    name,
    hole: { strip, position },
  });

  const components: Component[] = [
    {
      id: 'c1',
      ref: 'U1',
      kind: { type: 'dip', pinCount: 8 },
      body: { strip: 2.35, position: 4.35, width: 4.3, height: 4.3 },
      pins: [
        pin('1', 3, 5),
        pin('2', 3, 6),
        pin('3', 3, 7),
        pin('4', 3, 8),
        pin('5', 6, 8),
        pin('6', 6, 7),
        pin('7', 6, 6),
        pin('8', 6, 5),
      ],
    },
    {
      id: 'c2',
      ref: 'J1',
      kind: { type: 'header-1x', pinCount: 6 },
      body: { strip: 7.35, position: 2.5, width: 6, height: 1.3 },
      pins: [
        pin('1', 8, 3),
        pin('2', 8, 4),
        pin('3', 8, 5),
        pin('4', 8, 6),
        pin('5', 8, 7),
        pin('6', 8, 8),
      ],
    },
    {
      id: 'c3',
      ref: 'J2',
      kind: { type: 'header-2x', pinCount: 10 },
      body: { strip: 10.35, position: 14.35, width: 5.3, height: 2.3 },
      pins: [
        pin('1', 11, 15),
        pin('2', 12, 15),
        pin('3', 11, 16),
        pin('4', 12, 16),
        pin('5', 11, 17),
        pin('6', 12, 17),
        pin('7', 11, 18),
        pin('8', 12, 18),
        pin('9', 11, 19),
        pin('10', 12, 19),
      ],
    },
    {
      id: 'c4',
      ref: 'Q1',
      kind: { type: 'to92' },
      body: { strip: 13.6, position: 21.25, width: 1.5, height: 3.8 },
      pins: [pin('1', 14, 22), pin('2', 15, 22), pin('3', 16, 22)],
    },
    {
      id: 'c5',
      ref: 'B+',
      kind: { type: 'terminal' },
      body: { strip: -0.4, position: 0.55, width: 0.9, height: 0.9 },
      pins: [pin('1', 0, 1)],
    },
    {
      id: 'c6',
      ref: 'B-',
      kind: { type: 'terminal' },
      body: { strip: -0.4, position: 27.55, width: 0.9, height: 0.9 },
      pins: [pin('1', 0, 28)],
    },
    {
      id: 'c7',
      ref: 'X1',
      kind: { type: 'adhoc' },
      body: { strip: 8.35, position: 11.55, width: 0.9, height: 4.3 },
      pins: [pin('1', 9, 12), pin('2', 12, 12)],
    },
    {
      id: 'c8',
      ref: 'LED1',
      kind: { type: 'adhoc' },
      colour: '#d97706',
      body: { strip: 13.35, position: 7.55, width: 0.9, height: 3.3 },
      pins: [pin('1', 14, 8), pin('2', 16, 8)],
    },
  ];

  return {
    version: 1,
    board: { strips: 20, holesPerStrip: 30, orientation: 'horizontal' },
    components,
    wires: [
      { id: 'w1', a: { strip: 0, position: 5 }, b: { strip: 6, position: 5 } },
      { id: 'w2', a: { strip: 6, position: 9 }, b: { strip: 8, position: 9 } },
      { id: 'w3', a: { strip: 8, position: 10 }, b: { strip: 14, position: 10 } },
      { id: 'w4', a: { strip: 0, position: 22 }, b: { strip: 9, position: 22 } },
      { id: 'w5', a: { strip: 3, position: 9 }, b: { strip: 9, position: 9 } },
      { id: 'w6', a: { strip: 10, position: 25 }, b: { strip: 16, position: 25 } },
    ],
    cuts: [
      { id: 'k1', strip: 0, centre: 15, extent: 0.5 },
      { id: 'k2', strip: 3, centre: 11, extent: 0.5 },
      { id: 'k3', strip: 3, centre: 22, extent: 0.5 },
      { id: 'k4', strip: 12, centre: 18, extent: 0.5 },
      { id: 'k5', strip: 16, centre: 25, extent: 0.5 },
    ],
    nets: [
      {
        id: 'n1',
        name: 'VCC',
        pins: ['B+', 'U1.5', 'U1.6', 'U1.7', 'U1.8', 'J1.4', 'LED1.1'],
      },
      { id: 'n2', name: 'GND', pins: ['B-', 'U1.4', 'X1.1'] },
      { id: 'n3', name: 'SIG', pins: ['J2.1', 'J2.5', 'Q1.2'] },
      { id: 'n4', name: 'AUX', pins: ['J1.5', 'Q1.3'] },
      { id: 'n5', name: 'SPARE', pins: [] },
    ],
  };
}
