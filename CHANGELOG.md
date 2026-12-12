# Changelog

All notable changes to this project will be documented in this file.

## [2.1.0] - 2026-12-13

Everything since 2.0.0 in one release. Builds numbered 2.2.0 to 2.3.0 were made along the
way but never reached the Chrome Web Store; their notes are under "Development history"
below.

### Find and query records in seconds
- **⌘K finds records.** Paste a record Id to open it with every field (the object comes
  from the Id), search accounts, contacts, leads, opportunities, cases and users by name,
  email or phone, or pick an object to query it.
- **Query keeps your tabs and results** while you visit other sections, and queries sent
  to it (recent work, the → next to an Id, Saved, Metadata, a Salesforce page) open in a
  new tab and run.
- `:bind` variables, a visual query builder, a query plan view, "Run in another org and
  compare", Excel export, and big results that sort and filter without freezing.

### Less to learn
- **Nine sections** in a fixed order (Alt+1…9): Query, Import, Debug Logs, Apex Tests,
  Code search, Metadata, REST Explorer, Access, Orgs. Related tools are tabs inside them;
  everything else is in ⌘K, which also opens on your recent work.
- **A welcome screen** that connects from a Salesforce tab you're already logged in to.
- **One search on Salesforce pages** (Alt+Shift+K, or the tab on the right edge), led by
  actions for the record you're on. Alt+Shift+F shows every field of the record.
- Shorter Settings, an export menu of CSV, Excel and JSON plus "Copy as", and simpler org
  cards.

### New tools
- **Code search** across Apex, triggers, Visualforce, Aura and LWC, indexed locally.
- **Limits** with local trends, record counts and expiring certificates (Orgs → Limits).
- **Backup and restore** of orgs (no tokens), saved queries, templates and settings.
- **Import:** re-run only failed rows, a rollback file before updates and deletes, and a
  summary before every run.
- Flow scan, a new-field wizard, a user × permission access matrix, PushTopics in the event
  monitor, `[PROD]` markers on Salesforce tabs, a live API usage meter, and a Change log
  link after saving edits, deploying or creating a field.

### Trust
- **No Salesforce passwords are stored.** Earlier builds could save one; upgrading deletes
  it.
- Every privacy claim matches the code, including that the CSP allows `api.anthropic.com`
  for the optional AI assistant.
- A local usage summary (press `?`) you can see in full and choose to share. Nothing is
  sent.

## Development history (never released to the store)

### Query fixes (2026-12-13)

Querying records, made quick again.

#### Added
- **⌘K finds records.** Paste a record Id and it opens with every field, its object worked
  out from the Id. Type a name, email or phone number and pick "Search records for …" to
  search accounts, contacts, leads, opportunities, cases and users at once. Results that
  mix objects get an Object column. Search results are read-only: saving edits to them
  never worked, and did nothing without saying so. Choosing an object in ⌘K now queries it; its fields are a row below.
- A **Look up a record** recipe in the docs.

#### Fixed
- **Query keeps your tabs and results** while you visit another section, including
  Saved & history, which 2.3.0 made look like part of Query.
- **Queries handed to Query run straight away:** recent queries and records from ⌘K, the
  → next to an Id, Saved's Run, Metadata's build query, "Open this record in Query" on a
  Salesforce page, and the first-run starter. Only plain SELECT or FIND without
  `:binds`, and never in Bulk mode. They open in a new tab instead of replacing your draft.
- The → next to an Id warns when it can't tell the object, instead of querying
  `UnknownObject`. Records you open by Id join Recent records.
- Quick starters get Opportunity and Permission set assignments back (2.3.0 cut them).
- The docs recipes pointed at "Org → Security" and "Org → Flows", which moved in 2.3.0.

### 2.3.0 build (2026-12-12)

The 2.3 "Less" release from `docs/PRODUCT-REVIEW.md`: every security claim matches the
code, and there's less on screen with nothing lost.

#### Added
- **Your usage summary** (press `?`): counts of which sections and commands you use, from a
  fixed list, kept only in this browser. You see all of it before copying it into an
  issue, and can clear it. No org names, queries or records, and nothing is sent. It's how
  we can learn what to keep without adding telemetry.
- A pull request template with a five-line check for new features (`docs/PRODUCT-REVIEW.md`
  §6).

#### Removed
- **Saved Salesforce passwords.** Orgs → Edit no longer has a username, password and
  security token section, and Launch no longer falls back to a SOAP password login. Launch
  uses the org's OAuth connection (refreshed if it expired) or a captured session, and
  otherwise opens the login page. Passwords saved by earlier versions are deleted on
  upgrade: unencrypted ones at once, ones in an encrypted vault the next time it's unlocked.
- **Pinned sections, work-style presets and "Use the old shortcuts".** With nine fixed
  sections there's nothing to pin. Quick starters are one list for everyone.
- **The DevToolkit menu on Salesforce pages** (Alt+Shift+S) and its Salesforce links
  (Setup, Object Manager, Users, Permission sets, Flows, Developer Console), which repeated
  Salesforce's own navigation and the search. Alt+Shift+S now opens the search.
