(function () {
  if (document.getElementById('sf-devtoolkit-root')) return;

  const root = document.createElement('div');
  root.id = 'sf-devtoolkit-root';

  const menu = document.createElement('div');
  menu.id = 'sf-devtoolkit-menu';
  menu.className = 'sf-devtoolkit-hidden';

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
    let html = `<div class="sf-devtoolkit-header">Salesforce Toolkit</div>`;

    if (health && health.success) {
      currentUserId = health.userId;
      isDebugMode = health.isDebugMode;
      const apiLimit = health.limits?.DailyApiRequests;
      const pct = apiLimit ? Math.round((apiLimit.Remaining / apiLimit.Max) * 100) : 0;
      const type = health.org?.env === 'sandbox' ? '🟢 Sandbox' : '🔴 Prod';

      html += `
        <div style="padding: 0 16px 8px; font-size: 11px;">
          <div style="display: flex; justify-content: space-between; margin-bottom: 4px;">
            <span style="font-weight: bold;">${type}</span>
            <span style="color: var(--text-dim);">${health.org?.id || ''}</span>
          </div>
          ${
            apiLimit
              ? `
          <div style="display: flex; justify-content: space-between; color: ${pct < 20 ? 'red' : '#64748b'};">
            <span>API Usage</span>
            <span>${apiLimit.Max - apiLimit.Remaining} / ${apiLimit.Max}</span>
          </div>
          `
              : ''
          }
        </div>
        <div class="sf-devtoolkit-items">
          <button data-action="toggleLwc" style="display: flex; justify-content: space-between;">
            <span>LWC Debug Mode</span>
            <span style="color: ${isDebugMode ? '#22c55e' : '#cbd5e1'}; font-weight: bold;">
              ${isDebugMode ? 'ON' : 'OFF'}
            </span>
          </button>
        </div>
        <div class="sf-devtoolkit-divider"></div>
      `;
    } else if (health && !health.success) {
      html += `<div style="padding: 0 16px 8px; font-size: 11px; color: #ef4444;">${health.error}</div><div class="sf-devtoolkit-divider"></div>`;
    } else {
      html += `<div style="padding: 0 16px 8px; font-size: 11px; color: #64748b;">Loading org data...</div><div class="sf-devtoolkit-divider"></div>`;
    }

    html += `
      <div class="sf-devtoolkit-items">
        <button data-route="/query">🔍 Query & Export</button>
        <button data-route="/import">📥 Data Import</button>
        <button data-route="/metadata">⚙️ Metadata & Objects</button>
        <button data-route="/rest">⚡ REST Console</button>
      </div>
      
      <div class="sf-devtoolkit-divider"></div>
      <div class="sf-devtoolkit-header">Quick Setup</div>
      <div class="sf-devtoolkit-items sf-devtoolkit-grid">
        <button data-setup="/lightning/setup/ManageUsers/home">👥 Users</button>
        <button data-setup="/lightning/setup/PermSets/home">🔐 Perms</button>
        <button data-setup="/lightning/setup/Flows/home">🔄 Flows</button>
        <button data-setup="/_ui/common/apex/debug/ApexCSIPage">💻 Dev Console</button>
      </div>
    `;

    if (record) {
      const id18 = to18(record.id);
      html += `
        <div class="sf-devtoolkit-divider"></div>
        <div class="sf-devtoolkit-context">Record: ${record.sObjectType}</div>
        <div class="sf-devtoolkit-items">
          <button data-action="copyId" data-id="${id18}">📋 Copy ID (${id18})</button>
          <button data-action="showData" data-id="${id18}" data-obj="${record.sObjectType}">📝 Show All Data</button>
          <button data-action="objectSetup" data-obj="${record.sObjectType}">🛠️ Object Setup</button>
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
        btn.innerText = '✅ Copied!';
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
        lwcBtn.innerHTML = `<span>Updating...</span>`;
        chrome.runtime.sendMessage(
          { action: 'toggleLwcDebugMode', userId: currentUserId, enabled: newState },
          res => {
            if (res && res.success) {
              isDebugMode = newState;
              updateMenu(health); // Re-render with new state
            } else {
              lwcBtn.innerHTML = `<span>Error updating</span>`;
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
