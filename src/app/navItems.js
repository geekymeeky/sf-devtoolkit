// @ts-check
// The sidebar: nine sections, in a fixed order, the same for everyone. Alt+1…9 follow this
// order and Alt+0 opens Settings. A section can hold several views (each its own route,
// so old links like #/users or #/schema keep working); they show as tabs in the top bar.
// Routes outside the sidebar are reached from the top bar, the sidebar footer or ⌘K.

/**
 * @typedef {{ id: string, label: string, keywords?: string }} View
 * @typedef {{ id: string, label: string, icon: string, section: string, keywords?: string,
 *   views?: View[] }} NavItem
 */

/** @type {NavItem[]} */
export const NAV_ITEMS = [
  {
    id: 'query',
    label: 'Query',
    icon: 'database',
    section: 'Data',
    keywords: 'soql sosl',
    views: [
      { id: 'query', label: 'Editor' },
      { id: 'saved', label: 'Saved & history', keywords: 'saved queries history' },
    ],
  },
  { id: 'import', label: 'Import', icon: 'upload', section: 'Data', keywords: 'data loader bulk' },
  { id: 'logs', label: 'Debug Logs', icon: 'terminal', section: 'Develop' },
  { id: 'tests', label: 'Apex Tests', icon: 'flask', section: 'Develop', keywords: 'coverage' },
  { id: 'code', label: 'Code search', icon: 'search', section: 'Develop', keywords: 'apex lwc' },
  {
    id: 'metadata',
    label: 'Metadata',
    icon: 'layers',
    section: 'Develop',
    keywords: 'package.xml deploy compare',
    views: [
      { id: 'metadata', label: 'Components' },
      { id: 'schema', label: 'Relationships', keywords: 'schema lookups master-detail' },
      { id: 'flows', label: 'Flows', keywords: 'flow versions interviews' },
    ],
  },
  { id: 'rest', label: 'REST Explorer', icon: 'globe', section: 'Develop', keywords: 'apex' },
  {
    id: 'security',
    label: 'Access',
    icon: 'key',
    section: 'Org',
    keywords: 'security permissions sharing profile',
    views: [
      { id: 'security', label: 'Who can access', keywords: 'security permissions sharing' },
      { id: 'users', label: 'Users', keywords: 'login as' },
    ],
  },
  {
    id: 'orgs',
    label: 'Orgs',
    icon: 'cloud',
    section: 'Org',
    views: [
      { id: 'orgs', label: 'Orgs' },
      { id: 'limits', label: 'Limits', keywords: 'health api usage certificates' },
    ],
  },
];

/** Routes that aren't in the sidebar list. */
export const OTHER_ROUTES = [
  { id: 'changes', label: 'Change log', icon: 'history', keywords: 'undo history writes' },
  {
    id: 'events',
    label: 'Events',
    icon: 'radio',
    keywords: 'platform events cdc pushtopic',
    searchOnly: true,
  },
  { id: 'settings', label: 'Settings', icon: 'settings', keywords: 'preferences' },
];

/** Every section id, in sidebar order. */
export const NAV_IDS = NAV_ITEMS.map(n => n.id);

/** Every route the app can show. */
export const ROUTE_IDS = [
  ...new Set([
    ...NAV_ITEMS.flatMap(n => (n.views || [n]).map(v => v.id)),
    ...OTHER_ROUTES.map(r => r.id),
  ]),
];

/** Names that aren't routes but should land somewhere sensible. */
const ALIASES = { access: 'security' };

/** @param {string} route */
export function resolveRoute(route) {
  return /** @type {Record<string,string>} */ (ALIASES)[route] || route;
}

/**
 * The sidebar section that shows this route, or null for routes outside the sidebar.
 * @param {string} route
 */
export function sectionOf(route) {
  return NAV_ITEMS.find(n => n.id === route || n.views?.some(v => v.id === route)) || null;
}

/**
 * The title for the top bar: the section's name, or the route's own.
 * @param {string} route
 */
export function routeTitle(route) {
  return sectionOf(route)?.label || OTHER_ROUTES.find(r => r.id === route)?.label || 'Query';
}

/**
 * Section id → Alt digit: 1…9 in sidebar order, 0 for Settings.
 * @returns {Record<string, string>}
 */
export function shortcutMap() {
  /** @type {Record<string, string>} */
  const map = {};
  NAV_ITEMS.slice(0, 9).forEach((n, i) => {
    map[n.id] = String(i + 1);
  });
  map.settings = '0';
  return map;
}

/**
 * The route for an Alt digit, or null.
 * @param {string} digit
 */
export function routeForDigit(digit) {
  if (digit === '0') return 'settings';
  return NAV_ITEMS[Number(digit) - 1]?.id || null;
}

/**
 * Everything ⌘K can go to: each section, each extra view inside one, and the routes outside
 * the sidebar. Old section names stay searchable as keywords.
 * Views inside a section and rarely used routes are `searchOnly`: found by typing, so the
 * list ⌘K opens on stays short.
 * @returns {{ id: string, label: string, icon: string, keywords?: string, sub?: string,
 *   searchOnly?: boolean }[]}
 */
export function paletteDestinations() {
  const out = [];
  for (const n of NAV_ITEMS) {
    out.push({ id: n.id, label: n.label, icon: n.icon, keywords: n.keywords });
    for (const v of n.views || []) {
      if (v.id === n.id) continue;
      out.push({
        id: v.id,
        label: v.label,
        icon: n.icon,
        keywords: v.keywords,
        sub: n.label,
        searchOnly: true,
      });
    }
  }
  for (const r of OTHER_ROUTES) out.push(r);
  return out;
}