- **Pin-and-compare** in Query. "Run in another org and compare" covers the same job.
- "Query as Apex String" in the export menu.

#### Changed
- **Sidebar: 17 sections → 9**, in a fixed order with Alt+1…9: Query, Import, Debug Logs,
  Apex Tests, Code search, Metadata, REST Explorer, Access, Orgs. Merged sections show their
  views as tabs in the top bar:
  - Query: Editor · Saved & history
  - Metadata: Components · Relationships (was Schema) · Flows
  - Access (was Security): Who can access · Users
  - Orgs: Orgs · Limits

  Old addresses (`#/users`, `#/schema`, `#/limits`, …) still work, and ⌘K finds every view,
  also by its old name. Settings moved to a gear in the sidebar footer (Alt+0), the Change
  log to a history icon in the top bar, and Events to ⌘K.
- **Before the first org connects,** the sidebar shows only Orgs instead of 16 dead ends.
- **One entry point on Salesforce pages.** Alt+Shift+K and the edge tab open one search that
  leads with actions for the record you're on: all fields, copy ID or link, open in Query,
  who can see it, Object Manager, field API names and LWC debug mode. Its header shows the
  org, environment and API use. Alt+Shift+F still opens all fields directly. The
  always-loaded content script went from 23.4 KB to 18.0 KB.
- **Settings** order: Appearance, On Salesforce pages, Security & vault, Backup, AI
  assistant, then Advanced (API version, Client ID and the OAuth guide, cache, wipe).
  Help and feedback moved to the `?` sheet; "How this stays zero-trust" moved behind the
  "Local-only" badge in the sidebar.
- **Export:** three downloads (CSV, Excel, JSON) and "Copy as…" for a table, Markdown, SQL
  INSERT statements and Apex.
- **Org cards:** Query → and Launch ↗, with "Active" as a status. "Set active" is gone (the
  org switcher does that), and Launch in incognito moved into ⋯.
- **Results filters** say what they do: Hide empty columns, Custom fields only, Changed
  rows.
- **README** leads with what DevToolkit is for and the no-setup quick start; the OAuth
  walkthrough moved to `docs/OAUTH.md`.
- **Write toasts link to the Change log.** Saving grid edits, deploying, deleting flow
  versions and creating a field each show a Change log button.
- **First run** is titled Welcome instead of Query.

