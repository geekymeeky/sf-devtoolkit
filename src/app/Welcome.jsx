// First run: no orgs yet. One clear action (reuse a Salesforce tab you're already logged in
// to), with OAuth as a quieter second path. Loaded only when there are no orgs.
import React, { useEffect, useState } from 'react';
import { scanAndCaptureActiveSession } from '../lib/sessionScanner.js';
import { setPendingQuery } from './panels/query/shared.js';
import { Icon } from './icons.jsx';

const STARTER =
  'SELECT Id, Name, LastModifiedDate FROM Account ORDER BY LastModifiedDate DESC LIMIT 20';

/** Salesforce hosts open in this browser (needs only the extension's host permissions). */
async function salesforceTabHosts() {
  try {
    const tabs = await chrome.tabs.query({
      url: ['*://*.salesforce.com/*', '*://*.force.com/*', '*://*.salesforce-setup.com/*'],
    });
    return [...new Set(tabs.map(t => t.url && new URL(t.url).hostname).filter(Boolean))];
  } catch {
    return [];
  }
}

export default function Welcome({ onConnected, addToast, navigate }) {
  const [hosts, setHosts] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    salesforceTabHosts().then(setHosts);
  }, []);

  const capture = async () => {
    setBusy(true);
    try {
      const orgId = await scanAndCaptureActiveSession(false, addToast);
      if (orgId) {
        setPendingQuery(STARTER, { run: true });
        await onConnected();
        navigate('query');
      } else {
        setHosts(await salesforceTabHosts());
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="welcome" aria-labelledby="welcome-title">
      <h1 id="welcome-title">Connect an org</h1>
      <p className="welcome-lead">
        Log in to Salesforce in another tab and DevToolkit picks up the session. No setup.
      </p>

      <section className="welcome-card">
        {hosts && hosts.length > 0 ? (
          <ul className="welcome-tabs" aria-label="Salesforce tabs found">
            {hosts.map(h => (
              <li key={h}>
                <Icon name="check" size={12} /> {h}
              </li>
            ))}
          </ul>
        ) : (
          <p className="sec-dim">
            {hosts ? 'No Salesforce tab is open yet.' : 'Looking for Salesforce tabs…'}
          </p>
        )}
        <button className="btn btn-primary" onClick={capture} disabled={busy}>
          {busy ? 'Looking for sessions…' : 'Connect from open tabs'}
        </button>
      </section>

      <p className="welcome-alt">
        Want it to stay connected between browser sessions?{' '}
        <button className="link-btn" onClick={() => navigate('orgs', 'new')}>
          Set up OAuth
        </button>
      </p>

      <p className="welcome-trust">Everything stays in this browser. No backend, no telemetry.</p>
    </div>
  );
}
