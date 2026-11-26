# Changelog

All notable changes to this project will be documented in this file.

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
