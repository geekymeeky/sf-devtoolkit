# Chrome Web Store Listing — DevToolkit for Salesforce

> Last Updated: 2026-12-13 (for 2.1.0)

## Store Listing

The **name** and **summary** come from `manifest.json` (`name`, `description`) inside the
uploaded zip; the dashboard can't edit them. Everything else is typed into the dashboard.

**Extension Name** [REQUIRED, from the manifest, max 75]
DevToolkit for Salesforce — Records, SOQL & Debug Logs

**Short Description / Summary** [REQUIRED, from the manifest, max 132]
Find any record from ⌘K, query with SOQL, read debug logs, run Apex tests and deploy metadata. No backend, no tracking.

**Detailed Description** [REQUIRED]
Find a record, query it, fix it, ship it, without leaving your browser. DevToolkit is a
fast, keyboard-first toolkit for Salesforce developers and admins. There is no backend:
every request goes straight from your browser to your own org.

Find records in seconds
- Press ⌘/Ctrl+K and paste a record Id: the record opens with every field, its object
  worked out from the Id.
- Or type a name, email or phone number to search accounts, contacts, leads,
  opportunities, cases and users at once.
- On any Salesforce record page, Alt+Shift+F shows every field with its API name, ready
  to copy or edit.

Query and data
- SOQL and SOSL editor with autocomplete, tabs that stay open while you work elsewhere,
  :bind variables, a visual builder and query plans.
- A results grid that handles 100,000+ rows, with filters, inline editing, and export to
  CSV, Excel or JSON.
- Bulk import (insert, update, upsert, delete) with field mapping, a summary before every
  run, a rollback file, and re-running only the failed rows.
- Every change is recorded in a local Change log, and inline edits can be undone.

Debug, test and deploy
- Debug log analyzer: timeline, governor limits, slowest and repeated queries (the usual
  sign of a query inside a loop), errors and System.debug output.
- Apex test runner with re-run of failures and line-by-line coverage.
- Code search across Apex, triggers, Visualforce, Aura and LWC.
- Compare two orgs, build package.xml, validate and deploy the differences.
- REST Explorer and anonymous Apex.

Know your org
- Who can access: why a user can or can't see an object, field or record.
- Flows, org limits with trends, and the event monitor.

Safe on production
- Typed confirmation before any change to a production org, read-only mode per org, and
  clear PROD and SANDBOX markers, including on Salesforce tabs.
- Optional encryption for stored tokens, with Touch ID unlock. Salesforce passwords are
  never stored.

Nine sections, one shortcut
- Query, Import, Debug Logs, Apex Tests, Code search, Metadata, REST Explorer, Access and
  Orgs (Alt+1–9). ⌘/Ctrl+K finds everything else and opens on your recent work.

Optional AI assistant (off by default, your own Anthropic key)
- Write SOQL from a question, explain a debug log, review Apex or draft a test. You see
  exactly what will be sent first; production values are redacted by default.

Privacy: no analytics, no telemetry, no accounts. Nothing goes to any server except your
own Salesforce org, and Anthropic only if you turn on the optional AI assistant with your
own key. Open source: https://github.com/geekymeeky/sf-devtoolkit

DevToolkit is an independent project, not affiliated with or endorsed by Salesforce.
Salesforce is a trademark of Salesforce, Inc.

**Category** [REQUIRED]
Developer Tools

**Single Purpose** [REQUIRED]
Work with your own Salesforce orgs' data, code and metadata from the browser: find and
query records, debug, test and deploy.

**Primary Language** [REQUIRED]
English

### Images

Regenerate with `npm run store:assets` (fake org, no real data). Upload in this order:

| # | File (`docs/store/`) | Shows |
|---|----------------------|-------|
| 1 | `4-find-records.png` | ⌘K name search: accounts and contacts in one result, with an Object column |
| 2 | `1-query-grid.png` | The Query section and results grid |
| 3 | `2-log-analyzer.png` | Debug log analysis: repeated queries, limits, timeline |
| 4 | `3-record-panel.png` | Every field of a record, on its Salesforce page |
| 5 | `5-production-confirmation.png` | Typed confirmation before saving to production |
| Small promo tile | `tile-440x280.png` | "Find any record in seconds. Query, debug and deploy." |
| Marquee promo tile | `marquee-1400x560.png` | "Find any record in seconds." beside the ⌘K record search |
| Video | `promo.webm` | Upload to YouTube, then paste the link |

## Permissions Justification

Reviewed against the code for 1.5.1 and again for 2.1.0 (`grep -rn "chrome\." src`): the
manifest asks for the same four permissions and three hosts. The `tabs` permission was
removed: `tabs.query` filtered to Salesforce URLs and `sender.tab.url` on Salesforce pages are
covered by the host permissions, and `tabs.create` needs no permission.

