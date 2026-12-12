// Local usage counts, so people can show us what they use without any telemetry.
//
// Only counts of fixed ids from USAGE_IDS are kept: no labels, org names, queries,
// records, Ids or timestamps per event. They stay in chrome.storage.local on this device
// and nothing sends them anywhere. The ? sheet shows the summary in full before it can be
// copied, and has a button to clear it. "Wipe everything" removes it with the rest.

export const USAGE_KEY = 'usageCounts';

const SECTIONS = [
  'query',
  'saved',
  'import',
  'logs',
  'tests',
  'code',
  'metadata',
  'schema',
  'flows',
  'rest',
  'security',
  'users',
  'orgs',
  'limits',
  'changes',
  'events',
  'settings',
];

const PALETTE = [
  'continue-log',
  'recent-query',
  'recent-record',
  'switch-org',
  'go-to',
  'launch-org',
  'launch-incognito',
  'copy-instance-url',
  'import-template',
  'capture-sessions',
  'toggle-theme',
  'toggle-density',
  'toggle-sidebar',
  'feedback',
  'docs',
  'shortcuts',
  'lock-vault',
  'clear-cache',
  'object',
  'object-query',
  'record-id',
  'record-search',
];

const PAGE = [
  'search',
  'fields-key',
  'all-fields',
  'copy-id',
  'copy-link',
  'open-in-query',
  'who-can-see',
  'object-manager',
  'api-names',
  'lwc-debug',
  'open-app',
  'debug-logs',
  'result-setup',
  'result-object',
  'result-field',
  'result-recent',
  'result-apex',
  'result-flow',
  'result-user',
];

/** Every id that may be counted. Anything else is ignored. */
export const USAGE_IDS = new Set([
  ...SECTIONS.map(s => `section:${s}`),
  ...PALETTE.map(s => `palette:${s}`),
  ...PAGE.map(s => `page:${s}`),
]);

const GROUPS = [
  ['section:', 'Sections opened'],
  ['palette:', '⌘K commands'],
  ['page:', 'On Salesforce pages'],
];

const today = () => new Date().toISOString().slice(0, 10);

/** Pure: the stored value with one more use of `id` (unchanged if `id` isn't allowed). */
export function addUse(stored, id) {
  if (!USAGE_IDS.has(id)) return stored;
  const base = stored && typeof stored === 'object' ? stored : {};
  const counts = { ...(base.counts || {}) };
  counts[id] = (counts[id] || 0) + 1;
  return { since: base.since || today(), counts };
}

/** Pure: the text shown and copied. Only allowed ids with a count make it in. */
export function usageSummary(stored, version) {
  const counts = stored?.counts || {};
  const lines = [`SF DevToolkit ${version || ''} usage summary`.replace('  ', ' ')];
  const entries = Object.entries(counts).filter(
    ([id, n]) => USAGE_IDS.has(id) && Number.isInteger(n) && n > 0
  );
  if (!entries.length) {
    lines.push('', 'Nothing counted yet.');
    return lines.join('\n');
  }
  lines.push(`Counted on this device since ${stored.since || 'unknown'}.`);
  for (const [prefix, title] of GROUPS) {
    const rows = entries.filter(([id]) => id.startsWith(prefix)).sort((a, b) => b[1] - a[1]);
    if (!rows.length) continue;
    lines.push('', title);
    for (const [id, n] of rows) lines.push(`  ${id.slice(prefix.length).padEnd(20)} ${n}`);
  }
  return lines.join('\n');
}

const area = () => globalThis.chrome?.storage?.local;

let queue = Promise.resolve();
/** Count one use of `id`. Never throws; ids outside USAGE_IDS are dropped. */
export function countUse(id) {
  if (!USAGE_IDS.has(id) || !area()) return Promise.resolve();
  queue = queue
    .then(
      () =>
        new Promise(resolve =>
          area().get([USAGE_KEY], got => {
            area().set({ [USAGE_KEY]: addUse(got?.[USAGE_KEY], id) }, () => resolve());
          })
        )
    )
    .catch(() => {});
  return queue;
}

export const getUsage = () =>
  new Promise(resolve => {
    if (!area()) return resolve(null);
    area().get([USAGE_KEY], got => resolve(got?.[USAGE_KEY] || null));
  });

export const clearUsage = () =>
  new Promise(resolve => {
    if (!area()) return resolve();
    area().remove([USAGE_KEY], () => resolve());
  });
