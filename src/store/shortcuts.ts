import type { Mode, Tool } from './store';

/**
 * Pure keyboard shortcut mapping for the app.
 *
 * The UI handler translates a KeyboardEvent into a plain key descriptor and
 * applies the returned command. Keeping resolution pure and independent of the
 * DOM makes every shortcut and its context rules unit-testable.
 *
 * Rules:
 * - While typing in an input / textarea / select / contentEditable, only
 *   Escape is handled (it blurs the field); every other shortcut is ignored.
 * - Undo/redo work in both modes; Escape cancels/returns to Select in Layout.
 * - `?` opens the shortcut help in both modes.
 * - Layout tool shortcuts: V Select, A Ad-hoc, W Wire, B Break.
 * - Layout actions: R rotate, Delete/Backspace delete selection; in the
 *   ad-hoc tool Enter finishes and Backspace removes the last draft pin.
 * - Modifier combinations other than undo/redo are ignored.
 */

export interface ShortcutKey {
  key: string;
  mod?: boolean;
  shift?: boolean;
  alt?: boolean;
}

export interface ShortcutContext {
  editing: boolean;
  mode: Mode;
  tool: Tool;
}

export type ShortcutCommand =
  | { type: 'blur-input' }
  | { type: 'undo' }
  | { type: 'redo' }
  | { type: 'cancel' }
  | { type: 'finish-adhoc' }
  | { type: 'adhoc-backspace' }
  | { type: 'rotate' }
  | { type: 'delete' }
  | { type: 'help' }
  | { type: 'tool'; tool: Tool };

/** Resolve a key press into an app command, or null when unhandled. */
export function resolveShortcut(
  input: ShortcutKey,
  context: ShortcutContext,
): ShortcutCommand | null {
  if (context.editing) {
    return input.key === 'Escape' ? { type: 'blur-input' } : null;
  }

  if (input.alt) return null;
  const key = input.key.toLowerCase();

  if (input.mod) {
    if (key === 'z') {
      return input.shift ? { type: 'redo' } : { type: 'undo' };
    }
    if (key === 'y') return { type: 'redo' };
    return null;
  }

  if (input.key === 'Escape') return { type: 'cancel' };
  if (input.key === '?') return { type: 'help' };
  if (context.mode !== 'layout') return null;

  if (context.tool === 'adhoc') {
    if (input.key === 'Enter') return { type: 'finish-adhoc' };
    if (input.key === 'Backspace') return { type: 'adhoc-backspace' };
  }

  if (key === 'v') return { type: 'tool', tool: 'select' };
  if (key === 'a') return { type: 'tool', tool: 'adhoc' };
  if (key === 'w') return { type: 'tool', tool: 'wire' };
  if (key === 'b') return { type: 'tool', tool: 'break' };
  if (key === 'r') return { type: 'rotate' };
  if (input.key === 'Delete' || input.key === 'Backspace') {
    return { type: 'delete' };
  }
  return null;
}