#### Fixed
- The README said the CSP allows only Salesforce hosts and that no request goes anywhere
  but your org. It also allows `api.anthropic.com` for the optional AI assistant (even while
  it's off, since extension CSP is fixed at install). The README, the in-app trust notes
  and the store listing now say so.
- Settings said the vault uses PBKDF2 with 150k iterations; it uses 600,000 (150k was the
  1.4.0 format). The trust notes said closing the tab clears decrypted secrets; it's
  locking, auto-lock or closing the browser.
- The Touch ID setting was greyed out with too little contrast when the vault is off; it now
  says "Turn on vault encryption first".
- Opening ⌘K while Users or Code search was still loading sent your typing to that page's
  search box instead of the palette.

### 2.2.1 build (2026-12-07)

A cleanup after 2.2.0: less on screen, the same power underneath.

#### Removed
- **Release checklist.** It only linked panels that already exist, and it added a section
  most people never opened. Metadata's diff and package tabs, Apex Tests and the change log
  are unchanged.
- **Production band** across the top of the app and in the in-page record panel, the ring
  on Run, and the "Quiet production band" org option. Production is still marked by a thin
  red line at the top, the red PROD chip on the org switcher, and the typed-name
  confirmation before any change.
- The "How do you mostly work?" question on the welcome screen. Work style stays in
  Settings → Sidebar and shortcuts (code, or orgs and data).

#### Changed
- **Welcome** is one action ("Connect from open tabs") with OAuth as a link beneath it.
- **Query toolbar** is Run, Builder, Save and one ⋯ menu. Tooling API, Include deleted and
  Bulk API v2 moved into that menu with a one-line description each; while one is on it
  shows as a pill you can click to turn off. Clear moved into the menu; the second keyboard
  button is gone (the top bar and `?` still open shortcuts).
- Shorter empty states and placeholders (Query, Debug Logs, Apex Tests, Code search).
- Sidebar section labels in sentence case; the sidebar stays one window tall, so its footer
  no longer scrolls away on short windows, and its scrollbar shows only on hover.
- On narrow windows the API meter shows only once usage passes 75%.
- Orgs: "Connect from open tabs" (same words as the welcome) and a plainer subtitle.

#### Fixed
- Query and REST Explorer were offset by 8px and scrolled sideways: their full-bleed margin
  assumed 24px of page padding while the page used 16px. Both now share one `--outlet-pad`.
- Links in dark themes now meet contrast (they used the accent instead of the link color).

### 2.2.0 build (2026-12-07)

Built around the three people who use DevToolkit most: developers, admins and consultants,
and release engineers. See `docs/UX-PLAN.md`.

#### Added
- **Welcome screen** on first run. It leads with "Connect from open tabs" (no setup), keeps
  OAuth as the "remembers you" option, and asks how you mostly work.
- **Pinned sections.** Pin any section to the top of the sidebar; Alt+1…9 follow the pins
  (Alt+0 is always Settings). Existing users see a one-time notice with Undo, and
  Settings → "Use the old shortcuts" brings the old map back.
- **Work-style presets** (code / orgs and data / releases) that choose the default pins and
  the Query quick starters.
- **Command palette** opens on what you were doing: the last debug log, recent queries in
  this org, recently inspected records and recently used orgs. Results use the same ranking
  as the palette on Salesforce pages.
- **Connected workflows:**
  - in a debug log, slow and repeated queries open in Query, and errors and queries link to
    their class in Code search;
  - the grid's record inspector and the in-page record panel have "Who can see this?",
    which opens Security with the record filled in;
  - "Run in another org and compare" in the query ⋮ menu;
  - "Run tests that cover this" in Code search (uses coverage data and naming conventions).
- **Release checklist** (Develop): Compare → Package → Validate → Test → Deploy → Review,
  with links into each panel and progress kept in this browser.
- **Import summary** before running: org, action, rows to send, data check and rollback
  file. The Run button now says what it will do.
- **Settings index** with a "Find a setting" filter.
- Inline help (ⓘ) for Tooling API, Include Deleted, Bulk API v2 and the results filters.

#### Changed
- **Production is unmistakable:** a labeled band across the top of the app, a ring on Run,
  a red edge on production orgs in the popup, and a band in the in-page record panel.
  Orgs → Edit → "Quiet production band" turns the app band into a thin stripe.
- Empty panels explain what they are for (Query results, Debug Logs, Code search, Apex
  Tests).
- Org cards: Query is the primary action; Edit and Remove moved into a "⋯" menu.
- Import copy is plainer, and the BETA badge is gone.

#### Developer
- New `src/lib/navPins.js`, `recents.js` and `release.js` (with `tests/ux.test.js`), and
  `e2e/ux.spec.js`. The shim takes `?empty=1` (first run) and `?pins=legacy`.
- The query results area moved to `query/ResultsPane.jsx`; the sidebar to `Sidebar.jsx`.
- The total bundle budget went from 560/190 to 600/200 KB on purpose (app entry 151 → 164 KB,
  still under its own 180 KB budget).

### First 2.1.0 build (2026-12-05)

Big-data speed, a data loader you can trust, a stronger query workbench, and more of
DevToolkit on Salesforce pages. Firefox-specific work is parked for now.

#### Added
- **Code search** (Develop → Code search). Searches every Apex class, trigger, Visualforce
  page and component, Aura and LWC file in the org. Sources are indexed once into this
  browser and refreshed by `LastModifiedDate`. Plain text, whole-word, case and regex
  matching, filters by file type, a read-only source view and "Where used".
- **Limits** (Org → Limits). Every org limit with a usage bar and a trend sampled every five
  minutes while the page is open (kept only in this browser), record counts by object,
  and certificates that have expired or expire within 60 days.
- **Backup and restore** (Settings). One file with orgs (no tokens), saved queries, query
  and REST history, import templates and settings, optionally encrypted with a passphrase.
  The encrypted token vault can be included and is restored only into a browser that has
  no tokens yet. Restore merges and asks first. Your AI key is left out unless you include
  the encrypted vault, which holds it. Credential-like REST headers are removed.
- **Data loader:** re-run only the failed rows after fixing them; a rollback CSV of the
  current values before an update or delete; a dry run that checks every row against the
  describe (required fields, types, picklists, lengths, Id prefixes) and can skip bad rows;
  lookups by external ID (`Account.Ext_Id__c`) or by name (batched, with a report of
  ambiguous and missing names); import templates that hold object, operation and mapping,
  can be run from the command palette, and are kept in extension storage.
- **Query workbench:** `:bind` variables with values remembered per tab; XLSX export
  (hand-written, lazy-loaded, no spreadsheet library); Markdown, TSV, SQL `INSERT` and
  Apex test-data exports; pin a result and compare a later run (or another org) by key; a
  visual query builder kept in sync with the text (text wins when the builder can't show
  it); a ranked query plan view.
- **Salesforce tab markers:** production tabs get a `[PROD]` title prefix and a colored
  favicon badge. Other orgs can opt in, with their own label and color, in Orgs → Edit.
- **Orgs:** favorites, notes, a most-recently-used sort, and the detected API version on
  each card.
- **Event monitor:** active PushTopics are listed next to Platform Events and Change Data
  Capture.
- **Flows:** a static scan of any version flags queries and data changes inside loops,
  elements without a fault path, hard-coded record Ids, and elements nothing connects to.
- **Schema → New field:** a small wizard for custom fields (text, number, picklist, lookup
  and more) through the Tooling API. It always asks first, needs the typed org name on
  production, and can grant access through chosen permission sets.
- **Security → Access matrix:** active users × powerful system permissions (Modify All
  Data, View All Data, Author Apex…), with the profile or permission set that grants each,
  exported to CSV or Excel.
- **AI review of Apex** (optional, your own key): from Code search, a review for SOQL/DML in
  loops, missing CRUD/FLS, injection and limit risks, with the usual payload preview and
  redaction.
- **API usage meter** in the top bar, kept live from the `Sforce-Limit-Info` header, with
  the calls DevToolkit made this session. Opt-in features that would spend more than 1% of
  the daily limit ask first.

#### Changed
- **Per-org API version.** Each org uses the newest version it supports, capped at the
  version in Settings, detected once and stored with the org. "Use this API version for
  every org" restores the old behavior.
- **Bulk exports stream to disk** through the file picker where available, otherwise into a
  Blob built from parts, so large exports no longer hold the whole CSV in memory.
- **Big result sets sort and filter in a Web Worker** from 20,000 rows.
- **Content script split.** The always-loaded script went from 40 KB to 23 KB; the command
  palette and record panel load on first use.
- Describes for the same object are fetched once even when requested together.

#### Developer
- `app.jsx`, `QueryTabContent.jsx`, `MapStep.jsx`, `OrgsPanel.jsx`, `SettingsPanel.jsx` and
  `useBulkImport.js` were split; no file in `src/app` is over 600 lines.
- `sfClient.js` is split into `client/bulk.js`, `client/auth.js` and `client/tooling.js`,
  re-exported so imports don't change.
- `npm run typecheck` (`tsc`, JSDoc, files marked `// @ts-check`) and a coverage floor on
  `src/lib` (`npm run test:coverage`) run in CI.
- A release workflow drafts a GitHub Release with both zips on a `v*` tag.
- The total bundle budget was raised from 480/150 to 560/190 KB for the new lazy panels.

## [2.0.0] - 2026-11-27

The "daily driver" release: Apex tests, a security analyzer, a schema diagram, flow tools,
an event monitor and a command palette inside Salesforce; editor upgrades; an optional AI
assistant with your own key; and a Firefox build.

### Added
- **Apex test runner** (Develop → Apex Tests). Pick test classes or suites, run them
  asynchronously, watch results arrive, re-run only the failures, and copy results as
  Markdown. Coverage per class and trigger, with uncovered lines highlighted in the source.
  Runs on read-only orgs too (test transactions roll back).
- **Security analyzer** (Org → Security). "Why can this user read, edit or delete this
  object, field or record?" Lists which profile, permission set or group grants each
  permission, and explains record access from ownership, role hierarchy, sharing rules,
  manual shares and org-wide defaults. Compare two users side by side.
- **Schema diagram** (Develop → Schema). An object's lookups and master-detail
  relationships one or two hops out, as plain SVG: children on the left, parents on the
  right. Click to re-center. Optional field usage report (fill rate per field; opt-in,
  because it costs one API call per field).
- **Flow tools** (Org → Flows). Every flow with its versions; delete old inactive versions
  (always confirmed, refused on read-only orgs, recorded in the Change log); paused and
  failed interviews.
- **Event monitor** (Org → Events). Subscribe to a Platform Event or Change Data Capture
  channel (new events or all retained events) and watch messages live; publish a test
  Platform Event. Streaming uses a small built-in CometD client, no library.
- **Command palette on Salesforce pages** (Alt+Shift+K). Search about 125 Setup pages,
  objects (records or Object Manager), the current record's fields (Enter copies the API
  name), recent records, and type-ahead Apex classes, flows and users. ⌘/Ctrl+Enter opens
  in a new tab. Prefixes `f:`, `a:`, `u:`, `s:`, `o:` narrow the search.
