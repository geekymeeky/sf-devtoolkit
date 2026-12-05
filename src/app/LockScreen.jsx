// Shown while the token vault is locked: Recovery Key, Touch ID, or emergency reset.
import React from 'react';
import { Icon } from './icons.jsx';

export function LockScreen({
  unlockInput,
  setUnlockInput,
  unlockError,
  onUnlock,
  hasBiometric,
  onBiometricUnlock,
  onEmergencyReset,
}) {
  return (
    <div className="lock-screen">
      <div className="lock-card">
        <div className="lock-glyph">
          <Icon name="lock" size={28} />
        </div>
        <h1>Vault locked</h1>
        <p>Enter your Recovery Key to decrypt your stored org credentials.</p>
        <form onSubmit={onUnlock}>
          <input
            type="password"
            placeholder="Recovery Key (e.g. XXXX-XXXX...)"
            value={unlockInput}
            onChange={e => setUnlockInput(e.target.value)}
            autoComplete="off"
            autoFocus
          />
          {unlockError && <div className="lock-error">{unlockError}</div>}
          <button type="submit" className="btn btn-primary" style={{ width: '100%' }}>
            Unlock
          </button>
        </form>

        {hasBiometric && (
          <>
            <div style={{ display: 'flex', alignItems: 'center', margin: '12px 0' }}>
              <div style={{ flex: 1, height: '1px', background: 'var(--border-soft)' }}></div>
              <span style={{ margin: '0 12px', fontSize: '11px', color: 'var(--text-faint)' }}>
                OR
              </span>
              <div style={{ flex: 1, height: '1px', background: 'var(--border-soft)' }}></div>
            </div>
            <button
              className="btn btn-ghost"
              style={{
                width: '100%',
                justifyContent: 'center',
                border: '1px solid var(--border)',
              }}
              onClick={onBiometricUnlock}
            >
              Unlock with Touch ID
            </button>
          </>
        )}

        <div className="lock-foot">
          Forgot it? You'll need to reconnect your orgs — nothing can decrypt the vault without it.
          <br />
          <br />
          <button
            className="btn btn-sm btn-danger"
            style={{ width: '100%' }}
            onClick={onEmergencyReset}
          >
            Emergency Reset (Wipes all data)
          </button>
        </div>
      </div>
    </div>
  );
}
