// DevToolkit on Salesforce pages: one search (Alt+Shift+K, or the tab on the right edge).
// Lives in the content script's closed Shadow DOM. With nothing typed it leads with
// actions for the record you're on; typing searches Setup pages (built in), objects, the
// current record's fields, recent records, and type-ahead for Apex classes, flows and users.
//   Enter opens the item; Mod+Enter opens it in a new tab. Fields copy their API name.
import { SETUP_PAGES } from '../lib/setupPages.js';
import { rankItems, parseScope } from '../lib/paletteRank.js';

const isMac = /mac/i.test(navigator.platform || '');

/**
 * @param {object} deps
 * @param {ShadowRoot} deps.shadow
 * @param {HTMLElement} deps.root      element inside the shadow root to attach to
 * @param {(msg: object, cb: Function) => void} deps.send
 * @param {() => ({sObjectType: string, id: string} | null)} deps.currentRecord
 * @param {(s: string) => string} deps.esc
 * @param {(name: string, size?: number) => string} deps.svg
 * @param {Array<{label: string | (() => string), sub?: string | (() => string),
 *   run?: () => void, copy?: () => string, icon?: string, when?: () => boolean,
 *   use?: string}>} deps.actions  `use` is the fixed id counted in local usage
 * @param {(id: string) => void} [deps.onUse]
 */
