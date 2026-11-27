// Shared dialog for the optional AI assistant. Shows exactly what will be sent (model,
// instructions, content) before anything leaves the browser, with a redaction switch,
// then the answer.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Dialog } from '../Dialog.jsx';
import { Icon } from '../icons.jsx';
import * as storage from '../../lib/storage.js';
import { callClaude, describeAiError, approxTokens, shouldRedact } from '../../lib/ai.js';
import { getAiSettings } from './aiSettings.js';

/**
 * @param {object} props
 * @param {string} props.title
 * @param {object} props.org
 * @param {(opts: {redact: boolean, model: string}) => object} props.build  returns the request
 * @param {React.ReactNode} [props.input]   extra inputs shown above the payload (e.g. a question)
 * @param {boolean} [props.ready]           false disables Send (e.g. empty question)
 * @param {(result) => React.ReactNode} props.renderResult
 * @param {boolean} [props.redactable]      show the redaction switch (default true)
 */
export function AiDialog({
  title,
  org,
  build,
  input,
  ready = true,
  renderResult,
  redactable = true,
  onClose,
}) {
  const [settings, setSettings] = useState(null);
  const [redactOn, setRedactOn] = useState(true);
  const [showPayload, setShowPayload] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);
  const ctrl = useRef(null);

  useEffect(() => {
    getAiSettings().then(s => {
      setSettings(s);
      setRedactOn(shouldRedact(s.redact, org));
    });
    return () => ctrl.current?.abort();
  }, [org]);

  const request = useMemo(() => {
    if (!settings) return null;
    try {
      return build({ redact: redactOn, model: settings.model });
    } catch {
      return null;
    }
  }, [settings, redactOn, build]);

  const send = async () => {
    setBusy(true);
    setError(null);
    setResult(null);
    ctrl.current = new AbortController();
    try {
      const apiKey = await storage.getAiApiKey();
      setResult(await callClaude({ apiKey, request, signal: ctrl.current.signal }));
    } catch (e) {
      setError(await describeAiError(e));
    } finally {
      setBusy(false);
    }
  };

  const payloadText = request
    ? JSON.stringify(
        {
          model: request.model,
          output_config: request.output_config,
          system: request.system,
          messages: request.messages,
        },
        null,
        2
      )
    : '';

  return (
    <Dialog onClose={onClose} width="760px" label={title}>
      <h2 style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <Icon name="zap" /> {title}
      </h2>
      {settings && !settings.enabled ? (
        <p className="sec-note">The AI assistant is off. Turn it on in Settings → AI assistant.</p>
      ) : (
        <div className="ai-body">
          {input}
          <div className="ai-sendbar">
            {redactable && (
              <label className="tests-all" style={{ border: 0, padding: 0 }}>
                <input
                  type="checkbox"
                  checked={redactOn}
                  onChange={e => setRedactOn(e.target.checked)}
                />
                Redact values (quoted text, record Ids, emails)
                {org?.env === 'production' && (
                  <span className="sec-dim"> · on by default for production</span>
                )}
              </label>
            )}
            <button
              className="btn btn-ghost btn-sm"
              onClick={() => setShowPayload(v => !v)}
              aria-expanded={showPayload}
            >
              {showPayload ? 'Hide' : 'Show'} what will be sent
              {request ? ` (~${approxTokens(request).toLocaleString()} tokens)` : ''}
            </button>
          </div>
          {showPayload && (
            <pre className="ai-payload mono" aria-label="Request payload">
              {payloadText}
            </pre>
          )}
          <p className="sec-note">
            Sent from this browser to api.anthropic.com with your own API key, using{' '}
            {settings?.model}. Nothing goes to DevToolkit.
          </p>
          <div className="modal-actions" style={{ marginTop: 0 }}>
            <button className="btn btn-ghost" onClick={onClose}>
              Close
            </button>
            {busy ? (
              <button className="btn" onClick={() => ctrl.current?.abort()}>
                Cancel
              </button>
            ) : (
              <button className="btn btn-primary" disabled={!request || !ready} onClick={send}>
                Send to Claude
              </button>
            )}
          </div>
          {busy && (
            <div className="tests-progress" role="status">
              Waiting for Claude…
            </div>
          )}
          {error && (
            <div className="oauth-result bad" role="alert">
              {error}
            </div>
          )}
          {result && <div className="ai-result">{renderResult(result)}</div>}
        </div>
      )}
    </Dialog>
  );
}
