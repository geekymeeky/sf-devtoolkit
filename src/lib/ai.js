// Optional AI assistant (off by default). Uses the user's own Anthropic API key, called
// straight from the browser; nothing goes to DevToolkit. Every request is built here as a
// plain object so the UI can show the exact payload before it's sent.
//
// What is sent: object describes (field names, labels, types), the log analyzer's summary
// (never the raw log), or an Apex class's source. Record data and quoted values are
// redacted by default on production orgs.

export const AI_MODELS = [
  { id: 'claude-opus-5-5', label: 'Claude Opus 5.5 (recommended)' },
  { id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5 (faster, cheaper)' },
  { id: 'claude-haiku-5-5', label: 'Claude Haiku 5.5 (fastest, cheapest)' },
];
export const DEFAULT_AI_MODEL = 'claude-opus-5-5';

/** Models with server-side refusal fallback (Haiku has none). */
const FALLBACK_MODELS = new Set(['claude-opus-5-5', 'claude-sonnet-5-5']);

// ---------- Redaction ----------

const SF_ID = /\b[a-zA-Z0-9]{5}0[a-zA-Z0-9]{9}(?:[a-zA-Z0-9]{3})?\b/g;
const EMAIL = /[\w.+-]+@[\w-]+(\.[\w-]+)+/g;
const QUOTED = /'(?:[^'\\\n]|\\.)*'/g;
const LONG_NUMBER = /\b\d{5,}\b/g;

/** True if a 15/18-char token looks like a record Id (has a digit and a letter). */
const looksLikeId = s => /\d/.test(s) && /[a-zA-Z]/.test(s);

/**
 * Remove values that may be customer data: quoted literals, record Ids, emails and long
 * numbers. Structure (field names, statement shapes, line numbers) stays.
 */
export function redact(text) {
  return String(text ?? '')
    .replace(QUOTED, "'<value>'")
    .replace(EMAIL, '<email>')
    .replace(SF_ID, m => (looksLikeId(m) ? '<id>' : m))
    .replace(LONG_NUMBER, '<number>');
}

/** Redact by default on production, or always/never per the setting. */
export function shouldRedact(setting, org) {
  if (setting === 'always') return true;
  if (setting === 'never') return false;
  return org?.env === 'production';
}

// ---------- Context ----------

/** A compact, text form of an object's describe: fields, types, labels, relationships. */
export function compactDescribe(describe, { maxFields = 250 } = {}) {
  if (!describe) return '';
  const lines = [`Object ${describe.name} (label "${describe.label}")`, 'Fields:'];
  for (const f of (describe.fields || []).slice(0, maxFields)) {
    let line = `- ${f.name}: ${f.type}`;
    if (f.label && f.label !== f.name) line += `, "${f.label}"`;
    if (f.type === 'reference' && f.referenceTo?.length)
      line += `, references ${f.referenceTo.join('/')} via ${f.relationshipName || '?'}`;
    if (f.type === 'picklist' && f.picklistValues?.length)
      line += `, values: ${f.picklistValues
        .filter(p => p.active !== false)
        .slice(0, 15)
        .map(p => p.value)
        .join(' | ')}`;
    if (f.filterable === false) line += ', not filterable';
    lines.push(line);
  }
  if ((describe.fields || []).length > maxFields)
    lines.push(`- … ${describe.fields.length - maxFields} more fields`);
  const children = (describe.childRelationships || []).filter(c => c.relationshipName).slice(0, 40);
  if (children.length) {
    lines.push('Child relationships (for subqueries):');
    for (const c of children) lines.push(`- ${c.relationshipName}: ${c.childSObject}.${c.field}`);
  }
  return lines.join('\n');
}

