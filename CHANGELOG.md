# Changelog

All notable changes to this project will be documented in this file.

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
