# Chrome Web Store Listing — DevToolkit for Salesforce

> Last Updated: 2026-11-26

## Store Listing

**Extension Name** [REQUIRED]
DevToolkit for Salesforce — SOQL & Metadata

**Short Description** [REQUIRED]
Local-first Salesforce dev toolkit: multi-org login, SOQL workbench, metadata explorer, and export. Fully local.

**Detailed Description** [REQUIRED]
A fast, local-first toolkit for Salesforce developers and admins. No backend: every request
goes straight from your browser to your own org.

Query and data
- SOQL/SOSL workbench with autocomplete, multiple tabs, and history.
- Results grid that handles 100,000+ rows, with filters and inline editing.
- Bulk API export and import (insert, update, upsert, delete) with field mapping and formulas.
- Every change is recorded in a local change log, and record edits can be undone.

Debugging and testing
- Apex test runner: run classes or suites, re-run failures, and see coverage line by line.
- Debug log analyzer: timeline, governor limits, slowest and repeated queries, errors, and
  System.debug output.
- One-click debug logging for your user, plus live tail.
- REST Explorer and anonymous Apex.

Metadata
- Browse metadata, build package.xml, compare two orgs, and validate or deploy the
  differences.
- "Where is this used?" for classes, fields and flows.
- Schema diagram of an object's relationships, and field usage.

Security and automation
- Security analyzer: why a user can read, edit or delete a field or record.
- Flow versions and cleanup, paused and failed interviews.
- Event monitor for Platform Events and Change Data Capture.

Inside Salesforce
- Alt+Shift+K opens one search on any Salesforce page: actions for the record you're on first, then Setup pages, objects, fields, records, Apex, flows and users.
- Alt+Shift+F shows every field of the current record, with API names, copy and inline edit.
- Field API names on record pages.

Safety
- Typed confirmation before any change to a production org.
- Read-only mode per org.
- Clear PROD / SANDBOX badges everywhere.
- Optional vault encryption (AES-256-GCM) for stored tokens, with Touch ID unlock.

Optional AI assistant (off by default, your own Anthropic key)
- Write SOQL from a question, explain a debug log, draft an Apex test. You see exactly what
  will be sent first; production values are redacted by default.

Keyboard-first
- ⌘/Ctrl+K command palette that opens on your recent work, Alt+1–9 for the nine sections, and press ? to see every shortcut.

Privacy: no analytics, no telemetry, and no Salesforce passwords stored. Nothing goes to a third-party server, except Anthropic if you turn on the optional AI assistant with your own key. Your data stays on your device.

**Category** [REQUIRED]
Developer Tools

**Single Purpose** [REQUIRED]
A complete local-first toolkit for interacting with Salesforce SOQL and metadata.

**Primary Language** [REQUIRED]
English

## Permissions Justification

Reviewed against the code for 1.5.1 (`grep -rn "chrome\." src`). The `tabs` permission was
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
| User activity | No | No | | No |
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
