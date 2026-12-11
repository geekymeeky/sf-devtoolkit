// How DevToolkit stays local: opened from the "Local-only" badge in the sidebar footer.
// Every line here must stay true of the code (see README → Security model).
import React from 'react';
import { Dialog } from '../Dialog.jsx';

export function TrustDialog({ onClose }) {
  let version = '';
  try {
    version = chrome.runtime.getManifest().version;
  } catch {
    /* not in an extension page */
  }
  return (
    <Dialog onClose={onClose} width={560}>
      <h2>How DevToolkit stays local</h2>
      <ul
        className="trust-list"
        style={{
          fontSize: '12.5px',
          color: 'var(--text-dim)',
          lineHeight: '1.8',
          paddingLeft: '18px',
          margin: '12px 0 0',
        }}
      >
        <li>
          Every API call goes straight from this browser to your Salesforce org. There is no proxy,
          relay or analytics server in between. The only exception is the optional AI assistant,
          which calls api.anthropic.com with your own key when you click Send.
        </li>
        <li>
          OAuth uses Authorization Code + PKCE against your own External Client App or Connected
          App. No client secret exists for this extension to leak.
        </li>
        <li>DevToolkit never asks for, stores or sends your Salesforce password.</li>
        <li>
          Tokens live in <code className="mono">chrome.storage.local</code> only, never{' '}
          <code className="mono">chrome.storage.sync</code>, so nothing is copied to a cloud
          account.
        </li>
        <li>
          Optional vault encryption (AES-256-GCM, PBKDF2-SHA256 with 600,000 iterations) protects
          tokens at rest. The recovery key itself is never stored.
        </li>
        <li>
          While unlocked, decrypted tokens are kept in memory only. Locking, auto-lock or closing
          the browser clears them.
        </li>
        <li>
          No telemetry, no error reporting service, no remote fonts or scripts. The extension's CSP
          blocks loading remote code entirely.
        </li>
        <li>
          Usage counts (which sections and commands you use) stay in this browser. Press ? → Your
          usage summary to see all of them, copy them if you want to, or clear them.
        </li>
      </ul>
      <div
        style={{
          marginTop: '14px',
          fontSize: '11px',
          color: 'var(--text-faint)',
          display: 'flex',
          alignItems: 'center',
          gap: '12px',
        }}
      >
        <span>
          SF DevToolkit {version && `v${version} `}· Built by{' '}
          <a
            href="https://github.com/geekymeeky"
            target="_blank"
            rel="noreferrer"
            style={{ color: 'var(--accent)', textDecoration: 'none' }}
          >
            Srijan (@geekymeeky)
          </a>
        </span>
        <a
          href="https://github.com/sponsors/geekymeeky"
          target="_blank"
          rel="noreferrer"
          className="btn btn-sm btn-ghost"
          style={{
            fontSize: '10px',
            padding: '4px 8px',
            height: 'auto',
            border: '1px solid var(--border)',
          }}
        >
          Sponsor
        </a>
      </div>
      <div className="modal-actions">
        <button className="btn btn-primary" onClick={onClose}>
          Done
        </button>
      </div>
    </Dialog>
  );
}
