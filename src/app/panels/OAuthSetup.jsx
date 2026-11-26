// Guided OAuth setup card (Settings): steps with copy buttons, a checker for the
// Consumer Key, and a test login that explains what went wrong.
import React, { useState } from 'react';
import { useApp } from '../AppContext.jsx';
import { Icon } from '../icons.jsx';
import * as oauth from '../../lib/oauth.js';
import { setupSteps, validateClientId, explainOAuthError } from '../../lib/oauthSetup.js';

function CopyValue({ value, label }) {
  const [copied, setCopied] = useState(false);
  return (
    <span className="oauth-copy">
      <code className="mono">{value}</code>
      <button
        className="btn btn-sm btn-ghost"
        aria-label={`Copy ${label}`}
        onClick={async () => {
          await navigator.clipboard.writeText(value);
          setCopied(true);
          setTimeout(() => setCopied(false), 1200);
        }}
      >
        <Icon name={copied ? 'check' : 'copy'} size={12} /> {copied ? 'Copied' : 'Copy'}
      </button>
    </span>
  );
}

export function OAuthSetup({ clientId }) {
  const { toast } = useApp();
  const redirectUri = oauth.getRedirectUri();
  const check = validateClientId(clientId);
  const [env, setEnv] = useState('production');
  const [testing, setTesting] = useState(false);
  const [result, setResult] = useState(null);

  const test = async () => {
    setTesting(true);
    setResult(null);
    try {
      const tokens = await oauth.login({ env, clientId: clientId.trim() });
      const identity = await oauth
        .fetchIdentity(tokens.identityUrl, tokens.accessToken)
        .catch(() => null);
      await oauth
        .revoke({ loginHost: tokens.loginHost, accessToken: tokens.accessToken })
        .catch(() => {});
      setResult({
        ok: true,
        text: `Login works${identity?.username ? ` for ${identity.username}` : ''}. Add the org from Orgs → Add org.`,
      });
    } catch (e) {
      const why = explainOAuthError(e.message);
      setResult({
        ok: false,
        title: why?.title || 'Login failed',
        text: why?.fix || e.message,
        original: e.message,
      });
      if (!why) toast(e.message, 'error');
    } finally {
      setTesting(false);
    }
  };

  return (
    <details className="oauth-setup">
      <summary>
        <Icon name="key" size={13} /> OAuth setup guide{' '}
        <span className={`oauth-state ${check.ok ? 'ok' : ''}`}>
          {check.ok ? 'Consumer Key looks right' : check.problem}
        </span>
      </summary>
      <ol className="oauth-steps">
        {setupSteps(redirectUri).map(s => (
          <li key={s.title}>
            <strong>{s.title}</strong>
            {s.copy && <CopyValue value={s.copy} label={s.title} />}
            <div className="sec-note">{s.detail}</div>
          </li>
        ))}
      </ol>
      <div className="oauth-test">
        <label className="sr-only" htmlFor="oauth-env">
          Login server
        </label>
        <select id="oauth-env" className="input" value={env} onChange={e => setEnv(e.target.value)}>
          <option value="production">login.salesforce.com</option>
          <option value="sandbox">test.salesforce.com</option>
        </select>
        <button className="btn btn-sm" disabled={!check.ok || testing} onClick={test}>
          {testing ? 'Waiting for login…' : 'Test login'}
        </button>
        <span className="sec-note">Opens the Salesforce login; nothing is saved.</span>
      </div>
      {result && (
        <div className={`oauth-result ${result.ok ? 'ok' : 'bad'}`} role="status">
          {result.title && <strong>{result.title}. </strong>}
          {result.text}
          {result.original && result.original !== result.text && (
            <div className="sec-dim mono">{result.original}</div>
          )}
        </div>
      )}
    </details>
  );
}
