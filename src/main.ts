import './styles.css';
import { createEmptyDocument } from './model/document';
import { createDemoDocument } from './model/demo';
import { PALETTE } from './render/palette';
import { createApp } from './ui/app';
import {
  clearAutosave,
  formatAutosaveError,
  getBrowserStorage,
  readAutosave,
} from './export/autosave';
import type { VerocadDocument } from './model/types';

const app = document.querySelector<HTMLDivElement>('#app');

if (app) {
  document.documentElement.style.setProperty('--vc-canvas', PALETTE.canvas);
  const params = new URLSearchParams(window.location.search);
  const storage = getBrowserStorage();
  let initialDoc: VerocadDocument;
  let initialMessage: string | null = null;

  if (params.get('demo') === '1') {
    // Rich demo fixture only via ?demo=1; a normal load restores autosave.
    initialDoc = createDemoDocument();
  } else {
    const restored = readAutosave(storage);
    if (restored.status === 'ok') {
      initialDoc = restored.doc;
    } else {
      initialDoc = createEmptyDocument();
      if (restored.status === 'invalid') {
        initialMessage = formatAutosaveError(restored.errors);
        // Drop the corrupt slot so a reload starts clean after the user has
        // been told why the previous autosave was ignored.
        clearAutosave(storage);
      }
    }
  }

  createApp(app, initialDoc, { storage, initialMessage });
}
