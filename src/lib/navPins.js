// @ts-check
// Pinned sidebar sections and the Alt+digit shortcuts that follow them (pure, unit-tested).
//
// Shortcuts used to follow list position, so daily jobs (Apex Tests, Security, Code search)
// had no key while rarer ones did. Now Alt+1…9 map to the pinned sections in order, and
// Alt+0 is always Settings. The section list itself never changes order.

/** The map before pins existed: Alt+1…9 in the old order. "Undo" restores exactly this. */
export const LEGACY_PINS = [
  'query',
  'import',
  'saved',
  'rest',
  'logs',
  'metadata',
  'users',
  'orgs',
  'changes',
];

/** Persona presets choose the default pins only; every section stays reachable. */
export const PRESETS = {
  developer: {
    label: 'I mostly write code',
    sub: 'Apex, LWC, logs and tests',
    pins: ['query', 'logs', 'tests', 'code', 'rest', 'metadata', 'schema', 'saved', 'orgs'],
    starters: 'developer',
  },
  admin: {
    label: 'I manage orgs and data',
    sub: 'Imports, users, access and flows',
    pins: ['query', 'orgs', 'import', 'security', 'users', 'flows', 'saved', 'limits', 'changes'],
    starters: 'admin',
  },
  release: {
    label: 'I ship releases',
    sub: 'Compare, deploy and run tests',
    pins: ['metadata', 'tests', 'release', 'changes', 'query', 'logs', 'code', 'orgs', 'limits'],
    starters: 'developer',
  },
};

/** Default for existing users who never chose: the daily jobs of all three personas. */
export const DEFAULT_PINS = [
  'query',
  'logs',
  'tests',
  'code',
  'metadata',
  'import',
  'security',
  'orgs',
  'saved',
];

export const MAX_PINS = 9;

/**
 * Keeps known ids, drops duplicates, caps at nine.
 * @param {unknown} pins
 * @param {string[]} validIds
 * @returns {string[]}
 */
export function normalizePins(pins, validIds) {
  if (!Array.isArray(pins)) return DEFAULT_PINS.filter(id => validIds.includes(id));
  const out = [];
  for (const id of pins) {
    if (typeof id === 'string' && validIds.includes(id) && !out.includes(id)) out.push(id);
    if (out.length === MAX_PINS) break;
  }
  return out;
}

/**
 * Section id → Alt digit.
 * @param {string[]} pins
 * @returns {Record<string, string>}
 */
export function shortcutMap(pins) {
  /** @type {Record<string, string>} */
  const map = {};
  pins.slice(0, MAX_PINS).forEach((id, i) => {
    map[id] = String(i + 1);
  });
  if (!map.settings) map.settings = '0';
  return map;
}

/**
 * Section id for an Alt digit, or null.
 * @param {string[]} pins
 * @param {string} digit
 */
export function sectionForDigit(pins, digit) {
  if (digit === '0') return 'settings';
  const i = Number(digit) - 1;
  return pins[i] || null;
}

/**
 * Pins or unpins one section. Pinning past nine is refused (returns the list unchanged).
 * @param {string[]} pins
 * @param {string} id
 */
export function togglePin(pins, id) {
  if (pins.includes(id)) return pins.filter(p => p !== id);
  if (pins.length >= MAX_PINS) return pins;
  return [...pins, id];
}

/**
 * Moves a pinned section up (-1) or down (+1).
 * @param {string[]} pins
 * @param {string} id
 * @param {number} delta
 */
export function movePin(pins, id, delta) {
  const i = pins.indexOf(id);
  const j = i + delta;
  if (i < 0 || j < 0 || j >= pins.length) return pins;
  const next = [...pins];
  [next[i], next[j]] = [next[j], next[i]];
  return next;
}
