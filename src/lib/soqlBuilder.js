// @ts-check
// Visual query builder model: parse a simple SOQL statement into object, fields,
// AND-ed filters, ordering and limit, and print it back. Anything the builder can't
// show faithfully (subqueries, functions, OR, GROUP BY, …) parses to null with a reason,
// and the text stays the source of truth.

/** Mask string literals and parenthesized text so keywords inside them are ignored. */
function mask(src) {
  let out = '';
  let depth = 0;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (c === "'") {
      let j = i + 1;
      while (j < src.length && src[j] !== "'") j += src[j] === '\\' ? 2 : 1;
      out +=
        "'" +
        '_'.repeat(Math.max(0, Math.min(j, src.length) - i - 1)) +
        (j < src.length ? "'" : '');
      i = j;
      continue;
    }
    if (c === '(') depth++;
    out += depth > 0 ? (c === '(' || c === ')' ? c : '_') : c;
    if (c === ')') depth = Math.max(0, depth - 1);
  }
  return out;
}

function stripComments(src) {
  return src.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/--[^\n]*/g, ' ');
}

const OPS = ['NOT IN', 'IN', 'LIKE', '!=', '<>', '<=', '>=', '=', '<', '>'];
export const BUILDER_OPS = ['=', '!=', '<', '<=', '>', '>=', 'LIKE', 'IN', 'NOT IN'];

/**
 * @returns {{model: {object: string, fields: string[], where: {field: string, op: string,
 *   value: string}[], orderBy: {field: string, dir: 'ASC'|'DESC'}[], limit: number|null} | null,
 *   reason?: string}}
 */
