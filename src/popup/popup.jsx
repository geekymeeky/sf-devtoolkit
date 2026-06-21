// src/popup/popup.js
import * as storage from "../lib/storage.js";
import { smartLaunch } from "../lib/sfClient.js";
import { scanAndCaptureActiveSession } from "../lib/sessionScanner.js";

function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "class") node.className = v;
    else if (k.startsWith("on")) node.addEventListener(k.slice(2).toLowerCase(), v);
    else node.setAttribute(k, v);
  }
  for (const c of [].concat(children)) {
    if (c) node.append(c.nodeType ? c : document.createTextNode(c));
  }
  return node;
}

function openApp(hash = "") {
  chrome.tabs.create({ url: chrome.runtime.getURL("src/app/app.html") + hash });
}

async function render() {
  await storage.loadSession();
  const meta = await storage.getVaultMeta();
  const isLocked = await storage.isLocked();

  if (!meta.enabled) {
    await storage.loadUnencryptedTokensIfAny();
  } else if (isLocked) {
    await scanAndCaptureActiveSession(true);
  }

  const listEl = document.getElementById("orgList");
  const orgs = await storage.getOrgs();
  const activeId = await storage.getActiveOrgId();
  document.getElementById("lockPill").hidden = !meta.enabled;

  let ids = Object.keys(orgs);
  listEl.innerHTML = "";

  if (isLocked) {
    const lockHint = el("div", { class: "org-row", style: "color: var(--warn); font-size: 11.5px; cursor: pointer;", onClick: () => { openApp("#/orgs"); window.close(); } }, "🔒 Vault is locked. Click here to unlock.");
    listEl.append(lockHint);
    
    const validIds = [];
    for (const id of ids) {
      if (await storage.getTokens(id).catch(() => null)) {
        validIds.push(id);
      }
    }
    ids = validIds;
  }

  if (ids.length === 0) {
    listEl.append(
      el("div", { class: "empty-hint", style: "line-height: 1.5; padding: 12px 20px;" }, isLocked ? "No active sessions captured." : "Connect your first org to run blazing-fast SOQL queries and explore metadata. Everything stays securely on your machine.")
    );
    return;
  }

  for (const id of ids) {
    const org = orgs[id];
    const row = el(
      "div",
      {
        class: "org-row" + (id === activeId ? " active" : ""),
        onClick: async () => {
          await storage.setActiveOrgId(id);
          openApp("#/query");
        },
        style: "cursor: pointer;"
      },
      [
        el("span", { class: "dot " + (id === activeId ? "dot-live" : "") }),
        el("div", { class: "org-meta" }, [
          el("div", { class: "org-label" }, org.label),
          el("div", { class: "org-sub" }, `${org.username || ""} · ${org.env}`),
        ]),
        el("button", {
          class: "org-launch-btn",
          title: "Launch Org in Browser",
          onClick: async (e) => {
            e.stopPropagation();
            try {
              document.body.style.cursor = 'wait';
              e.target.innerText = "…";
              await smartLaunch(id);
              window.close();
            } catch (err) {
              document.body.style.cursor = 'default';
              e.target.innerText = "↗";
              if (err.message && err.message.includes("Vault is locked")) {
                openApp();
                window.close();
              } else {
                alert(err.message);
              }
            }
          }
        }, "↗")
      ]
    );
    listEl.append(row);
  }
}

document.getElementById("addOrgBtn").addEventListener("click", () => openApp("#/orgs/new"));
document.getElementById("openAppBtn").addEventListener("click", () => openApp("#/query"));

render();
