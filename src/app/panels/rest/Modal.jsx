// Modal dialog used by the REST Explorer.
import React from 'react';

export function Modal({ children, onClose, width = '800px' }) {
  return (
    <div
      className="modal-backdrop"
      onClick={e => {
        if (e.target.className === 'modal-backdrop') onClose();
      }}
    >
      <div
        className="modal-card"
        style={{
          width,
          maxWidth: '95vw',
          maxHeight: '90vh',
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        {children}
      </div>
    </div>
  );
}
