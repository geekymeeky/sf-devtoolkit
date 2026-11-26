// Ranking for the in-page command palette (pure, unit-tested). Scores each item against
// the query: whole-label prefix beats word-start, which beats substring, which beats an
// in-order subsequence; keywords and the secondary line count for a little.

const norm = s => String(s || '').toLowerCase();

/** Score one text against one term (0 = no match). */
export function scoreText(text, term) {
  const t = norm(text);
  if (!term) return 1;
  if (t === term) return 100;
  if (t.startsWith(term)) return 80 - Math.min(20, t.length - term.length) / 2;
  const words = String(text || '')
    .split(/[\s_.\-/()]+|(?<=[a-z])(?=[A-Z])/)
    .map(norm);
  if (words.some(w => w.startsWith(term))) return 60;
  // Initials: "psg" matches "Permission Set Groups".
  const initials = words
    .filter(Boolean)
    .map(w => w[0])
    .join('');
  if (term.length >= 2 && initials.startsWith(term)) return 55;
  const i = t.indexOf(term);
  if (i >= 0) return 40 - Math.min(10, i);
  // Subsequence: every character in order.
  let pos = -1;
  let gaps = 0;
  for (const ch of term) {
    const next = t.indexOf(ch, pos + 1);
    if (next < 0) return 0;
    gaps += next - pos - 1;
    pos = next;
  }
  return Math.max(1, 20 - gaps);
}

const KIND_BOOST = {
  recent: 6,
  field: 4,
  object: 3,
  setup: 2,
  apex: 1,
  flow: 1,
  user: 0,
  action: 5,
};

/** Score an item against a multi-word query (every word must match something). */
export function scoreItem(item, query) {
  const terms = norm(query).split(/\s+/).filter(Boolean);
  if (!terms.length) return 1 + (KIND_BOOST[item.kind] || 0);
  let total = 0;
  for (const term of terms) {
    const s = Math.max(
      scoreText(item.label, term),
      scoreText(item.name, term) * 0.95,
      scoreText(item.keywords, term) * 0.6,
      scoreText(item.sub, term) * 0.5
    );
    if (!s) return 0;
    total += s;
  }
  return total / terms.length + (KIND_BOOST[item.kind] || 0);
}

/** Best `limit` items for the query, stable for ties. */
export function rankItems(items, query, limit = 30) {
  return items
    .map((item, i) => ({ item, i, s: scoreItem(item, query) }))
    .filter(r => r.s > 0)
    .sort((a, b) => b.s - a.s || a.i - b.i)
    .slice(0, limit)
    .map(r => r.item);
}

/** A typed prefix narrows the sources: "f:", "a:", "u:", "s:", "o:". */
export function parseScope(query) {
  const m = /^([faous]):\s*(.*)$/i.exec(query || '');
  if (!m) return { scope: null, query: query || '' };
  const scope = { f: 'field', a: 'apex', o: 'object', u: 'user', s: 'setup' }[m[1].toLowerCase()];
  return { scope, query: m[2] };
}
