import React from 'react';
import { createRoot } from 'react-dom/client';
import { RestPanel } from './RestPanel.jsx';

let currentRoot = null;

export async function mountRestPanel(rootElement, ctx, param) {
  if (currentRoot) {
    currentRoot.unmount();
    currentRoot = null;
  }
  rootElement.innerHTML = '';
  currentRoot = createRoot(rootElement);
  currentRoot.render(<RestPanel ctx={ctx} param={param} />);
}
