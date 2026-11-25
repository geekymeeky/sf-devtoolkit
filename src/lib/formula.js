// src/lib/formula.js
// Import-mapping formulas. Extensions can't use eval(), so this is a small, safe
// expression language with a real tokenizer and recursive-descent parser.
//
//   Template:  "Hello ${First Name}"           -> string interpolation, no evaluation
//   Formula:   "= ${Price} * 2.5"              -> evaluated expression
//              "= ${Qty} > 100 ? 'High' : 'Low'"
//              "= UPPER(LEFT(${Name}, 3)) + '-' + ${Code}"
//
// Operators (lowest to highest): ?:  ||  &&  == !=  < <= > >=  + -  * / %  unary - !
// `+` adds when both sides are numbers (or numeric strings), otherwise concatenates.
// Variables `${Column}` are substituted as values, never as source text, so a value
// like O'Brien or 3-4 can't break or change the expression.

export class FormulaError extends Error {}

const FUNCTIONS = {
  UPPER: s => String(s ?? '').toUpperCase(),
  LOWER: s => String(s ?? '').toLowerCase(),
  TRIM: s => String(s ?? '').trim(),
  LEN: s => String(s ?? '').length,
  LEFT: (s, n) => String(s ?? '').slice(0, toNum(n)),
  RIGHT: (s, n) => {
    const str = String(s ?? '');
    const k = toNum(n);
    return k <= 0 ? '' : str.slice(-k);
  },
  MID: (s, start, len) => String(s ?? '').substr(toNum(start) - 1, toNum(len)),
  SUBSTITUTE: (s, find, repl) =>
    String(s ?? '')
      .split(String(find))
      .join(String(repl ?? '')),
  CONCAT: (...a) => a.map(v => String(v ?? '')).join(''),
  ROUND: (n, d = 0) => {
    const f = 10 ** toNum(d);
    return Math.round(toNum(n) * f) / f;
  },
  ABS: n => Math.abs(toNum(n)),
  IF: (c, a, b) => (truthy(c) ? a : b),
  ISBLANK: v => v === null || v === undefined || String(v).trim() === '',
  BLANKVALUE: (v, d) => (v === null || v === undefined || String(v).trim() === '' ? d : v),
  TODAY: () => new Date().toISOString().slice(0, 10),
  NOW: () => new Date().toISOString(),
};

const isNumeric = v =>
  typeof v === 'number' || (typeof v === 'string' && v.trim() !== '' && !isNaN(Number(v)));
function toNum(v) {
  if (typeof v === 'number') return v;
  if (typeof v === 'boolean') return v ? 1 : 0;
  const n = Number(String(v ?? '').trim());
  if (isNaN(n)) throw new FormulaError(`"${v}" is not a number`);
  return n;
}
function truthy(v) {
  if (typeof v === 'string') {
    const s = v.trim().toLowerCase();
    return s !== '' && s !== 'false' && s !== '0';
  }
  return !!v;
}

function tokenize(src) {
  const tokens = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (/\s/.test(c)) {
      i++;
      continue;
    }
    if (c === '$' && src[i + 1] === '{') {
      const end = src.indexOf('}', i + 2);
      if (end === -1) throw new FormulaError('Unclosed ${…}');
      tokens.push({ t: 'var', v: src.slice(i + 2, end) });
      i = end + 1;
      continue;
    }
    if (c === '"' || c === "'") {
      let j = i + 1;
      let s = '';
      while (j < src.length && src[j] !== c) {
        if (src[j] === '\\' && j + 1 < src.length) {
          s += src[j + 1];
          j += 2;
        } else s += src[j++];
      }
      if (j >= src.length) throw new FormulaError('Unclosed string');
      tokens.push({ t: 'str', v: s });
      i = j + 1;
      continue;
    }
    const num = /^\d+(\.\d+)?|^\.\d+/.exec(src.slice(i));
    if (num) {
      tokens.push({ t: 'num', v: Number(num[0]) });
      i += num[0].length;
      continue;
    }
    const id = /^[A-Za-z_][A-Za-z0-9_]*/.exec(src.slice(i));
    if (id) {
      tokens.push({ t: 'id', v: id[0] });
      i += id[0].length;
      continue;
    }
    const op = /^(==|!=|<=|>=|&&|\|\||[-+*/%<>!?:(),])/.exec(src.slice(i));
    if (op) {
      tokens.push({ t: 'op', v: op[0] });
      i += op[0].length;
      continue;
    }
    throw new FormulaError(`Unexpected "${c}"`);
  }
  return tokens;
}

/**
 * Evaluate a formula expression (without the leading "=").
 * @param {string} expr
 * @param {(name: string) => any} getVar  value of ${name}; return undefined if unknown
 */
