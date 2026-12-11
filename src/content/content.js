// src/content/content.js
// DevToolkit on Salesforce pages: one entry point.
// - Alt+Shift+K, or the small dimmed tab on the right edge (draggable, or hidden), opens
//   one search (palette.js) that leads with actions for the record you're on.
//   Alt+Shift+S, the old menu's shortcut, opens the same search.
// - Alt+Shift+F goes straight to all fields of the record (recordPanel.js).
// - Lives in a closed Shadow DOM: page CSS can't break it, our CSS can't leak out, and
//   page scripts can't reach into it.
// - Everything it shows about the org comes from the background worker, which resolves
//   the org from THIS tab's URL.
import css from './content.css?inline';
import { startEnvMarker } from './marker.js';
import { countUse } from '../lib/usage.js';

(function () {
  if (window.top !== window || document.getElementById('sf-devtoolkit-host')) return;

  const ICONS = {
    logo: '<path d="M8 9l-3 3 3 3M16 9l3 3-3 3M13.5 7l-3 10"/>',
    database:
      '<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v14c0 1.7 3.6 3 8 3s8-1.3 8-3V5"/><path d="M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3"/>',
    terminal: '<path d="m4 17 6-6-6-6"/><path d="M12 19h8"/>',
    bug: '<rect x="8" y="6" width="8" height="14" rx="4"/><path d="M19 7l-3 2M5 7l3 2M19 19l-3-2M5 19l3-2M20 13h-4M4 13h4"/>',
    users:
      '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.9"/>',
    shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>',
    workflow:
      '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/><path d="M6.5 10v4a3 3 0 0 0 3 3H14"/>',
    settings:
      '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
    box: '<path d="M21 8 12 3 3 8v8l9 5 9-5z"/><path d="m3 8 9 5 9-5M12 13v8"/>',
    copy: '<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
    link: '<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/>',
    table: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M3 15h18M9 3v18"/>',
  };
  const svg = (name, size = 15) =>
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ''}</svg>`;

  // Everything interpolated into HTML goes through esc(): error messages and org names
  // come from the network and must never be treated as markup.
  const esc = v =>
    String(v ?? '').replace(
      /[&<>"']/g,
      c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]
    );

  const isMac = /Mac/.test(navigator.platform);
  const ALT = isMac ? '⌥' : 'Alt';
  const SHIFT = isMac ? '⇧' : 'Shift';

  const to18 = id => {
    if (!id || id.length !== 15) return id;
    let suffix = '';
    for (let i = 0; i < 3; i++) {
      let f = 0;
      for (let j = 0; j < 5; j++) {
        const c = id.charAt(i * 5 + j);
        if (c >= 'A' && c <= 'Z') f += 1 << j;
      }
      suffix += 'ABCDEFGHIJKLMNOPQRSTUVWXYZ012345'.charAt(f);
    }
    return id + suffix;
  };

  const currentRecord = () => {
    const m = location.pathname.match(
      /\/lightning\/r\/([a-zA-Z0-9_]+)\/([a-zA-Z0-9]{15,18})\/view/
    );
    return m ? { sObjectType: m[1], id: to18(m[2]) } : null;
  };

  // ---------- DOM ----------
  const host = document.createElement('div');
  host.id = 'sf-devtoolkit-host';
  const shadow = host.attachShadow({ mode: 'closed' });
  shadow.innerHTML = `<style>${css}</style><div class="root"><aside class="panel hidden" role="dialog" aria-label="Record fields"></aside><button class="fab" type="button" aria-label="Open DevToolkit (${ALT}+${SHIFT}+K)" title="DevToolkit · ${ALT}+${SHIFT}+K · drag to move">${svg('logo', 16)}</button></div>`;
  const fab = shadow.querySelector('.fab');

  let fabTopPct = 62;
  let fabMode = 'subtle';
  let health = null;
  let palette = null; // created on first use (see "The search" below)

  const placeFab = () => {
    fab.style.top = `calc(${fabTopPct}% - 18px)`;
    fab.classList.toggle('hidden', fabMode === 'hidden');
  };

  try {
    chrome.storage.local.get(['settings', 'fabTopPct'], res => {
      fabMode = res.settings?.fabMode || 'subtle';
      if (typeof res.fabTopPct === 'number') fabTopPct = res.fabTopPct;
      placeFab();
    });
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && changes.settings) {
        fabMode = changes.settings.newValue?.fabMode || 'subtle';
        placeFab();
      }
    });
  } catch {
    /* extension context invalidated (e.g. after an update) */
  }
  placeFab();

  const send = (msg, cb) => {
    try {
      chrome.runtime.sendMessage(msg, cb);
    } catch {
      health = { success: false, error: 'DevToolkit was updated. Reload this page.' };
      palette?.setHead(headHtml());
    }
  };
  const openApp = route => send({ action: 'openDevToolkit', route });

  // ---------- The org this tab is on: name, environment and API use ----------
  const headHtml = () => {
    if (!health) return '<span class="pal-org">Checking this org…</span>';
    if (!health.success) return `<span class="pal-org error">${esc(health.error)}</span>`;
    const isProd = health.org?.env === 'production';
    let html = `<span class="pal-org" title="${esc(health.org?.id)}">${esc(health.org?.name)}</span><span class="env ${isProd ? 'prod' : 'sbx'}">${isProd ? 'Prod' : 'Sandbox'}</span>`;
    const api = health.limits?.DailyApiRequests;
    if (api?.Max) {
      const used = api.Max - api.Remaining;
      const pct = Math.round((used / api.Max) * 100);
      html += `<span class="meter ${pct >= 75 ? 'warn' : ''}" title="Daily API requests">API<span class="bar"><span class="fill" style="width:${Math.min(100, pct)}%"></span></span>${esc(used.toLocaleString())} / ${esc(api.Max.toLocaleString())}</span>`;
    }
    return html;
  };
  const checkOrg = () => {
    health = null;
    palette?.setHead(headHtml());
    send({ action: 'fetchOrgHealth' }, res => {
      health = res || { success: false, error: 'No response from DevToolkit.' };
      palette?.setHead(headHtml());
      palette?.refresh();
    });
  };

  const toggleLwc = () => {
    const next = !health?.isDebugMode;
    if (
      health?.org?.env === 'production' &&
      !window.confirm(
        `Turn LWC debug mode ${next ? 'on' : 'off'} for your user in ${health.org?.name || 'this org'} (production)?`
      )
    )
      return;
    send({ action: 'toggleLwcDebugMode', enabled: next }, res => {
      if (res?.success) health = { ...health, isDebugMode: next };
      else window.alert(res?.error || 'Could not update LWC debug mode.');
    });
  };

  // ---------- FAB: click to open the search, drag to move ----------
  let drag = null;
  fab.addEventListener('pointerdown', e => {
    drag = { y: e.clientY, moved: false };
    fab.setPointerCapture(e.pointerId);
  });
  fab.addEventListener('pointermove', e => {
    if (!drag) return;
    if (Math.abs(e.clientY - drag.y) > 4) drag.moved = true;
    if (drag.moved) {
      fab.classList.add('dragging');
      fabTopPct = Math.max(8, Math.min(92, (e.clientY / window.innerHeight) * 100));
      placeFab();
    }
  });
  fab.addEventListener('pointerup', () => {
    if (!drag) return;
    const wasDrag = drag.moved;
    drag = null;
    fab.classList.remove('dragging');
    if (wasDrag) {
      try {
        chrome.storage.local.set({ fabTopPct: Math.round(fabTopPct) });
      } catch {
        /* ignore */
      }
    } else {
      togglePalette();
    }
  });
  fab.addEventListener('keydown', e => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      togglePalette();
    }
  });

  // ---------- The search (Alt+Shift+K), loaded and created on first use ----------
  const rec = () => currentRecord();
  const recordQuery = r => `SELECT FIELDS(ALL) FROM ${r.sObjectType} WHERE Id = '${r.id}' LIMIT 1`;
  const getPalette = async () =>
    (palette ||= (await import('./palette.js')).createPalette({
      root: shadow.querySelector('.root'),
      send,
      currentRecord,
      esc,
      svg,
      // Shown first, in this order, when nothing is typed.
      actions: [
        {
          label: 'Show all fields of this record',
          sub: `${ALT}${SHIFT}F`,
          icon: 'table',
          use: 'all-fields',
          when: () => !!rec(),
          run: () => openRecordPanel(),
        },
        {
          label: 'Copy record ID',
          use: 'copy-id',
          sub: () => rec()?.id,
          icon: 'copy',
          when: () => !!rec(),
          copy: () => rec().id,
        },
        {
          label: 'Copy record link',
          use: 'copy-link',
          icon: 'link',
          when: () => !!rec(),
          copy: () => `${location.origin}/lightning/r/${rec().sObjectType}/${rec().id}/view`,
        },
        {
          label: 'Open this record in Query',
          use: 'open-in-query',
          icon: 'database',
          when: () => !!rec(),
          run: () => openApp(`/query?q=${encodeURIComponent(recordQuery(rec()))}`),
        },
        {
          label: 'Who can see this record?',
          use: 'who-can-see',
          sub: 'Access in DevToolkit',
          icon: 'shield',
          when: () => !!rec(),
          run: () => openApp(`/security/record:${rec().id}`),
        },
        {
          label: () => `Open ${rec()?.sObjectType} in Object Manager`,
          use: 'object-manager',
          icon: 'box',
          when: () => !!rec(),
          run: () =>
            window.open(
              `/lightning/setup/ObjectManager/${rec().sObjectType}/Details/view`,
              '_blank'
            ),
        },
        {
          label: () => (showApiNames ? 'Hide field API names' : 'Show field API names on page'),
          use: 'api-names',
          icon: 'link',
          run: () => setApiNames(!showApiNames),
        },
        {
          label: () => (health?.isDebugMode ? 'Turn LWC debug mode off' : 'Turn LWC debug mode on'),
          sub: 'for your user',
          use: 'lwc-debug',
          icon: 'bug',
          when: () => !!health?.success,
          run: toggleLwc,
        },
        { label: 'Open DevToolkit', icon: 'logo', use: 'open-app', run: () => openApp('/query') },
        {
          label: 'Debug logs in DevToolkit',
          icon: 'terminal',
          use: 'debug-logs',
          run: () => openApp('/logs'),
        },
      ],
      onShow: () => {
        countUse('page:search');
        checkOrg();
      },
      onUse: id => countUse(`page:${id}`),
      // Result count for automated tests (the shadow root is closed).
      onState: n => {
        if (n === null) delete host.dataset.palette;
        else host.dataset.palette = String(n);
      },
    }));
  const togglePalette = () => getPalette().then(p => p.toggle());

  document.addEventListener(
    'keydown',
    e => {
      if (
        e.altKey &&
        e.shiftKey &&
        !e.metaKey &&
        !e.ctrlKey &&
        (e.code === 'KeyK' || e.code === 'KeyS')
      ) {
        e.preventDefault();
        e.stopPropagation();
        togglePalette();
      } else if (e.altKey && e.shiftKey && !e.metaKey && !e.ctrlKey && e.code === 'KeyF') {
        if (currentRecord()) {
          e.preventDefault();
          e.stopPropagation();
          if (panelIsOpen()) closePanel();
          else {
            countUse('page:fields-key');
            openRecordPanel();
          }
        }
      } else if (e.key === 'Escape' && panelIsOpen() && !recordPanel.isEditing()) {
        closePanel();
      }
    },
    true
  );
  window.addEventListener('resize', placeFab);

  // ---------- Record panel: loaded on first use (recordPanel.js) ----------
  let recordPanel = null;
  const loadRecordPanel = async () =>
    (recordPanel ||= (await import('./recordPanel.js')).createRecordPanel({
      shadow,
      host,
      send,
      currentRecord,
      esc,
      getHealth: () => health,
    }));
  const openRecordPanel = () => loadRecordPanel().then(p => p.open());
  const closePanel = () => recordPanel?.close();
  const panelIsOpen = () => !!recordPanel?.isOpen();

  // ---------- Field API names overlay on Lightning record pages ----------
  // Lightning marks record fields with data-target-selection-name="sfdc:RecordField.Obj.Field".
  let showApiNames = false;
  let apiObserver = null;
  const API_ATTR = 'data-target-selection-name';

  const findAll = (root, selector, out = []) => {
    root.querySelectorAll(selector).forEach(el => out.push(el));
    root
      .querySelectorAll('*')
      .forEach(el => el.shadowRoot && findAll(el.shadowRoot, selector, out));
    return out;
  };
  const decorate = () => {
    for (const el of findAll(document, `[${API_ATTR}^="sfdc:RecordField."]`)) {
      if (el.querySelector(':scope .sfdt-api')) continue;
      const apiName = el.getAttribute(API_ATTR).split('.').pop();
      const label =
        el.querySelector('.test-id__field-label, .slds-form-element__label, label') || el;
      const tagEl = document.createElement('span');
      tagEl.className = 'sfdt-api';
      tagEl.textContent = apiName;
      tagEl.title = 'Click to copy the API name';
      tagEl.style.cssText =
        'margin-left:6px;padding:0 4px;border-radius:3px;background:#eef1f6;color:#3e4a5e;font:11px/16px ui-monospace,SFMono-Regular,Menlo,monospace;cursor:copy;user-select:all;';
      tagEl.addEventListener('click', ev => {
        ev.preventDefault();
        ev.stopPropagation();
        navigator.clipboard.writeText(apiName);
        tagEl.textContent = 'copied';
        setTimeout(() => (tagEl.textContent = apiName), 800);
      });
      label.appendChild(tagEl);
    }
  };
  const undecorate = () => findAll(document, '.sfdt-api').forEach(el => el.remove());
  let decorateTimer = null;
  const setApiNames = on => {
    showApiNames = on;
    try {
      chrome.storage.local.set({ showApiNames: on });
    } catch {
      /* ignore */
    }
    if (on) {
      decorate();
      apiObserver = new MutationObserver(() => {
        clearTimeout(decorateTimer);
        decorateTimer = setTimeout(decorate, 300);
      });
      apiObserver.observe(document.body, { childList: true, subtree: true });
    } else {
      apiObserver?.disconnect();
      apiObserver = null;
      undecorate();
    }
  };
  try {
    chrome.storage.local.get(['showApiNames'], r => r.showApiNames && setApiNames(true));
  } catch {
    /* ignore */
  }

  // Lightning is a single-page app: close the record panel when the record changes.
  let lastPath = location.pathname;
  setInterval(() => {
    if (location.pathname !== lastPath) {
      lastPath = location.pathname;
      if (panelIsOpen()) currentRecord() ? openRecordPanel() : closePanel();
    }
  }, 700);

  (document.body || document.documentElement).appendChild(host);
  startEnvMarker();
})();
