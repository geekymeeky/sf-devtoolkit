# SF DevToolkit — Roadmap to Market Leader

_Audit date: 2026-11-25 · Baseline: v1.4.0 (`b40484a`)_

## Where we stand

**Strengths:** Already broader than most rivals in one place: multi-org, SOQL workbench with
inline edit, Bulk v2 import/export, REST explorer, anonymous Apex, debug logs, cross-org diff,
login-as, command palette. Local-first, no backend: a strong trust story.

**Competitors to beat:**

| Tool | What developers love | Where we can win |
|---|---|---|
| Salesforce Inspector Reloaded | Free, instant "Show all data", field API names on the page, export/import, zero setup | Better UX, multi-org, safety rails, log analysis, code tooling |
| ORGanizer | Multi-org login, color-coded environments, quick links | Real dev tooling on top of org management |
| Advanced Code Searcher | Searching Apex/VF code | Code search built into the same tool, plus "where is this used" |
| Workbench (web) | Metadata retrieve/deploy, REST, Bulk | Modern UI, no server, works in any org |
| Apex Log Analyzer (VS Code) | Flame charts and governor-limit breakdown | Same analysis in the browser, one click from the record |

**Not ready to lead yet:** several security promises in the README aren't true in code.
Large result sets will freeze the UI. Bulk exports drop data silently. In-page features act
on the wrong org. There are no tests and no CI.

---

## Phase 0: Stop the bleeding (1–2 weeks, ship as 1.4.1)

### P0 security: the README's security promises are currently false

