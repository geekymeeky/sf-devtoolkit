# SF DevToolkit: Plan after 2.0.0

_Written 2026-12-05 · Baseline: `main` @ `f0da6c3` (2.0.0 merged, 176 unit tests green)_

The previous plan (1.5 → 2.0) is in [`archive/PLAN-1.5-to-2.0.md`](archive/PLAN-1.5-to-2.0.md).
The long-range vision stays in [`ROADMAP.md`](ROADMAP.md). The public
[`roadmap.html`](roadmap.html) should be updated to match once this plan is agreed.

## Status (2026-12-05, branch `feat/2.1-plan`)

Everything in Phases 1 to 6 is implemented except the parked items. Nothing is released
yet; see CHANGELOG "Unreleased".

- **Parked:** 0.3 and 0.4 (real Firefox check and fixes) and 2.5 (Firefox e2e in CI).
- **Maintainer only, not done:** 0.1 live-org run, 0.2 manual checklist, 0.5 tag, release
  and store submission, 0.6 Pages and Discussions, 0.7 OAuth app decision, 0.8 deleting
  remote branches. Every live-org "done when" check below still needs that run.
- **Done here:** 0.9, 1.1–1.6, 2.1–2.4, 2.6, 3.1–3.5, 4.1–4.6, 5.1–5.5 and the Phase 6
  items (AI Apex review, PushTopics, flow scanner, field wizard, access matrix).
- **Short of the target:**
  - The content script is 23 KB, not ≤ 20 KB (1.4).
  - 1.5 dedupes describes; prefetching happens only through editor autocomplete.
  - Coverage is gated at today's level (about 77% of lines), not yet ratcheted to 80% (2.4).
  - Only the new modules carry `// @ts-check` (2.3).
  - The total bundle budget was raised on purpose to 560/190 KB.
- Update `roadmap.html` to match.

---

## Principles (unchanged, with current numbers)

1. **Stay light.** No code-editor framework (CodeMirror, Monaco, Ace) and no new runtime
   dependency without a reason and a size check. Prefer a small hand-written module.
2. **Bundle budget** (enforced by `npm run size`, `scripts/check-size.mjs`):
   app entry ≤ 180 KB raw / 60 KB gzip · each lazy chunk ≤ 100 / 32 · all app chunks
   ≤ 480 / 150 · content script ≤ 40 / 14 · service worker ≤ 20 / 8.
   Today: app entry 136 KB raw, content script 40 KB (**at its limit**).
3. **Local-first.** No backend, no telemetry. Third-party calls are opt-in, use the user's
   own key and show the payload first.
4. **Every item ships with tests**: unit tests for `src/lib`, an e2e test for the main flow,
   and a live-org check (`e2e/live/`) where Salesforce behavior matters.
5. **Safety rails everywhere.** New write paths go through `authedFetch` so read-only orgs,
   the production confirmation and the Change log apply automatically.
6. **Refactors carry no behavior change** in the same PR; e2e stays green before and after.

Each item below is tagged **E** (enhancement to something that exists), **O**
(optimisation) or **F** (new feature), with a priority (**P0** now, **P1** next, **P2**
later).

---

## Phase 0: Finish shipping 2.0 (week 1)

2.0.0 is merged but not proven or released. There are **no git tags and no GitHub
releases** yet. Most of this needs the maintainer.

| # | Task | Owner | Done when |
|---|---|---|---|
| 0.1 | Run `npm run e2e:live` against a real Developer Edition org (and a second org for deploy) | Maintainer | Suite green, or failures filed |
| 0.2 | Manual checklist in `docs/LIVE_TESTING.md` (1.4.0 vault migration, Touch ID) | Maintainer | Signed off |
| 0.3 | Check the Firefox build in a real Firefox 128+ (`docs/FIREFOX.md`) | Maintainer | Smoke flows work; AMO-ready zip |
| 0.4 | Fix whatever 0.1–0.3 find → **2.0.1** | Eng | All green |
| 0.5 | Tag `v2.0.1`, GitHub Release with both zips, submit to Chrome Web Store and AMO | Maintainer | Listings live |
| 0.6 | Enable GitHub Pages (`/docs`) and Discussions | Maintainer | Privacy URL resolves (store needs it) |
| 0.7 | Decide on a project-owned OAuth External Client App (`docs/OAUTH.md`) | Maintainer | Decision recorded |
| 0.8 | Delete stale remote branches (`feat-spotlight-…`, `feature/advanced-filters-…`, `jules-…`, merged `release/*`, `fix/*`, `hotfix/*`, `docs/plan-next`) | Maintainer | Only `main` + open work remain |
| 0.9 | Repo hygiene: untrack `.DS_Store` (2 tracked), add it to `.gitignore` | Eng | `git ls-files` has none |

---

## Phase 1: 2.1, "Fast with big data" — optimisation (weeks 2–4)

