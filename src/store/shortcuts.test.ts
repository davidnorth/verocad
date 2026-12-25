import { describe, expect, it } from 'vitest';
import { resolveShortcut, type ShortcutContext } from './shortcuts';

const layout = (tool: ShortcutContext['tool'] = 'select'): ShortcutContext => ({
  editing: false,
  mode: 'layout',
  tool,
});

const nets: ShortcutContext = {
  editing: false,
  mode: 'nets',
  tool: 'select',
};

describe('shortcut mapping', () => {
  it('maps tool letters (both cases) in layout mode', () => {
    expect(resolveShortcut({ key: 'v' }, layout('break'))).toEqual({
      type: 'tool',
      tool: 'select',
    });
    expect(resolveShortcut({ key: 'V' }, layout())).toEqual({
      type: 'tool',
      tool: 'select',
    });
    expect(resolveShortcut({ key: 'a' }, layout())).toEqual({
      type: 'tool',
      tool: 'adhoc',
    });
    expect(resolveShortcut({ key: 'A' }, layout())).toEqual({
      type: 'tool',
      tool: 'adhoc',
    });
    expect(resolveShortcut({ key: 'w' }, layout())).toEqual({
      type: 'tool',
      tool: 'wire',
    });
    expect(resolveShortcut({ key: 'B' }, layout())).toEqual({
      type: 'tool',
      tool: 'break',
    });
  });

  it('maps R rotate, Delete/Backspace delete and Escape cancel', () => {
    expect(resolveShortcut({ key: 'r' }, layout())).toEqual({ type: 'rotate' });
    expect(resolveShortcut({ key: 'R' }, layout())).toEqual({ type: 'rotate' });
    expect(resolveShortcut({ key: 'Delete' }, layout())).toEqual({
      type: 'delete',
    });
    expect(resolveShortcut({ key: 'Backspace' }, layout())).toEqual({
      type: 'delete',
    });
    expect(resolveShortcut({ key: 'Escape' }, layout())).toEqual({
      type: 'cancel',
    });
  });

  it('maps undo/redo in both modes and ignores other modified keys', () => {
    expect(resolveShortcut({ key: 'z', mod: true }, layout())).toEqual({
      type: 'undo',
    });
    expect(
      resolveShortcut({ key: 'z', mod: true, shift: true }, nets),
    ).toEqual({ type: 'redo' });
    expect(resolveShortcut({ key: 'Z', mod: true }, nets)).toEqual({
      type: 'undo',
    });
    expect(resolveShortcut({ key: 'y', mod: true }, layout())).toEqual({
      type: 'redo',
    });
    expect(resolveShortcut({ key: 'v', mod: true }, layout())).toBeNull();
    expect(resolveShortcut({ key: 'r', mod: true }, layout())).toBeNull();
    expect(resolveShortcut({ key: 'b', alt: true }, layout())).toBeNull();
    expect(resolveShortcut({ key: 'Escape' }, nets)).toEqual({ type: 'cancel' });
  });

  it('restricts layout-only commands while in Nets mode', () => {
    for (const key of ['v', 'a', 'w', 'b', 'r', 'Delete', 'Backspace', 'Enter']) {
      expect(resolveShortcut({ key }, nets)).toBeNull();
    }
  });

  it('opens shortcut help with ? in both modes but not while editing', () => {
    expect(resolveShortcut({ key: '?', shift: true }, layout())).toEqual({
      type: 'help',
    });
    expect(resolveShortcut({ key: '?' }, nets)).toEqual({ type: 'help' });
    expect(
      resolveShortcut(
        { key: '?', shift: true },
        { editing: true, mode: 'layout', tool: 'select' },
      ),
    ).toBeNull();
  });

  it('handles ad-hoc Enter finish and Backspace remove-last-pin', () => {
    expect(resolveShortcut({ key: 'Enter' }, layout('adhoc'))).toEqual({
      type: 'finish-adhoc',
    });
    expect(resolveShortcut({ key: 'Backspace' }, layout('adhoc'))).toEqual({
      type: 'adhoc-backspace',
    });
    expect(resolveShortcut({ key: 'Enter' }, layout('wire'))).toBeNull();
  });

  it('ignores shortcuts while editing inputs except Escape to blur', () => {
    const editing: ShortcutContext = { editing: true, mode: 'layout', tool: 'adhoc' };
    expect(resolveShortcut({ key: 'Escape' }, editing)).toEqual({
      type: 'blur-input',
    });
    expect(resolveShortcut({ key: 'z', mod: true }, editing)).toBeNull();
    expect(resolveShortcut({ key: 'b' }, editing)).toBeNull();
    expect(resolveShortcut({ key: 'Backspace' }, editing)).toBeNull();
  });

  it('returns null for unhandled keys', () => {
    expect(resolveShortcut({ key: 'q' }, layout())).toBeNull();
    expect(resolveShortcut({ key: 'F5' }, layout())).toBeNull();
  });
});
