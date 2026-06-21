import React from 'react';
import { createRoot } from 'react-dom/client';
import { QueryPanel } from './QueryPanel.jsx';

let currentRoot = null;

export async function mountQueryPanel(rootElement, ctx, param) {
  if (currentRoot) {
    currentRoot.unmount();
    currentRoot = null;
  }
  rootElement.innerHTML = '';
  currentRoot = createRoot(rootElement);
  currentRoot.render(<QueryPanel ctx={ctx} param={param} />);
}
