import React from 'react';
import { createRoot } from 'react-dom/client';
import { MetadataPanel } from './MetadataPanel.jsx';

let currentRoot = null;

export async function mountMetadataPanel(rootElement, ctx, param) {
  if (currentRoot) {
    currentRoot.unmount();
    currentRoot = null;
  }
  rootElement.innerHTML = '';
  currentRoot = createRoot(rootElement);
  currentRoot.render(<MetadataPanel ctx={ctx} param={param} />);
}