export function parseSoql(text) {
  const src = stripComments(String(text || ''))
    .trim()
    .replace(/;\s*$/, '');
  if (!src) return { model: { object: '', fields: [], where: [], orderBy: [], limit: null } };
  const m = mask(src);
  /** @type {[RegExp, string][]} */
  const unsupported = [
    [/\bGROUP\s+BY\b/i, 'GROUP BY'],
    [/\bHAVING\b/i, 'HAVING'],
    [/\bOFFSET\b/i, 'OFFSET'],
    [/\bTYPEOF\b/i, 'TYPEOF'],
    [/\bWITH\b/i, 'WITH'],
    [/\bFOR\s+(VIEW|REFERENCE|UPDATE)\b/i, 'FOR …'],
    [/\bUSING\s+SCOPE\b/i, 'USING SCOPE'],
    [/\bOR\b/i, 'OR'],
    [/\bNOT\s*\(/i, 'NOT (…)'],
  ];
  for (const [re, label] of unsupported) if (re.test(m)) return { model: null, reason: label };
  const head = /^SELECT\s+([\s\S]+?)\s+FROM\s+([A-Za-z_][A-Za-z0-9_]*)\b/i.exec(m);
  if (!head) {
    if (/^FIND\b/i.test(m)) return { model: null, reason: 'SOSL' };
    return { model: null, reason: 'not a SELECT … FROM …' };
  }
  const fieldsText = src.slice(
    head.index + head[0].indexOf(head[1]),
    head.index + head[0].indexOf(head[1]) + head[1].length
  );
  if (/\(/.test(head[1])) return { model: null, reason: 'subqueries or functions in SELECT' };
  const fields = fieldsText
    .split(',')
    .map(s => s.trim())
    .filter(Boolean);
  if (fields.some(f => !/^[A-Za-z_][A-Za-z0-9_.]*$/.test(f))) {
    return { model: null, reason: 'aliases or expressions in SELECT' };
  }
  const object = head[2];
  let rest = src.slice(head[0].length);
  let restMasked = m.slice(head[0].length);

  const take = re => {
    const hit = re.exec(restMasked);
    if (!hit) return null;
    const value = rest.slice(hit.index + hit[0].length);
    const valueMasked = restMasked.slice(hit.index + hit[0].length);
    rest = rest.slice(0, hit.index);
    restMasked = restMasked.slice(0, hit.index);
    return { value: value.trim(), masked: valueMasked.trim() };
  };
  const limitPart = take(/\bLIMIT\s+/i);
  const orderPart = take(/\bORDER\s+BY\s+/i);
  const wherePart = take(/\bWHERE\s+/i);
  if (rest.trim()) return { model: null, reason: `unexpected "${rest.trim().slice(0, 20)}"` };

  let limit = null;
  if (limitPart) {
    if (!/^\d+$/.test(limitPart.value))
      return { model: null, reason: 'LIMIT that is not a number' };
    limit = Number(limitPart.value);
  }

  /** @type {{field: string, dir: 'ASC'|'DESC'}[]} */
  const orderBy = [];
  if (orderPart) {
    for (const piece of orderPart.value.split(',')) {
      const o = /^([A-Za-z_][A-Za-z0-9_.]*)(?:\s+(ASC|DESC))?$/i.exec(piece.trim());
      if (!o) return { model: null, reason: 'NULLS FIRST/LAST or expressions in ORDER BY' };
      orderBy.push({
        field: o[1],
        dir: /** @type {'ASC'|'DESC'} */ ((o[2] || 'ASC').toUpperCase()),
      });
    }
  }

  const where = [];
  if (wherePart) {
    // Split on top-level AND (masked text keeps positions aligned with the original).
    const parts = [];
    let last = 0;
    const re = /\s+AND\s+/gi;
    let hit;
    while ((hit = re.exec(wherePart.masked))) {
      parts.push(wherePart.value.slice(last, hit.index));
      last = hit.index + hit[0].length;
    }
    parts.push(wherePart.value.slice(last));
    for (const p of parts) {
      const cond = parseCondition(p.trim());
      if (!cond)
        return {
          model: null,
          reason: `a filter the builder can't show: "${p.trim().slice(0, 30)}"`,
        };
      where.push(cond);
    }
  }
  return { model: { object, fields, where, orderBy, limit } };
}

function parseCondition(text) {
  const f = /^([A-Za-z_][A-Za-z0-9_.]*)\s*/.exec(text);
  if (!f) return null;
  const after = text.slice(f[0].length);
  for (const op of OPS) {
    const re = new RegExp(`^${op.replace(/ /g, '\\s+')}${/[A-Z]$/.test(op) ? '\\b' : ''}\\s*`, 'i');
    const hit = re.exec(after);
    if (hit) {
      const value = after.slice(hit[0].length).trim();
      if (!value) return null;
      return { field: f[1], op: op === '<>' ? '!=' : op, value };
    }
  }
  return null;
}

/** Print a model as formatted SOQL. */
export function buildSoql(model) {
  if (!model?.object) return '';
  const fields = model.fields?.length ? model.fields : ['Id'];
  const lines = [`SELECT ${fields.join(', ')}`, `FROM ${model.object}`];
  const where = (model.where || []).filter(w => w.field && w.op && String(w.value ?? '').trim());
  where.forEach((w, i) =>
    lines.push(`${i ? '  AND' : 'WHERE'} ${w.field} ${w.op} ${String(w.value).trim()}`)
  );
  const order = (model.orderBy || []).filter(o => o.field);
  if (order.length)
    lines.push(
      `ORDER BY ${order.map(o => `${o.field}${o.dir === 'DESC' ? ' DESC' : ''}`).join(', ')}`
    );
  if (model.limit) lines.push(`LIMIT ${model.limit}`);
  return lines.join('\n');
}

/** Literal for a filter value typed in the builder (keeps literals the user already wrote). */
export function filterLiteral(value, field) {
  const v = String(value ?? '').trim();
  if (!v) return v;
  if (/^'.*'$/.test(v) || /^\(.*\)$/.test(v)) return v;
  const t = field?.type;
  const numeric = ['int', 'double', 'currency', 'percent', 'long'].includes(t);
  if (/^(true|false|null)$/i.test(v)) return v.toLowerCase();
  if (numeric && /^-?\d+(\.\d+)?$/.test(v)) return v;
  if ((t === 'date' || t === 'datetime') && /^[A-Z0-9_:+\-.T]+$/i.test(v) && !/\s/.test(v))
    return v;
  return `'${v.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
}
