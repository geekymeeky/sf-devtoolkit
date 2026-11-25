# SF DevToolkit

A local-first Salesforce developer toolkit, built as a Chrome extension: multi-org login
manager, a SOQL workbench with autocomplete, a metadata explorer, saved queries, query
history, and CSV/JSON export.

**The entire product runs in your browser.** There is no backend. No request — login,
query, describe call, or export — ever passes through any server other than your own
Salesforce instance. Read [Security model](#security-model) for the full breakdown.

---

## What's inside

| Area | What it does |
|---|---|
| **Orgs** | Connect any number of Production, Sandbox, or My Domain orgs via OAuth 2.0 + PKCE. Switch active org from the top bar or the toolbar popup. |
| **Query** | SOQL editor with context-aware autocomplete (objects, fields, relationship hops, keywords), `⌘/Ctrl+Enter` to run, sortable results grid, pagination, CSV/JSON export, Tooling API toggle. |
| **Metadata** | Searchable list of every SObject, full field describe (type, length, picklist values, relationships, required/read-only), one click to build a query from selected fields. |
| **Saved & History** | Save queries with names/tags, full run history with row counts and timings, re-run anything in one click. |
| **Settings** | API version, optional passphrase encryption for stored tokens, auto-lock, cache clearing, full data wipe. |

---

## Quick start

### 1. Load the extension

1. Download/unzip this folder.
2. Open `chrome://extensions`, enable **Developer mode** (top right).
3. Click **Load unpacked** and select the `sf-devtoolkit` folder.
4. Click the puzzle-piece icon in Chrome's toolbar and pin **SF DevToolkit**.

### 2. Register an OAuth client in Salesforce

This extension never ships with embedded credentials — you register your own OAuth client
in your org so you stay in full control of what's authorized. This takes about 2 minutes.

> ⚠️ **As of the Spring '26 release, Salesforce no longer allows creating new Connected
> Apps in most orgs** — use an **External Client App (ECA)** instead (Setup → App Manager
> → New External Client App). If your org still offers "New Connected App," that works too
> and is slightly simpler. Steps for both are below. Salesforce's own field labels can
> shift between releases — if something's named slightly differently, look for the nearest
> equivalent.

First, grab your callback URL: open the extension popup → it's not shown there, so instead
open the **Orgs** tab inside the app (toolbar icon → "Open DevToolkit" → **Orgs** → **+ Add
org**) — the modal displays the exact callback URL to register, in the form:

```
https://<your-extension-id>.chromiumapp.org/
```

**Option A — External Client App (current orgs, Spring '26+):**

1. Setup → *App Manager* → **New External Client App**.
2. Fill in Name, API name, Contact email → Create.
3. Open the app, expand **API (Enable OAuth Settings)** → check **Enable OAuth**.
4. **Callback URL**: paste the `chromiumapp.org` URL from step above.
5. **OAuth Scopes**: add `api` (Manage user data via APIs) and `refresh_token` (Perform
   requests at any time).
6. **Flow Enablement**: check **Enable Authorization Code and Credentials Flow**.
7. **Security**: check **Require Proof Key for Code Exchange (PKCE) Extension for
   Supported Authorization Flows**. Leave *Require Secret for Web Server Flow* and
   *Require Secret for Refresh Token Flow* **unchecked** — this extension is a public
   client and authenticates with PKCE, not a secret.
8. Save, then go to **External Client App Manager** → your app → **Edit Policies** (or
   similar) and pre-authorize the users/profiles/permission sets who should be able to use
   it. ECAs are closed-by-default, so this step is required or logins will fail with an
   authorization error.
9. New ECAs can take a little while (Salesforce documents up to ~30 minutes) to become
   active. If your first login attempt fails immediately after creating it, wait and retry.
10. Copy the **Consumer Key** (Client ID) — you'll paste it into the extension.

**Option B — Connected App (older orgs where this is still offered):**

1. Setup → *App Manager* → **New Connected App**.
2. Fill in Name, API name, Contact email.
3. Check **Enable OAuth Settings**.
4. **Callback URL**: paste the `chromiumapp.org` URL.
5. **Selected OAuth Scopes**: add `api` and `refresh_token` (and `offline_access` if listed
   separately).
6. Check **Require Proof Key for Code Exchange (PKCE) Extension**. Leave "Require Secret
   for Web Server Flow" unchecked.
7. Save. Connected Apps can take a few minutes to propagate.
8. Copy the **Consumer Key**.

### 3. Connect your org

Back in the extension: **Orgs → + Add org** → choose Production / Sandbox / My Domain →
paste the Consumer Key → **Connect with OAuth**. A Salesforce login window opens; approve
access, and you're in.

### 4. Start querying

Go to **Query**, write or autocomplete a SOQL statement, `⌘/Ctrl+Enter` to run. Use
**Metadata** to browse objects and build a query from checked fields in one click.

---

## Security model

This was designed against a simple rule: **assume nothing downstream can be trusted, so
keep everything upstream of Salesforce itself out of the picture entirely.**

- **No backend, ever.** Every network call — OAuth token exchange, SOQL query, describe
  call, limits check — goes directly from this extension to your org's own instance URL or
  Salesforce's login host. There is nothing else in the request path.
- **OAuth 2.0 Authorization Code + PKCE.** This extension is a public client: it holds no
  client secret, because PKCE makes a stored secret unnecessary. You control the OAuth
  client (External Client App / Connected App) entirely from your own org's Setup.
- **chrome.storage.local only.** Tokens and data are never written to
  `chrome.storage.sync`, which would replicate them to your Google account in the cloud.
  Everything stays on this device.
- **Optional encryption at rest.** Turn on the vault under Settings → Security and stored
  tokens are encrypted with AES-256-GCM. The key is derived from your recovery key with
  PBKDF2-SHA256 (600,000 iterations), then split with HKDF into an encryption key and a
  separate verifier, so the verifier stored on disk can't decrypt anything. The recovery
  key itself is never stored.
- **Unlocked state lives in memory only.** While the vault is unlocked, the derived key and
  decrypted tokens are kept in `chrome.storage.session`: in memory, never written to disk,
  not readable by web pages or content scripts, and shared by the extension's own pages so
  you unlock once. It's cleared when you lock, when auto-lock fires (configurable), or when
  the browser closes.
- **Captured browser sessions are never written to disk.** Sessions picked up from tabs
  where you're already logged in are kept in session memory only.
- **Saved passwords require the vault.** Org passwords (for Smart Launch) can only be saved
  while vault encryption is on, and are deleted if you turn it off.
- **Touch ID never stores your recovery key.** It uses the WebAuthn PRF extension: your
  device's authenticator releases a secret only after a fingerprint, and that secret
  unwraps the vault key. Devices without PRF support can't enable Touch ID.
- **Locked-down CSP.** The manifest's Content-Security-Policy blocks any remote script,
  and `connect-src` is restricted to `*.salesforce.com` / `*.force.com` — so even in a
  worst-case bug, this extension cannot phone data home to anywhere else.
- **No telemetry, analytics, or error reporting of any kind.**
- **Panic button.** Settings → "Wipe everything" deletes every org connection, token,
  saved query, history entry, and cached describe — instantly, locally, no confirmation
  email, no server round-trip.

The one thing this model *can't* protect against is the device itself being compromised
(malware with OS-level access, a malicious extension with broad permissions, etc.) — no
purely client-side tool can. Passphrase encryption + auto-lock narrows that window as much
as is reasonably possible for a browser extension.

---

## Architecture

```
sf-devtoolkit/
├── manifest.json              Manifest V3, minimal permissions (storage, identity)
├── package.json               Dependencies (React, Vite, crxjs)
├── vite.config.js             Vite configuration for building the extension
├── icons/
├── src/
│   ├── background.js          First-run onboarding only — holds no secrets, no routing
│   ├── lib/
│   │   ├── crypto.js          AES-GCM + PBKDF2 vault crypto, PKCE helpers
│   │   ├── storage.js         Single source of truth over chrome.storage.local
│   │   ├── oauth.js           OAuth Authorization Code + PKCE login/refresh
│   │   ├── sfClient.js        REST/Tooling/Bulk API wrapper, transparent token refresh
│   │   ├── soqlAutocomplete.js Context-aware SOQL suggestion engine
│   │   └── exportUtils.js     CSV/JSON flattening + Blob download
│   ├── popup/                 Toolbar quick org-switcher
│   ├── app/
│   │   ├── app.html / app.jsx / app.css   React Shell: routing, lock screen, org switcher
│   │   └── panels/
│   │       ├── OrgsPanel.jsx      Login manager
│   │       ├── QueryPanel.jsx     SOQL workbench
│   │       ├── MetadataPanel.jsx  Object/field explorer
│   │       ├── SavedPanel.jsx     Saved queries + history
│   │       └── SettingsPanel.jsx  API version, vault, data wipe
│   └── styles/                Shared design tokens (no remote fonts/assets)
```

Built with **React** and **Vite** for a modern, responsive UI. It maintains the "local-first" philosophy—all builds output plain static assets with no remote code execution.

---

## Known limitations (v1) and roadmap

- **SOQL autocomplete is heuristic, not a full parser.** It handles the common cases
  (SELECT/FROM/WHERE/ORDER BY, single-hop relationship traversal like `Account.Name`) but
  won't be perfect on deeply nested subqueries or multi-hop relationships
  (`Owner.Manager.Email`).
- **No syntax highlighting** in the editor yet — it's a plain textarea. Autocomplete and
  execution work fully; color highlighting is a nice-to-have for a later pass.
- **Bulk API 2.0 Supported** for massive data exports. Use the `Bulk v2` toggle for queries expected to return millions of rows.
- **Limited write operations** — record edits and deletions are supported in the data grid, but this tool is primarily optimized for read/query/explore workflows.
- **Chrome only** (Manifest V3 + `chrome.identity`). Firefox/Edge ports are possible but
  not done here.

## Troubleshooting

- **`redirect_uri_mismatch`** — the callback URL registered in your External Client
  App/Connected App doesn't exactly match the one shown in the "Add org" modal. Re-copy it;
  it's derived from your extension's ID and changes if you reload the extension with a
  different ID.
- **`invalid_client_id` or login window closes immediately** — double-check the Consumer
  Key was pasted in full, and that OAuth settings were saved (and, for ECAs, that the app
  has finished propagating — can take up to ~30 minutes after creation).
- **"This app isn't authorized for your use" after login (ECA only)** — you likely skipped
  the pre-authorization step (External Client App Manager → assign your profile/permission
  set).
- **Login popup blocked** — `chrome.identity.launchWebAuthFlow` opens its own window type
  that Chrome generally doesn't block, but if your org enforces extra security policies on
  managed Chrome profiles, check with your IT admin.
