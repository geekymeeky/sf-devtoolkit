// src/content/content.js
// DevToolkit menu on Salesforce pages.
// - Lives in a closed Shadow DOM: page CSS can't break it, our CSS can't leak out, and
//   page scripts can't reach into it.
// - A small dimmed tab on the right edge (draggable), or no button at all ("hidden"),
//   with Alt+Shift+S to open from the keyboard.
// - Everything it shows about the org comes from the background worker, which resolves
//   the org from THIS tab's URL.
import css from './content.css?inline';
import { createPalette } from './palette.js';

(function () {
  if (window.top !== window || document.getElementById('sf-devtoolkit-host')) return;

  const ICONS = {
    logo: '<path d="M8 9l-3 3 3 3M16 9l3 3-3 3M13.5 7l-3 10"/>',
    database:
      '<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v14c0 1.7 3.6 3 8 3s8-1.3 8-3V5"/><path d="M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3"/>',
    upload:
      '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m17 8-5-5-5 5"/><path d="M12 3v12"/>',
    layers: '<path d="M12 3 3 8l9 5 9-5-9-5z"/><path d="m3 13 9 5 9-5"/>',
    globe:
      '<circle cx="12" cy="12" r="9"/><path d="M3 12h18"/><path d="M12 3a14 14 0 0 1 0 18a14 14 0 0 1 0-18"/>',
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
  shadow.innerHTML = `<style>${css}</style><div class="root"><div class="menu hidden" role="menu" aria-label="DevToolkit"></div><aside class="panel hidden" role="dialog" aria-label="Record fields"></aside><button class="fab" type="button" aria-label="Open DevToolkit menu (${ALT}+${SHIFT}+S)" title="DevToolkit · ${ALT}+${SHIFT}+S · drag to move">${svg('logo', 16)}</button></div>`;
  const menu = shadow.querySelector('.menu');
  const fab = shadow.querySelector('.fab');

  let fabTopPct = 62;
  let fabMode = 'subtle';
  let menuOpen = false;
  let health = null;
  let copiedKey = null;

  const placeFab = () => {
    fab.style.top = `calc(${fabTopPct}% - 18px)`;
    fab.classList.toggle('hidden', fabMode === 'hidden');
  };
  const placeMenu = () => {
    const anchor =
      fabMode === 'hidden' ? window.innerHeight * 0.5 : (fabTopPct / 100) * window.innerHeight;
    const h = Math.min(menu.scrollHeight || 480, window.innerHeight - 24);
    const top = Math.max(12, Math.min(anchor - h / 2, window.innerHeight - h - 12));
    menu.style.top = `${top}px`;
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

  // ---------- Rendering ----------
  const item = ({ action, icon, label, meta = '', attrs = '' }) =>
    `<button class="item" role="menuitem" data-action="${esc(action)}" ${attrs}>${svg(icon)}<span>${esc(label)}</span>${meta}</button>`;

  const render = () => {
    const record = currentRecord();
    let html = `<div class="head">${svg('logo', 16)}<span class="title">DevToolkit</span>`;
    if (health?.success) {
      const isProd = health.org?.env === 'production';
      html += `<span class="org" title="${esc(health.org?.id)}">${esc(health.org?.name)}</span><span class="env ${isProd ? 'prod' : 'sbx'}">${isProd ? 'Prod' : 'Sandbox'}</span>`;
    }
    html += '</div>';

    if (!health) {
      html += '<div class="note">Checking this org…</div>';
    } else if (!health.success) {
      html += `<div class="note error">${esc(health.error)}</div>`;
    } else {
      const api = health.limits?.DailyApiRequests;
      if (api?.Max) {
        const used = api.Max - api.Remaining;
        const pct = Math.round((used / api.Max) * 100);
        html += `<div class="meter ${pct >= 75 ? 'warn' : ''}" title="Daily API requests">API<div class="bar"><div class="fill" style="width:${Math.min(100, pct)}%"></div></div>${esc(used.toLocaleString())} / ${esc(api.Max.toLocaleString())}</div>`;
      }
    }

    if (record) {
      const copied = key => (copiedKey === key ? '<span class="done">Copied</span>' : '');
      html += `<div class="section">This record · ${esc(record.sObjectType)}</div>`;
      html += item({
        action: 'copyId',
        icon: 'copy',
        label: 'Copy ID',
        meta: copied('id') || `<span class="meta">${esc(record.id)}</span>`,
      });
      html += item({
        action: 'copyUrl',
        icon: 'link',
        label: 'Copy record link',
        meta: copied('url'),
      });
      html += item({
        action: 'recordPanel',
        icon: 'table',
        label: 'Show all fields',
        meta: `<span class="meta">${ALT}${SHIFT}F</span>`,
      });
      html += item({ action: 'showData', icon: 'database', label: 'Open record in Query' });
      html += item({
        action: 'objectSetup',
        icon: 'box',
        label: `Open ${record.sObjectType} in Object Manager`,
      });
    }

    html += item({
      action: 'apiNames',
      icon: 'link',
      label: 'Show field API names on page',
      meta: `<span class="switch ${showApiNames ? 'on' : ''}" aria-hidden="true"></span>`,
      attrs: `aria-pressed="${showApiNames}"`,
    });
    html += '<div class="section">Open in DevToolkit</div>';
    html += item({
      action: 'route',
      icon: 'database',
      label: 'Query',
      attrs: 'data-route="/query"',
    });
    html += item({
      action: 'route',
      icon: 'upload',
      label: 'Import data',
      attrs: 'data-route="/import"',
    });
    html += item({
      action: 'route',
      icon: 'globe',
      label: 'REST Explorer',
      attrs: 'data-route="/rest"',
    });
    html += item({
      action: 'route',
      icon: 'terminal',
      label: 'Debug logs',
      attrs: 'data-route="/logs"',
    });
    html += item({
      action: 'route',
      icon: 'layers',
      label: 'Metadata',
      attrs: 'data-route="/metadata"',
    });

    html += '<div class="section">Salesforce</div>';
    if (health?.success) {
      html += item({
        action: 'toggleLwc',
        icon: 'bug',
        label: 'LWC debug mode',
        meta: `<span class="switch ${health.isDebugMode ? 'on' : ''}" aria-hidden="true"></span>`,
        attrs: `aria-pressed="${health.isDebugMode ? 'true' : 'false'}"`,
      });
    }
    html += item({
      action: 'setup',
      icon: 'settings',
      label: 'Setup',
      attrs: 'data-path="/lightning/setup/SetupOneHome/home"',
    });
    html += item({
      action: 'setup',
      icon: 'box',
      label: 'Object Manager',
      attrs: 'data-path="/lightning/setup/ObjectManager/home"',
    });
    html += item({
      action: 'setup',
      icon: 'users',
      label: 'Users',
      attrs: 'data-path="/lightning/setup/ManageUsers/home"',
    });
    html += item({
      action: 'setup',
      icon: 'shield',
      label: 'Permission sets',
      attrs: 'data-path="/lightning/setup/PermSets/home"',
    });
    html += item({
      action: 'setup',
      icon: 'workflow',
      label: 'Flows',
      attrs: 'data-path="/lightning/setup/Flows/home"',
    });
    html += item({ action: 'devConsole', icon: 'terminal', label: 'Developer Console' });

    html += `<div class="foot"><span><kbd>${ALT}</kbd> <kbd>${SHIFT}</kbd> <kbd>S</kbd> toggle</span><span><kbd>Esc</kbd> close</span></div>`;
    menu.innerHTML = html;
  };

  const flashCopied = key => {
    copiedKey = key;
    render();
    setTimeout(() => {
      copiedKey = null;
      if (menuOpen) render();
    }, 1200);
  };

  const send = (msg, cb) => {
    try {
      chrome.runtime.sendMessage(msg, cb);
    } catch {
      health = { success: false, error: 'DevToolkit was updated. Reload this page.' };
      if (menuOpen) render();
    }
  };

  // ---------- Actions ----------
  menu.addEventListener('click', e => {
    const btn = e.target.closest('.item');
    if (!btn) return;
    const record = currentRecord();
    switch (btn.dataset.action) {
      case 'route':
        send({ action: 'openDevToolkit', route: btn.dataset.route });
        close();
        break;
      case 'setup':
        window.open(btn.dataset.path, '_blank');
        close();
        break;
      case 'devConsole':
        window.open('/_ui/common/apex/debug/ApexCSIPage', 'devconsole', 'width=1100,height=760');
        close();
        break;
      case 'copyId':
        navigator.clipboard.writeText(record.id).then(() => flashCopied('id'));
        break;
      case 'copyUrl':
        navigator.clipboard
          .writeText(`${location.origin}/lightning/r/${record.sObjectType}/${record.id}/view`)
          .then(() => flashCopied('url'));
        break;
      case 'recordPanel':
        close();
        openRecordPanel();
        break;
      case 'apiNames':
        setApiNames(!showApiNames);
        render();
        break;
      case 'showData': {
        const q = `SELECT FIELDS(ALL) FROM ${record.sObjectType} WHERE Id = '${record.id}' LIMIT 1`;
        send({ action: 'openDevToolkit', route: `/query?q=${encodeURIComponent(q)}` });
        close();
        break;
      }
      case 'objectSetup':
        window.open(`/lightning/setup/ObjectManager/${record.sObjectType}/Details/view`, '_blank');
        close();
        break;
      case 'toggleLwc': {
        const next = !health.isDebugMode;
        if (
          health.org?.env === 'production' &&
          !window.confirm(
            `Turn LWC debug mode ${next ? 'on' : 'off'} for your user in ${health.org?.name || 'this org'} (production)?`
          )
        )
          break;
        btn.querySelector('span').textContent = 'Updating…';
        send({ action: 'toggleLwcDebugMode', enabled: next }, res => {
          if (res?.success) health = { ...health, isDebugMode: next };
          else
            health = {
              ...health,
              success: false,
              error: res?.error || 'Could not update LWC debug mode.',
            };
          if (menuOpen) render();
        });
        break;
      }
    }
  });

  // Arrow keys move between items; Esc closes.
  menu.addEventListener('keydown', e => {
    const items = [...menu.querySelectorAll('.item')];
    const i = items.indexOf(shadow.activeElement);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const next =
        e.key === 'ArrowDown' ? (i + 1) % items.length : (i - 1 + items.length) % items.length;
      items[next]?.focus();
    }
  });

  const open = () => {
    menuOpen = true;
    render();
    menu.classList.remove('hidden');
    fab.classList.add('active');
    placeMenu();
    menu.querySelector('.item')?.focus({ preventScroll: true });
    send({ action: 'fetchOrgHealth' }, res => {
      health = res || { success: false, error: 'No response from DevToolkit.' };
      if (menuOpen) {
        const focusedAction = shadow.activeElement?.dataset?.action;
        render();
        placeMenu();
        const again = focusedAction && menu.querySelector(`.item[data-action="${focusedAction}"]`);
        (again || menu.querySelector('.item'))?.focus({ preventScroll: true });
      }
    });
  };
  const close = () => {
    menuOpen = false;
    menu.classList.add('hidden');
    fab.classList.remove('active');
  };
  const toggle = () => (menuOpen ? close() : open());

  // ---------- FAB: click to toggle, drag to move ----------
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
      if (menuOpen) placeMenu();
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
      toggle();
    }
  });
  fab.addEventListener('keydown', e => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      toggle();
    }
  });

  // ---------- Command palette (Alt+Shift+K), created on first use ----------
  let palette = null;
  const getPalette = () =>
    (palette ||= createPalette({
      root: shadow.querySelector('.root'),
      send,
      currentRecord,
      esc,
      svg,
      actions: [
        {
          label: 'Show all fields of this record',
          when: () => !!currentRecord(),
          run: () => openRecordPanel(),
        },
        { label: 'Toggle field API names', run: () => setApiNames(!showApiNames) },
        {
          label: 'Open DevToolkit',
          run: () => send({ action: 'openDevToolkit', route: '/query' }),
        },
      ],
      // Result count for automated tests (the shadow root is closed).
      onState: n => {
        if (n === null) delete host.dataset.palette;
        else host.dataset.palette = String(n);
      },
    }));

  document.addEventListener(
    'keydown',
    e => {
      if (e.altKey && e.shiftKey && !e.metaKey && !e.ctrlKey && e.code === 'KeyK') {
        e.preventDefault();
        e.stopPropagation();
        if (menuOpen) close();
        getPalette().toggle();
      } else if (e.altKey && e.shiftKey && !e.metaKey && !e.ctrlKey && e.code === 'KeyS') {
        e.preventDefault();
        e.stopPropagation();
        toggle();
      } else if (e.altKey && e.shiftKey && !e.metaKey && !e.ctrlKey && e.code === 'KeyF') {
        if (currentRecord()) {
          e.preventDefault();
          e.stopPropagation();
          panelOpen ? closePanel() : openRecordPanel();
        }
      } else if (e.key === 'Escape' && menuOpen) {
        close();
      } else if (e.key === 'Escape' && panelOpen && !panel.querySelector('input.edit')) {
        closePanel();
      }
    },
    true
  );
  document.addEventListener('mousedown', e => {
    if (menuOpen && !e.composedPath().includes(host)) close();
  });
  window.addEventListener('resize', () => {
    placeFab();
    if (menuOpen) placeMenu();
  });

  // ---------- Record panel: every field of the current record ----------
  const panel = shadow.querySelector('.panel');
  let panelOpen = false;
  let panelData = null; // { fields, objectLabel, org, record }
  let panelFilter = '';
  let panelOnlyFilled = false;

  const fmtValue = v => {
    if (v === null || v === undefined) return '<span class="null">null</span>';
    if (typeof v === 'object') return esc(JSON.stringify(v));
    return esc(String(v));
  };

  const renderPanel = () => {
    const record = currentRecord();
    if (!record) return closePanel();
    // Panel state for automated tests (the shadow root is closed): loading | error | <field count>.
    host.dataset.panel = !panelData
      ? 'loading'
      : panelData.error
        ? 'error'
        : String(panelData.fields.length);
    let html = `<div class="panel-head"><div><div class="panel-title">${esc(panelData?.objectLabel || record.sObjectType)}</div><div class="panel-sub">${esc(record.id)}</div></div><button class="icon" data-act="close" aria-label="Close">×</button></div>`;
    if (!panelData) {
      html += '<div class="note">Loading fields…</div>';
    } else if (panelData.error) {
      html += `<div class="note error">${esc(panelData.error)}</div>`;
    } else {
      const q = panelFilter.trim().toLowerCase();
      const shown = panelData.fields.filter(
        f =>
          (!panelOnlyFilled || (f.value !== null && f.value !== '')) &&
          (!q ||
            f.label.toLowerCase().includes(q) ||
            f.name.toLowerCase().includes(q) ||
            String(f.value ?? '')
              .toLowerCase()
              .includes(q))
      );
      html += `<div class="panel-tools"><input class="filter" placeholder="Filter fields or values…" value="${esc(panelFilter)}" aria-label="Filter fields"><label class="chk"><input type="checkbox" data-act="filled" ${panelOnlyFilled ? 'checked' : ''}> With values</label></div>`;
      html += `<div class="panel-actions"><button data-act="copyJson">Copy JSON</button><button data-act="copySoql">Copy SOQL</button><button data-act="copyApex">Copy Apex</button></div>`;
      html += `<div class="panel-hint">Click a name or value to copy${panelData.org?.readOnly ? '' : ' · double-click an editable value to edit'}</div>`;
      html += '<div class="fields">';
      for (const f of shown) {
        html += `<div class="field" data-name="${esc(f.name)}"><div class="f-label" title="${esc(f.type)}">${esc(f.label)}<button class="f-api" data-copy="${esc(f.name)}">${esc(f.name)}</button></div><div class="f-value ${f.editable && !panelData.org?.readOnly ? 'editable' : ''}" data-copy-value="1">${fmtValue(f.value)}</div></div>`;
      }
      if (!shown.length) html += '<div class="note">No fields match.</div>';
      html += '</div>';
    }
    panel.innerHTML = html;
    const filter = panel.querySelector('input.filter');
    if (filter && panel.dataset.focusFilter) {
      filter.focus();
      filter.setSelectionRange(filter.value.length, filter.value.length);
    }
  };

  const openRecordPanel = () => {
    const record = currentRecord();
    if (!record) return;
    panelOpen = true;
    panelData = null;
    panel.classList.remove('hidden');
    renderPanel();
    send({ action: 'getRecordData', sObjectType: record.sObjectType, id: record.id }, res => {
      if (!panelOpen) return;
      panelData = res?.success ? res : { error: res?.error || 'Could not load the record.' };
      panel.dataset.focusFilter = '1';
      renderPanel();
    });
  };
  const closePanel = () => {
    panelOpen = false;
    panel.classList.add('hidden');
    delete host.dataset.panel;
  };

  const flash = (el, text = 'Copied') => {
    const old = el.getAttribute('data-flash');
    if (old) return;
    el.setAttribute('data-flash', text);
    setTimeout(() => el.removeAttribute('data-flash'), 900);
  };

  panel.addEventListener('input', e => {
    if (e.target.matches('input.filter')) {
      panelFilter = e.target.value;
      panel.dataset.focusFilter = '1';
      renderPanel();
    }
  });
  panel.addEventListener('change', e => {
    if (e.target.matches('[data-act="filled"]')) {
      panelOnlyFilled = e.target.checked;
      delete panel.dataset.focusFilter;
      renderPanel();
    }
  });
  panel.addEventListener('click', e => {
    const record = currentRecord();
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'close') return closePanel();
    if (!panelData?.fields || !record) return;
    const filled = panelData.fields.filter(
      f => f.value !== null && f.type !== 'address' && f.type !== 'location'
    );
    if (act === 'copyJson') {
      const obj = Object.fromEntries(panelData.fields.map(f => [f.name, f.value]));
      navigator.clipboard.writeText(JSON.stringify(obj, null, 2)).then(() => flash(e.target));
    } else if (act === 'copySoql') {
      const names = panelData.fields
        .filter(f => f.type !== 'address' && f.type !== 'location')
        .map(f => f.name);
      navigator.clipboard
        .writeText(
          `SELECT ${names.join(', ')}\nFROM ${record.sObjectType}\nWHERE Id = '${record.id}'`
        )
        .then(() => flash(e.target));
    } else if (act === 'copyApex') {
      const lit = v =>
        typeof v === 'number' || typeof v === 'boolean'
          ? String(v)
          : `'${String(v).replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
      const assignable = filled.filter(f => f.editable);
      const apex = `${record.sObjectType} rec = new ${record.sObjectType}(\n  Id = '${record.id}'${assignable.map(f => `,\n  ${f.name} = ${lit(f.value)}`).join('')}\n);`;
      navigator.clipboard.writeText(apex).then(() => flash(e.target));
    }
    const api = e.target.closest('[data-copy]');
    if (api) navigator.clipboard.writeText(api.dataset.copy).then(() => flash(api));
    const val = e.target.closest('[data-copy-value]');
    if (val && !val.querySelector('input')) {
      const f = panelData.fields.find(x => x.name === val.parentElement.dataset.name);
      navigator.clipboard
        .writeText(
          f.value === null
            ? ''
            : typeof f.value === 'object'
              ? JSON.stringify(f.value)
              : String(f.value)
        )
        .then(() => flash(val));
    }
  });
  panel.addEventListener('dblclick', e => {
    const valEl = e.target.closest('.f-value.editable');
    if (!valEl || valEl.querySelector('input')) return;
    const record = currentRecord();
    const f = panelData.fields.find(x => x.name === valEl.parentElement.dataset.name);
    const input = document.createElement('input');
    input.className = 'edit';
    input.value = f.value === null ? '' : String(f.value);
    valEl.textContent = '';
    valEl.appendChild(input);
    input.focus();
    input.select();
    const cancel = () => renderPanel();
    input.addEventListener('keydown', ev => {
      ev.stopPropagation();
      if (ev.key === 'Escape') cancel();
      if (ev.key !== 'Enter') return;
      const newVal = input.value;
      if (String(f.value ?? '') === newVal) return cancel();
      const isProd = panelData.org?.env === 'production' || health?.org?.env === 'production';
      if (isProd) {
        const name = panelData.org?.name || health?.org?.name || 'production';
        const typed = window.prompt(`Production org. Type "${name}" to save ${f.name}:`);
        if ((typed || '').trim().toLowerCase() !== name.trim().toLowerCase()) return cancel();
      }
      input.disabled = true;
      send(
        {
          action: 'updateRecordField',
          sObjectType: record.sObjectType,
          id: record.id,
          field: f.name,
          value: newVal,
          before: f.value,
        },
        res => {
          if (res?.success) {
            f.value = res.value;
            renderPanel();
            const el = panel.querySelector(`.field[data-name="${CSS.escape(f.name)}"] .f-value`);
            if (el) flash(el, 'Saved — reload the page to see it');
          } else {
            input.disabled = false;
            input.title = res?.error || 'Save failed';
            input.classList.add('bad');
          }
        }
      );
    });
    input.addEventListener('blur', () => !input.disabled && cancel());
  });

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
      if (panelOpen) currentRecord() ? openRecordPanel() : closePanel();
    }
  }, 700);

  (document.body || document.documentElement).appendChild(host);
})();
