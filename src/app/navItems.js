// Sidebar sections, in order. Alt+digit shortcuts follow the pinned sections
// (src/lib/navPins.js), not this list.
export const NAV_ITEMS = [
  { id: 'query', label: 'Query', icon: 'database', section: 'Data' },
  { id: 'import', label: 'Import', icon: 'upload', section: 'Data' },
  { id: 'saved', label: 'Saved', icon: 'bookmark', section: 'Data' },
  { id: 'rest', label: 'REST Explorer', icon: 'globe', section: 'Develop' },
  { id: 'logs', label: 'Debug Logs', icon: 'terminal', section: 'Develop' },
  { id: 'tests', label: 'Apex Tests', icon: 'flask', section: 'Develop' },
  { id: 'metadata', label: 'Metadata', icon: 'layers', section: 'Develop' },
  { id: 'schema', label: 'Schema', icon: 'share', section: 'Develop' },
  { id: 'code', label: 'Code search', icon: 'search', section: 'Develop' },
  { id: 'release', label: 'Release checklist', icon: 'check', section: 'Develop' },
  { id: 'users', label: 'Users', icon: 'users', section: 'Org' },
  { id: 'security', label: 'Security', icon: 'key', section: 'Org' },
  { id: 'flows', label: 'Flows', icon: 'workflow', section: 'Org' },
  { id: 'events', label: 'Events', icon: 'radio', section: 'Org' },
  { id: 'limits', label: 'Limits', icon: 'sliders', section: 'Org' },
  { id: 'orgs', label: 'Orgs', icon: 'cloud', section: 'Org' },
  { id: 'changes', label: 'Change log', icon: 'history', section: 'Org' },
  { id: 'settings', label: 'Settings', icon: 'settings', section: 'Org' },
];

export const NAV_IDS = NAV_ITEMS.map(n => n.id);
