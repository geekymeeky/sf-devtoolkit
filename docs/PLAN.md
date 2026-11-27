# SF DevToolkit: Plan after 1.5.0

_Written 2026-11-26 · Baseline: `main` @ `d8eb7ae` (1.5.0 merged, CI green)_

## Status (2026-11-26)

Phases 1–4 are implemented on `docs/plan-next` (see `CHANGELOG.md`, "Unreleased"), except
the steps that need a real org, the Chrome Web Store account, or a decision:

| Item | State |
|---|---|
| 1.1–1.7 Live-org suite | Written (`e2e/live/`, `npm run e2e:live`). Verified that `dist/` loads as an extension in Playwright; **not yet run against a real org.** |
| 1.8 Manual checks | Checklist in `docs/LIVE_TESTING.md`; needs a person and real hardware. |
| 1.9 Fixes → 1.5.1 | Fixes found so far are in (see changelog "Fixed"). Version bump waits for the live run. |
| 2.1 Privacy policy | `docs/privacy.html` (enable GitHub Pages on `/docs`). |
| 2.2 Store assets | `docs/store/` (5 screenshots, 440×280 tile, 30-second `promo.webm`) from `npm run store:assets`. The store takes videos as YouTube links: upload it there. |
| 2.3 Permissions | Reviewed; `tabs` removed. Justifications in `CHROMEWEBSTORE.md`. |
| 2.4 Tag, release, submit | **Not done**: needs the maintainer (tag push, GitHub Release, store upload). |
| 2.5 Delete stale branches | **Not done**: deleting remote branches needs the maintainer's go-ahead. |
| 2.6 Release checklist | `docs/RELEASING.md`. |
| 3.1 Editor | Done (`src/app/editor/`, about 5 KB gzipped). |
| 3.2 Panel splits | Done; each verified with e2e tests run against both the old and the split panel. |
| 3.3 Performance, quality | Done: lazy panels (start chunk 154 KB raw), CI budget (`npm run size`), component tests, axe in e2e (all screens, both themes), focus traps, contrast fixes, Refresh describe with TTL. |
| 4.1 In-page palette | Done (Alt+Shift+K). |
| 4.2 OAuth | Guided setup done. **Decision still needed** on a project-owned ECA; code is ready for a packaged key (`docs/OAUTH.md`). |
| 4.3–4.6 | Done: Apex tests, security analyzer, schema diagram, flow tools, event monitor. Each has unit and e2e tests, and live-org checks in `e2e/live/features.spec.js` (not yet run). |
| Phase 5: AI | Done: opt-in assistant with the user's own Anthropic key (SOQL from a question, log explanation from the analyzer summary, Apex test drafts); payload preview; production redaction by default. |
| Phase 5: Firefox | Built (`npm run build:firefox`) and tested with a simulated Firefox; **not yet checked in a real Firefox** (`docs/FIREFOX.md`). |
| Phase 5: Growth | Docs site (`docs/index.html`, shortcuts and recipes), public roadmap (`docs/roadmap.html`), issue templates, in-app feedback link. **GitHub Pages and Discussions need enabling in the repository settings.** |

Bundle budgets now live in `scripts/check-size.mjs`: app entry ≤ 180 KB raw / 60 KB gzip,
React ≤ 200 / 65, content script ≤ 40 / 14, each lazy chunk ≤ 100 / 32, all app chunks
≤ 480 / 150. The Anthropic SDK (AI assistant only, loaded on first send) has its own line:
≤ 400 / 90.

## Principles

1. **Stay light.** No code-editor framework (CodeMirror, Monaco or similar). The editor
   keeps today's highlighted textarea and grows through small, dependency-free additions.
2. **Bundle budget.** The app chunk is 285 KB raw / 80 KB gzipped today. It stays under
   **300 KB / 90 KB**, and CI fails the build if it grows past that. New dependencies need a
   reason and a size check.
3. **Local-first.** No backend and no telemetry. Optional features that talk to a third
   party (such as an AI provider) are opt-in, use the user's own key, and show what will be
   sent.
4. **Every feature ships with tests**: unit tests for logic in `src/lib`, an e2e test for
   the main flow, and a live-org check where Salesforce behavior matters.
5. **Safety rails apply everywhere.** Any new write path goes through `authedFetch`, so
   read-only orgs, the production confirmation and the change log apply automatically.

---

## Phase 1: Prove 1.5.0 in real orgs → 1.5.1 (week 1)

**Goal:** the tests so far run against fake Chrome and Salesforce APIs. Confirm the real
extension works in real orgs, and fix what doesn't.

