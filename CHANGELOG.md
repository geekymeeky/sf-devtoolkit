# Changelog

All notable changes to this project will be documented in this file.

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
