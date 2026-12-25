import './styles.css';
import { createEmptyDocument } from './model/document';
import { createDemoDocument } from './model/demo';
import { PALETTE } from './render/palette';
import { createApp } from './ui/app';

const app = document.querySelector<HTMLDivElement>('#app');

if (app) {
  document.documentElement.style.setProperty('--vc-canvas', PALETTE.canvas);
  const params = new URLSearchParams(window.location.search);
  // Rich demo fixture only via ?demo=1; a normal load starts empty.
  const initialDoc = params.get('demo') === '1' ? createDemoDocument() : createEmptyDocument();
  createApp(app, initialDoc);
}
