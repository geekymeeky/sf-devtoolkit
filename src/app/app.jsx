// src/app/app.js
import * as storage from "../lib/storage.js";
import * as sfClient from "../lib/sfClient.js";
import { scanAndCaptureActiveSession } from "../lib/sessionScanner.js";

import { mountOrgsPanel } from "./panels/orgsPanelWrapper.jsx";
import { mountQueryPanel } from "./panels/queryPanelWrapper.jsx";
import { mountMetadataPanel } from "./panels/metadataPanelWrapper.jsx";
import { mountSavedPanel } from "./panels/savedPanelWrapper.jsx";
import { mountSettingsPanel } from "./panels/settingsPanelWrapper.jsx";
import { mountRestPanel } from "./panels/restPanelWrapper.jsx";

const routeOutlet = document.getElementById("routeOutlet");
const navItems = [...document.querySelectorAll(".nav-item")];

// ---------------- Toasts ----------------
export function toast(message, type = "info") {
  const host = document.getElementById("toastHost");
  const node = document.createElement("div");
  node.className = "toast" + (type === "error" ? " toast-error" : type === "success" ? " toast-success" : "");
  node.textContent = message;
  host.appendChild(node);
  setTimeout(() => node.remove(), 4200);
}

// ---------------- Org switcher ----------------
async function refreshOrgSwitcher() {
  const orgs = await storage.getOrgs();
  const activeId = await storage.getActiveOrgId();
  const isLocked = await storage.isLocked();
  
  let ids = Object.keys(orgs);
  if (isLocked) {
    const validIds = [];
    for (const id of ids) {
      try {
        if (await storage.getTokens(id)) validIds.push(id);
      } catch (e) { }
    }
    ids = validIds;
  }

  const dot = document.getElementById("orgSwitcherDot");
  const label = document.getElementById("orgSwitcherLabel");

  if (!activeId || !orgs[activeId]) {
    dot.className = "dot";
    label.textContent = ids.length ? "Select an org" : "No org connected";
  } else {
    dot.className = "dot dot-live";
    label.textContent = orgs[activeId].label;
  }

  const menu = document.getElementById("orgSwitcherMenu");
  menu.innerHTML = "";

  if (isLocked) {
    const lockMsg = document.createElement("div");
    lockMsg.className = "org-row";
    lockMsg.style.color = "var(--warn)";
    lockMsg.style.fontSize = "11.5px";
    lockMsg.style.cursor = "pointer";
    lockMsg.innerHTML = "🔒 Vault is locked. Go to Orgs panel to unlock.";
    lockMsg.addEventListener("click", () => {
      menu.hidden = true;
      navigate("orgs");
    });
    menu.appendChild(lockMsg);
    menu.appendChild(document.createElement("hr"));
  }

  if (ids.length === 0) {
    const empty = document.createElement("div");
    empty.className = "org-row";
    empty.style.color = "var(--text-dim)";
    empty.textContent = isLocked ? "No active sessions captured." : "No orgs yet — add one below.";
    menu.appendChild(empty);
  } else {
    const groups = {};
    for (const id of ids) {
      const org = orgs[id];
      const g = org.group || "Ungrouped";
      if (!groups[g]) groups[g] = [];
      groups[g].push(org);
    }
    
    const sortedGroups = Object.keys(groups).sort((a, b) => {
      if (a === "Ungrouped") return 1;
      if (b === "Ungrouped") return -1;
      return a.localeCompare(b);
    });

    for (const g of sortedGroups) {
      if (g !== "Ungrouped" || sortedGroups.length > 1) {
        const header = document.createElement("div");
        header.style = "padding: 8px 12px 4px 12px; font-size: 11px; font-weight: 700; color: var(--text-dim); text-transform: uppercase; letter-spacing: 0.5px;";
        header.textContent = g;
        menu.appendChild(header);
      }
      
      for (const org of groups[g]) {
        const id = org.id;
        const row = document.createElement("button");
        row.className = "org-row" + (id === activeId ? " active" : "");
        row.innerHTML = `<span class="dot ${id === activeId ? "dot-live" : ""}"></span>
          <span style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;">
            <div style="font-weight:600;">${escapeHtml(org.label)}</div>
            <div style="font-size:10.5px;color:var(--text-faint);">${escapeHtml(org.username || "")} · ${org.env}</div>
          </span>`;
        row.addEventListener("click", async () => {
          await storage.setActiveOrgId(id);
          menu.hidden = true;
          await refreshOrgSwitcher();
          await refreshApiLimitBadge();
          window.dispatchEvent(new CustomEvent("sf:active-org-changed"));
        });
        menu.appendChild(row);
      }
    }
  }
  const hr = document.createElement("hr");
  menu.appendChild(hr);
  const addBtn = document.createElement("button");
  addBtn.className = "org-row";
  addBtn.textContent = "+ Add another org";
  addBtn.addEventListener("click", () => {
    menu.hidden = true;
    navigate("orgs");
  });
  menu.appendChild(addBtn);

  await refreshApiLimitBadge();
}

