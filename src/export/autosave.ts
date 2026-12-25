import type { VerocadDocument } from '../model/types';
import { parseDocument, serializeDocument } from './json';

/**
 * Browser autosave wrapper around localStorage with an injectable storage
 * interface so it can be unit-tested without a DOM.
 *
 * The stored value is the same versioned JSON format as Save/Open, under
 * `verocad.autosave.v1`. Writes are debounced by `createAutosaver`; invalid or
 * corrupt values are reported as errors and ignored (the caller starts fresh).
 */

export const AUTOSAVE_KEY = 'verocad.autosave.v1';
export const AUTOSAVE_DELAY_MS = 400;

/** The subset of the Web Storage API used by autosave. */
export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export type AutosaveReadResult =
  | { status: 'empty' }
  | { status: 'ok'; doc: VerocadDocument }
  | { status: 'invalid'; errors: string[] };

export type AutosaveWriteResult =
  | { ok: true }
  | { ok: false; error: string };

/** Browser localStorage, or null when it is unavailable/blocked. */
export function getBrowserStorage(): StorageLike | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    return localStorage;
  } catch {
    return null;
  }
}

/** Read and validate the autosaved document. */
export function readAutosave(storage: StorageLike | null): AutosaveReadResult {
  if (!storage) return { status: 'empty' };
  let text: string | null;
  try {
    text = storage.getItem(AUTOSAVE_KEY);
  } catch {
    return { status: 'empty' };
  }
  if (text === null) return { status: 'empty' };
  const parsed = parseDocument(text);
  if (!parsed.ok) return { status: 'invalid', errors: parsed.errors };
  return { status: 'ok', doc: parsed.doc };
}

/** Serialize and write the document to the autosave slot. */
export function writeAutosave(
  storage: StorageLike | null,
  doc: VerocadDocument,
): AutosaveWriteResult {
  if (!storage) {
    return { ok: false, error: 'Browser storage is unavailable.' };
  }
  try {
    storage.setItem(AUTOSAVE_KEY, serializeDocument(doc));
    return { ok: true };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : 'Could not write autosave.',
    };
  }
}

/** Remove the autosave entry (used by New board). */
export function clearAutosave(storage: StorageLike | null): void {
  if (!storage) return;
  try {
    storage.removeItem(AUTOSAVE_KEY);
  } catch {
    // Storage can be unavailable/read-only; clearing is best-effort.
  }
}

/** User-facing summary for a corrupt/incompatible autosave. */
export function formatAutosaveError(errors: readonly string[]): string {
  const shown = errors.slice(0, 3);
  const lines = shown.map((error) => `• ${error}`);
  if (errors.length > shown.length) {
    lines.push(`• …and ${errors.length - shown.length} more`);
  }
  return [
    'Autosaved design could not be restored and was ignored. Starting with a fresh board.',
    ...lines,
  ].join('\n');
}

export interface AutosaverOptions {
  /** Debounce delay in milliseconds (defaults to AUTOSAVE_DELAY_MS). */
  delayMs?: number;
  /** Called when a write fails (e.g. storage full or unavailable). */
  onError?: (error: string) => void;
}

export interface Autosaver {
  /** Record the latest document to write after the debounce delay. */
  schedule(doc: VerocadDocument): void;
  /** Write any pending document immediately (e.g. before page unload). */
  flush(): void;
  /** Drop any pending write without saving (e.g. New board). */
  cancel(): void;
  /** True when a debounced write is waiting. */
  hasPending(): boolean;
}

/** Create a debounced autosaver writing to `storage`. */
export function createAutosaver(
  storage: StorageLike | null,
  options: AutosaverOptions = {},
): Autosaver {
  const delayMs = options.delayMs ?? AUTOSAVE_DELAY_MS;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let pendingDoc: VerocadDocument | null = null;

  const clearTimer = (): void => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  };

  const writePending = (): void => {
    clearTimer();
    if (pendingDoc === null) return;
    const doc = pendingDoc;
    pendingDoc = null;
    const result = writeAutosave(storage, doc);
    if (!result.ok) options.onError?.(result.error);
  };

  return {
    schedule(doc) {
      pendingDoc = doc;
      clearTimer();
      timer = setTimeout(() => {
        timer = null;
        writePending();
      }, delayMs);
    },

    flush() {
      if (pendingDoc === null) return;
      writePending();
    },

    cancel() {
      clearTimer();
      pendingDoc = null;
    },

    hasPending() {
      return pendingDoc !== null;
    },
  };
}