export function createPalette({
  root,
  send,
  currentRecord,
  esc,
  svg,
  actions = [],
  onState,
  onShow,
  onUse,
}) {
  const el = document.createElement('div');
  el.className = 'pal hidden';
  el.innerHTML = `<div class="pal-card" role="dialog" aria-modal="true" aria-label="Search Salesforce">
    <div class="pal-head"></div>
    <input class="pal-input" type="text" role="combobox" aria-expanded="true" aria-controls="pal-list" aria-autocomplete="list" spellcheck="false" placeholder="Search actions, Setup, objects, fields, records, Apex, flows, users…" aria-label="Search Salesforce">
    <div class="pal-list" id="pal-list" role="listbox" aria-label="Results"></div>
    <div class="pal-foot"><span><kbd>↑</kbd><kbd>↓</kbd> move</span><span><kbd>↵</kbd> open</span><span><kbd>${isMac ? '⌘' : 'Ctrl'}↵</kbd> new tab</span><span><kbd>f:</kbd> fields <kbd>a:</kbd> Apex <kbd>u:</kbd> users <kbd>s:</kbd> Setup</span><span><kbd>esc</kbd> close</span></div>
  </div>`;
  root.appendChild(el);
  const input = el.querySelector('.pal-input');
  const head = el.querySelector('.pal-head');
  const list = el.querySelector('.pal-list');

  let open = false;
  let base = []; // setup + objects + fields + recent + actions
  let remote = { apex: [], flows: [], users: [] };
  let results = [];
  let sel = 0;
  let timer = null;
  let seq = 0;
  let loaded = false;
  let previousFocus = null;
  let lastData = null;

  const ICON = {
    setup: 'settings',
    object: 'box',
    field: 'table',
    recent: 'link',
    apex: 'terminal',
    flow: 'workflow',
    user: 'users',
    action: 'logo',
  };

  const buildBase = data => {
    const record = currentRecord();
    const items = [...SETUP_PAGES];
    for (const o of data?.objects || []) {
      items.push({
        kind: 'object',
        label: o.label,
        name: o.name,
        sub: 'Records',
        path: `/lightning/o/${o.name}/home`,
      });
      items.push({
        kind: 'object',
        label: o.label,
        name: o.name,
        sub: 'Object Manager',
        keywords: 'setup fields schema',
        path: `/lightning/setup/ObjectManager/${o.name}/Details/view`,
      });
    }
    for (const f of data?.fields || []) {
      items.push({
        kind: 'field',
        label: f.label,
        name: f.name,
        sub: `${record?.sObjectType || ''} field · ${f.type} · copies the API name`,
        copy: f.name,
      });
    }
    for (const r of data?.recent || []) {
      if (r.type && r.id)
        items.push({
          kind: 'recent',
          label: r.name || r.id,
          sub: `Recent ${r.type}`,
          path: `/lightning/r/${r.type}/${r.id}/view`,
        });
    }
    const val = v => (typeof v === 'function' ? v() : v);
    for (const a of actions)
      if (!a.when || a.when())
        items.push({
          kind: 'action',
          label: val(a.label),
          sub: val(a.sub) || 'DevToolkit',
          icon: a.icon,
          run: a.run,
          use: a.use,
          copy: a.copy && a.copy(),
        });
    return items;
  };

  const remoteItems = () => [
    ...remote.apex.map(c => ({
      kind: 'apex',
      label: c.name,
      sub: 'Apex class',
      path: `/lightning/setup/ApexClasses/page?address=${encodeURIComponent('/' + c.id)}`,
    })),
    ...remote.flows.map(f => ({
      kind: 'flow',
      label: f.label,
      name: f.name,
      sub: 'Flow',
      path: f.versionId
        ? `/builder_platform_interaction/flowBuilder.app?flowId=${f.versionId}`
        : '/lightning/setup/Flows/home',
    })),
    ...remote.users.map(u => ({
      kind: 'user',
      label: u.name,
      sub: u.username,
      path: `/lightning/setup/ManageUsers/page?address=${encodeURIComponent(`/${u.id}?noredirect=1&isUserEntityOverride=1`)}`,
    })),
  ];

  const update = () => {
    const { scope, query } = parseScope(input.value);
    const pool = [...base, ...remoteItems()].filter(i => !scope || i.kind === scope);
    if (!query.trim() && !scope) {
      // Nothing typed: this record's actions first, in their own order, then the rest.
      const acts = pool.filter(i => i.kind === 'action');
      results = [
        ...acts,
        ...rankItems(
          pool.filter(i => i.kind !== 'action'),
          '',
          40
        ),
      ];
    } else {
      results = rankItems(pool, query, 40);
    }
    sel = Math.min(sel, Math.max(0, results.length - 1));
    render();
  };

  const render = () => {
    onState?.(open ? results.length : null);
    if (!results.length) {
      list.innerHTML = `<div class="pal-empty">${loaded ? 'No matches.' : 'Loading…'}</div>`;
      input.removeAttribute('aria-activedescendant');
      return;
    }
    list.innerHTML = results
      .map(
        (r, i) =>
          `<div class="pal-item ${i === sel ? 'sel' : ''}" role="option" id="pal-${i}" aria-selected="${i === sel}" data-i="${i}">${svg(r.icon || ICON[r.kind] || 'logo', 14)}<span class="pal-label">${esc(r.label)}${r.name && r.name !== r.label ? ` <span class="pal-name">${esc(r.name)}</span>` : ''}</span><span class="pal-sub">${esc(r.sub || (r.kind === 'setup' ? 'Setup' : ''))}</span></div>`
      )
      .join('');
    input.setAttribute('aria-activedescendant', `pal-${sel}`);
    list.querySelector('.pal-item.sel')?.scrollIntoView({ block: 'nearest' });
  };

  const search = () => {
    clearTimeout(timer);
    const { scope, query } = parseScope(input.value);
    if (query.trim().length < 2 || (scope && !['apex', 'user', 'flow'].includes(scope))) {
      remote = { apex: [], flows: [], users: [] };
      return;
    }
    const mine = ++seq;
    timer = setTimeout(() => {
      send({ action: 'paletteSearch', query: query.trim() }, res => {
        if (mine !== seq || !open) return;
        remote = res?.success
          ? { apex: res.apex || [], flows: res.flows || [], users: res.users || [] }
          : remote;
        update();
      });
    }, 220);
  };

  const run = (item, newTab) => {
    if (!item) return;
    onUse?.(item.kind === 'action' ? item.use : `result-${item.kind}`);
    if (item.copy) {
      navigator.clipboard?.writeText(item.copy);
      const row = list.querySelector('.pal-item.sel .pal-sub');
      if (row) row.textContent = 'Copied';
      setTimeout(hide, 450);
      return;
    }
    hide();
    if (item.run) return item.run();
    if (newTab) window.open(item.path, '_blank', 'noopener');
    else window.location.assign(item.path);
  };

  const show = () => {
    if (open) return;
    open = true;
    previousFocus = document.activeElement;
    el.classList.remove('hidden');
    input.value = '';
    sel = 0;
    remote = { apex: [], flows: [], users: [] };
    lastData = null; // fields belong to this page's record; ask again
    base = buildBase(null);
    update();
    input.focus();
    onShow?.();
    const record = currentRecord();
    send({ action: 'paletteInit', sObjectType: record?.sObjectType }, res => {
      loaded = true;
      lastData = res?.success ? res : null;
      if (!open) return;
      base = buildBase(lastData);
      update();
    });
  };

  const hide = () => {
    if (!open) return;
    open = false;
    el.classList.add('hidden');
    clearTimeout(timer);
    onState?.(null);
    if (previousFocus && document.contains(previousFocus)) previousFocus.focus?.();
  };

  input.addEventListener('input', () => {
    sel = 0;
    update();
    search();
  });
  input.addEventListener('keydown', e => {
    e.stopPropagation(); // keep Salesforce's own shortcuts out while typing
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      sel = (sel + 1) % Math.max(1, results.length);
      render();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      sel = (sel - 1 + results.length) % Math.max(1, results.length);
      render();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      run(results[sel], isMac ? e.metaKey : e.ctrlKey);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      hide();
    } else if (e.key === 'Tab') {
      e.preventDefault(); // focus stays in the palette
    }
  });
  list.addEventListener('mousemove', e => {
    const i = Number(e.target.closest('.pal-item')?.dataset.i);
    if (!Number.isNaN(i) && i !== sel) {
      sel = i;
      render();
    }
  });
  list.addEventListener('mousedown', e => e.preventDefault());
  list.addEventListener('click', e => {
    const i = Number(e.target.closest('.pal-item')?.dataset.i);
    if (!Number.isNaN(i)) run(results[i], isMac ? e.metaKey : e.ctrlKey);
  });
  el.addEventListener('mousedown', e => {
    if (e.target === el) hide();
  });

  /** Rebuilds the list, e.g. once the org check answers and its actions apply. */
  const refresh = () => {
    if (!open) return;
    base = buildBase(lastData);
    update();
  };

  return {
    show,
    hide,
    refresh,
    toggle: () => (open ? hide() : show()),
    isOpen: () => open,
    /** Org name, environment and API use, shown above the search box. */
    setHead: html => (head.innerHTML = html || ''),
  };
}