async function refreshApiLimitBadge() {
  const badge = document.getElementById("apiLimitBadge");
  const org = await getActiveOrg();
  if (!org) {
    badge.hidden = true;
    return;
  }
  try {
    const limits = await sfClient.getLimits(org);
    const dr = limits?.DailyApiRequests;
    if (dr) {
      const used = dr.Max - dr.Remaining;
      const pct = Math.round((used / dr.Max) * 100);
      badge.hidden = false;
      badge.textContent = `API ${used.toLocaleString()}/${dr.Max.toLocaleString()} (${pct}%)`;
      badge.classList.toggle("pill-warn", pct >= 75);
    }
  } catch {
    badge.hidden = true;
  }
}

function escapeHtml(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

export async function getActiveOrg() {
  const orgs = await storage.getOrgs();
  const activeId = await storage.getActiveOrgId();
  return activeId ? orgs[activeId] || null : null;
}

document.getElementById("orgSwitcherBtn").addEventListener("click", () => {
  const menu = document.getElementById("orgSwitcherMenu");
  menu.hidden = !menu.hidden;
});
document.addEventListener("click", (e) => {
  const wrap = document.getElementById("orgSwitcher");
  if (!wrap.contains(e.target)) document.getElementById("orgSwitcherMenu").hidden = true;
});

// ---------------- Router ----------------
const ROUTES = {
  query: mountQueryPanel,
  metadata: mountMetadataPanel,
  saved: mountSavedPanel,
  orgs: mountOrgsPanel,
  settings: mountSettingsPanel,
  rest: mountRestPanel,
};

export async function navigate(route, param) {
  if (!ROUTES[route]) route = "query";
  navItems.forEach((b) => b.classList.toggle("active", b.dataset.route === route));
  location.hash = "#/" + route + (param ? "/" + param : "");
  routeOutlet.innerHTML = "";
  const ctx = { toast, navigate, getActiveOrg, refreshOrgSwitcher, escapeHtml };
  await ROUTES[route](routeOutlet, ctx, param);
}

navItems.forEach((btn) =>
  btn.addEventListener("click", () => navigate(btn.dataset.route))
);

const sidebarToggle = document.getElementById("sidebarToggle");
if (sidebarToggle) {
  // Initialize from storage immediately
  if (localStorage.getItem("sf_app_sidebar_collapsed") === "true") {
    document.getElementById("appShell").classList.add("collapsed");
  }

  sidebarToggle.addEventListener("click", () => {
    const shell = document.getElementById("appShell");
    shell.classList.toggle("collapsed");
    localStorage.setItem("sf_app_sidebar_collapsed", shell.classList.contains("collapsed"));
  });
}

function routeFromHash() {
  const parts = location.hash.replace(/^#\//, "").split("/");
  return { route: parts[0] || "query", param: parts[1] };
}

// ---------------- Lock screen ----------------
async function checkLockAndBoot() {
  const meta = await storage.getVaultMeta();
  const orgs = await storage.getOrgs();
  const hasOrgs = Object.keys(orgs).length > 0;

  if (meta.enabled && !hasOrgs) {
    await storage.forceDisableVault();
    meta.enabled = false;
  }

  await storage.loadSession();

  if (!meta.enabled) {
    await storage.loadUnencryptedTokensIfAny();
  }
  await scanAndCaptureActiveSession(true);

  const lockScreen = document.getElementById("lockScreen");
  const shell = document.getElementById("appShell");

  if (lockScreen) lockScreen.hidden = true;
  if (shell) shell.style.display = "";

  await bootApp();
}

// Lock UI moved to OrgsPanel
// Kept global unlock doUnlock as a no-op just in case it's called
async function doUnlock() { }

const emergencyResetBtn = document.getElementById("emergencyResetBtn");
if (emergencyResetBtn) {
  emergencyResetBtn.addEventListener("click", async () => {
    if (confirm("This will permanently delete all saved orgs, queries, and settings. Continue?")) {
      await storage.wipeAllLocalData();
      location.reload();
    }
  });
}

document.getElementById("lockNowBtn").addEventListener("click", async () => {
  const meta = await storage.getVaultMeta();
  if (!meta.enabled) {
    toast("Set a passphrase under Settings → Security to enable locking.");
    return;
  }
  storage.lockVault();
  location.reload();
});

// Auto-lock after inactivity
setInterval(async () => {
  const meta = await storage.getVaultMeta();
  if (!meta.enabled) return;
  const settings = await storage.getSettings();
  const limitMs = (settings.autoLockMinutes || 15) * 60 * 1000;
  if ((await storage.msSinceActivity()) > limitMs) {
    await storage.lockVault();
    location.reload();
  }
}, 30000);
["click", "keydown", "mousemove"].forEach((evt) =>
  document.addEventListener(evt, () => storage.touchActivity(), { passive: true })
);

async function bootApp() {
  const settings = await storage.getSettings();
  if (settings.theme) document.documentElement.className = "theme-" + settings.theme;
  await refreshOrgSwitcher();
  const { route, param } = routeFromHash();
  await navigate(route, param);
}

checkLockAndBoot();