| # | Task | Done when |
|---|---|---|
| 1.1 | **Live-org test suite** `e2e/live/*.spec.js`: Playwright launches Chromium with the real `dist/` loaded as an extension against a Developer Edition org. Credentials come from local env vars only; never committed, never run in CI unless secrets are added. | `npm run e2e:live` passes locally |
| 1.2 | Live: connect via session capture and via OAuth; Launch org (frontdoor) | Both log in; the token is not visible in history when singleaccess is available |
| 1.3 | Live: inline edit → typed confirmation (org marked production in DevToolkit) → change log → Undo | The record value round-trips |
| 1.4 | Live: read-only org blocks edit, import and anonymous Apex | No write requests reach the org |
| 1.5 | Live: run anonymous Apex → log is created → analyzer shows SOQL, DML and limits | Analyzer numbers match the raw log |
| 1.6 | Live: validate-only deploy of one Apex class between two orgs (dev org + scratch/second dev org) | Validation result shown; failures listed when you introduce a compile error |
| 1.7 | Live: record panel (Alt+Shift+F) and API-name overlay on a real Lightning record page | Fields load; overlay labels match the field API names |
| 1.8 | Manual checks: vault created with 1.4.0 unlocks and migrates; Touch ID enable/unlock on macOS | Checklist signed off |
| 1.9 | Fix findings → **1.5.1** | All of the above green |

**Risks:** Lightning page markup for the API-name overlay may differ by page type, so test
record pages built with Dynamic Forms and with classic layouts. WebAuthn PRF support varies
by OS and Chrome version; the "not supported" message must be clear.

---

## Phase 2: Ship to the Chrome Web Store (week 2)

| # | Task |
|---|---|
| 2.1 | Privacy policy page (GitHub Pages): what is stored, where, and that nothing leaves the browser except calls to the user's own org |
| 2.2 | Store assets: 5 screenshots (Query grid, log analyzer, record panel, command palette, production confirmation), a 440×280 tile, and an optional 30-second video |
| 2.3 | Permission justifications reviewed against the actual code (`cookies`, `scripting`, `tabs`, host permissions); drop anything unused |
| 2.4 | Tag `v1.5.1`, attach the zip to a GitHub Release, submit to the store |
| 2.5 | Delete the three stale branches on GitHub (their useful parts are already ported) |
| 2.6 | Release checklist in `docs/RELEASING.md`: version bump, changelog, `npm run e2e:live`, pack, tag, upload |

---

## Phase 3: 1.6, "Lean editor & structure" (weeks 3–5)

### 3.1 Editor upgrades without an editor framework

Everything below builds on the existing textarea + highlighted overlay
(`panels/query/editor.jsx`, `panels/rest/codeEditor.jsx`), shared through one small
`src/app/editor/` module. **Size budget for all of it: ≤ 8 KB gzipped.**

| Feature | How | Size |
|---|---|---|
| Line numbers | A gutter `<div>` synced to the textarea's scroll; line count from `value.split('\n')` | tiny |
| Current-line highlight | Overlay row positioned from caret line × line-height | tiny |
| Bracket matching | Find the matching `()` from the caret using the existing tokenizer; highlight both in the overlay | small |
| Auto-close brackets and quotes | Handle `( ' "` on keydown; skip over the closer when typed | small |
| Tab / Shift+Tab indent, Enter keeps indent | Keydown handling on the selection range | small |
| Toggle comment (⌘/) | Prefix or strip `//` (Apex) or `--` (SOQL comments) on the selected lines | tiny |
| Find in editor (⌘F) | Small inline bar; matches highlighted in the overlay; Enter cycles through them | small |
| Error marker | When Salesforce returns `ERROR at Row:N:Column:M`, underline that spot in the overlay and scroll to it | small |
| Undo that survives programmatic edits | Insert text with `document.execCommand('insertText')` (or a 50-step stack) so Format and autocomplete stay undoable | small |
| Autocomplete UI polish | Existing engine; add the field type and label in the dropdown, and Tab to accept | tiny |

Not in scope: multiple cursors, code folding, a language server, editor themes beyond the
app's tokens.

### 3.2 Finish splitting the large panels

| Panel | Today | Target |
|---|---|---|
| `RestPanel.jsx` | 1,900 lines | `rest/RequestBar`, `rest/ParamsEditor`, `rest/ResponseView`, `rest/HistoryList`, `rest/ApexRunner`; hook `useRestRequest` |
| `ImportPanel.jsx` | 1,750 lines | One component per wizard step (`import/UploadStep`, `SetupStep`, `MapStep`, `RunStep`); hook `useBulkImport`; auto-mapping logic into `lib/importMapping.js` with tests |
| `MetadataPanel.jsx` | 1,400 lines | `metadata/TypeList`, `ItemList`, `ManifestView`, `ObjectDetails`, `DiffView`; diff logic into `lib/metadataDiff.js` with tests |

Rule: no behavior changes in the same PR as a split. The e2e suite must stay green before
and after.

### 3.3 Performance and quality