export function evaluateExpression(expr, getVar = () => undefined) {
  const tokens = tokenize(String(expr));
  let pos = 0;
  const peek = () => tokens[pos];
  const isOp = v => peek()?.t === 'op' && peek().v === v;
  const expect = v => {
    if (!isOp(v)) throw new FormulaError(`Expected "${v}"`);
    pos++;
  };

  const ternary = () => {
    const cond = or();
    if (isOp('?')) {
      pos++;
      const a = ternary();
      expect(':');
      const b = ternary();
      return truthy(cond) ? a : b;
    }
    return cond;
  };
  const or = () => {
    let l = and();
    while (isOp('||')) {
      pos++;
      const r = and();
      l = truthy(l) || truthy(r);
    }
    return l;
  };
  const and = () => {
    let l = equality();
    while (isOp('&&')) {
      pos++;
      const r = equality();
      l = truthy(l) && truthy(r);
    }
    return l;
  };
  const eq = (a, b) =>
    isNumeric(a) && isNumeric(b) ? toNum(a) === toNum(b) : String(a ?? '') === String(b ?? '');
  const equality = () => {
    let l = comparison();
    while (isOp('==') || isOp('!=')) {
      const op = tokens[pos++].v;
      const r = comparison();
      l = op === '==' ? eq(l, r) : !eq(l, r);
    }
    return l;
  };
  const comparison = () => {
    let l = additive();
    while (['<', '<=', '>', '>='].some(isOp)) {
      const op = tokens[pos++].v;
      const r = additive();
      const [a, b] = isNumeric(l) && isNumeric(r) ? [toNum(l), toNum(r)] : [String(l), String(r)];
      l = op === '<' ? a < b : op === '<=' ? a <= b : op === '>' ? a > b : a >= b;
    }
    return l;
  };
  const additive = () => {
    let l = multiplicative();
    while (isOp('+') || isOp('-')) {
      const op = tokens[pos++].v;
      const r = multiplicative();
      if (op === '+')
        l = isNumeric(l) && isNumeric(r) ? toNum(l) + toNum(r) : String(l ?? '') + String(r ?? '');
      else l = toNum(l) - toNum(r);
    }
    return l;
  };
  const multiplicative = () => {
    let l = unary();
    while (isOp('*') || isOp('/') || isOp('%')) {
      const op = tokens[pos++].v;
      const r = unary();
      if (op === '/' && toNum(r) === 0) throw new FormulaError('Division by zero');
      l = op === '*' ? toNum(l) * toNum(r) : op === '/' ? toNum(l) / toNum(r) : toNum(l) % toNum(r);
    }
    return l;
  };
  const unary = () => {
    if (isOp('-')) {
      pos++;
      return -toNum(unary());
    }
    if (isOp('!')) {
      pos++;
      return !truthy(unary());
    }
    return primary();
  };
  const primary = () => {
    const tok = peek();
    if (!tok) throw new FormulaError('Unexpected end of formula');
    pos++;
    if (tok.t === 'num' || tok.t === 'str') return tok.v;
    if (tok.t === 'var') {
      const v = getVar(tok.v);
      if (v === undefined) throw new FormulaError(`Unknown column "${tok.v}"`);
      return v;
    }
    if (tok.t === 'op' && tok.v === '(') {
      const v = ternary();
      expect(')');
      return v;
    }
    if (tok.t === 'id') {
      const name = tok.v.toUpperCase();
      if (name === 'TRUE') return true;
      if (name === 'FALSE') return false;
      if (name === 'NULL') return null;
      const fn = FUNCTIONS[name];
      if (!fn) throw new FormulaError(`Unknown function ${tok.v}()`);
      expect('(');
      const args = [];
      if (!isOp(')')) {
        args.push(ternary());
        while (isOp(',')) {
          pos++;
          args.push(ternary());
        }
      }
      expect(')');
      return fn(...args);
    }
    throw new FormulaError(`Unexpected "${tok.v}"`);
  };

  const result = ternary();
  if (pos < tokens.length) throw new FormulaError(`Unexpected "${tokens[pos].v}"`);
  return result;
}

/**
 * Evaluate an import mapping value: "=…" is a formula, anything else is a template
 * where ${Column} is replaced with the cell value.
 * Returns "#ERROR: …" instead of throwing, so one bad row doesn't stop a preview.
 */
export function evaluateFormula(formula, getVar) {
  const src = String(formula ?? '');
  try {
    if (src.trim().startsWith('=')) {
      const v = evaluateExpression(src.trim().slice(1), getVar);
      return v === null || v === undefined ? '' : typeof v === 'boolean' ? String(v) : v;
    }
    return src.replace(/\$\{([^}]+)\}/g, (m, name) => {
      const v = getVar(name);
      return v === undefined ? m : String(v ?? '');
    });
  } catch (err) {
    return `#ERROR: ${err.message}`;
  }
}

export const FORMULA_FUNCTIONS = Object.keys(FUNCTIONS);
