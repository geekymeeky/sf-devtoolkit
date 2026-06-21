import React from 'react';
import { createRoot } from 'react-dom/client';
import { SavedPanel } from './SavedPanel.jsx';

let currentRoot = null;

export async function mountSavedPanel(rootElement, ctx, param) {
  if (currentRoot) {
    currentRoot.unmount();
    currentRoot = null;
  }
  rootElement.innerHTML = '';
  currentRoot = createRoot(rootElement);
  currentRoot.render(<SavedPanel ctx={ctx} param={param} />);
}
