// src/lib/logAnalyzer.js
// Parses an Apex debug log into something you can reason about: a timeline of code
// units / methods / SOQL / DML, governor-limit usage, errors, debug statements, and
// query hotspots (including repeated queries, the usual sign of SOQL in a loop).
//
// Log lines look like:  12:00:00.123 (123456789)|EVENT_NAME|[line]|details...

const LINE = /^(\d{2}:\d{2}:\d{2}\.\d+) \((\d+)\)\|([A-Z_]+)(?:\|(.*))?$/;

const OPEN = {
  CODE_UNIT_STARTED: { close: 'CODE_UNIT_FINISHED', kind: 'unit' },
  METHOD_ENTRY: { close: 'METHOD_EXIT', kind: 'method' },
  CONSTRUCTOR_ENTRY: { close: 'CONSTRUCTOR_EXIT', kind: 'method' },
  SOQL_EXECUTE_BEGIN: { close: 'SOQL_EXECUTE_END', kind: 'soql' },
  SOSL_EXECUTE_BEGIN: { close: 'SOSL_EXECUTE_END', kind: 'soql' },
  DML_BEGIN: { close: 'DML_END', kind: 'dml' },
  CALLOUT_REQUEST: { close: 'CALLOUT_RESPONSE', kind: 'callout' },
  FLOW_START_INTERVIEW_BEGIN: { close: 'FLOW_START_INTERVIEW_END', kind: 'flow' },
  VALIDATION_RULE: { close: 'VALIDATION_PASS', kind: 'validation' },
};
const CLOSERS = Object.fromEntries(Object.entries(OPEN).map(([k, v]) => [v.close, k]));

/** "[12]" -> "12"; anything else (e.g. FATAL_ERROR's message) -> null */
const lineRef = p => {
  const m = /^\[(\d+|EXTERNAL)\]$/.exec(p || '');
  return m && m[1] !== 'EXTERNAL' ? m[1] : null;
};

const LIMIT_LINE = /^\s*(Number of [^:]+|Maximum [^:]+):\s*(\d+)\s+out of\s+(\d+)/;

function label(event, parts) {
  // parts: [lineRef, ...details]
  const detail = parts.slice(1).join('|');
  switch (event) {
    case 'CODE_UNIT_STARTED':
      return parts[parts.length - 1] || detail;
    case 'METHOD_ENTRY':
    case 'CONSTRUCTOR_ENTRY':
      return parts[parts.length - 1] || detail;
    case 'SOQL_EXECUTE_BEGIN':
      return (parts.find(p => /^\s*(SELECT|FIND)\b/i.test(p)) || detail).trim();
    case 'DML_BEGIN':
      return parts
        .slice(1)
        .filter(p => /^(Op|Type|Rows):/.test(p))
        .join(' ');
    default:
      return detail;
  }
}

/**
 * The Apex class or trigger a timeline node runs in, from its label, or null.
 * "AccountService.loadAll()" -> "AccountService"; "ns.Svc.run(Id)" -> "Svc";
 * "AccountTrigger on Account trigger event BeforeInsert" -> "AccountTrigger".
 * @param {string} name
 */
