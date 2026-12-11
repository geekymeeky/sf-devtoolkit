// Settings: how DevToolkit stays zero-trust, plus version and author links.
import React from 'react';

export function TrustSettings() {
  return (
    <div className="settings-section" style={{ borderBottom: 'none' }}>
      <h3>How this stays zero-trust</h3>
      <ul
        style={{
          fontSize: '12.5px',
          color: 'var(--text-dim)',
          lineHeight: '1.8',
          paddingLeft: '18px',
          margin: '0',
        }}
      >
        <li>
          Every API call goes straight from this browser tab to your Salesforce instance URL — there
          is no proxy, relay, or analytics server in between. The only exception is the optional AI
          assistant, which calls api.anthropic.com with your own key when you click Send.
        </li>
        <li>
          OAuth uses Authorization Code + PKCE against your own Connected App. No client secret
          exists for this extension to leak.
        </li>
        <li>DevToolkit never asks for, stores or sends your Salesforce password.</li>
        <li>
          Tokens live in <code className="mono">chrome.storage.local</code> only — never{' '}
          <code className="mono">chrome.storage.sync</code>, so nothing is copied to a cloud
          account.
        </li>
        <li>
          Optional passphrase encryption (AES-256-GCM) protects tokens at rest; the passphrase
          itself is never persisted.
        </li>
        <li>
          Closing this tab clears all decrypted secrets from memory — that's the simplest possible
          lock.
        </li>
        <li>
          No telemetry, no error reporting service, no remote fonts or scripts. The extension's CSP
          blocks loading remote code entirely.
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
          SF DevToolkit v{chrome.runtime.getManifest().version} · Built by{' '}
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
            display: 'flex',
            alignItems: 'center',
            gap: '4px',
          }}
        >
          <span>Sponsor</span>
        </a>
      </div>
    </div>
  );
}