- **Editor upgrades** in Query and the REST Explorer, still a plain textarea with no editor
  framework: line numbers, current-line highlight, bracket matching, auto-closing brackets
  and quotes, Tab/Shift+Tab indent, Enter keeps indentation, ⌘/Ctrl+/ toggles comments,
  ⌘/Ctrl+F find, and Salesforce's `ERROR at Row:N:Column:M` underlined in place.
  Format and autocomplete are undoable. SOQL comments (`--`, `/* */`) are stripped before
  sending. Autocomplete shows field labels.
- **Refresh describe** in Metadata (and Schema), with the cache age shown; describes are
  cached for 24 hours and refreshing also updates Query autocomplete.
- **OAuth setup guide** in Settings: steps with copy buttons, a Consumer Key checker (catches
  pasted secrets and truncation), a test login, and plain-language explanations for common
  OAuth errors, also used when adding an org.
- **Optional AI assistant** (Settings → AI assistant; off by default). With your own
  Anthropic API key: **Write SOQL with AI** (Query → ⋮), **Explain with AI** on a debug log
  analysis, and **Write a test with AI** in the coverage view. Every request shows exactly
  what will be sent (model, instructions, content) before anything leaves the browser.
  Only object describes, the analyzer's summary (never the raw log) or one class's source
  are sent; quoted values, record Ids, emails and long numbers are redacted by default on
  production. Uses the official Anthropic SDK (loaded only when you send), Claude Opus 5.5
  by default, with server-side refusal fallback.