export function classOf(name) {
  const m = /([A-Za-z_]\w*)\.[A-Za-z_<][\w<>]*\s*\(/.exec(name || '');
  if (m && m[1] !== 'System') return m[1];
  const t = /^([A-Za-z_]\w*) on \w+ trigger\b/i.exec(name || '');
  return t ? t[1] : null;
}

/**
 * @param {string} text  raw debug log body
 */
export function analyzeLog(text) {
  const lines = String(text || '').split(/\r?\n/);
  const root = { kind: 'root', name: 'Log', start: 0, end: 0, children: [], depth: -1 };
  const stack = [root];
  const soql = [];
  const dml = [];
  const debug = [];
  const errors = [];
  const limits = {}; // name -> { used, max } (max of all namespaces' snapshots)
  let lastNs = 0;
  let firstNs = null;
  let inLimits = false;
  // Nearest enclosing class or trigger, for "open source" links.
  const enclosingClass = () => {
    for (let k = stack.length - 1; k > 0; k--) {
      const n = stack[k];
      if (n.kind === 'method' || n.kind === 'unit') {
        const c = classOf(n.name);
        if (c) return c;
      }
    }
    return null;
  };

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const m = LINE.exec(raw);
    if (!m) {
      if (inLimits) {
        const lm = LIMIT_LINE.exec(raw);
        if (lm) {
          const name = lm[1].trim();
          const used = Number(lm[2]);
          const max = Number(lm[3]);
          if (!limits[name] || used > limits[name].used) limits[name] = { used, max };
        }
      } else if (debug.length && debug[debug.length - 1]._open) {
        debug[debug.length - 1].message += '\n' + raw; // multi-line USER_DEBUG
      }
      continue;
    }
    if (debug.length) delete debug[debug.length - 1]._open;
    const ns = Number(m[2]);
    const event = m[3];
    const parts = (m[4] || '').split('|');
    if (firstNs === null) firstNs = ns;
    lastNs = Math.max(lastNs, ns);
    inLimits = event === 'LIMIT_USAGE_FOR_NS' || (inLimits && event === 'CUMULATIVE_LIMIT_USAGE');
    if (event === 'CUMULATIVE_LIMIT_USAGE_END') inLimits = false;

    if (OPEN[event]) {
      const node = {
        kind: OPEN[event].kind,
        event,
        name: label(event, parts),
        line: lineRef(parts[0]),
        start: ns,
        end: null,
        children: [],
        depth: stack.length - 1,
        logLine: i + 1,
        source: OPEN[event].kind === 'soql' || OPEN[event].kind === 'dml' ? enclosingClass() : null,
      };
      stack[stack.length - 1].children.push(node);
      stack.push(node);
      continue;
    }

    if (CLOSERS[event]) {
      // Pop to the matching opener (tolerates truncated or unbalanced logs).
      const openEvent = CLOSERS[event];
      let idx = stack.length - 1;
      while (idx > 0 && stack[idx].event !== openEvent) idx--;
      if (idx > 0) {
        const node = stack[idx];
        node.end = ns;
        if (node.kind === 'soql') {
          const rows = /Rows:(\d+)/.exec(m[4] || '');
          node.rows = rows ? Number(rows[1]) : null;
          soql.push(node);
        } else if (node.kind === 'dml') {
          dml.push(node);
        }
        stack.length = idx;
      }
      continue;
    }

    if (event === 'USER_DEBUG') {
      debug.push({
        ns,
        line: lineRef(parts[0]),
        level: parts[1] || 'DEBUG',
        message: parts.slice(2).join('|'),
        logLine: i + 1,
        _open: true,
      });
    } else if (event === 'EXCEPTION_THROWN' || event === 'FATAL_ERROR') {
      const ref = lineRef(parts[0]);
      errors.push({
        ns,
        event,
        line: ref,
        message: (ref ? parts.slice(1) : parts).join('|'),
        logLine: i + 1,
        source: enclosingClass(),
      });
    }
  }

  // Close anything left open at the last timestamp.
  const closeOpen = node => {
    if (node.end === null) node.end = lastNs;
    node.children.forEach(closeOpen);
  };
  root.children.forEach(closeOpen);
  root.start = firstNs ?? 0;
  root.end = lastNs;

  const dur = n => Math.max(0, (n.end ?? lastNs) - n.start);
  const toMs = ns => Math.round(ns / 1e4) / 100;

  // Repeated queries: same text (ignoring bind values) executed many times.
  const norm = q =>
    q
      .replace(/'[^']*'/g, '?')
      .replace(/\b\d+\b/g, '?')
      .replace(/\s+/g, ' ')
      .trim();
  const groups = new Map();
  for (const q of soql) {
    const key = norm(q.name);
    const g = groups.get(key) || { query: key, count: 0, totalMs: 0, rows: 0, lines: new Set() };
    g.count++;
    g.totalMs += toMs(dur(q));
    g.rows += q.rows || 0;
    if (q.line) g.lines.add(q.line);
    groups.set(key, g);
  }
  const repeated = [...groups.values()]
    .filter(g => g.count > 1)
    .map(g => ({ ...g, totalMs: Math.round(g.totalMs * 100) / 100, lines: [...g.lines] }))
    .sort((a, b) => b.count - a.count);

  return {
    durationMs: toMs(lastNs - (firstNs ?? 0)),
    timeline: root,
    soql: soql
      .map(q => ({
        query: q.name,
        ms: toMs(dur(q)),
        rows: q.rows,
        line: q.line,
        source: q.source,
        logLine: q.logLine,
      }))
      .sort((a, b) => b.ms - a.ms),
    dml: dml.map(d => ({ op: d.name, ms: toMs(dur(d)), line: d.line, logLine: d.logLine })),
    repeated,
    debug: debug.map(({ _open, ...d }) => ({ ...d, atMs: toMs(d.ns - (firstNs ?? 0)) })),
    errors: errors.map(e => ({ ...e, atMs: toMs(e.ns - (firstNs ?? 0)) })),
    limits,
    counts: { soql: soql.length, dml: dml.length, debug: debug.length, errors: errors.length },
  };
}

/** Flattens the timeline into bars for a flame chart, skipping slivers under minMs. */
export function flameBars(timeline, { minFraction = 0.002 } = {}) {
  const total = Math.max(1, timeline.end - timeline.start);
  const bars = [];
  const walk = node => {
    for (const c of node.children) {
      const width = (c.end - c.start) / total;
      if (width >= minFraction) {
        bars.push({
          kind: c.kind,
          name: c.name,
          depth: c.depth,
          left: (c.start - timeline.start) / total,
          width,
          ms: Math.round((c.end - c.start) / 1e4) / 100,
          logLine: c.logLine,
        });
      }
      walk(c);
    }
  };
  walk(timeline);
  return bars;
}