| # | Tag | Item | How | Done when |
|---|---|---|---|---|
| 1.1 | O · P0 | **Stream Bulk query exports to disk.** `getBulkQueryJobResults` collects every page and `chunks.join('')`s it, so a multi-GB export holds the whole CSV in memory (twice). | Write each page as it arrives: `showSaveFilePicker` + writable stream in Chrome; fall back to a `Blob` built from page parts (no join) in Firefox. Progress and Cancel already exist via `onPage`/`signal`. | 1M-row export keeps memory flat (heap snapshot in e2e with a fake 200 MB response) |
| 1.2 | O · P1 | **Sort, filter and flatten in a Web Worker** above ~20k rows. `ResultsTable` memoizes, but a sort on 100k rows still blocks the main thread. | Small module worker (`src/app/panels/query/gridWorker.js`) with transferable row indexes; main thread keeps the virtualizer. Below the threshold, keep today's path. | 100k-row sort doesn't drop a frame (Playwright performance trace); unit tests compare worker vs. inline results |
| 1.3 | O · P1 | **Per-org API version auto-detect** (still open from ROADMAP B13). One global `apiVersion` setting is used for every org. | On connect, read `/services/data`, store `org.apiVersion` (min of org latest and the app's max); the global setting becomes an override. `apiPath()` takes the org. | Older-release sandbox and preview-release org each use their own version (unit + live check) |
| 1.4 | O · P1 | **Content script headroom.** It is at 40/40 KB, so nothing more fits in-page. | Move palette and record panel into a lazily injected chunk (`chrome.scripting.executeScript` on first Alt+Shift+K/F); keep only the hotkey listener and overlay always loaded. | Always-loaded content script ≤ 20 KB; palette opens < 150 ms after first press |
| 1.5 | O · P2 | **Describe cache warm-up and dedupe.** | Single-flight describe per org+object (like the token refresh), prefetch objects named in the current query's `FROM`. | No duplicate describe calls in the network log of the e2e suite |
| 1.6 | O · P2 | **API usage meter.** `authedFetch` already sees every call. | Count calls per org per day in IndexedDB; read `Sforce-Limit-Info`; show it in the status bar. Warn before an opt-in feature (field usage report) spends > 1% of the daily limit. | Meter matches `/limits` `DailyApiRequests` within one call |

---

## Phase 2: 2.2, "Code health" — enhancement (weeks 4–6, overlaps Phase 1)

| # | Tag | Item | Done when |
|---|---|---|---|
| 2.1 | E · P1 | Split the remaining large files: `query/QueryTabContent.jsx` (1,323 lines) → editor pane, run/explain controls, results host, hook `useQueryRun`; `app.jsx` (1,202) → shell, lock screen, org switcher, router; `import/MapStep.jsx` (801) → mapping table, lookup resolver, preview. | No file in `src/app` over 600 lines; e2e green before and after |
| 2.2 | E · P1 | `sfClient.js` (904 lines): split into `client/rest.js`, `bulk.js`, `tooling.js`, `auth.js` behind the same exports. | Imports unchanged for callers; `sfClient.test.js` green |
| 2.3 | E · P1 | **Type safety without a migration:** `// @ts-check` + JSDoc types in `src/lib`, `tsc --noEmit` (allowJs/checkJs) in CI. TypeScript stays a devDependency, nothing ships. | CI runs `npm run typecheck`; `src/lib` has zero errors |
| 2.4 | E · P1 | **Coverage gate** on `src/lib` (start at the current number, ratchet to 80%). | CI fails if `lib/` coverage drops |
| 2.5 | E · P2 | Run the e2e suite against the Firefox build in CI (`e2e/firefox.spec.js` with `TARGET=firefox`). | Firefox job green on every PR |
| 2.6 | E · P2 | Release automation: a `release` workflow that, on a `v*` tag, builds both zips, checks size, and drafts the GitHub Release with the changelog section. | Tagging produces a draft release |

---

## Phase 3: 2.3, "Data loader parity" — features and enhancements (weeks 6–9)

Saved mappings, failed-row download and Bulk v2 splitting already exist. These close the
gap with a desktop data loader.

| # | Tag | Item | Done when |
|---|---|---|---|
| 3.1 | F · P0 | **Re-run failed rows.** After a job, one click builds a new job from `failedResults` (minus the `sf__` columns), optionally after editing them in the grid. | Live check: a job with 3 validation failures is fixed and re-run to 0 failures |
| 3.2 | F · P0 | **Rollback file for update and delete.** Before the job, query the current values of the touched fields for the target Ids (Bulk query) and save a CSV the user can re-import to undo. Recorded in the Change log. | Update → rollback import restores the original values (live check) |
| 3.3 | F · P1 | **Dry run.** Validate every row against the describe (required fields, types, picklist values, lengths, lookup Id prefixes) without calling Salesforce. | Unit tests for each rule; invalid rows highlighted before upload |
| 3.4 | E · P1 | **Lookup resolution by external ID or name** in the mapping step (`Account.External_Id__c` relationship columns; name lookup via a batched SOQL `IN` query with an ambiguity report). | Import of contacts by account name resolves or reports duplicates |
| 3.5 | E · P2 | Import templates: save mapping + object + operation + options as one template, re-run from the palette. | Template round-trips through settings export (5.3) |

---

## Phase 4: 2.4, "Query workbench" — features (weeks 9–12)

| # | Tag | Item | Size note | Done when |
|---|---|---|---|---|
| 4.1 | F · P1 | **More export formats:** Markdown table, TSV to clipboard (paste into Excel/Sheets), SQL `INSERT`, Apex test data (`new Account(...)`). | Tiny, in `exportUtils.js` | Unit tests per format, including subquery and null handling |
| 4.2 | F · P2 | **XLSX export, hand-written.** A minimal writer (one sheet, inline strings, numbers, dates) plus a ~2 KB stored-zip encoder; **no `xlsx`/SheetJS dependency** (it would blow the chunk budget). Lazy-loaded. | ≤ 8 KB gzip, own chunk | File opens in Excel, Numbers, LibreOffice and Google Sheets (fixture test + manual) |
| 4.3 | F · P1 | **Bind variables:** `:accountId` in SOQL prompts for values (remembered per tab) and is substituted with proper quoting. | Tiny | Unit tests for quoting and dates; injection-safe |
| 4.4 | F · P1 | **Compare two result sets:** pin a result, run again (or in another org), diff by Id: added, removed, changed cells. | Lazy chunk | e2e on fixtures; works across orgs |
| 4.5 | F · P2 | **Visual query builder** kept in sync both ways with the text (object, fields, filters, order, limit). Builds on the existing tokenizer and autocomplete; text wins when it can't be represented. | Lazy chunk ≤ 30 KB | Round-trip tests: text → builder → text is stable |
| 4.6 | E · P2 | Query plan view: render the existing `explain` result as a sorted table with the leading operation and cost highlighted. | Tiny | e2e with a fixture plan |

---

## Phase 5: 2.5, "Everywhere in Salesforce" — features (weeks 12–15)

Depends on 1.4 (content-script headroom).

| # | Tag | Item | Done when |
|---|---|---|---|
| 5.1 | F · P1 | **Environment marker on Salesforce tabs:** title prefix (`[PROD]`, `[UAT]`) and a colored favicon badge, from the org's color and type set in DevToolkit. Off per org if unwanted. | Live check on a production-marked org; no layout change to the page |
| 5.2 | F · P1 | **Code search:** full-text search across Apex classes, triggers, Visualforce, LWC and Aura sources, cached in IndexedDB per org (incremental refresh by `LastModifiedDate`). Results open in a read-only highlighted view; "where used" links to the existing Used By. | Search over 2,000 classes returns in < 300 ms after first index; live check |
| 5.3 | F · P1 | **Settings export/import and encrypted backup:** orgs (without tokens unless the vault is on), saved queries, REST history, mappings, templates, settings; optional passphrase-encrypted file using the existing `crypto.js`. | Export → wipe → import restores everything; tests for the encrypted path |
| 5.4 | F · P2 | **Limits and org health dashboard:** all `/limits` with locally sampled trends (sampled when the app is open, never in the background), storage by object, expiring certificates. | e2e with fixtures; trend survives restart |
| 5.5 | E · P2 | Per-org notes and favorites in Orgs (groups already exist); most-recently-used sort. | Component tests |

---

## Phase 6: Later (P2, pick by demand)

- **AI, still opt-in with the user's key:** Apex code review against best practices
  (bulkification, SOQL/DML in loops, CRUD/FLS), using the same payload preview and redaction.
- **Event monitor:** PushTopic subscriptions (CometD already exists). Pub/Sub API needs
  gRPC; skip unless there is demand and it fits the budget.
- **Flow tools:** static flow scanner (DML/queries in loops, missing fault paths, hard-coded
  Ids) on the Flow metadata.
- **Schema:** field-creator wizard (Metadata API, goes through the production confirmation).
- **Security:** user × permission access matrix export.

## Not doing (by decision)

Heavy editor frameworks; any backend (including sync or sharing); telemetry; large
spreadsheet libraries (XLSX is hand-written or not at all).

---

## Timeline at a glance

| Weeks | Release | Focus |
|---|---|---|
| 1 | 2.0.1 | Live-org run, real Firefox, tag, store submission, repo hygiene |
| 2–4 | 2.1.0 | Streaming export, grid worker, per-org API version, content-script split |
| 4–6 | 2.2.0 | File splits, `checkJs` typecheck, coverage gate, Firefox e2e in CI |
| 6–9 | 2.3.0 | Re-run failed rows, rollback file, dry run, lookup resolution |
| 9–12 | 2.4.0 | Export formats, bind variables, result compare, query builder |
| 12–15 | 2.5.0 | Environment markers, code search, settings backup, limits dashboard |

## Top five if time is short

1. **0.1–0.5** Prove and ship 2.0 (nothing else matters until users can install it).
2. **1.1** Streaming export (a correctness risk on big orgs today).
3. **3.1 + 3.2** Re-run failed rows and rollback file (the data loader trust story).
4. **1.4 + 5.1** Content-script split, then environment markers on Salesforce tabs.
5. **5.2** Code search (the most-requested gap versus other tools).