- **Firefox build** (`npm run build:firefox`, Firefox 128+): same features; asks for
  Salesforce site access with one click, since Firefox doesn't grant it at install.
- **Help and feedback** in Settings and the command palette: version, docs, roadmap and a
  link to report a bug on GitHub (no telemetry).
- **Docs site** in `docs/` for GitHub Pages: features, keyboard shortcuts, recipes, roadmap
  and privacy policy. Issue templates for bugs and feature requests.

### Changed
- Every panel except Query loads on first use (building on 1.5.1); the app's start bundle
  is 154 KB, down from 285 KB in 1.5.0.
- Accessibility: every dialog traps focus, closes on Escape and returns focus; icon
  buttons, inputs and lists are labelled; text colors meet WCAG AA contrast in dark and
  light themes (`--text-faint` and environment/method colors were too dim).
- The REST Explorer, Bulk Import and Metadata panels are split into small components with
  their logic in tested modules (`lib/importMapping.js`, `lib/metadataDiff.js`,
  `rest/useRestRequest.js`). No behavior change.
- The `tabs` permission is removed; host permissions already cover what it was used for.

### Fixed
- The production confirmation text ("This is a production org. Type … to continue") was
  broken over five lines.
- Import's step indicator and option highlights used an undefined color and were invisible.
- In Query, Tab could accept a stale autocomplete suggestion after Home/End moved the caret.
- Popup org rows nested a button inside a list option (screen readers announced it wrong).

### Developer
- `npm run e2e:live`: Playwright suite against real orgs (session capture, OAuth, launch,
  production confirmation and undo, read-only enforcement, debug log analysis, validate
  deploy, record panel and API names). See `docs/LIVE_TESTING.md`.
- `npm run size`: bundle budget check, run in CI.
- `npm run store:assets`: regenerates Chrome Web Store screenshots, tile and a 30-second
  promo video (`docs/store/promo.webm`; upload it to YouTube for the listing).
- Live-org checks for the 2.0 features (`e2e/live/features.spec.js`).
- Component tests (Testing Library + jsdom), axe accessibility checks in Playwright, and
  e2e tests for every panel.
- `docs/RELEASING.md`, `docs/OAUTH.md`, `docs/privacy.html`.

## [1.5.1] - 2026-11-26

Fixes the app getting stuck when several Salesforce orgs are logged in, and makes it open
faster.

### Fixed
- **Stuck on "Initializing DevToolkit..." with several orgs logged in.** Capturing sessions
  from open Salesforce tabs checked each tab and every session cookie one at a time, with
  no timeout, so one frozen, sleeping or still-loading tab (or a slow org) could stall it
  forever. Tabs and orgs are now checked in parallel, every request has a deadline,
  sleeping tabs and hosts that can't serve the API (Visualforce, content, sites, login) are
  skipped, and login pages are no longer mistaken for working sessions.

### Changed
- **Faster opening.** The app opens on your saved orgs right away and adds captured
  sessions when the background scan finishes, instead of waiting for it.
- Panels other than Query load the first time you open them, so far less code is parsed
  at startup.

## [1.5.0] - 2026-11-26

A stability, safety and productivity release: a calmer keyboard-first UI, production
guardrails, a change log with undo, a virtualized results grid, a debug-log analyzer,
metadata deploys, and a full-record panel inside Salesforce.

### Added
- **Production guardrails.** Any write to a production org (inline edits, imports,
  deletes, anonymous Apex, non-GET REST calls, deploys, debug-log deletion) requires typing
  the org's name. Hard deletes always ask.
- **Read-only orgs.** Mark an org read-only (Orgs → Edit) and DevToolkit refuses every
  change to its data and metadata: enforced in the API client, not just the UI. Queries,
  exports, retrieves and validate-only deploys still work.
- **Change log with undo** (Org → Change log). Every create, update, delete, import and
  deploy DevToolkit sends is recorded locally with before/after values. Record updates can
  be restored in one click. Exportable as JSON.
- **Debug log analyzer.** Each log opens on an analysis view:
  - summary of duration, SOQL, DML and errors
  - governor-limit bars
  - a flame-chart timeline
  - slowest queries
  - repeated-query detection (the usual sign of SOQL in a loop)
  - filterable debug statements
  Click any item to jump to it in the raw log.
- **One-click debug logging.** "Start 30 min" turns on (or extends) a trace flag for your
  user. Live tail polls for new logs. Running anonymous Apex turns logging on automatically
  if it's off.
- **Metadata deploys between orgs.** Retrieve the current package.xml from one org and
  validate or deploy it in another, with test-level choice, progress, and component/test
  failures listed. Production defaults to running local tests.
- **Where is this used?** Find what references an Apex class, field, flow and more
  (MetadataComponentDependency) from the Metadata details view.
- **Record panel on Salesforce pages** (Alt+Shift+F). Every field of the current record
  with label, API name and value:
  - filterable, with an option to show only filled fields
  - click to copy a value or name; copy the whole record as JSON, SOQL or Apex
  - double-click a value to edit it, with type checking, the production guard and audit
