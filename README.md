# SF DevToolkit

**Docs, shortcuts and recipes:** https://geekymeeky.github.io/sf-devtoolkit/ (from `docs/`)

A local-first Salesforce developer toolkit, built as a Chrome extension: multi-org login
manager, a SOQL workbench with autocomplete, a metadata explorer, saved queries, query
history, and CSV/JSON export.

**The entire product runs in your browser.** There is no backend. Every login, query,
describe call and export goes straight to your own Salesforce org and Salesforce's login
servers. The one exception is the optional AI assistant: it's off by default, and only if
you turn it on and click Send does it call Anthropic's API with your own key. Read
[Security model](#security-model) for the full breakdown.

---

## What's inside

| Area | What it does |
|---|---|
| **Orgs** | Connect any number of orgs with OAuth 2.0 + PKCE, or pick up sessions from Salesforce tabs you're already logged in to. PROD / SANDBOX badges everywhere, per-org read-only mode, favorites, notes, and a per-org API version. |
| **Query** | SOQL/SOSL editor with autocomplete (with field labels), tabs and history; line numbers, bracket matching, auto-close, find, toggle comment, and Salesforce errors underlined in place. A virtualized grid that handles 100k+ rows: inline edits (type-checked, saved 200 at a time), quick filters, ↑/↓ navigation, Alt+click to copy, `:bind` variables, a visual query builder, a query plan view, pin-and-compare of two results, CSV/JSON/XLSX/Markdown/TSV/SQL/Apex exports, Bulk API exports streamed to disk. |
| **Import** | Bulk API 2.0 insert/update/upsert/delete with drag-and-drop mapping and a formula language. Large files are split into multiple jobs. Dry run against the describe, lookups by external ID or name, a rollback file before updates and deletes, re-run of failed rows, and reusable templates. |
| **REST Explorer** | Any REST/Tooling request, templates, anonymous Apex with automatic debug logging. |
| **Debug Logs** | Log analyzer (timeline, governor limits, slowest and repeated queries, errors, debug output), one-click logging for your user, live tail. |
| **Metadata** | Browse metadata types, build package.xml, compare two orgs, validate or deploy to another org, and "Where is this used?". Refresh an object's describe on demand. |
| **Apex Tests** | Run classes or suites, watch results, re-run failures, copy results as Markdown, and see coverage with uncovered lines highlighted. |
| **Schema** | An object's lookup and master-detail relationships, one or two hops out, plus an opt-in field fill-rate report and a new-field wizard. |
| **Security** | Why a user can (or can't) read, edit or delete an object, field or record, and which profile, permission set or sharing gives it. Compare two users. Export a user × permission access matrix. |
| **Flows** | Flow versions, guarded deletion of old inactive versions, paused or failed interviews, and a static scan for loops, missing fault paths and hard-coded Ids. |
| **Events** | Subscribe to Platform Events, Change Data Capture or PushTopics and watch messages live; publish a test event. |
| **Code search** | Full-text and regex search across Apex, triggers, Visualforce, Aura and LWC, indexed locally and refreshed incrementally. |
| **Limits** | Every org limit with local trends, record counts by object, and expiring certificates. |
| **Change log** | Every create/update/delete/import/deploy DevToolkit sent, stored locally, with one-click undo for record updates. |
| **On Salesforce pages** | Alt+Shift+K command palette (Setup pages, objects, fields, recent records, Apex, flows, users). Alt+Shift+S menu (org health, setup shortcuts, LWC debug mode). Alt+Shift+F full-record panel with API names, copy and inline edit. Field API names on record pages. Production tabs get a `[PROD]` title prefix and favicon badge. |
| **AI assistant (optional)** | Off by default. With your own Anthropic API key: write SOQL from a question, explain a debug log from its analysis, draft an Apex test, review Apex for bulkification and security issues. Shows exactly what will be sent; production values redacted by default. |
| **Everywhere** | ⌘/Ctrl+K command palette that opens on your recent work, pinned sections with Alt+1–9 shortcuts, `?` shortcut sheet, light/dark/system themes, compact density, a live API usage meter, and an optionally encrypted settings backup. |

---

## Quick start

### 1. Load the extension

1. Build it: `npm ci && npm run build` (or unzip a release zip).
2. Open `chrome://extensions`, enable **Developer mode** (top right).
3. Click **Load unpacked** and select the `dist` folder.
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
- **No Salesforce passwords, ever.** DevToolkit signs in with OAuth or a session you
  already have in a Salesforce tab. It never asks for, stores or sends your Salesforce
  password. (Versions up to 2.2.1 could save one in the vault for "Smart Launch"; upgrading
  deletes it.)
- **Touch ID never stores your recovery key.** It uses the WebAuthn PRF extension: your
  device's authenticator releases a secret only after a fingerprint, and that secret
  unwraps the vault key. Devices without PRF support can't enable Touch ID.
- **Locked-down CSP.** The manifest's Content-Security-Policy blocks any remote script,
  and `connect-src` allows only `*.salesforce.com`, `*.force.com`,
  `*.salesforce-setup.com` and `api.anthropic.com`. Chrome's extension CSP is fixed at
  install time, so the Anthropic entry is there even while the AI assistant is off; the
  code only calls it after you turn the assistant on, add your key and click Send. Even
  in a worst-case bug, this extension cannot send data anywhere else.
- **No telemetry, analytics, or error reporting of any kind.**
- **Panic button.** Settings → "Wipe everything" deletes every org connection, token,
  saved query, history entry, and cached describe — instantly, locally, no confirmation
  email, no server round-trip.

- **Guardrails for production.** Writes to a production org need the org's name typed to
  confirm. Orgs can be marked read-only, which the API client enforces for every
  data-changing request (including anonymous Apex and deploys).
- **Local change log.** Every write DevToolkit sends is recorded in this browser's
  IndexedDB with before/after values, so you can review or undo it. It never leaves the
  device.

The one thing this model *can't* protect against is the device itself being compromised
(malware with OS-level access, a malicious extension with broad permissions, etc.) — no
purely client-side tool can. Passphrase encryption + auto-lock narrows that window as much
as is reasonably possible for a browser extension.

---

## Architecture

```
sf-devtoolkit/
├── manifest.json               Manifest V3
├── vite.config.js              Extension build (crxjs)
├── vitest.config.js            Unit tests (tests/)
├── playwright.config.js        End-to-end tests (e2e/)
├── src/
│   ├── background.js           Service worker: migrations, in-page menu and palette requests (per-tab org)
│   ├── content/                In-page menu, command palette, record panel, API names (closed Shadow DOM)
│   ├── popup/                  Toolbar org picker
│   ├── lib/
│   │   ├── sfClient.js         REST/Tooling/Bulk client: refresh, retries, cancel, read-only, audit
│   │   ├── storage.js          chrome.storage + vault; IndexedDB for caches, history, audit (db.js)
│   │   ├── crypto.js           Vault v2 (PBKDF2 + HKDF + AES-GCM), PKCE, WebAuthn PRF wrapping
│   │   ├── metadataApi.js      package.xml, Metadata API retrieve/deploy, dependency lookup
│   │   ├── logAnalyzer.js      Apex debug log parser
│   │   ├── formula.js          Import formula language
│   │   ├── fieldValues.js      Type conversion for edits
│   │   ├── apexTests.js        Test runner and coverage
│   │   ├── accessAnalyzer.js   Security analyzer (permissions, sharing, record access)
│   │   ├── schemaGraph.js      Relationship graph and column layout for the schema diagram
│   │   ├── flows.js, cometd.js Flow versions/interviews; streaming client for the event monitor
│   │   ├── importMapping.js    Import parsing, auto-mapping, validation, chunking
│   │   ├── metadataDiff.js     Cross-org diff and package.xml edits
│   │   └── …                   soqlAutocomplete, describeCache, paletteRank, setupPages, oauthSetup, …
│   ├── app/
│   │   ├── app.jsx             Shell: nav, palette, shortcuts, write confirmation, error boundaries
│   │   ├── editor/             Lightweight code editor (textarea + overlays, no framework)
│   │   ├── Dialog.jsx          Accessible dialogs (focus trap, Escape, focus return)
│   │   └── panels/             One component per section; big ones split (query/, rest/, import/, metadata/); loaded on first use
│   └── styles/tokens.css       Design tokens
├── tests/                      Vitest unit and component tests
├── e2e/                        Playwright tests (incl. axe) + chrome/Salesforce shim; e2e/live/ for real orgs
└── scripts/                    Bundle budget check, store asset generator
```

## Development

```bash
npm ci
npm run build        # outputs dist/ — load it as an unpacked extension
npm test             # unit tests
npm run test:coverage  # unit tests with the src/lib coverage floor
npm run typecheck    # tsc over src/lib files marked // @ts-check
npm run e2e          # end-to-end tests against dist/ (run `npx playwright install chromium` once)
npm run e2e:live     # against real orgs; see docs/LIVE_TESTING.md
npm run size         # bundle budget (CI fails above it)
npm run lint
npm run build:firefox    # Firefox build in dist-firefox/ (see docs/FIREFOX.md)
npm run store:assets     # regenerate store screenshots, tile and promo video (docs/store/)
npm run pack:extension   # dist/ zipped for the Chrome Web Store
```

CI (GitHub Actions) runs lint, format check, typecheck, unit tests with coverage, build, the bundle budget and
end-to-end tests (including axe accessibility checks) on every pull request and uploads the
packaged zip. Pushing a `v*` tag drafts a GitHub Release with both zips (`.github/workflows/release.yml`). Releases follow `docs/RELEASING.md`.

## Known limitations

- **SOQL autocomplete is heuristic, not a full parser.** Deeply nested subqueries and
  multi-hop relationships may get weaker suggestions.
- **The editor is a lightweight highlighted textarea** by design: no editor framework. It
  has line numbers, bracket matching, find, auto-close and comment toggling, but no multiple
  cursors, folding or language server.
- **Security analyzer record explanations are best effort.** UserRecordAccess gives the
  definitive answer; the "why" covers ownership, role hierarchy, direct and group shares,
  org-wide defaults and View/Modify All, but not every path (territories, implicit
  parent/child sharing, nested groups).
- **The in-page palette's Setup list is built in** (about 125 pages); pages Salesforce adds
  later won't appear until the list is updated.
- **"Where is this used?"** relies on Salesforce's MetadataComponentDependency, which
  doesn't track every reference (dynamic Apex, some formula usage).
- **Deleted records can't be undone from DevToolkit**; they stay in the org's Recycle Bin
  for 15 days.
- **Chrome and Chromium browsers; Firefox 128+ from `npm run build:firefox`** (not yet
  checked in a real Firefox; see `docs/FIREFOX.md`).
- **The AI assistant runs the official Anthropic SDK in the browser** with your own key
  (`dangerouslyAllowBrowser`). The key never leaves your device except in requests to
  Anthropic, but anyone with access to your browser profile could read it unless vault
  encryption is on.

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