/** The analyzer summary of a debug log, as text (the raw log is never sent). */
export function summarizeAnalysis(a, { redactValues = true } = {}) {
  const r = s => (redactValues ? redact(s) : String(s ?? ''));
  const out = [
    `Duration: ${a.durationMs} ms; SOQL: ${a.counts.soql}; DML: ${a.counts.dml}; errors: ${a.counts.errors}`,
  ];
  if (a.errors.length) {
    out.push('Errors:');
    for (const e of a.errors.slice(0, 10))
      out.push(`- at ${e.atMs} ms${e.line ? `, line ${e.line}` : ''}: ${r(e.message)}`);
  }
  const limits = Object.entries(a.limits || {});
  if (limits.length) {
    out.push('Governor limits used:');
    for (const [name, { used, max }] of limits) out.push(`- ${name}: ${used} of ${max}`);
  }
  if (a.repeated?.length) {
    out.push('Repeated queries (same shape run several times):');
    for (const q of a.repeated.slice(0, 8))
      out.push(`- ${q.count}× (lines ${q.lines?.join(', ') || '?'}): ${r(q.query)}`);
  }
  if (a.soql?.length) {
    out.push('Slowest queries:');
    for (const q of a.soql.slice(0, 8))
      out.push(`- ${q.ms} ms, ${q.rows ?? '?'} rows, line ${q.line ?? '?'}: ${r(q.query)}`);
  }
  if (a.dml?.length) {
    out.push('DML:');
    for (const d of a.dml.slice(0, 8)) out.push(`- ${d.op}, ${d.ms} ms, line ${d.line ?? '?'}`);
  }
  if (a.debug?.length) {
    out.push(`Debug statements: ${a.debug.length}${redactValues ? ' (contents not sent)' : ''}`);
    if (!redactValues)
      for (const d of a.debug.slice(0, 10))
        out.push(`- line ${d.line ?? '?'}: ${String(d.message).slice(0, 300)}`);
  }
  return out.join('\n');
}

// ---------- Requests ----------

const SOQL_SCHEMA = {
  type: 'object',
  properties: {
    soql: { type: 'string', description: 'One SOQL query, no trailing semicolon' },
    explanation: { type: 'string', description: 'One or two sentences on what the query returns' },
  },
  required: ['soql', 'explanation'],
  additionalProperties: false,
};

/** Natural language → SOQL, grounded in the describes of the chosen objects. */
export function buildSoqlRequest({ question, describes, model = DEFAULT_AI_MODEL }) {
  return {
    model,
    max_tokens: 4000,
    output_config: { effort: 'medium', format: { type: 'json_schema', schema: SOQL_SCHEMA } },
    system:
      'You write Salesforce SOQL. Use only the objects, fields and relationships listed in the schema; if the question needs something that is not there, say so in the explanation and return the closest valid query. Prefer selective filters and include a LIMIT unless the user asks for all rows. Use relationship names (not field names) for parent fields and child subqueries. Return one query.',
    messages: [
      {
        role: 'user',
        content: `Schema:\n${describes.map(d => compactDescribe(d)).join('\n\n')}\n\nQuestion: ${question}`,
      },
    ],
  };
}

/** Explain an Apex debug log from the analyzer's summary. */
export function buildLogExplainRequest({
  analysis,
  redactValues = true,
  model = DEFAULT_AI_MODEL,
}) {
  return {
    model,
    max_tokens: 8000,
    output_config: { effort: 'medium' },
    system:
      'You are a Salesforce performance and debugging expert. You get a summary of an Apex debug log produced by a log analyzer (not the raw log). Explain what went wrong or what is slow, the likely cause, and concrete fixes (for example bulkifying SOQL in loops, selective queries, avoiding recursion). Be brief and specific; refer to line numbers when given. Use short Markdown sections. Values shown as <value>, <id> or <number> were redacted on purpose.',
    messages: [
      {
        role: 'user',
        content: `Debug log summary:\n${summarizeAnalysis(analysis, { redactValues })}`,
      },
    ],
  };
}

/** Generate an Apex test class for a class's source. */
export function buildApexTestRequest({
  className,
  body,
  uncoveredLines = [],
  model = DEFAULT_AI_MODEL,
}) {
  const coverage = uncoveredLines.length
    ? `\nLines not covered today: ${uncoveredLines.join(', ')}`
    : '';
  return {
    model,
    max_tokens: 16000,
    output_config: { effort: 'high' },
    system:
      'You write Apex unit tests. Produce one complete @isTest class that covers the given class, aiming for the uncovered lines first. Create all test data inside the test (no SeeAllData), use Test.startTest/stopTest around the code under test, assert outcomes with System.assertEquals and clear messages, and mock callouts with HttpCalloutMock when needed. Reply with only the Apex code in one ```apex block, then at most three short notes.',
    messages: [
      { role: 'user', content: `Class ${className}:${coverage}\n\n\`\`\`apex\n${body}\n\`\`\`` },
    ],
  };
}

/**
 * Review Apex source against Salesforce best practices. The reply is JSON so findings can
 * be listed by line. With `redactValues`, string literals, Ids and emails are replaced first.
 */
