// @ts-check
// Static flow scanner: reads a flow version's metadata (Tooling API `Flow.Metadata`) and
// flags DML and queries inside loops, data and action elements without a fault path,
// hard-coded record Ids, and elements nothing connects to.

/** Element groups in Flow metadata, and what they do. */
const GROUPS = {
  recordLookups: 'query',
  recordCreates: 'dml',
  recordUpdates: 'dml',
  recordDeletes: 'dml',
  actionCalls: 'action',
  apexPluginCalls: 'action',
  subflows: 'subflow',
  assignments: 'logic',
  decisions: 'logic',
  loops: 'loop',
  screens: 'screen',
  waits: 'logic',
  collectionProcessors: 'logic',
  transforms: 'logic',
  customErrors: 'logic',
  orchestratedStages: 'logic',
  steps: 'logic',
};

const FAULTABLE = new Set(['query', 'dml', 'action']);

/** Every element as {name, group, kind, el}. */
export function flowElements(meta) {
  const out = [];
  for (const [group, kind] of Object.entries(GROUPS)) {
    for (const el of meta?.[group] || []) out.push({ name: el.name, group, kind, el });
  }
  return out;
}

/** Outgoing connections of an element: [{to, via}] where via is the connector key. */
export function edges(el) {
  const out = [];
  const add = (c, via) => c?.targetReference && out.push({ to: c.targetReference, via });
  add(el.connector, 'connector');
  add(el.faultConnector, 'fault');
  add(el.defaultConnector, 'default');
  add(el.nextValueConnector, 'next');
  add(el.noMoreValuesConnector, 'done');
  for (const r of el.rules || []) add(r.connector, 'rule');
  for (const r of el.waitEvents || []) add(r.connector, 'wait');
  for (const r of el.scheduledPaths || []) add(r.connector, 'scheduled');
  return out;
}

const startTargets = meta => {
  const out = [];
  if (meta?.startElementReference) out.push(meta.startElementReference);
  if (meta?.start) out.push(...edges(meta.start).map(e => e.to));
  return out;
};

const ID_RE = /^[a-zA-Z0-9]{15}(?:[a-zA-Z0-9]{3})?$/;
/** A string that looks like a Salesforce record Id (letters, digits and a run of zeros). */
export const looksLikeRecordId = v =>
  typeof v === 'string' && ID_RE.test(v) && /\d/.test(v) && /[a-zA-Z]/.test(v) && /0{3,}/.test(v);

function findIds(node, path, out) {
  if (node == null) return;
  if (typeof node === 'string') {
    if (looksLikeRecordId(node)) out.push({ path, value: node });
    return;
  }
  if (Array.isArray(node)) node.forEach((n, i) => findIds(n, `${path}[${i}]`, out));
  else if (typeof node === 'object')
    for (const [k, v] of Object.entries(node)) findIds(v, path ? `${path}.${k}` : k, out);
}

/**
 * Scan flow metadata.
 * @returns {{rule: string, severity: 'high'|'medium'|'low', element: string|null, message: string}[]}
 */
export function scanFlow(meta) {
  /** @type {{rule: string, severity: 'high'|'medium'|'low', element: string|null, message: string}[]} */
  const findings = [];
  const els = flowElements(meta);
  const byName = new Map(els.map(e => [e.name, e]));

  // 1. Queries, DML and actions inside loops: walk each loop's body until it comes back.
  for (const loop of els.filter(e => e.kind === 'loop')) {
    const body = loop.el.nextValueConnector?.targetReference;
    const seen = new Set();
    const stack = body ? [body] : [];
    while (stack.length) {
      const name = stack.pop();
      if (name === loop.name || seen.has(name)) continue;
      seen.add(name);
      const e = byName.get(name);
      if (!e) continue;
      if (e.kind === 'query' || e.kind === 'dml') {
        findings.push({
          rule: e.kind === 'dml' ? 'dml-in-loop' : 'query-in-loop',
          severity: 'high',
          element: e.name,
          message: `${e.kind === 'dml' ? 'Data change' : 'Get Records'} "${e.name}" runs once per item of loop "${loop.name}". Collect records in the loop and run one element after it.`,
        });
      } else if (e.kind === 'action' || e.kind === 'subflow') {
        findings.push({
          rule: 'action-in-loop',
          severity: 'medium',
          element: e.name,
          message: `"${e.name}" runs once per item of loop "${loop.name}"; check it is bulk-safe.`,
        });
      }
      // A nested loop's "done" path continues the outer body; its own body is scanned separately.
      for (const ed of edges(e.el)) if (ed.via !== 'fault') stack.push(ed.to);
    }
  }

  // 2. Missing fault paths.
  for (const e of els) {
    if (FAULTABLE.has(e.kind) && !e.el.faultConnector?.targetReference) {
      findings.push({
        rule: 'missing-fault-path',
        severity: e.kind === 'query' ? 'low' : 'medium',
        element: e.name,
        message: `"${e.name}" has no fault path, so an error stops the flow with a generic message.`,
      });
    }
  }

  // 3. Hard-coded Ids anywhere in the metadata.
  const ids = [];
  findIds(meta, '', ids);
  for (const { path, value } of ids) {
    const top = /^(\w+)\[(\d+)\]/.exec(path);
    const element = top ? meta[top[1]]?.[Number(top[2])]?.name || null : null;
    findings.push({
      rule: 'hard-coded-id',
      severity: 'medium',
      element,
      message: `Hard-coded Id ${value}${element ? ` in "${element}"` : ''}; it will differ between orgs. Look it up or use custom metadata.`,
    });
  }

  // 4. Unreachable elements.
  const reach = new Set();
  const starts = startTargets(meta);
  const stack = [...starts];
  while (stack.length) {
    const n = stack.pop();
    if (reach.has(n)) continue;
    reach.add(n);
    const e = byName.get(n);
    if (e) stack.push(...edges(e.el).map(x => x.to));
  }
  if (starts.length) {
    for (const e of els) {
      if (!reach.has(e.name)) {
        findings.push({
          rule: 'unreachable',
          severity: 'low',
          element: e.name,
          message: `Nothing connects to "${e.name}", so it never runs.`,
        });
      }
    }
  }

  const order = { high: 0, medium: 1, low: 2 };
  return findings.sort((a, b) => order[a.severity] - order[b.severity]);
}
