# Chrome Web Store Listing — DevToolkit for Salesforce

> Last Updated: 2026-06-22

## Store Listing

**Extension Name** [REQUIRED]
DevToolkit for Salesforce — SOQL & Metadata

**Short Description** [REQUIRED]
Local-first Salesforce dev toolkit: multi-org login, SOQL workbench, metadata explorer, and export. Fully local.

**Detailed Description** [REQUIRED]
The ultimate local-first toolkit for Salesforce Developers and Admins.

Features:
- SOQL Workbench with inline editing, data export, and query history
- Secure multi-org credential vault
- Smart tabular results with Quick Look record inspector
- Dark mode, glassmorphism, and beautiful micro-animations
- Beautiful syntax highlighting and SOQL beautifier

How to use it:
1. Click the extension icon to open the DevToolkit.
2. Authenticate securely with your Salesforce Org.
3. Open the Query Panel to start writing and running SOQL.

Privacy & Security:
This extension is 100% local-first. Your Salesforce credentials and data never leave your machine. No analytics, no third-party servers, no telemetry.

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
| `scripting` | permissions | Used to inject helper scripts into active Salesforce tabs for contextual data extraction. |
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
| 1.1.0 | 2026-06-22 | Next-Gen Query Panel UX: Smart Tab Naming, Record Inspector Quick Look, magical SOQL beautifier animation, boolean pills, and glassmorphism. | Ready to Publish |
| 1.0.0 | — | Initial release. | Published |
