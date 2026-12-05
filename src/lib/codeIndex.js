// @ts-check
// Code search: Apex, triggers, Visualforce, Aura and LWC sources indexed per org in
// IndexedDB, refreshed incrementally by LastModifiedDate, searched locally.

/** What gets indexed, and how to read it with the Tooling API. */
export const CODE_SOURCES = [
  {
    type: 'ApexClass',
    label: 'Apex classes',
    soql: 'SELECT Id, Name, Body, LastModifiedDate FROM ApexClass WHERE NamespacePrefix = null',
    toItem: r => ({
      id: r.Id,
      name: r.Name,
      path: `classes/${r.Name}.cls`,
      body: r.Body,
      lang: 'apex',
    }),
  },
  {
    type: 'ApexTrigger',
    label: 'Triggers',
    soql: 'SELECT Id, Name, Body, LastModifiedDate FROM ApexTrigger WHERE NamespacePrefix = null',
    toItem: r => ({
      id: r.Id,
      name: r.Name,
      path: `triggers/${r.Name}.trigger`,
      body: r.Body,
      lang: 'apex',
    }),
  },
  {
    type: 'ApexPage',
    label: 'Visualforce pages',
    soql: 'SELECT Id, Name, Markup, LastModifiedDate FROM ApexPage WHERE NamespacePrefix = null',
    toItem: r => ({
      id: r.Id,
      name: r.Name,
      path: `pages/${r.Name}.page`,
      body: r.Markup,
      lang: 'text',
    }),
  },
  {
    type: 'ApexComponent',
    label: 'Visualforce components',
    soql: 'SELECT Id, Name, Markup, LastModifiedDate FROM ApexComponent WHERE NamespacePrefix = null',
    toItem: r => ({
      id: r.Id,
      name: r.Name,
      path: `components/${r.Name}.component`,
      body: r.Markup,
      lang: 'text',
    }),
  },
  {
    type: 'AuraDefinition',
    label: 'Aura',
    soql: 'SELECT Id, AuraDefinitionBundle.DeveloperName, DefType, Format, Source, LastModifiedDate FROM AuraDefinition WHERE AuraDefinitionBundle.NamespacePrefix = null',
    toItem: r => {
      const bundle = r.AuraDefinitionBundle?.DeveloperName || 'bundle';
      const ext =
        { JS: 'js', XML: 'cmp', CSS: 'css' }[r.Format] || String(r.Format || 'txt').toLowerCase();
      return {
        id: r.Id,
        name: `${bundle} (${String(r.DefType || '').toLowerCase()})`,
        path: `aura/${bundle}/${bundle}${r.DefType && r.DefType !== 'COMPONENT' ? '.' + r.DefType.toLowerCase() : ''}.${ext}`,
        body: r.Source,
        lang: r.Format === 'JS' ? 'apex' : 'text',
      };
    },
  },
  {
    type: 'LightningComponentResource',
    label: 'LWC',
    soql: 'SELECT Id, FilePath, Source, LastModifiedDate FROM LightningComponentResource WHERE LightningComponentBundle.NamespacePrefix = null',
    toItem: r => ({
      id: r.Id,
      name: String(r.FilePath || '')
        .split('/')
        .pop(),
      path: r.FilePath,
      body: r.Source,
      lang: /\.js$/.test(r.FilePath || '') ? 'apex' : 'text',
    }),
  },
];

/** Same query, limited to records changed since `since` (ISO date-time). */
export function incrementalSoql(soql, since) {
  if (!since) return soql;
  return /\bWHERE\b/i.test(soql)
    ? soql.replace(/\bWHERE\b/i, `WHERE LastModifiedDate > ${since} AND`)
    : `${soql} WHERE LastModifiedDate > ${since}`;
}

/** Ids-only query, to notice deleted files. */
export function idsSoql(soql) {
  return soql.replace(/^SELECT\s+[\s\S]+?\s+FROM\s+/i, 'SELECT Id FROM ');
}

/**
 * Build or refresh an index.
 * @param {{items?: object[], indexedAt?: string}|null} prev
 * @param {{query: (soql: string) => Promise<object[]>, onProgress?: (label: string) => void,
 *   now?: Date, sources?: object[]}} opts
 * @returns {Promise<{items: object[], indexedAt: string, errors: {type: string, message: string}[], changed: number}>}
 */
export async function refreshIndex(
  prev,
  { query, onProgress, now = new Date(), sources = CODE_SOURCES }
) {
  const since = prev?.indexedAt || null;
  const byId = new Map((prev?.items || []).map(i => [i.id, i]));
  const errors = [];
  let changed = 0;
  for (const src of sources) {
    onProgress?.(src.label);
    try {
      const rows = await query(incrementalSoql(src.soql, since));
      for (const r of rows) {
        const item = { ...src.toItem(r), type: src.type, lastModified: r.LastModifiedDate };
        item.body = String(item.body ?? '');
        byId.set(item.id, item);
        changed++;
      }
      if (since) {
        // Drop files deleted since the last index.
        const live = new Set((await query(idsSoql(src.soql))).map(r => r.Id));
        for (const [id, item] of byId) if (item.type === src.type && !live.has(id)) byId.delete(id);
      }
    } catch (e) {
      errors.push({ type: src.type, message: e.message || String(e) });
    }
  }
  return {
    items: [...byId.values()].sort((a, b) => a.path.localeCompare(b.path)),
    indexedAt: now.toISOString().replace(/\.\d{3}Z$/, 'Z'),
    errors,
    changed,
  };
}

const escapeRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Search indexed files line by line.
 * @param {object[]} items
 * @param {string} q
 * @param {{regex?: boolean, caseSensitive?: boolean, wholeWord?: boolean, types?: string[],
 *   maxFiles?: number, maxPerFile?: number}} [opts]
 * @returns {{results: {item: object, matches: {line: number, text: string, ranges: [number, number][]}[], total: number}[],
 *   files: number, matches: number, truncated: boolean, error?: string}}
 */
export function searchCode(
  items,
  q,
  {
    regex = false,
    caseSensitive = false,
    wholeWord = false,
    types,
    maxFiles = 200,
    maxPerFile = 20,
  } = {}
) {
  const empty = { results: [], files: 0, matches: 0, truncated: false };
  if (!q) return empty;
  let re;
  try {
    let src = regex ? q : escapeRe(q);
    if (wholeWord) src = `\\b(?:${src})\\b`;
    re = new RegExp(src, caseSensitive ? 'g' : 'gi');
  } catch (e) {
    return { ...empty, error: `Invalid pattern: ${e.message}` };
  }
  const want = types?.length ? new Set(types) : null;
  const results = [];
  let matches = 0;
  let truncated = false;
  for (const item of items) {
    if (want && !want.has(item.type)) continue;
    const lines = item.body.split('\n');
    const found = [];
    let total = 0;
    for (let i = 0; i < lines.length; i++) {
      re.lastIndex = 0;
      /** @type {[number, number][]} */
      const ranges = [];
      let m;
      while ((m = re.exec(lines[i]))) {
        ranges.push([m.index, m.index + Math.max(1, m[0].length)]);
        if (!m[0].length) re.lastIndex++;
        if (ranges.length > 50) break;
      }
      if (ranges.length) {
        total += ranges.length;
        if (found.length < maxPerFile) found.push({ line: i + 1, text: lines[i], ranges });
      }
    }
    if (found.length) {
      matches += total;
      if (results.length >= maxFiles) {
        truncated = true;
        continue;
      }
      results.push({ item, matches: found, total });
    }
  }
  return { results, files: results.length, matches, truncated };
}