- **Field API names on record pages.** Toggle from the in-page menu; click a name to copy it.
- **Results grid:**
  - quick filters for Populated columns, Custom fields and Edited rows
  - ↑/↓ row navigation
  - copy as JSON or CSV and field-type badges in the record inspector
- **Command palette** finds objects by name and opens their fields (deep links like
  `#/metadata/Account`).
- **Cancel** for running queries and bulk jobs (the bulk job is aborted on the server) and
  **Abort job** for imports.

### Changed: a calmer, keyboard-first UI
### Changed: a calmer, keyboard-first UI
- **Quieter design:** solid surfaces instead of frosted glass, no glows or pulsing dots,
  short transitions, and one consistent icon set in place of emoji. Respects the OS
  "reduce motion" setting, with a manual toggle too.
- **Clear environment signal:** a red PROD / blue SANDBOX badge on the org switcher,
  popup, org cards, command palette and in-page menu. Production also gets a solid red
  stripe across the top bar.
- **Navigation:** grouped into Data / Develop / Org. Alt+0–9 jumps between sections (hold
  Alt to see the numbers), and the top bar shows the current page.
- **Command palette (⌘/Ctrl+K):** full keyboard control (↑/↓/Enter), multi-word
  matching, and new actions: open the org in a browser or incognito, copy the instance
  URL, capture sessions, toggle theme or density, keyboard shortcuts.
- **Shortcut sheet:** press `?` anywhere.
- **Results grid:**
  - numbers right-aligned with tabular digits
  - `null` shown distinctly
  - datetimes shown as readable local time, with the raw value on hover (switchable
    in Settings)
  - plain `true`/`false` instead of pills
  - Alt+click copies a cell
- **Settings → Appearance:** System theme (follows the OS), Comfortable/Compact density,
  date display, reduce motion.
- **Toasts:** smaller, at most three on screen, and errors stay visible longer.
- **Popup:** search is focused on open, ↑/↓ to pick, Enter opens Query on that org, and
  ⌘/Ctrl+Enter logs in. The current org is listed first, with env badges.
- **In-page Salesforce menu:**
  - now isolated in a Shadow DOM (no CSS conflicts with Salesforce)
  - the floating circle is replaced by a small dimmed tab on the right edge that you
    can drag up or down
  - can be hidden entirely (Settings → On Salesforce pages)
  - Alt+Shift+S opens it from the keyboard, with arrow-key navigation and Esc to close
  - new: copy record link, Setup, Object Manager, Developer Console

### Fixed
- **Inline edits** sent every value as text. Numbers, booleans, dates and datetimes are now
  converted to each field's type, with clear errors. Read-only and formula fields can't be
  edited.
- **Saving edits** made one API call per record. Saves now use the sObject Collections API,
  200 records per call, with per-row errors.
- **Running the statement under the cursor** broke on `;` inside strings or comments.
- **Imports over the Bulk API upload limit** failed. Large files are now split into several
  jobs, run in sequence, with results merged.
