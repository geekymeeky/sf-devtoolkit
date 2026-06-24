# Changelog

All notable changes to this project will be documented in this file.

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