| Permission | Type | Where it's used | Justification |
|------------|------|-----------------|---------------|
| `storage` | permissions | `src/lib/storage.js` | Stores the user's org list, saved queries, settings, the local change log and (optionally encrypted) tokens on this device. |
| `identity` | permissions | `src/lib/oauth.js` | `launchWebAuthFlow` runs the OAuth 2.0 PKCE login with Salesforce when the user connects an org. |
| `cookies` | permissions | `src/lib/sessionScanner.js`, `src/background.js` | Reads the Salesforce `sid` session cookie when the user captures an existing browser session, and for the in-page menu on Salesforce pages. Only Salesforce domains are read. |
| `scripting` | permissions | `src/lib/sessionScanner.js` | Reads the Lightning session token from open Salesforce tabs during session capture. |
| `https://*.salesforce.com/*` | host_permissions | API client, content script | REST, Tooling, Bulk and Metadata API calls to the user's own org, and the in-page DevToolkit menu. |
| `https://*.force.com/*` | host_permissions | API client, content script | Lightning (`*.lightning.force.com`) and Visualforce domains of the same org. |
| `https://*.salesforce-setup.com/*` | host_permissions | content script | Setup pages on orgs with enhanced domains (`*.my.salesforce-setup.com`). |

The extension pages' Content Security Policy also allows `https://api.anthropic.com` for the
optional AI assistant (off by default, user's own API key, requests only on an explicit
"Send to Claude" click with the payload shown first). No host permission is requested for it.

## Privacy & Data Use

### Data Collection

**Does the extension collect user data?** Yes

| Data Type | Collected? | Transmitted Off-Device? | Purpose | Shared with Third Parties? |
|-----------|-----------|------------------------|---------|---------------------------|
| Personally identifiable info | No | No | | No |
| Health info | No | No | | No |
| Financial info | No | No | | No |
| Authentication info | Yes | Yes (Only to Salesforce) | Storing OAuth tokens locally to authenticate with the user's Salesforce org. | No |
| Personal communications | No | No | | No |
| Location | No | No | | No |
| Web history | No | No | | No |
| User activity | No | No | The local usage summary (counts of features used) and recent records (Ids only) stay on the device; the summary is shared only if the user copies it themselves. | No |
| Website content | Yes | Only to Anthropic, and only if the user turns on the optional AI assistant and clicks Send | Reading Salesforce metadata/data to display in the extension UI; optionally, object field descriptions, a debug-log summary or an Apex class sent to Claude with the user's own API key. | No |

### Data Use Certification
- [x] Data is NOT sold to third parties
- [x] Data is NOT used for purposes unrelated to the extension's core functionality
- [x] Data is NOT used for creditworthiness or lending purposes

## Version History

| Version | Date | Changes | Status |
|---------|------|---------|--------|
| 2.1.0 | 2026-12-13 | Find records in seconds: paste an Id or search by name in ⌘K, and Query keeps your tabs. Nine sections instead of 17, one search on Salesforce pages, a welcome screen with zero-setup connect, Code search, Limits, backup and restore, safer imports, and no stored Salesforce passwords. | Ready to Publish |
| 2.3.0 | 2026-12-12 | Less on screen, nothing lost: nine sections instead of 17, one search on Salesforce pages led by actions for the record you're on, a shorter Settings and export menu, and Change log links after every write. Salesforce passwords are no longer stored, every privacy claim matches the code, and a local usage summary you can choose to share. | Never published (folded into 2.1.0) |
| 2.2.1 | 2026-12-07 | A calmer UI: one-action welcome, a Query toolbar of Run, Builder, Save and one menu, shorter empty screens, and fixed spacing. Production stays marked by a thin top line, the red org chip and typed confirmation before changes. Removed the release checklist and the production banner. | Never published (folded into 2.1.0) |
| 2.2.0 | 2026-12-07 | Built around how developers, admins and release engineers work: a welcome screen with zero-setup connect, an unmistakable production band, pinned sections with Alt+1–9, a command palette that opens on recent work, one-click links between logs, Query, Code search, Security and Tests, a release checklist and an import summary. | Never published (folded into 2.1.0) |
| 2.1.0 (first build) | 2026-12-05 | Code search, org limits with trends, encrypted backup and restore, data loader retry and rollback, query bind variables and XLSX export, `[PROD]` tab markers, field wizard, access matrix, API usage meter; faster big exports and grids. | Never published (folded into 2.1.0) |
| 2.0.0 | 2026-11-27 | Apex test runner, security analyzer, schema diagram, flow tools, event monitor, in-page command palette, editor upgrades, optional AI assistant (own key), accessibility pass; `tabs` permission removed. | Ready to Publish |
| 1.5.1 | 2026-11-26 | Fixes the app getting stuck with several orgs logged in; opens faster (background session capture, lazy-loaded panels). | Ready to Publish |
| 1.5.0 | 2026-11-26 | Calmer keyboard-first UI, production guardrails, read-only orgs, change log with undo, virtualized grid, debug log analyzer, metadata deploys, in-page record panel and API names. | Ready to Publish |
| 1.4.1 | 2026-11-25 | Security hotfix: vault crypto v2, Touch ID via WebAuthn PRF, captured sessions in memory only, bulk export and in-page menu fixes. | Ready to Publish |
| 1.1.0 | 2026-06-22 | Next-Gen Query Panel UX: Smart Tab Naming, Record Inspector Quick Look, magical SOQL beautifier animation, boolean pills, and glassmorphism. | Ready to Publish |
| 1.0.0 | — | Initial release. | Published |
