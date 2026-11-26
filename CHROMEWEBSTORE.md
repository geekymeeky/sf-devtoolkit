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

Debugging
- Debug log analyzer: timeline, governor limits, slowest and repeated queries, errors, and
  System.debug output.
- One-click debug logging for your user, plus live tail.
- REST Explorer and anonymous Apex.

Metadata
- Browse metadata, build package.xml, compare two orgs, and validate or deploy the
  differences.
- "Where is this used?" for classes, fields and flows.

Inside Salesforce
- Alt+Shift+S opens the DevToolkit menu on any Salesforce page.
- Alt+Shift+F shows every field of the current record, with API names, copy and inline edit.
- Field API names on record pages.

Safety
- Typed confirmation before any change to a production org.
- Read-only mode per org.
- Clear PROD / SANDBOX badges everywhere.
- Optional vault encryption (AES-256-GCM) for stored tokens, with Touch ID unlock.

Keyboard-first
- ⌘/Ctrl+K command palette, Alt+0–9 to switch sections, and press ? to see every shortcut.

Privacy: no analytics, no telemetry, no third-party servers. Your data stays on your device.

**Category** [REQUIRED]
Developer Tools

**Single Purpose** [REQUIRED]
A complete local-first toolkit for interacting with Salesforce SOQL and metadata.

**Primary Language** [REQUIRED]
English

## Permissions Justification

| Permission | Type | Justification |
|------------|------|---------------|
| `storage` | permissions | Used to securely store encrypted OAuth credentials, saved queries, and user settings locally on the device. |
| `identity` | permissions | Used to facilitate secure OAuth2 login flows with Salesforce. |
| `cookies` | permissions | Used to manage and verify active Salesforce session state to prevent unnecessary re-authentication. |
| `scripting` | permissions | Used to read the Lightning session token from open Salesforce tabs when the user captures a session. |
| `tabs` | permissions | Used to read the URL of the active tab to detect when a user is actively browsing a Salesforce org environment. |
| `https://*.salesforce.com/*` | host_permissions | Required to make API requests to Salesforce REST APIs to fetch SOQL queries and metadata on behalf of the user. |
| `https://*.force.com/*` | host_permissions | Required to interact with custom Salesforce domain environments. |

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
| Website content | Yes | No | Reading Salesforce metadata/data to display in the extension UI. | No |

### Data Use Certification
- [x] Data is NOT sold to third parties
- [x] Data is NOT used for purposes unrelated to the extension's core functionality
- [x] Data is NOT used for creditworthiness or lending purposes

## Version History

| Version | Date | Changes | Status |
|---------|------|---------|--------|
| 1.5.1 | 2026-11-26 | Fixes the app getting stuck with several orgs logged in; opens faster (background session capture, lazy-loaded panels). | Ready to Publish |
| 1.5.0 | 2026-11-26 | Calmer keyboard-first UI, production guardrails, read-only orgs, change log with undo, virtualized grid, debug log analyzer, metadata deploys, in-page record panel and API names. | Ready to Publish |
| 1.4.1 | 2026-11-25 | Security hotfix: vault crypto v2, Touch ID via WebAuthn PRF, captured sessions in memory only, bulk export and in-page menu fixes. | Ready to Publish |
| 1.1.0 | 2026-06-22 | Next-Gen Query Panel UX: Smart Tab Naming, Record Inspector Quick Look, magical SOQL beautifier animation, boolean pills, and glassmorphism. | Ready to Publish |
| 1.0.0 | — | Initial release. | Published |
