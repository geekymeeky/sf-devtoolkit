import React from 'react';
import { createRoot } from 'react-dom/client';
import { OrgsPanel } from './OrgsPanel.jsx';

let currentRoot = null;

export async function mountOrgsPanel(rootElement, ctx, param) {
  if (currentRoot) {
    currentRoot.unmount();
    currentRoot = null;
  }
  rootElement.innerHTML = '';
  currentRoot = createRoot(rootElement);
  currentRoot.render(<OrgsPanel ctx={ctx} param={param} />);
}
