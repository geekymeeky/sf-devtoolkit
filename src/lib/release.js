// @ts-check
// Release checklist: the steps of a metadata release and where each one happens in
// DevToolkit. No engine of its own; it strings the existing panels together and keeps
// which steps are done (in this browser's localStorage).

export const RELEASE_STEPS = [
  {
    id: 'compare',
    title: 'Compare source and target',
    text: 'See what differs between the two orgs.',
    route: ['metadata', 'view:diff'],
    open: 'Metadata → Cross-org diff',
  },
  {
    id: 'package',
    title: 'Build the package',
    text: 'Pick the components to ship; DevToolkit builds package.xml.',
    route: ['metadata', 'view:manifest'],
    open: 'Metadata → Package.xml',
  },
  {
    id: 'validate',
    title: 'Validate in the target',
    text: 'Deploy with "Validate only": nothing changes, tests run.',
    route: ['metadata', 'view:manifest'],
    open: 'Metadata → Deploy → Validate only',
  },
  {
    id: 'tests',
    title: 'Run tests',
    text: 'Re-run failures and check coverage of the changed classes.',
    route: ['tests'],
    open: 'Apex Tests',
  },
  {
    id: 'deploy',
    title: 'Deploy',
    text: 'Deploy for real. Production asks you to type the org name.',
    route: ['metadata', 'view:manifest'],
    open: 'Metadata → Deploy',
  },
  {
    id: 'review',
    title: 'Review what was written',
    text: 'The change log lists every deploy and data change DevToolkit sent.',
    route: ['changes'],
    open: 'Change log',
  },
];

const KEY = 'dtk_release_v1';

/**
 * @typedef {{sourceId: string|null, targetId: string|null, done: Record<string, number>,
 *   startedAt: number}} ReleaseState
 */

/** @returns {ReleaseState} */
export function emptyRelease() {
  return { sourceId: null, targetId: null, done: {}, startedAt: Date.now() };
}

/** @param {Storage} [store] @returns {ReleaseState} */
export function loadRelease(store = globalThis.localStorage) {
  try {
    const v = JSON.parse(store?.getItem(KEY) || 'null');
    if (v && typeof v === 'object' && v.done) return { ...emptyRelease(), ...v };
  } catch {
    /* fall through */
  }
  return emptyRelease();
}

/** @param {ReleaseState} state @param {Storage} [store] */
export function saveRelease(state, store = globalThis.localStorage) {
  try {
    store?.setItem(KEY, JSON.stringify(state));
  } catch {
    /* convenience only */
  }
}

/**
 * Marks a step done or not done.
 * @param {ReleaseState} state
 * @param {string} stepId
 * @param {boolean} done
 * @returns {ReleaseState}
 */
export function setStepDone(state, stepId, done, now = Date.now()) {
  const next = { ...state, done: { ...state.done } };
  if (done) next.done[stepId] = now;
  else delete next.done[stepId];
  return next;
}

/** The first step not done yet, or null when all are. @param {ReleaseState} state */
export function nextStep(state) {
  return RELEASE_STEPS.find(s => !state.done[s.id]) || null;
}
