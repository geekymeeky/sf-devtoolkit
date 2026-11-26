// Modal dialog used by the REST Explorer (the shared accessible Dialog, 800px wide).
import React from 'react';
import { Dialog } from '../../Dialog.jsx';

export function Modal({ width = '800px', ...props }) {
  return <Dialog width={width} {...props} />;
}
