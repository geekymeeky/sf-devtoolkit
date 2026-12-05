// Settings → vault: ask for the Recovery Key, or show a newly generated one to save.
import React from 'react';
import { Dialog as Modal } from '../Dialog.jsx';

export function PassphraseModal({ passModal, setPassModal }) {
  return (
    <Modal
      onClose={() => {
        setPassModal(null);
        passModal.onCancel?.();
      }}
    >
      <h2>{passModal.title}</h2>

      {passModal.isRecoveryGen ? (
        <div style={{ marginBottom: '24px' }}>
          <p
            style={{
              color: 'var(--text-dim)',
              fontSize: '13px',
              lineHeight: 1.5,
              marginBottom: '16px',
            }}
          >
            Please copy and save this Recovery Key in your password manager (e.g. 1Password).
            <br />
            <br />
            <strong style={{ color: 'var(--danger)' }}>
              If you lose this key and Touch ID fails, your vault cannot be recovered.
            </strong>
          </p>
          <div
            style={{
              background: 'var(--surface-solid)',
              padding: '16px',
              borderRadius: '8px',
              border: '1px solid var(--border)',
              textAlign: 'center',
              fontFamily: 'var(--font-mono)',
              fontSize: '20px',
              letterSpacing: '1px',
              userSelect: 'all',
            }}
          >
            {passModal.recoveryKey}
          </div>
        </div>
      ) : (
        <>
          <div className="form-row">
            <label htmlFor="passInput">Recovery Key</label>
            <input id="passInput" type="password" autoComplete="off" autoFocus />
          </div>
          <div id="passError" className="lock-error" hidden></div>
        </>
      )}

      <div className="modal-actions">
        <button
          className="btn btn-ghost"
          onClick={() => {
            setPassModal(null);
            passModal.onCancel?.();
          }}
        >
          Cancel
        </button>
        <button
          className="btn btn-primary"
          onClick={async () => {
            if (passModal.isRecoveryGen) {
              setPassModal(null);
              await passModal.onSubmit();
            } else {
              const pass = document.getElementById('passInput').value;
              const errBox = document.getElementById('passError');
              if (!pass || pass.length < 6) {
                errBox.hidden = false;
                errBox.textContent = 'Invalid key length.';
                return;
              }
              setPassModal(null);
              await passModal.onSubmit(pass);
            }
          }}
        >
          {passModal.isRecoveryGen ? 'I have saved this key' : 'Continue'}
        </button>
      </div>
    </Modal>
  );
}
