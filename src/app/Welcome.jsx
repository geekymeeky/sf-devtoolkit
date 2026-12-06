// First run: no orgs yet. Lead with the zero-setup path (a Salesforce tab you're already
// logged in to), keep OAuth as the "remember me" upgrade, and let people say how they work
// so the sidebar pins fit them. Loaded only when there are no orgs.
import React, { useEffect, useState } from 'react';
import * as storage from '../lib/storage.js';
import { scanAndCaptureActiveSession } from '../lib/sessionScanner.js';
import { PRESETS } from '../lib/navPins.js';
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

export default function Welcome({ onConnected, addToast, navigate, setNavPins }) {
  const [hosts, setHosts] = useState(null);
  const [busy, setBusy] = useState(false);
  const [persona, setPersona] = useState(null);

  useEffect(() => {
    salesforceTabHosts().then(setHosts);
    storage.getSettings().then(s => setPersona(s.persona || null));
  }, []);

  const choosePersona = async key => {
    setPersona(key);
    await storage.setSettings({ persona: key });
    await setNavPins(PRESETS[key].pins);
  };

  const capture = async () => {
    setBusy(true);
    try {
      const orgId = await scanAndCaptureActiveSession(false, addToast);
      if (orgId) {
        setPendingQuery(STARTER);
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
      <div>
        <h1 id="welcome-title">Welcome to SF DevToolkit</h1>
        <p className="welcome-lead">
          Connect an org to start querying, reading logs and checking access. It takes a few seconds
          if you're already logged in to Salesforce in this browser.
        </p>
      </div>

      <section className="welcome-card primary">
        <h2>
          <Icon name="zap" /> Use a Salesforce tab you're logged in to
        </h2>
        <p>No setup. DevToolkit reuses the session of an open tab, kept in memory only.</p>
        {hosts && hosts.length > 0 && (
          <ul className="welcome-tabs" aria-label="Salesforce tabs found">
            {hosts.map(h => (
              <li key={h}>
                <Icon name="check" size={12} /> {h}
              </li>
            ))}
          </ul>
        )}
        {hosts && hosts.length === 0 && (
          <p>
            No Salesforce tab is open. Log in to your org in another tab, then come back and press
            the button.
          </p>
        )}
        <div>
          <button className="btn btn-primary" onClick={capture} disabled={busy}>
            {busy ? 'Looking for sessions…' : 'Connect from open tabs'}
          </button>
        </div>
      </section>

      <section className="welcome-card">
        <h2>
          <Icon name="key" /> Connect with OAuth (remembers you)
        </h2>
        <p>
          Stays connected between browser sessions. You register your own OAuth app once; the guide
          walks you through it in about two minutes.
        </p>
        <div>
          <button className="btn btn-ghost" onClick={() => navigate('orgs', 'new')}>
            Set up OAuth
          </button>
        </div>
      </section>

      <section className="welcome-card">
        <h2>
          <Icon name="pin" /> How do you mostly work? <small className="sec-dim">(optional)</small>
        </h2>
        <p>This only picks which sections are pinned to the top. Everything stays available.</p>
        <div className="welcome-presets" role="group" aria-label="Work style">
          {Object.entries(PRESETS).map(([key, p]) => (
            <button
              key={key}
              className="preset-btn"
              aria-pressed={persona === key}
              onClick={() => choosePersona(key)}
            >
              <span>{p.label}</span>
              <small>{p.sub}</small>
            </button>
          ))}
        </div>
      </section>

      <ul className="welcome-trust">
        <li>No backend: every request goes from this browser straight to your org.</li>
        <li>No telemetry or analytics.</li>
        <li>Production orgs are marked everywhere, and changes there ask you to type the name.</li>
      </ul>
    </div>
  );
}