| # | Bug | Where | Fix |
|---|---|---|---|
| S1 | **Touch ID stores the vault passphrase in plaintext** in `chrome.storage.local`, right next to the encrypted vault. Anyone with disk access can decrypt everything. | `storage.js:339`, `SettingsPanel.jsx:153` | Use the WebAuthn **PRF extension** to derive a key that wraps the vault key. Never store the passphrase. Disable Touch ID where PRF is unavailable. |
| S2 | Passphrase persisted to `chrome.storage.session`, which contradicts "memory-only secrets". | `storage.js:47` | Store a derived, non-extractable `CryptoKey` (or a wrapped key) in memory only. Have the service worker ask the app tab for tokens over a port, or re-prompt to unlock. |
| S3 | **Plaintext Salesforce passwords stored** in the "credentials vault", even with encryption off. They're then injected into a page via a hidden form POST. Web Store policy risk. | `storage.js:352`, `sfClient.js:407-441` | Remove it, or require the vault to be on and the passphrase to be set. Drop the form-injection fallback entirely. |
| S4 | SOAP login builds XML by string concatenation: passwords containing `&`, `<` or `]]>` break login (and it's an injection risk). | `sfClient.js:300-301` | XML-escape every value. |
| S5 | Content script writes `health.error` into `innerHTML`. | `content.js:80` | Use `textContent`. Render the menu inside a **Shadow DOM**. |
| S6 | App boot silently **turns encryption off** if the orgs list is empty. | `app.jsx:94` | Remove. Never downgrade security implicitly. |
| S7 | Session tokens captured from cookies are saved to disk in plaintext while the vault is off, without the user knowing. | `sessionScanner.js` | Captured sessions stay ephemeral (session storage) unless the user opts to "remember" them. |
| S8 | `frontdoor.jsp?sid=` puts the access token in the URL, so it lands in browser history. | `sfClient.js:453` | Use the frontdoor `otp` flow (Single Access UI Bridge API) where available. Otherwise clear the history entry. |
| S9 | **The vault's stored passphrase verifier was the AES key itself.** Same PBKDF2 inputs and output length, so anyone reading `chrome.storage.local` could decrypt the vault. Found while fixing S1. | `crypto.js` (1.4.0) | Done in 1.4.1: PBKDF2 (600k iterations) then HKDF into independent encryption key and verifier, with automatic migration on unlock. |

### P0 functional bugs

| # | Bug | Where | Fix |
|---|---|---|---|
| B1 | **"Launch org" token refresh is broken**: it calls `refreshAccessToken(orgId)` with a string and reads `.access_token` (the result has `accessToken`). Every expired OAuth org falls through to the password path. | `sfClient.js:367-369` | Call it with `{loginHost, clientId, refreshToken}`, persist the result, and reuse `authedFetch`. |
| B2 | **Bulk query export only downloads the first result chunk.** Bulk v2 paginates with the `Sforce-Locator` header, so big exports are silently truncated. | `sfClient.js:141` | Loop on `Sforce-Locator` with `maxRecords`, then stream to the file (File System Access API). |
| B3 | **The in-page menu shows the wrong org**: it uses the app's "active org", not the org of the tab you're on. LWC debug toggle, limits and "Show all data" all hit the wrong org. | `background.js:30,69` | Resolve the org from `sender.tab.url` and use the `sid` cookie for that host. |
| B4 | **Opening the app or popup silently switches the active org** to whatever session it last captured. | `sessionScanner.js:186`, `app.jsx:103`, `popup.jsx` | Only capture when the user asks, or add new orgs without changing the active one. |
| B5 | Sandbox detection: any domain containing `"cs"` is labeled Sandbox. | `sessionScanner.js:109` | Use `Organization.IsSandbox` only, with `.sandbox.` as a fallback. |
| B6 | The service worker imports `crypto.js`, which uses `window.crypto`. That throws in a service worker, so the background crashes on token refresh when the vault is on. | `crypto.js`, `background.js` | Use `globalThis.crypto`. |
| B7 | Splitting the editor on `;` breaks queries whose string literals contain `;`. | `QueryPanel.jsx:660` | Use a tokenizer-aware splitter. |
| B8 | Inline edits send every value as a string (numbers, booleans, dates, picklists). They can also try to PATCH relationship columns like `Account.Name`. | `QueryPanel.jsx` `finishEdit` | Coerce types from the describe. Only allow editing updateable fields on the root object. |
| B9 | Commits run as N sequential PATCH/DELETE calls: slow and wasteful of API calls. | `QueryPanel.jsx:818,835` | Use the sObject Collections API (200 per call) with `allOrNone:false`. |
| B10 | Bulk poll loop has no cancel or timeout. Closing the tab orphans the job. | `QueryPanel.jsx:709`, `ImportPanel.jsx` | Add `AbortController`, a Cancel button (abort the job), and a job list you can resume. |
| B11 | Import uploads the whole CSV in one PUT, so it fails above the Bulk v2 upload limit. | `ImportPanel.jsx:399` | Split into multiple jobs of ≤100 MB each. |
| B12 | Logs panel passes `true` instead of `{tooling:true}` to `queryAll`. | `LogsPanel.jsx:36` | Fix the argument. |
| B13 | API version is hardcoded to `v66.0` in about 20 places, ignoring the setting. | `background.js`, `RestPanel.jsx`, `LogsPanel.jsx`, `sessionScanner.js`, `sfClient.js` | Add a single `apiPath()` helper. Auto-detect the latest version per org from `/services/data`. |
| B14 | Parallel 401s each trigger their own token refresh (race). Rotated refresh tokens are dropped. | `sfClient.js:37` | Use a single-flight refresh promise per org and store a new `refresh_token` when one is returned. |
| B15 | `chrome.storage.local` has a 10 MB quota and there's no `unlimitedStorage` permission. The describe cache will hit the limit and writes fail silently (`lastError` is never checked). | `storage.js` | Move caches and history to IndexedDB, check errors, and evict caches with an LRU policy. |
| B16 | Every storage write reads, modifies and writes the whole key, so concurrent tabs lose updates. | `storage.js` | Store one key per entity (or IndexedDB transactions), and listen to `storage.onChanged` to sync across tabs. |
| B17 | The lock screen says "Recovery Key" but Settings calls it a passphrase. | `app.jsx`, `SettingsPanel.jsx` | Use one name everywhere. |
| B18 | Missing domains: `*.visualforce.com`, `*.my.site.com`, `*.cloudforce.com`, Gov Cloud (`*.salesforce.mil`), and custom login hosts are blocked by `connect-src`. | `manifest.json` | Expand the host list. For custom domains, validate them and request optional host permissions at runtime. |

### P0 production safety (this is how you earn trust)

- **Prod guardrail**: any DML, import, delete, anonymous Apex or LWC-debug toggle in a
  production org requires a typed confirmation that shows the org name, and the confirmation
  dialog is red.
- **Environment colors everywhere**: the app header, the popup, the in-page FAB, and the
  Salesforce tab's favicon and title prefix (`[PROD]`, `[UAT]`), with colors set per org.
- **Read-only mode per org**: you can't DML in it by accident.
- **Audit trail**: a local, exportable log of every write the extension made, including
  record IDs and before/after values. It doubles as a one-click **undo** for inline edits.

---

## Phase 1: Foundation (weeks 2–6). Nothing scales without this.

1. **Tests and CI**: Vitest unit tests for `csvParser`, `soqlAutocomplete`, `exportUtils`,
   `apexGenerator`, the formula engine, `crypto` and `storage`. A mocked Salesforce API
   (MSW) for the client. A Playwright end-to-end suite that loads the unpacked extension
   against a scratch org. A GitHub Actions workflow for lint, test, build and zip.
   Coverage gate: 70% on `lib/`.
2. **TypeScript** migration, starting with `lib/`.
3. **Break up the monoliths**: `QueryPanel.jsx` (2.7k lines), `RestPanel.jsx` (2.3k),
   `ImportPanel.jsx` (1.7k) and `MetadataPanel.jsx` (1.4k). Split each into feature folders
   with hooks and components. Add a router (hash-based is fine). Use a small store
   (Zustand) instead of passing context and props around.
4. **One API client layer**: retries with backoff on 429/503/`REQUEST_LIMIT_EXCEEDED`, a
   concurrency limiter, `AbortController` on every call, typed errors carrying
   `errorCode`/`fields`, and request tracing (for an in-app "Network" view and for API-usage
   accounting).
5. ~~**Real editor**: CodeMirror 6~~ (dropped: we're keeping the editor light; see
   `docs/archive/PLAN-1.5-to-2.0.md` §3.1 for dependency-free editor upgrades). Original idea: SOQL, SOSL, Apex, JSON and
   logs. It replaces the textarea and `<pre>` overlay. Gives multi-cursor,
   find/replace, folding, bracket matching, lint markers and proper autocomplete UX.
6. **Virtualized data grid**: TanStack Table plus a virtualizer. Handles 100k+ rows with
   column resize, reorder, pin, hide, and keyboard navigation like a spreadsheet. Flatten and
   sort run in a Web Worker. Today the grid flattens and sorts on every render without
   virtualization (`QueryPanel.jsx:2072`).
7. **Storage v2**: IndexedDB through `idb`, versioned schema migrations, settings
   export/import, and an optional encrypted backup file.
8. **Accessibility**: focus traps in modals, ARIA roles, full keyboard reachability, and
   contrast checks.
9. **Cross-browser**: Edge works out of the box. Add Firefox with a polyfill for
   `chrome.identity`.

---

## Phase 2: Win daily usage (weeks 6–12). Beat Inspector Reloaded on its own ground.

Developers open an extension dozens of times a day only if it lives inside Salesforce.

- **In-page overlay 2.0** (Shadow DOM, keyboard first, `Alt+Shift+K` from any Salesforce
  page):
  - Command palette **inside Salesforce**: fuzzy search Setup pages, objects, fields, flows,
    Apex classes, users, and recent records. Jump directly to them.
  - **Show all data** in a slide-over: every field with its API name, type and value,
    inline edit (with the prod guard), related lists, and "copy as JSON / Apex / SOQL".
  - **Field API names on the page**: toggle labels to API names on Lightning record pages.
  - Record actions: copy 15/18-character ID, open in Classic/Lightning, view in the
    workbench, view sharing ("Why can this user see this record?").
  - Works on Lightning, Classic, Setup, Visualforce, Experience Cloud and flow debug.
- **One-click auth everywhere**: make session capture the default (zero setup) and OAuth the
  "remember me" upgrade. Ship a **packaged Connected App or ECA option** so users don't have
  to create their own OAuth client. That's the biggest onboarding drop-off today.
- **SOQL workbench upgrades**: a visual query builder that stays in sync both ways with the
  text; relationship-aware autocomplete; inline describe on hover; query plan visualized;
  parameter variables (`:accountId`); run all statements in the editor into tabs; pinned
  results; compare two result sets; export to CSV, XLSX, JSON, SQL `INSERT`, Apex test data
  or Markdown; copy as a TSV table for Excel.
- **Data loader parity**: save import jobs as templates, re-run only failed rows, lookup
  resolution by external ID or name, dry-run validation against the describe, and a
  rollback file (before snapshots) for update and delete.
- **Org management**: groups and tags, favorites, per-org notes, scratch-org and sandbox
  awareness (refresh date, expiry), and sorting by most-recently-used.

---

## Phase 3: Become indispensable (months 3–6). Things nobody else does well in a browser.

1. **Apex Log Analyzer**: flame chart, timeline, governor-limit usage per transaction,
   SOQL/DML hotspots, "jump to line", and filters by namespace or event. Includes a
   **live log tail** that auto-manages the TraceFlag, plus one-click "debug this user".
2. **Code search and dependency graph**: full-text search across Apex, triggers, LWC, Aura,
   VF and flows (cached locally in IndexedDB). "Where is this field or class used" via
   `MetadataComponentDependency`, with a graph view and "safe to delete?" analysis.
3. **Metadata API retrieve and deploy**: retrieve by `package.xml` or picker, view the zip,
   compare with another org, **deploy the diff** with a validate-only option, and run tests
   with coverage reports. This completes the existing Omni-Diff feature, which today only
   generates a `package.xml`.
4. **Apex test runner**: run tests by class, suite or changed files. Show coverage per class
   with line highlighting, and track failures over time.
5. **Schema explorer**: an interactive ERD for any object and its relationships, plus field
   usage stats (percent populated) and a field-creator wizard.
6. **Security analyzer**: "Why can user X see, edit or delete field Y or record Z" across
   profiles, permission sets and groups, sharing rules and OWD. Permission set comparison
   and a user access matrix.
7. **Event monitor**: subscribe to Platform Events, Change Data Capture and PushTopics (Pub/Sub
   or CometD), and publish test events.
8. **Flow tools**: version cleanup, list active vs. inactive flows, open debug runs,
   analyze flow errors from paused or failed interviews, and a static flow scanner.
9. **Limits and org health dashboard**: all limits with trends (sampled locally), storage
   by object, the Health Check score, and expiring certificates.

---

## Phase 4: Differentiate with AI, staying local-first (months 6+)

These are opt-in and bring-your-own-key. Calls go straight from the browser to the model
provider the user picks. No backend, so the trust story still holds. The data sent is shown
before sending, and prod data redaction is on by default.

- **Natural language to SOQL**, grounded in the org's describe.
- **Explain this error or log**: paste a stack trace or pick a log and get the root cause
  plus a fix.
- **Generate Apex tests** from a class, with coverage targeting.
- **Code review** of an Apex class against best practices (bulkification, SOQL in loops,
  CRUD/FLS).

---

## Go-to-market (in parallel)

- **Web Store listing**: a product video, a comparison table against Inspector, Workbench
  and ORGanizer, screenshots per feature, a privacy policy, and "Featured" badge readiness
  (no remote code, minimal permissions, optional host permissions).
- **Docs site and changelog**: keyboard shortcut reference, recipes ("mass update 50k
  records safely").
- **Open source the core**. Inspector Reloaded wins partly because it's OSS and trusted.
  Add a public roadmap and GitHub Discussions.
- **Optional, privacy-respecting telemetry** (off by default) or in-app feedback, so you
  know which features matter.
- **Community**: Trailblazer Community, r/salesforce, Salesforce Ben, and Dreamforce or
  TDX demos.

---

## Success metrics

| Metric | Target (12 months) |
|---|---|
| Weekly active users | 50k |
| Web Store rating | ≥ 4.8 with 500+ reviews |
| Time from install to first query | < 30 s (session capture) |
| Crash-free sessions | > 99.5% |
| Grid render with 100k rows | < 200 ms to first paint, 60 fps scroll |
| Security issues open | 0 P0/P1 |

## Status (2026-11-26)

1.5.0 (merged in `d8eb7ae`) delivers the 1.5 "Trust" items, the 1.6 "Speed" items, and these 2.x items: the in-page record panel, field API names, log
analyzer, "where is this used", and metadata deploy.

**The detailed plan from here is in [`docs/PLAN.md`](PLAN.md).** A heavy code editor is
out of scope by decision; the editor improves through small dependency-free additions.

2.0.0 (see `docs/archive/PLAN-1.5-to-2.0.md` → Status) added the panel splits, editor upgrades,
lazy loading, accessibility pass, Apex test runner, security analyzer, schema diagram, flow
tools, event monitor and in-page command palette.

Still open:
- Packaged OAuth app (decision pending; guided setup shipped instead)
- Apex test runner, schema explorer, security analyzer, event monitor, flow tools
- AI features

## Suggested order of execution

1. **1.4.1 (hotfix), done on branch `hotfix/1.4.1`:** S1–S9, B1–B6, B12, B13, plus the
   single-flight refresh from B14. Still open from that list: per-org API version auto-detection (B13 uses the
   setting everywhere but doesn't auto-detect).
2. **1.5 "Trust":** prod guardrails, environment colors, audit log and undo, tests and CI,
   API client layer, storage v2, B7–B11 and B14–B18.
3. **1.6 "Speed":** virtualized grid, splitting up the panels (CodeMirror dropped).
4. **2.0 "Everywhere":** in-page overlay 2.0, packaged OAuth app, show-all-data
   slide-over, field API names.
5. **2.x:** Log analyzer, then code search and dependencies, then metadata deploy, then
   test runner, then the rest of Phase 3.
6. **3.0:** AI features.
