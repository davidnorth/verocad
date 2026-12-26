import type { Tool } from './store';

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
 * - Undo/redo and `?` help work everywhere; Escape cancels/returns to Select.
 * - Tool shortcuts: V Select, A Ad-hoc, W Wire, B Break.
 * - View: X toggles X-ray (transparent bodies), C toggles the mirrored copper-side view.
 * - Layout actions: R rotate, Delete/Backspace delete selection, arrow keys
 *   nudge the selected object in whole-hole steps (Shift+arrows nudge breaks
 *   in half-hole steps); in the ad-hoc tool Enter finishes and Backspace
 *   removes the last draft pin.
 * - While the net pin-assignment tool is active, tool letters switch back to a
 *   layout tool but rotate/delete/ad-hoc editing commands are ignored.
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
  tool: Tool;
}

export type NudgeDirection = 'left' | 'right' | 'up' | 'down';

export type ShortcutCommand =
  | { type: 'blur-input' }
  | { type: 'undo' }
  | { type: 'redo' }
  | { type: 'cancel' }
  | { type: 'finish-adhoc' }
  | { type: 'adhoc-backspace' }
  | { type: 'rotate' }
  | { type: 'nudge'; direction: NudgeDirection; half: boolean }
  | { type: 'delete' }
  | { type: 'help' }
  | { type: 'toggle-xray' }
  | { type: 'toggle-copper-side' }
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
  if (key === 'x') return { type: 'toggle-xray' };
  if (key === 'c') return { type: 'toggle-copper-side' };

  if (context.tool === 'assign') {
    if (key === 'v') return { type: 'tool', tool: 'select' };
    if (key === 'a') return { type: 'tool', tool: 'adhoc' };
    if (key === 'w') return { type: 'tool', tool: 'wire' };
    if (key === 'b') return { type: 'tool', tool: 'break' };
    return null;
  }

  if (context.tool === 'adhoc') {
    if (input.key === 'Enter') return { type: 'finish-adhoc' };
    if (input.key === 'Backspace') return { type: 'adhoc-backspace' };
  }

  if (key === 'v') return { type: 'tool', tool: 'select' };
  if (key === 'a') return { type: 'tool', tool: 'adhoc' };
  if (key === 'w') return { type: 'tool', tool: 'wire' };
  if (key === 'b') return { type: 'tool', tool: 'break' };
  if (key === 'r') return { type: 'rotate' };
  if (context.tool === 'select') {
    if (input.key === 'ArrowLeft') {
      return { type: 'nudge', direction: 'left', half: input.shift === true };
    }
    if (input.key === 'ArrowRight') {
      return { type: 'nudge', direction: 'right', half: input.shift === true };
    }
    if (input.key === 'ArrowUp') {
      return { type: 'nudge', direction: 'up', half: input.shift === true };
    }
    if (input.key === 'ArrowDown') {
      return { type: 'nudge', direction: 'down', half: input.shift === true };
    }
  }
  if (input.key === 'Delete' || input.key === 'Backspace') {
    return { type: 'delete' };
  }
  return null;
}
