// Settings → AI assistant: off by default; the user's own Anthropic API key, model and
// redaction policy.
import React, { useEffect, useState } from 'react';
import { useApp } from '../AppContext.jsx';
import * as storage from '../../lib/storage.js';
import { AI_MODELS } from '../../lib/ai.js';
import { getAiSettings } from './aiSettings.js';

export function AiSettings() {
  const { toast } = useApp();
  const [ai, setAi] = useState(null);
  const [hasKey, setHasKey] = useState(false);
  const [keyInput, setKeyInput] = useState('');
  const [locked, setLocked] = useState(false);

  useEffect(() => {
    getAiSettings().then(setAi);
    storage
      .getAiApiKey()
      .then(k => setHasKey(!!k))
      .catch(() => setLocked(true));
  }, []);

  const save = async partial => {
    const next = { ...ai, ...partial };
    setAi(next);
    await storage.setSettings({ ai: next });
  };

  if (!ai) return null;

  return (
    <div className="settings-section" aria-labelledby="ai-settings-title">
      <h3 id="ai-settings-title">AI assistant (optional)</h3>
      <div className="section-desc">
        Write SOQL from a question, explain debug logs, and draft Apex tests with Claude. Off by
        default. It uses your own Anthropic API key and sends requests straight from this browser to
        api.anthropic.com; you see exactly what will be sent before anything goes. Nothing goes to
        DevToolkit.
      </div>

      <div className="settings-row">
        <div>
          <div className="settings-row-label">Turn on the AI assistant</div>
          <div className="settings-row-sub">
            Shows the AI actions in Query, Debug Logs and Apex Tests.
          </div>
        </div>
        <label className="switch">
          <input
            type="checkbox"
            aria-label="Turn on the AI assistant"
            checked={!!ai.enabled}
            onChange={e => save({ enabled: e.target.checked })}
          />
          <span className="slider" />
        </label>
      </div>

      {ai.enabled && (
        <>
          <div className="settings-row">
            <div>
              <div className="settings-row-label">Anthropic API key</div>
              <div className="settings-row-sub">
                {locked
                  ? 'Unlock the vault to change the key.'
                  : hasKey
                    ? 'A key is saved' + ' (encrypted when vault encryption is on).'
                    : 'Create one at console.anthropic.com. Stored like your org tokens.'}
              </div>
            </div>
            <div style={{ display: 'flex', gap: 6 }}>
              <input
                type="password"
                aria-label="Anthropic API key"
                autoComplete="off"
                placeholder={hasKey ? '•••••••• saved' : 'sk-ant-…'}
                value={keyInput}
                disabled={locked}
                onChange={e => setKeyInput(e.target.value)}
                style={{ width: 200 }}
              />
              <button
                className="btn btn-sm"
                disabled={locked || !keyInput.trim()}
                onClick={async () => {
                  await storage.setAiApiKey(keyInput);
                  setKeyInput('');
                  setHasKey(true);
                  toast('API key saved.', 'success');
                }}
              >
                Save
              </button>
              {hasKey && (
                <button
                  className="btn btn-sm btn-ghost"
                  disabled={locked}
                  onClick={async () => {
                    await storage.setAiApiKey('');
                    setHasKey(false);
                    toast('API key removed.');
                  }}
                >
                  Remove
                </button>
              )}
            </div>
          </div>

          <div className="settings-row">
            <div>
              <div className="settings-row-label">Model</div>
              <div className="settings-row-sub">
                Billed to your Anthropic account at its usual rates.
              </div>
            </div>
            <select
              aria-label="Model"
              value={ai.model}
              onChange={e => save({ model: e.target.value })}
            >
              {AI_MODELS.map(m => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>
          </div>

          <div className="settings-row">
            <div>
              <div className="settings-row-label">Redact values</div>
              <div className="settings-row-sub">
                Replaces quoted text, record Ids, emails and long numbers before sending. You can
                still change it per request.
              </div>
            </div>
            <select
              aria-label="Redact values"
              value={ai.redact}
              onChange={e => save({ redact: e.target.value })}
            >
              <option value="production">On production orgs (default)</option>
              <option value="always">Always</option>
              <option value="never">Never</option>
            </select>
          </div>
        </>
      )}
    </div>
  );
}
