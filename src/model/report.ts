import type { CheckWarning, NetStatus, PinGroup } from './solver';

/**
 * Pure text helpers for solver results: net status badges, open-net group
 * summaries, shorted-with lists and warning messages/keys. Kept free of DOM
 * and UI code so they can be unit-tested and reused.
 */

export const NET_STATUS_LABELS: Record<NetStatus, string> = {
  fulfilled: 'Fulfilled',
  open: 'Open',
  shorted: 'Shorted',
  empty: 'Empty',
};

export function netStatusLabel(status: NetStatus): string {
  return NET_STATUS_LABELS[status];
}

/**
 * Summarise a net's physical groups, e.g. `R1.2 | LED1.A` or
 * `J2.1, J2.5 | Q1.2`.
 */
export function formatNetGroups(groups: readonly PinGroup[]): string {
  return groups.map((group) => group.pins.join(', ')).join(' | ');
}

/** Human-readable shorted-with text, resolving net ids to their names. */
export function formatShortedWith(
  shortedWith: readonly string[],
  netNamesById: ReadonlyMap<string, string>,
): string {
  if (shortedWith.length === 0) return '';
  const names = shortedWith.map((id) => netNamesById.get(id) ?? id);
  return `Shorted with ${names.join(', ')}`;
}

export function warningTypeLabel(warning: CheckWarning): string {
  switch (warning.type) {
    case 'pin-on-cut-hole':
      return 'Pin on cut hole';
    case 'wire-endpoint-on-cut-hole':
      return 'Wire endpoint on cut hole';
    case 'unassigned-pin-on-defined-net':
      return 'Unassigned pin on defined net';
  }
}

/** Stable identity string for a warning, used to match sidebar rows to highlights. */
export function warningKey(warning: CheckWarning): string {
  switch (warning.type) {
    case 'pin-on-cut-hole':
      return `pin-on-cut-hole:${warning.pin}:${warning.hole.strip},${warning.hole.position}`;
    case 'wire-endpoint-on-cut-hole':
      return `wire-endpoint-on-cut-hole:${warning.wireId}:${warning.endpoint}`;
    case 'unassigned-pin-on-defined-net':
      return `unassigned-pin-on-defined-net:${warning.pin}:${warning.netId}`;
  }
}

export function formatWarning(
  warning: CheckWarning,
  netNamesById: ReadonlyMap<string, string>,
): string {
  switch (warning.type) {
    case 'pin-on-cut-hole':
      return `Pin ${warning.pin} sits on cut hole (strip ${warning.hole.strip}, position ${warning.hole.position}) and connects to nothing.`;
    case 'wire-endpoint-on-cut-hole':
      return `Wire ${warning.wireId} endpoint ${warning.endpoint.toUpperCase()} sits on cut hole (strip ${warning.hole.strip}, position ${warning.hole.position}) and connects to nothing.`;
    case 'unassigned-pin-on-defined-net': {
      const netName = netNamesById.get(warning.netId) ?? warning.netId;
      return `Unassigned pin ${warning.pin} touches ${netName} copper.`;
    }
  }
}
