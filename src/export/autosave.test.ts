import { afterEach, describe, expect, it, vi } from 'vitest';
import { createDemoDocument } from '../model/demo';
import { createEmptyDocument } from '../model/document';
import {
  AUTOSAVE_DELAY_MS,
  AUTOSAVE_KEY,
  clearAutosave,
  createAutosaver,
  formatAutosaveError,
  readAutosave,
  writeAutosave,
  type StorageLike,
} from './autosave';
import { serializeDocument } from './json';

class MemoryStorage implements StorageLike {
  private readonly data = new Map<string, string>();

  getItem(key: string): string | null {
    return this.data.has(key) ? this.data.get(key)! : null;
  }

  setItem(key: string, value: string): void {
    this.data.set(key, value);
  }

  removeItem(key: string): void {
    this.data.delete(key);
  }

  keys(): string[] {
    return [...this.data.keys()];
  }
}

describe('autosave storage wrapper', () => {
  it('uses the locked key and starts empty', () => {
    expect(AUTOSAVE_KEY).toBe('verocad.autosave.v1');
    const storage = new MemoryStorage();
    expect(readAutosave(storage)).toEqual({ status: 'empty' });
    expect(readAutosave(null)).toEqual({ status: 'empty' });
  });

  it('writes and restores the full demo document', () => {
    const storage = new MemoryStorage();
    const demo = createDemoDocument();
    expect(writeAutosave(storage, demo)).toEqual({ ok: true });
    expect(storage.keys()).toEqual([AUTOSAVE_KEY]);

    const read = readAutosave(storage);
    expect(read.status).toBe('ok');
    if (read.status === 'ok') {
      expect(read.doc).toEqual(demo);
    }
  });

  it('overwrites and clears the autosave entry', () => {
    const storage = new MemoryStorage();
    const first = createEmptyDocument({ strips: 4, holesPerStrip: 6 });
    const second = createEmptyDocument({ strips: 7, holesPerStrip: 9 });
    expect(writeAutosave(storage, first)).toEqual({ ok: true });
    expect(writeAutosave(storage, second)).toEqual({ ok: true });

    const read = readAutosave(storage);
    expect(read.status).toBe('ok');
    if (read.status === 'ok') expect(read.doc.board.strips).toBe(7);

    clearAutosave(storage);
    expect(readAutosave(storage)).toEqual({ status: 'empty' });
    expect(clearAutosave(null)).toBeUndefined();
  });

  it('ignores corrupt autosave with readable errors', () => {
    const storage = new MemoryStorage();
    storage.setItem(AUTOSAVE_KEY, '{ not valid json');
    const result = readAutosave(storage);
    expect(result.status).toBe('invalid');
    if (result.status === 'invalid') {
      expect(result.errors.length).toBeGreaterThan(0);
      expect(result.errors.join('\n')).toMatch(/not valid JSON/i);
    }

    const message = formatAutosaveError(
      result.status === 'invalid' ? result.errors : [],
    );
    expect(message).toMatch(/could not be restored/i);
    expect(message).toMatch(/starting with a fresh board/i);
  });

  it('rejects autosave with a mismatched document version', () => {
    const storage = new MemoryStorage();
    const text = serializeDocument(createDemoDocument()).replace(
      '"version": 1',
      '"version": 2',
    );
    storage.setItem(AUTOSAVE_KEY, text);
    const result = readAutosave(storage);
    expect(result.status).toBe('invalid');
    if (result.status === 'invalid') {
      expect(result.errors.join('\n')).toMatch(/version 2/i);
      expect(result.errors.join('\n')).toMatch(/expected version 1/i);
    }
  });

  it('reports storage write failures instead of throwing', () => {
    const storage: StorageLike = {
      getItem: () => null,
      setItem: () => {
        throw new Error('quota exceeded');
      },
      removeItem: () => {
        throw new Error('locked');
      },
    };
    const result = writeAutosave(storage, createEmptyDocument());
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe('quota exceeded');
    expect(() => clearAutosave(storage)).not.toThrow();
    expect(writeAutosave(null, createEmptyDocument()).ok).toBe(false);
  });
});

describe('createAutosaver debounce', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('debounces writes and saves only the latest document', () => {
    vi.useFakeTimers();
    const storage = new MemoryStorage();
    const autosaver = createAutosaver(storage, { delayMs: 100 });
    const first = createEmptyDocument({ strips: 2, holesPerStrip: 5 });
    const second = createEmptyDocument({ strips: 3, holesPerStrip: 5 });

    autosaver.schedule(first);
    expect(autosaver.hasPending()).toBe(true);
    vi.advanceTimersByTime(60);
    expect(storage.getItem(AUTOSAVE_KEY)).toBeNull();

    autosaver.schedule(second);
    vi.advanceTimersByTime(99);
    expect(storage.getItem(AUTOSAVE_KEY)).toBeNull();

    vi.advanceTimersByTime(1);
    expect(autosaver.hasPending()).toBe(false);
    const read = readAutosave(storage);
    expect(read.status).toBe('ok');
    if (read.status === 'ok') expect(read.doc.board.strips).toBe(3);
  });

  it('defaults to AUTOSAVE_DELAY_MS and flushes pending writes immediately', () => {
    vi.useFakeTimers();
    const storage = new MemoryStorage();
    const autosaver = createAutosaver(storage);
    const doc = createEmptyDocument({ strips: 5 });
    autosaver.schedule(doc);

    vi.advanceTimersByTime(AUTOSAVE_DELAY_MS - 1);
    expect(storage.getItem(AUTOSAVE_KEY)).toBeNull();

    autosaver.flush();
    expect(autosaver.hasPending()).toBe(false);
    const read = readAutosave(storage);
    expect(read.status).toBe('ok');
    if (read.status === 'ok') expect(read.doc.board.strips).toBe(5);

    // Flushing with nothing pending is a no-op.
    autosaver.flush();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('cancel drops a pending write and clears the timer', () => {
    vi.useFakeTimers();
    const storage = new MemoryStorage();
    const autosaver = createAutosaver(storage, { delayMs: 100 });
    autosaver.schedule(createEmptyDocument({ strips: 8 }));
    autosaver.cancel();
    expect(autosaver.hasPending()).toBe(false);
    vi.advanceTimersByTime(500);
    expect(storage.getItem(AUTOSAVE_KEY)).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('saves a newly loaded document after cancelling a pending write (Open flow)', () => {
    vi.useFakeTimers();
    const storage = new MemoryStorage();
    const autosaver = createAutosaver(storage, { delayMs: 100 });
    autosaver.schedule(createEmptyDocument({ strips: 2 }));
    autosaver.cancel();

    const loaded = createEmptyDocument({ strips: 9, holesPerStrip: 11 });
    autosaver.schedule(loaded);
    vi.advanceTimersByTime(100);
    const read = readAutosave(storage);
    expect(read.status).toBe('ok');
    if (read.status === 'ok') {
      expect(read.doc.board.strips).toBe(9);
      expect(read.doc.board.holesPerStrip).toBe(11);
    }
  });

  it('calls onError when the debounced write fails', () => {
    vi.useFakeTimers();
    const errors: string[] = [];
    const storage: StorageLike = {
      getItem: () => null,
      setItem: () => {
        throw new Error('disk full');
      },
      removeItem: () => {},
    };
    const autosaver = createAutosaver(storage, {
      delayMs: 50,
      onError: (error) => errors.push(error),
    });
    autosaver.schedule(createEmptyDocument());
    vi.advanceTimersByTime(50);
    expect(errors).toEqual(['disk full']);
  });
});
