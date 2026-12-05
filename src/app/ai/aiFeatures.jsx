// The three AI features: write SOQL from a question, explain a debug log, and write an
// Apex test. Each builds its request in lib/ai.js and runs through AiDialog.
import React, { useCallback, useEffect, useState } from 'react';
import { AiDialog } from './AiDialog.jsx';
import { Icon } from '../icons.jsx';
import { getDescribe } from '../../lib/describeCache.js';
import { highlightSOQL, highlightApex } from '../editor/highlight.js';
import {
  buildSoqlRequest,
  buildLogExplainRequest,
  buildApexTestRequest,
  buildApexReviewRequest,
  parseReview,
  redact,
  extractCode,
} from '../../lib/ai.js';

function CopyButton({ text, label = 'Copy' }) {
  const [done, setDone] = useState(false);
  return (
    <button
      className="btn btn-sm"
      onClick={async () => {
        await navigator.clipboard.writeText(text);
        setDone(true);
        setTimeout(() => setDone(false), 1200);
      }}
    >
      <Icon name={done ? 'check' : 'copy'} size={12} /> {done ? 'Copied' : label}
    </button>
  );
}

/** Natural language → SOQL for the current org, inserted into the editor on request. */
export function SoqlAiDialog({ org, defaultObject, onInsert, onClose }) {
  const [question, setQuestion] = useState('');
  const [objects, setObjects] = useState(defaultObject || 'Account');
  const [describes, setDescribes] = useState([]);
  const [loadError, setLoadError] = useState(null);

  useEffect(() => {
    const names = objects
      .split(/[\s,]+/)
      .map(s => s.trim())
      .filter(Boolean)
      .slice(0, 4);
    let live = true;
    Promise.all(names.map(n => getDescribe(org, n).then(r => r.data)))
      .then(d => live && (setDescribes(d), setLoadError(null)))
      .catch(e => live && (setDescribes([]), setLoadError(e.message)));
    return () => {
      live = false;
    };
  }, [org, objects]);

  const build = useCallback(
    ({ redact: on, model }) =>
      buildSoqlRequest({ question: on ? redact(question) : question, describes, model }),
    [question, describes]
  );

  return (
    <AiDialog
      title="Write SOQL with AI"
      org={org}
      build={build}
      ready={!!question.trim() && describes.length > 0}
      onClose={onClose}
      input={
        <div className="ai-inputs">
          <label className="sec-field">
            <span>What do you want to find?</span>
            <textarea
              className="input"
              rows={3}
              autoFocus
              value={question}
              onChange={e => setQuestion(e.target.value)}
              placeholder="Accounts in Technology created this year with more than 5 open opportunities, newest first"
            />
          </label>
          <label className="sec-field">
            <span>Objects to describe (up to 4)</span>
            <input
              className="input mono"
              value={objects}
              onChange={e => setObjects(e.target.value)}
            />
            <span className="sec-note">
              {loadError
                ? `Couldn't describe: ${loadError}`
                : `Field names, types and labels of ${describes.map(d => d.name).join(', ') || '…'} are sent (no records).`}
            </span>
          </label>
        </div>
      }
      renderResult={({ json, text }) =>
        json?.soql ? (
          <>
            <pre
              className="ai-code mono"
              dangerouslySetInnerHTML={{ __html: highlightSOQL(json.soql) }}
            />
            <p className="sec-note">{json.explanation}</p>
            <div style={{ display: 'flex', gap: 8 }}>
              <button
                className="btn btn-primary btn-sm"
                onClick={() => {
                  onInsert(json.soql);
                  onClose();
                }}
              >
                Put in the editor
              </button>
              <CopyButton text={json.soql} />
            </div>
          </>
        ) : (
          <pre className="ai-text">{text}</pre>
        )
      }
    />
  );
}

/** Explain a debug log from its analysis (never the raw log). */
export function LogAiDialog({ org, analysis, onClose }) {
  const build = useCallback(
    ({ redact: on, model }) => buildLogExplainRequest({ analysis, redactValues: on, model }),
    [analysis]
  );
  return (
    <AiDialog
      title="Explain this log with AI"
      org={org}
      build={build}
      onClose={onClose}
      input={
        <p className="sec-note">
          Sends the analyzer&apos;s summary (timings, limits, errors, query shapes), not the raw
          log. Debug statement contents are left out while redaction is on.
        </p>
      }
      renderResult={({ text }) => (
        <>
          <pre className="ai-text">{text}</pre>
          <CopyButton text={text} />
        </>
      )}
    />
  );
}

/** Write an @isTest class for a class's source, aiming at uncovered lines. */
export function ApexTestAiDialog({ org, className, body, uncoveredLines, onClose }) {
  const build = useCallback(
    ({ model }) => buildApexTestRequest({ className, body, uncoveredLines, model }),
    [className, body, uncoveredLines]
  );
  return (
    <AiDialog
      title={`Write a test for ${className}`}
      org={org}
      build={build}
      redactable={false}
      onClose={onClose}
      input={
        <p className="sec-note">
          Sends the class source and its uncovered line numbers. Review the test before deploying
          it; DevToolkit doesn&apos;t save or deploy it for you.
        </p>
      }
      renderResult={({ text }) => {
        const code = extractCode(text);
        const notes = text.replace(/```[\s\S]*?```/, '').trim();
        return (
          <>
            <pre
              className="ai-code mono"
              dangerouslySetInnerHTML={{ __html: highlightApex(code) }}
            />
            {notes && <pre className="ai-text">{notes}</pre>}
            <CopyButton text={code} label="Copy test class" />
          </>
        );
      }}
    />
  );
}

/** Review Apex source for bulkification, CRUD/FLS, injection and limit risks. */
export function ApexReviewAiDialog({ org, name, body, onLine, onClose }) {
  const build = useCallback(
    ({ redact: on, model }) => buildApexReviewRequest({ name, body, redactValues: on, model }),
    [name, body]
  );
  return (
    <AiDialog
      title={`Review ${name} with AI`}
      org={org}
      build={build}
      onClose={onClose}
      input={
        <p className="sec-note">
          Sends this file&apos;s source. With redaction on, string literals, Ids and emails are
          replaced first. Findings are suggestions; check each one.
        </p>
      }
      renderResult={({ text }) => {
        const r = parseReview(text);
        if (!r) return <pre className="ai-text">{text}</pre>;
        return (
          <div className="ai-review">
            {r.summary && <p>{r.summary}</p>}
            {r.findings.length === 0 && <p className="sec-dim">No findings.</p>}
            <ul className="ai-findings">
              {r.findings.map((f, i) => (
                <li key={i} className={`ai-finding ${f.severity}`}>
                  <div>
                    <span
                      className={`outcome ${f.severity === 'high' ? 'fail' : f.severity === 'medium' ? 'warn' : ''}`}
                    >
                      {f.severity}
                    </span>{' '}
                    {f.line ? (
                      <button className="link-btn mono" onClick={() => onLine?.(f.line)}>
                        line {f.line}
                      </button>
                    ) : null}{' '}
                    <strong>{f.rule}</strong>
                  </div>
                  <div>{f.message}</div>
                  {f.fix && <div className="sec-dim">Fix: {f.fix}</div>}
                </li>
              ))}
            </ul>
          </div>
        );
      }}
    />
  );
}