export function buildApexReviewRequest({
  name,
  body,
  redactValues = true,
  model = DEFAULT_AI_MODEL,
}) {
  const source = redactValues ? redact(body) : body;
  return {
    model,
    max_tokens: 12000,
    output_config: { effort: 'high' },
    system:
      'You review Salesforce Apex for problems that matter in production: SOQL or DML inside loops, non-bulkified triggers, missing CRUD/FLS or sharing checks (with sharing, WITH USER_MODE, Security.stripInaccessible), SOQL injection from string concatenation, hard-coded Ids or URLs, unhandled exceptions, callouts without timeouts, and governor-limit risks. Ignore style nits. Reply with only JSON: {"summary": string, "findings": [{"line": number|null, "severity": "high"|"medium"|"low", "rule": string, "message": string, "fix": string}]}, most severe first, at most 25 findings. Values shown as <value>, <id> or <email> were redacted on purpose.',
    messages: [{ role: 'user', content: `${name}:\n\n\`\`\`apex\n${source}\n\`\`\`` }],
  };
}

/** Parse the review reply; tolerates a fenced JSON block. */
export function parseReview(text) {
  const raw = /```(?:json)?\s*\n([\s\S]*?)```/i.exec(text || '')?.[1] ?? text ?? '';
  try {
    const j = JSON.parse(String(raw).trim());
    const order = { high: 0, medium: 1, low: 2 };
    return {
      summary: String(j.summary || ''),
      findings: (Array.isArray(j.findings) ? j.findings : [])
        .map(f => ({
          line: Number.isFinite(f.line) ? f.line : null,
          severity: order[f.severity] !== undefined ? f.severity : 'low',
          rule: String(f.rule || ''),
          message: String(f.message || ''),
          fix: String(f.fix || ''),
        }))
        .sort((a, b) => order[a.severity] - order[b.severity]),
    };
  } catch {
    return null;
  }
}

/** Approximate size of a request, for the preview (about 4 characters per token). */
export function approxTokens(request) {
  return Math.ceil(
    JSON.stringify({ system: request.system, messages: request.messages }).length / 4
  );
}

/** First ```apex fenced block in a reply, or the whole reply. */
export function extractCode(text, lang = 'apex') {
  const m = new RegExp('```(?:' + lang + ')?\\s*\\n([\\s\\S]*?)```', 'i').exec(text || '');
  return m ? m[1].trim() : String(text || '').trim();
}

// ---------- Call ----------

export class AiRefusalError extends Error {}

/**
 * Send a request with the official SDK (loaded only when the feature is used).
 * Refusals: opts into server-side fallback where the model supports it, and reports a
 * refusal that the whole chain declined.
 * @returns {Promise<{text: string, json: any, model: string, usage: object}>}
 */
export async function callClaude({ apiKey, request, signal }) {
  if (!apiKey) throw new Error('Add your Anthropic API key in Settings → AI assistant.');
  const { default: Anthropic } = await import('@anthropic-ai/sdk');
  // The key belongs to the user and stays in this browser; the SDK needs this flag to run
  // outside a server.
  const client = new Anthropic({ apiKey, dangerouslyAllowBrowser: true });
  const params = FALLBACK_MODELS.has(request.model)
    ? { ...request, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' }
    : request;
  const message = await client.beta.messages.stream(params, { signal }).finalMessage();
  if (message.stop_reason === 'refusal') {
    throw new AiRefusalError(
      message.stop_details?.explanation || 'Claude declined this request. Try rephrasing it.'
    );
  }
  const text = message.content
    .filter(b => b.type === 'text')
    .map(b => b.text)
    .join('');
  let json = null;
  if (request.output_config?.format) {
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
  }
  if (message.stop_reason === 'max_tokens' && !json) {
    throw new Error('The answer was cut off (it hit the length limit). Try a narrower request.');
  }
  return { text, json, model: message.model, usage: message.usage };
}

/** User-facing message for an SDK or network error. */
export async function describeAiError(e) {
  if (e instanceof AiRefusalError) return e.message;
  const { default: Anthropic } = await import('@anthropic-ai/sdk');
  if (e instanceof Anthropic.AuthenticationError)
    return 'Anthropic rejected the API key. Check it in Settings → AI assistant.';
  if (e instanceof Anthropic.PermissionDeniedError)
    return "This API key isn't allowed to use that model.";
  if (e instanceof Anthropic.RateLimitError)
    return 'Rate limited by Anthropic. Wait a moment and try again.';
  if (e instanceof Anthropic.BadRequestError)
    return `Anthropic couldn't process the request: ${e.message}`;
  if (e instanceof Anthropic.APIConnectionError)
    return "Couldn't reach api.anthropic.com. Check your connection.";
  if (e instanceof Anthropic.APIUserAbortError || e?.name === 'AbortError') return 'Cancelled.';
  if (e instanceof Anthropic.APIError) return `Anthropic error ${e.status ?? ''}: ${e.message}`;
  return e?.message || String(e);
}