- **Import formulas** split on operators inside quoted text, had no operator precedence or
  parentheses, couldn't join strings, and broke on values like `O'Brien`. They now use a
  real expression parser with functions (UPPER, LEFT, ROUND, IF, BLANKVALUE, …).
- **Autocomplete** suggested objects while typing inside an unfinished string literal.
- **"Copy as Apex" and "Generate Apex wrapper"** crashed (`addToast` is not defined).
- **The record inspector's "Open" button** did nothing (missing org).
- **package.xml** always said version 66.0 and didn't XML-escape member names.
- **Debug Logs "Delete all"** fired every delete at once. It now runs at most 5 at a time
  and reports failures.
- **Describe caches leaked between orgs** in the Query panel.

### Engineering
- **Tests:** 65 Vitest unit tests (vault crypto and migration, API client, storage, formula
  engine, SOQL helpers, log analyzer, Metadata API, background worker) and 10 Playwright
  end-to-end tests against the built extension with a faked Salesforce.
- **CI:** GitHub Actions runs lint, format check, unit tests, build and end-to-end tests,
  and uploads the packaged zip on every PR.
- **API client:** retries with backoff (429 for any request; 502/503/504 and network errors
  for reads), cancellation, and structured errors (`status`, `errorCode`, `fields`).
- **Storage:** describe caches and history moved to IndexedDB (no more 10 MB
  `chrome.storage` limit), and writes are serialized across tabs with Web Locks.
- **Error boundaries** around every panel and the popup, with "Copy error details".
- **Code layout:** the Query panel is split into modules (`panels/query/`). REST, Logs and
  Metadata helpers moved into `panels/rest/`, `panels/logs/`, `panels/metadata/`, and logic
  into `src/lib/`.
- **ESLint** now fails on undefined identifiers (`no-undef`). Turning it on found the two
  crashes listed above.

## [1.4.1] - 2026-11-25

Security and reliability hotfix. **Upgrading is strongly recommended.**

### Security
- **Vault encryption rebuilt (v2).** In 1.4.0 the passphrase verifier stored on disk was
  the AES key itself, so the encrypted vault could be decrypted without the recovery key.
  The key is now derived with PBKDF2-SHA256 (600k iterations) and split with HKDF into an
  independent encryption key and verifier. Existing vaults are migrated automatically the
  next time you unlock.
- **Touch ID no longer stores your recovery key in plaintext.** It now uses the WebAuthn PRF
  extension to wrap the vault key. Existing Touch ID setups are reset; re-enable it in
  Settings. Devices without PRF support can't use Touch ID.
- The recovery key is no longer kept in session storage; only the derived key is.
- Org passwords can only be saved while vault encryption is on. Passwords saved
  unencrypted by earlier versions are deleted on upgrade, and are deleted when you turn
  encryption off.
- Smart Launch no longer injects your password into a login form. Without a working
  session or saved password, it opens the org's login page instead.
- SOAP login now XML-escapes credentials (passwords with `&` or `<` used to break it).
- The in-page menu escapes all dynamic text before rendering it.
- Opening the app no longer silently turns vault encryption off when the org list is empty.
- Captured browser sessions are kept in memory only and never written to disk.
- Smart Launch tries a one-time frontdoor link (Single Access UI Bridge API) so the access
  token stays out of browser history, and falls back to `frontdoor.jsp?sid=` when the
  org doesn't allow it.

### Fixed
- **Smart Launch with an expired OAuth token** refreshed incorrectly and always fell back to
  the password path. It now refreshes the token properly.
- **Bulk API query exports were truncated** to the first results page. All pages are now
  downloaded (following `Sforce-Locator`), with progress shown.
- **The in-page menu acted on the wrong org.** Limits, LWC debug mode and "Show All Data"
  used the org selected in the app instead of the tab you're on. They now use the tab's
  own org and session.
- "Show All Data" from the in-page menu opened the app without running the query.
- Opening the app or popup no longer switches your active org to a captured session.
- Session capture no longer overwrites an org's OAuth connection with a short-lived session.
- Orgs with "cs" anywhere in their domain were labeled Sandbox. Environment now comes from
  `Organization.IsSandbox`.
- The background service worker crashed on token refresh when the vault was on (it used
  `window.crypto`).
- Debug Logs now queries through the Tooling API as intended.
- The API version setting is now used everywhere (it was hardcoded to `v66.0` in about 20
  places) and is validated when you change it.
- Concurrent requests that hit an expired token now share one refresh, and rotated
  refresh tokens are saved.

## [1.4.0] - 2026-08-16

### Added
- **Omni-Diff Suite**: Introduced a powerful new cross-org comparison tool. Compare SObject Data Models, Security Settings (Permission Sets, Object Permissions, FLS), and Component Existence across any metadata type directly in the app.
- **Delta Manifest Generation**: Easily add missing or modified components from diff results directly into your `package.xml` manifest with one click.
- **SObject Describe View**: Viewing an SObject now displays its full field describe information (types, properties, uniqueness).
- **Quick SOQL Builder**: Select fields from an SObject describe and click "Build SOQL" to instantly jump into the Query Panel.
- **Execute Anonymous Apex**: You can now run anonymous Apex scripts directly from the REST Panel.
- **Auto-Debug Logs**: Automatically fetches and syntax-highlights Apex debug logs. Includes a one-click auto-setup for Salesforce `TraceFlag` and `DebugLevel` if they are missing.
- **Custom Code Editor**: Added a new syntax-highlighting editor for Apex code in the REST panel.
- **Pending Changes Diff**: Added a new "Inspect Diff" modal in the Query panel to review exact record modifications and deletions before committing them to Salesforce.
- **Quick Starters**: Empty query tabs now provide quick one-click SOQL templates for common objects (Account, Opportunity, Contact, Active Users).
- **Results Filter**: Added a quick client-side search filter to instantly find data within your current query results.
- **Keyboard Shortcuts Cheat Sheet**: Press `?` in the Query Panel to view all available keyboard shortcuts.

### Changed
- **Command Palette Upgrades**: Switch between connected orgs directly from the palette. Added new commands for "Capture Active Browser Session" and "Clear Metadata Cache". Commands are now categorized with visual tags.
- **Smart Session Capture**: The background session scanner now actively queries the org to automatically detect the actual Organization Name, Username, and Environment (Sandbox vs Prod).
- **Popup Org Search**: Added a search bar to the extension popup to easily filter through connected orgs.
- **Import Auto-Mapping**: The CSV import tool now uses normalized fuzzy matching (ignoring case, special characters, and `__c` suffixes) for much smarter auto-mapping of columns to fields.
- **Resizable Panels**: The sidebar and response panels in the REST Explorer are now draggable and resizable for a better workspace experience.
- **Visual Polish**: Updated UI tokens with new HTTP method badges and improved focus states.

## [1.3.0] - 2026-06-25

### Added
- **Interactive Bulk Data Import**: Introducing a robust, production-grade Bulk Import wizard powered by the Salesforce Bulk API v2. Seamlessly insert, update, or upsert millions of records with high performance.
- **Visual Target-Driven Data Mapping**: An entirely redesigned drag-and-drop mapping experience. Drag source CSV column chips directly into target Salesforce fields using a sleek, split-pane interface with a sticky scrolling sidebar.
- **Custom Formula Engine**: Since Chrome Extensions block standard `eval()` functions, we built a lightning-fast custom Recursive Math & Logic parser from scratch. Write advanced expressions like `= \${Price} * 2.5` or `= \${Quantity} > 100 ? 'High' : 'Low'`.
- **Intelligent Auto-Complete**: Writing formulas is now a breeze! Type `${` inside any formula box to summon a smart, cursor-aware autocomplete dropdown. Use your keyboard (`Up`/`Down`/`Enter`) to quickly inject CSV column headers without memorization.
- **Live Formula Previews**: When building formulas or mapping custom fields, hover over any chip to see a live data preview evaluated against the first row of your actual CSV data.
- **Modern Progress Stepper**: Replaced the basic wizard steps with a beautiful, animated stepper component featuring glowing active states, smooth transitions, and premium visual feedback.

## [1.2.0] - 2026-06-24

### Added
- **Frictionless Onboarding**: Added a massive "Capture Active Session" button to the empty states of both the extension Popup and the main Orgs panel. This allows users to start querying immediately without the friction of manually creating a Salesforce Connected App and setting up an OAuth Client ID.
- **Enhanced Inline Editing Feedback**: The SOQL workbench now surfaces row-level error tracking. If a mass inline edit/delete partially fails, the data grid now highlights the specific failed rows in red. Hovering over a failed row displays the exact Salesforce API error reason for that specific record.
- **Active Modifier Indicators**: Added highly visible warning pills to the Query Panel toolbar when "Include Deleted" or "Bulk API v2" are active, preventing accidental runs.
- **Bulk Query Warnings**: A dedicated warning is now displayed while Bulk API jobs are running, reminding users not to close the extension popup.
- **Domain Support**: Added `salesforce-setup.com` to host permissions and Content Security Policy so the extension operates seamlessly on newer Salesforce setup environments.

### Changed
- **Beautiful Floating Action Button (FAB)**: Upgraded the content script injected onto Salesforce pages. The floating button is now smaller (36px), features a highly-polished glassmorphic blur effect, custom branding, and a smooth micro-animation. It is far less obtrusive to developers working in the Salesforce UI.
- **Robust Error Handling**: Upgraded API error catching logic. If Salesforce returns an unexpected HTML response (e.g., during maintenance or a WAF block), the extension now parses and displays the raw HTML text snippet instead of silently swallowing the error.
- **Seamless Authentication Fallback**: Rewrote the fallback logic for API logins. If a SOAP login fails for *any* reason (not just security token requirements), the toolkit now automatically opens a beautiful dark-mode loading UI and securely routes the user through the standard Salesforce web login form. This ensures MFA flows always work effortlessly.
- **Popup UI Polish**: Revamped the extension popup to intelligently adapt to the user's state. The confusing "Add Org" button was removed for users with zero orgs, replacing it with a full-width "Connect an Org" button that points directly to the new session capture flow.
- **Version Tracking**: Updated the Settings panel to dynamically pull its version string directly from `manifest.json`.

## [1.1.0] - 2026-06-22
### Added
- **Record Inspector Quick Look**: Pressing `Space` while a row is selected now seamlessly toggles the Record Inspector panel open and closed (similar to macOS Finder).
- **Smart Tab Naming**: New query tabs now automatically name themselves based on the root object found in the SOQL `FROM` clause (e.g. `Account`, `ApexLog`).
- **Tab Renaming**: Users can now double-click any Query Tab title to manually rename it.
- **SOQL Beautifier Animation**: Pressing `Cmd+Shift+F` now triggers the beautifier with a premium magical "bloom" animation that physically scales the editor and pulses the brand accent color.
- **Empty State Seeding**: New users opening the app for the first time will have their "Saved Queries" pre-populated with 3 highly useful Admin queries to instantly demonstrate value.
- **Boolean Dashboard Pills**: Boolean values (`true`/`false`) in the results grid are now rendered as premium, styled Pill Tags rather than plain text.
- **Glassmorphism UI**: Added subtle `backdrop-filter: blur` effects to dropdown menus and the sidebar.
- **Draggable Editor Resizer**: Added a horizontal grab-handle to allow resizing the height of the SOQL editor vertically to accommodate long queries or large result grids.

### Changed
- **Inline Editing UX**: Clicking a row now *only* selects it without violently opening the Record Inspector side panel, providing a frictionless inline-editing experience when double-clicking cells.
- **Data Lifecycle Layout**: Moved "Commit Changes" and record mutation buttons down into the bottom `.results-meta` bar to drastically reduce cognitive load and toolbar clutter.
- **Keyboard Shortcuts**: Implemented `Cmd+S` for committing pending edits, and `Cmd+Enter` for running queries.
- **Removed Boilerplate Queries**: Clicking the `+` button to create a new tab now opens a perfectly blank canvas with a helpful placeholder instead of injecting a default Account query.
- **Micro-animations**: Added `150ms ease` CSS transitions to tabs, table rows, and buttons for a buttery smooth experience.
