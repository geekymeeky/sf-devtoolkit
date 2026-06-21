import React from 'react';
import { createRoot } from 'react-dom/client';
import { SettingsPanel } from './SettingsPanel.jsx';

let currentRoot = null;

export async function mountSettingsPanel(rootElement, ctx, param) {
  if (currentRoot) {
    currentRoot.unmount();
    currentRoot = null;
  }
  rootElement.innerHTML = '';
  currentRoot = createRoot(rootElement);
  currentRoot.render(<SettingsPanel ctx={ctx} param={param} />);
}
