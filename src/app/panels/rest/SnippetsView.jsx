// Code snippets (cURL, fetch, Apex callout) for the current request.
import React, { useState } from 'react';
import { buildSnippet } from './snippets.js';

export function SnippetsView({ r, toast }) {
  const { org, method, path, reqBody, headers } = r;
  const [activeSnippetLang, setActiveSnippetLang] = useState('curl');
  const snippet = buildSnippet(activeSnippetLang, org, { method, path, reqBody, headers });
  return (
    <div style={{ display: 'flex', flexDirection: 'column', flex: 1 }}>
      <div
        className="rest-tabs-header"
        style={{ borderBottom: 'none', marginBottom: '12px', gap: '8px' }}
      >
        <button
          className={`btn btn-sm ${activeSnippetLang === 'curl' ? 'btn-primary' : 'btn-ghost'}`}
          style={{ padding: '4px 10px', fontSize: '11px' }}
          onClick={() => setActiveSnippetLang('curl')}
        >
          cURL
        </button>
        <button
          className={`btn btn-sm ${activeSnippetLang === 'fetch' ? 'btn-primary' : 'btn-ghost'}`}
          style={{ padding: '4px 10px', fontSize: '11px' }}
          onClick={() => setActiveSnippetLang('fetch')}
        >
          Fetch (JS)
        </button>
        <button
          className={`btn btn-sm ${activeSnippetLang === 'apex' ? 'btn-primary' : 'btn-ghost'}`}
          style={{ padding: '4px 10px', fontSize: '11px' }}
          onClick={() => setActiveSnippetLang('apex')}
        >
          Apex Callout
        </button>
      </div>

      <div style={{ position: 'relative', flex: 1 }}>
        <textarea
          className="rest-snippet-pre mono"
          readOnly
          style={{
            width: '100%',
            minHeight: '280px',
            height: '100%',
            color: 'var(--syntax-keyword)',
            padding: '12px',
          }}
          value={snippet}
        />

        <button
          className="btn btn-ghost btn-sm"
          style={{
            position: 'absolute',
            top: '8px',
            right: '8px',
            fontSize: '10px',
            padding: '4px 8px',
            background: 'var(--surface-solid)',
            border: '1px solid var(--border)',
          }}
          onClick={async () => {
            await navigator.clipboard.writeText(snippet);
            toast('Snippet copied to clipboard.', 'success');
          }}
        >
          Copy
        </button>
      </div>
    </div>
  );
}
