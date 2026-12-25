import type { Board, Orientation, VerocadDocument } from './types';

/** Fresh board defaults and validation ranges (locked conventions). */
export const DEFAULT_STRIPS = 20;
export const DEFAULT_HOLES_PER_STRIP = 30;
export const DEFAULT_ORIENTATION: Orientation = 'horizontal';

export const MIN_STRIPS = 1;
export const MAX_STRIPS = 100;
export const MIN_HOLES_PER_STRIP = 1;
export const MAX_HOLES_PER_STRIP = 200;

let idCounter = 0;

/**
 * Create a short unique document ID with the given prefix, e.g. "c12".
 * IDs come from a monotonic session counter and are never reused.
 */
export function createId(prefix: string): string {
  idCounter += 1;
  return `${prefix}${idCounter}`;
}

/** A fresh board with the default dimensions and orientation. */
export function createDefaultBoard(): Board {
  return {
    strips: DEFAULT_STRIPS,
    holesPerStrip: DEFAULT_HOLES_PER_STRIP,
    orientation: DEFAULT_ORIENTATION,
  };
}

/**
 * Factory for a fresh document: a 20 × 30 horizontal board with no
 * components, wires, cuts or nets. Board fields may be overridden for tests
 * and smaller boards.
 */
export function createEmptyDocument(board: Partial<Board> = {}): VerocadDocument {
  return {
    version: 1,
    board: { ...createDefaultBoard(), ...board },
    components: [],
    wires: [],
    cuts: [],
    nets: [],
  };
}
