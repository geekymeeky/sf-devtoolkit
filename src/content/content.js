(function () {
  if (document.getElementById('sf-devtoolkit-root')) return;

  const root = document.createElement('div');
  root.id = 'sf-devtoolkit-root';

  const menu = document.createElement('div');
  menu.id = 'sf-devtoolkit-menu';
  menu.className = 'sf-devtoolkit-hidden';

  // Everything interpolated into the menu's HTML goes through esc(): error messages and
  // org names come from the network and must never be treated as markup.
  const esc = v =>
    String(v ?? '').replace(
      /[&<>"']/g,
      c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]
    );

  const to18 = id => {
    if (!id || id.length !== 15) return id;
    let suffix = '';
    for (let i = 0; i < 3; i++) {
      let f = 0;
      for (let j = 0; j < 5; j++) {
        let c = id.charAt(i * 5 + j);
        if (c >= 'A' && c <= 'Z') f += 1 << j;
      }
      suffix += 'ABCDEFGHIJKLMNOPQRSTUVWXYZ012345'.charAt(f);
    }
    return id + suffix;
  };

  const isRecordPage = () => {
    const match = window.location.pathname.match(
      /\/lightning\/r\/([a-zA-Z0-9_]+)\/([a-zA-Z0-9]{15,18})\/view/
    );
    if (match) return { sObjectType: match[1], id: match[2] };
    return null;
  };

  let currentUserId = null;
  let isDebugMode = false;

  const updateMenu = (health = null) => {
    const record = isRecordPage();

    // Header & Health
    let html = `
      <div class="sf-devtoolkit-brand">
        <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" style="color: #ffffff"><path d="M158.5 85C154.8 63.8 136.4 48 114 48C95.2 48 79.1 59.4 71.8 75.6C49.9 77.8 32 96.2 32 119C32 143.3 51.7 163 76 163H158C178.4 163 195 146.4 195 126C195 106.6 180.1 90.7 161.2 86.8C160.4 86.1 159.5 85.5 158.5 85Z" fill="currentColor" stroke="none"/><path d="M100 135L75 110L100 85M130 135L155 110L130 85" stroke="#000000" stroke-width="16" stroke-linecap="round" stroke-linejoin="round"/><path d="M115 75L105 145" stroke="#000000" stroke-width="16" stroke-linecap="round"/></svg>
        <span>SF DevToolkit</span>
      </div>`;

    if (health && health.success) {
      currentUserId = health.userId;
      isDebugMode = health.isDebugMode;
      const apiLimit = health.limits?.DailyApiRequests;
      const pct = apiLimit ? Math.round((apiLimit.Remaining / apiLimit.Max) * 100) : 0;
      const isSandbox = health.org?.env === 'sandbox';

      html += `
        <div class="sf-devtoolkit-status-card">
          <div class="sf-devtoolkit-status-row">
            <span class="sf-devtoolkit-badge ${isSandbox ? 'badge-sandbox' : 'badge-prod'}">
              <span class="pulse-dot"></span>
              ${isSandbox ? 'Sandbox' : 'Production'}
            </span>
            <span class="sf-devtoolkit-meta" title="${esc(health.org?.id)}">${esc(health.org?.name || health.org?.id)}</span>
          </div>
          ${
            apiLimit
              ? `
          <div class="sf-devtoolkit-status-row" style="margin-top: 8px;">
            <span class="sf-devtoolkit-meta">API Usage</span>
            <span style="font-weight: 600; color: ${pct < 20 ? '#ef4444' : 'inherit'};">
              ${esc(apiLimit.Max - apiLimit.Remaining)} / ${esc(apiLimit.Max)}
            </span>
          </div>
          <div class="sf-devtoolkit-progress-bar">
            <div class="sf-devtoolkit-progress-fill" style="width: ${100 - pct}%; background: ${pct < 20 ? '#ef4444' : '#ffffff'};"></div>
          </div>
          `
              : ''
          }
        </div>
      `;
    } else if (health && !health.success) {
      html += `<div class="sf-devtoolkit-error-card">${esc(health.error)}</div>`;
    } else {
      html += `<div class="sf-devtoolkit-loading-card">
        <svg class="sf-spinner" viewBox="0 0 50 50"><circle cx="25" cy="25" r="20" fill="none" stroke-width="4"></circle></svg>
        Loading workspace...
      </div>`;
    }

    html += `
      <div class="sf-devtoolkit-section-title">Workspace</div>
      <div class="sf-devtoolkit-grid sf-devtoolkit-main-grid">
        <button data-route="/query" class="sf-devtoolkit-card-btn">
          <span class="sf-icon">🔍</span>
          <span>Query</span>
        </button>
        <button data-route="/import" class="sf-devtoolkit-card-btn">
          <span class="sf-icon">📥</span>
          <span>Import</span>
        </button>
        <button data-route="/metadata" class="sf-devtoolkit-card-btn">
          <span class="sf-icon">⚙️</span>
          <span>Metadata</span>
        </button>
        <button data-route="/rest" class="sf-devtoolkit-card-btn">
          <span class="sf-icon">⚡</span>
          <span>REST API</span>
        </button>
      </div>
      
      <div class="sf-devtoolkit-section-title">Quick Actions</div>
      <div class="sf-devtoolkit-list">
        ${
          health && health.success
            ? `
        <button data-action="toggleLwc" class="sf-devtoolkit-list-item">
          <div class="sf-devtoolkit-list-content">
            <span class="sf-icon">🌐</span>
            <span>LWC Debug Mode</span>
          </div>
          <div class="sf-devtoolkit-toggle ${isDebugMode ? 'active' : ''}"></div>
        </button>
        `
            : ''
        }
        <button data-setup="/lightning/setup/ManageUsers/home" class="sf-devtoolkit-list-item">
          <div class="sf-devtoolkit-list-content"><span class="sf-icon">👥</span><span>Manage Users</span></div>
        </button>
        <button data-setup="/lightning/setup/PermSets/home" class="sf-devtoolkit-list-item">
          <div class="sf-devtoolkit-list-content"><span class="sf-icon">🔐</span><span>Permission Sets</span></div>
        </button>
        <button data-setup="/lightning/setup/Flows/home" class="sf-devtoolkit-list-item">
          <div class="sf-devtoolkit-list-content"><span class="sf-icon">🔄</span><span>Flow Builder</span></div>
        </button>
      </div>
    `;

    if (record) {
      const id18 = to18(record.id);
      html += `
        <div class="sf-devtoolkit-section-title">Current Record (${esc(record.sObjectType)})</div>
        <div class="sf-devtoolkit-list">
          <button data-action="copyId" data-id="${esc(id18)}" class="sf-devtoolkit-list-item">
            <div class="sf-devtoolkit-list-content"><span class="sf-icon">📋</span><span>Copy ID (${esc(id18)})</span></div>
          </button>
          <button data-action="showData" data-id="${esc(id18)}" data-obj="${esc(record.sObjectType)}" class="sf-devtoolkit-list-item">
            <div class="sf-devtoolkit-list-content"><span class="sf-icon">📝</span><span>Show All Data</span></div>
          </button>
          <button data-action="objectSetup" data-obj="${esc(record.sObjectType)}" class="sf-devtoolkit-list-item">
            <div class="sf-devtoolkit-list-content"><span class="sf-icon">🛠️</span><span>Object Setup</span></div>
          </button>
        </div>
      `;
    }

    menu.innerHTML = html;

    menu.querySelectorAll('button[data-route]').forEach(btn => {
      btn.addEventListener('click', () => {
        chrome.runtime.sendMessage({
          action: 'openDevToolkit',
          route: btn.getAttribute('data-route'),
        });
        closeMenu();
      });
    });

    menu.querySelectorAll('button[data-setup]').forEach(btn => {
      btn.addEventListener('click', () => {
        window.open(btn.getAttribute('data-setup'), '_blank');
        closeMenu();
      });
    });

    menu.querySelectorAll('button[data-action="copyId"]').forEach(btn => {
      btn.addEventListener('click', () => {
        navigator.clipboard.writeText(btn.getAttribute('data-id'));
        btn.textContent = '✅ Copied!';
        setTimeout(() => closeMenu(), 750);
      });
    });

    menu.querySelectorAll('button[data-action="showData"]').forEach(btn => {
      btn.addEventListener('click', () => {
        const obj = btn.getAttribute('data-obj');
        const id = btn.getAttribute('data-id');
        const query = `SELECT FIELDS(ALL) FROM ${obj} WHERE Id = '${id}' LIMIT 200`;
        chrome.runtime.sendMessage({
          action: 'openDevToolkit',
          route: `/query?q=${encodeURIComponent(query)}`,
        });
        closeMenu();
      });
    });

    menu.querySelectorAll('button[data-action="objectSetup"]').forEach(btn => {
      btn.addEventListener('click', () => {
        const obj = btn.getAttribute('data-obj');
        window.open(`/lightning/setup/ObjectManager/${obj}/Details/view`, '_blank');
        closeMenu();
      });
    });

    const lwcBtn = menu.querySelector('button[data-action="toggleLwc"]');
    if (lwcBtn) {
      lwcBtn.addEventListener('click', () => {
        const newState = !isDebugMode;
        lwcBtn.textContent = 'Updating...';
        chrome.runtime.sendMessage(
          { action: 'toggleLwcDebugMode', userId: currentUserId, enabled: newState },
          res => {
            if (res && res.success) {
              isDebugMode = newState;
              updateMenu(health); // Re-render with new state
            } else {
              lwcBtn.textContent = `Error: ${res?.error || 'could not update'}`;
            }
          }
        );
      });
    }
  };

  const fab = document.createElement('div');
  fab.id = 'sf-devtoolkit-fab';
  fab.title = 'Salesforce DevToolkit';
  fab.innerHTML = `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 240" style="width: 20px; height: 20px; transform: translateY(-1px) scale(1.15);">
      <path d="M158.5 85C154.8 63.8 136.4 48 114 48C95.2 48 79.1 59.4 71.8 75.6C49.9 77.8 32 96.2 32 119C32 143.3 51.7 163 76 163H158C178.4 163 195 146.4 195 126C195 106.6 180.1 90.7 161.2 86.8C160.4 86.1 159.5 85.5 158.5 85Z" fill="#FFFFFF"/>
      <path d="M100 135L75 110L100 85M130 135L155 110L130 85" stroke="#0176D3" stroke-width="16" stroke-linecap="round" stroke-linejoin="round" fill="none" />
      <path d="M115 75L105 145" stroke="#0176D3" stroke-width="16" stroke-linecap="round" fill="none" />
    </svg>
  `;

  let menuOpen = false;
  let cachedHealth = null;

  const toggleMenu = () => {
    menuOpen = !menuOpen;
    if (menuOpen) {
      updateMenu(cachedHealth);
      menu.classList.remove('sf-devtoolkit-hidden');
      fab.classList.add('sf-devtoolkit-active');

      chrome.runtime.sendMessage({ action: 'fetchOrgHealth' }, res => {
        cachedHealth = res;
        if (menuOpen) updateMenu(res);
      });
    } else {
      closeMenu();
    }
  };

  const closeMenu = () => {
    menuOpen = false;
    menu.classList.add('sf-devtoolkit-hidden');
    fab.classList.remove('sf-devtoolkit-active');
  };

  fab.addEventListener('click', e => {
    e.stopPropagation();
    toggleMenu();
  });

  document.addEventListener('click', e => {
    if (menuOpen && !root.contains(e.target)) {
      closeMenu();
    }
  });

  root.appendChild(menu);
  root.appendChild(fab);
  document.body.appendChild(root);
})();