- Load panels on demand (`React.lazy`): Import, Metadata, REST, Logs and Change log load
  when first opened. Target: app start chunk ≤ 180 KB raw.
- CI bundle-size check (fails above the budget in Principles).
- Component tests with Testing Library for grid edit → save → error rows, the Import
  mapping step, and the production confirmation.
- Accessibility pass: focus trap and focus return in every modal, labelled icon buttons,
  visible focus everywhere, contrast check in light theme. Use the axe check in Playwright.
- Cache invalidation: a "Refresh describe" action per object, and a time-to-live shown in
  Metadata.

**Done when:** editor features are in Query and REST, the three panels are split, the start
bundle is under budget, and component tests and axe checks run in CI.

---

## Phase 4: 2.0, "Daily driver" (weeks 6–14)

Each feature is its own PR. Writes go through `authedFetch`, so they're guarded and audited.

### 4.1 Command palette inside Salesforce (weeks 6–7)
- Alt+Shift+K on any Salesforce page opens a palette in the content script's Shadow DOM.
- Sources: Setup pages (a built-in list of about 150 Setup URLs), objects (describe
  global, cached in the worker), fields of the current object, Apex classes, flows and
  users (Tooling/REST queries with type-ahead), and recent records.
- Enter opens the item; ⌘Enter opens it in a new tab.
- Tests: unit tests for ranking; e2e test on the fake page.

### 4.2 Packaged OAuth app, optional (week 8)
- Ship a project-owned External Client App ID as the default, and keep "use my own client
  ID" in Settings.
- Needs a project-owned packaging org and a documented setup in `docs/OAUTH.md`.
- **Decision needed:** whether the project wants to own and maintain an ECA (it's a support
  commitment). If not, improve the guided setup instead: copy buttons, a step checker and
  clear error explanations.

### 4.3 Apex test runner (weeks 9–10)
- Pick classes or suites, run asynchronously (`/tooling/runTestsAsynchronous`), and
  stream results from `ApexTestQueueItem`/`ApexTestResult`.
- Coverage per class from `ApexCodeCoverageAggregate`. Uncovered lines are highlighted in
  a read-only source view (reusing the highlighted overlay, no editor).
- "Re-run failed" and "Copy results as Markdown".

### 4.4 Security analyzer (weeks 11–12)
- "Why can this user see, edit or delete field X / record Y?"
- Field and object access from `PermissionSetAssignment` → `FieldPermissions` /
  `ObjectPermissions` (profile and permission sets, including groups).
- Record access through `UserRecordAccess` plus an explanation of sharing (OWD, role,
  sharing rules) where the API exposes it.
- Permission set comparison between two users.

### 4.5 Schema diagram (week 13)
- An object and its lookup/master-detail relationships, one or two hops out.
- Plain SVG with a simple layered layout (no graph library). Click a node to open its fields.
- Field usage: percentage of records with a value, from `COUNT()` per field, sampled and
  opt-in because it costs API calls.

### 4.6 Flow tools and event monitor (week 14)
- Flows: list versions, delete inactive old versions (guarded, audited), and show
  paused/failed interviews.
- Events: subscribe to a Platform Event or Change Data Capture channel (CometD over the
  user's session, no library or a very small one) and show messages live; publish a test
  event.

**Done when:** each feature has unit and e2e tests and a live-org check, and the docs and
shortcut sheet are updated.

---

## Phase 5: Later

- **AI, opt-in, using the user's own key:**
  - natural language to SOQL, grounded in the describe
  - "explain this error/log", using the analyzer output rather than the raw log, to send less
  - generate an Apex test from a class
  - The exact payload is shown before sending; production data is redacted by default.
- **Firefox build** (`chrome.identity` polyfill; Manifest V3 differences).
- **Growth:**
  - a docs site with a shortcut reference and recipes ("update 50k records safely")
  - a public roadmap and GitHub Discussions
  - an optional "Send feedback" link (mailto/GitHub; no telemetry)

---

## Timeline at a glance

| Weeks | Release | Focus |
|---|---|---|
| 1 | 1.5.1 | Live-org tests and fixes |
| 2 | — | Web Store submission, release process |
| 3–5 | 1.6.0 | Lean editor upgrades, panel splits, on-demand panels, a11y, component tests |
| 6–7 | 1.7.0 | Command palette inside Salesforce |
| 8 | 1.7.x | OAuth onboarding (packaged app or guided setup) |
| 9–10 | 1.8.0 | Apex test runner |
| 11–12 | 1.9.0 | Security analyzer |
| 13–14 | 2.0.0 | Schema diagram, flow tools, event monitor |

## Out of scope (by decision)

- Heavy code-editor frameworks (CodeMirror, Monaco, Ace).
- A backend of any kind, including for sync or sharing.
- Telemetry or analytics.
