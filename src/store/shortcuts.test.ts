import { describe, expect, it } from 'vitest';
import { resolveShortcut, type ShortcutContext } from './shortcuts';

const context = (tool: ShortcutContext['tool'] = 'select'): ShortcutContext => ({
  editing: false,
  tool,
});

const assign: ShortcutContext = context('assign');

describe('shortcut mapping', () => {
  it('maps tool letters (both cases)', () => {
    expect(resolveShortcut({ key: 'v' }, context('break'))).toEqual({
      type: 'tool',
      tool: 'select',
    });
    expect(resolveShortcut({ key: 'V' }, context())).toEqual({
      type: 'tool',
      tool: 'select',
    });
    expect(resolveShortcut({ key: 'a' }, context())).toEqual({
      type: 'tool',
      tool: 'adhoc',
    });
    expect(resolveShortcut({ key: 'A' }, context())).toEqual({
      type: 'tool',
      tool: 'adhoc',
    });
    expect(resolveShortcut({ key: 'w' }, context())).toEqual({
      type: 'tool',
      tool: 'wire',
    });
    expect(resolveShortcut({ key: 'B' }, context())).toEqual({
      type: 'tool',
      tool: 'break',
    });
  });

  it('maps X to the X-ray view toggle in every tool mode', () => {
    expect(resolveShortcut({ key: 'x' }, context())).toEqual({ type: 'toggle-xray' });
    expect(resolveShortcut({ key: 'X' }, context('wire'))).toEqual({ type: 'toggle-xray' });
    expect(resolveShortcut({ key: 'x' }, assign)).toEqual({ type: 'toggle-xray' });
    expect(
      resolveShortcut({ key: 'x' }, { editing: true, tool: 'select' }),
    ).toBeNull();
  });

  it('maps C to the copper-side view toggle in every tool mode', () => {
    expect(resolveShortcut({ key: 'c' }, context())).toEqual({
      type: 'toggle-copper-side',
    });
    expect(resolveShortcut({ key: 'C' }, context('wire'))).toEqual({
      type: 'toggle-copper-side',
    });
    expect(resolveShortcut({ key: 'c' }, assign)).toEqual({
      type: 'toggle-copper-side',
    });
    expect(
      resolveShortcut({ key: 'c' }, { editing: true, tool: 'select' }),
    ).toBeNull();
  });

  it('maps R rotate, Delete/Backspace delete and Escape cancel', () => {
    expect(resolveShortcut({ key: 'r' }, context())).toEqual({ type: 'rotate' });
    expect(resolveShortcut({ key: 'R' }, context())).toEqual({ type: 'rotate' });
    expect(resolveShortcut({ key: 'Delete' }, context())).toEqual({
      type: 'delete',
    });
    expect(resolveShortcut({ key: 'Backspace' }, context())).toEqual({
      type: 'delete',
    });
    expect(resolveShortcut({ key: 'Escape' }, context())).toEqual({
      type: 'cancel',
    });
  });

  it('maps arrow keys to whole-hole nudges and Shift+arrows to half-hole nudges', () => {
    expect(resolveShortcut({ key: 'ArrowLeft' }, context())).toEqual({
      type: 'nudge',
      direction: 'left',
      half: false,
    });
    expect(resolveShortcut({ key: 'ArrowRight' }, context())).toEqual({
      type: 'nudge',
      direction: 'right',
      half: false,
    });
    expect(resolveShortcut({ key: 'ArrowUp' }, context())).toEqual({
      type: 'nudge',
      direction: 'up',
      half: false,
    });
    expect(resolveShortcut({ key: 'ArrowDown' }, context())).toEqual({
      type: 'nudge',
      direction: 'down',
      half: false,
    });
    expect(resolveShortcut({ key: 'ArrowRight', shift: true }, context())).toEqual({
      type: 'nudge',
      direction: 'right',
      half: true,
    });
    expect(resolveShortcut({ key: 'ArrowRight' }, context('wire'))).toBeNull();
    expect(resolveShortcut({ key: 'ArrowRight' }, assign)).toBeNull();
    expect(
      resolveShortcut({ key: 'ArrowRight' }, { editing: true, tool: 'select' }),
    ).toBeNull();
  });

  it('maps undo/redo and ignores other modified keys', () => {
    expect(resolveShortcut({ key: 'z', mod: true }, context())).toEqual({
      type: 'undo',
    });
    expect(
      resolveShortcut({ key: 'z', mod: true, shift: true }, assign),
    ).toEqual({ type: 'redo' });
    expect(resolveShortcut({ key: 'Z', mod: true }, assign)).toEqual({
      type: 'undo',
    });
    expect(resolveShortcut({ key: 'y', mod: true }, context())).toEqual({
      type: 'redo',
    });
    expect(resolveShortcut({ key: 'v', mod: true }, context())).toBeNull();
    expect(resolveShortcut({ key: 'r', mod: true }, context())).toBeNull();
    expect(resolveShortcut({ key: 'b', alt: true }, context())).toBeNull();
    expect(resolveShortcut({ key: 'Escape' }, assign)).toEqual({ type: 'cancel' });
  });

  it('lets tool letters leave pin assignment but blocks edit commands while assigning', () => {
    expect(resolveShortcut({ key: 'v' }, assign)).toEqual({
      type: 'tool',
      tool: 'select',
    });
    expect(resolveShortcut({ key: 'a' }, assign)).toEqual({
      type: 'tool',
      tool: 'adhoc',
    });
    expect(resolveShortcut({ key: 'w' }, assign)).toEqual({
      type: 'tool',
      tool: 'wire',
    });
    expect(resolveShortcut({ key: 'b' }, assign)).toEqual({
      type: 'tool',
      tool: 'break',
    });
    for (const key of ['r', 'Delete', 'Backspace', 'Enter', 'ArrowLeft']) {
      expect(resolveShortcut({ key }, assign)).toBeNull();
    }
  });

  it('opens shortcut help with ? everywhere but not while editing', () => {
    expect(resolveShortcut({ key: '?', shift: true }, context())).toEqual({
      type: 'help',
    });
    expect(resolveShortcut({ key: '?' }, assign)).toEqual({ type: 'help' });
    expect(
      resolveShortcut(
        { key: '?', shift: true },
        { editing: true, tool: 'select' },
      ),
    ).toBeNull();
  });

  it('handles ad-hoc Enter finish and Backspace remove-last-pin', () => {
    expect(resolveShortcut({ key: 'Enter' }, context('adhoc'))).toEqual({
      type: 'finish-adhoc',
    });
    expect(resolveShortcut({ key: 'Backspace' }, context('adhoc'))).toEqual({
      type: 'adhoc-backspace',
    });
    expect(resolveShortcut({ key: 'Enter' }, context('wire'))).toBeNull();
  });

  it('ignores shortcuts while editing inputs except Escape to blur', () => {
    const editing: ShortcutContext = { editing: true, tool: 'adhoc' };
    expect(resolveShortcut({ key: 'Escape' }, editing)).toEqual({
      type: 'blur-input',
    });
    expect(resolveShortcut({ key: 'z', mod: true }, editing)).toBeNull();
    expect(resolveShortcut({ key: 'b' }, editing)).toBeNull();
    expect(resolveShortcut({ key: 'Backspace' }, editing)).toBeNull();
  });

  it('returns null for unhandled keys', () => {
    expect(resolveShortcut({ key: 'q' }, context())).toBeNull();
    expect(resolveShortcut({ key: 'F5' }, context())).toBeNull();
  });
});
