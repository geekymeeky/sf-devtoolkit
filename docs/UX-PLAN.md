# SF DevToolkit: Persona-driven UX plan (after 2.1.0)

_Written 2026-12-06 · Baseline: `main` @ `68d2933` (2.1.0)_

2.1.0 is broad. It covers 17 sections, an in-page palette, a record panel and an AI
assistant. The gap is not features any more. **The product is organized around what it
can do, not around what the person opening it wants to do next.** This plan
reorganizes around three personas, applies named design and UX principles to what was
observed in the running build, and adds features only where they join existing panels
into a persona's workflow.

## Status (2026-12-07)

Phases 1–3 are implemented on `feat/ux-personas` (see CHANGELOG "Unreleased"). They're
checked by `tests/ux.test.js`, `e2e/ux.spec.js` and axe on the production band, welcome and
release screens. Differences from the plan:
- **3.4 presets:** they also choose the Query quick starters.
- **3.5:** the tab-order check covers the Query toolbar only, not Import and Orgs.
- **Bundle:** the total budget was raised from 560/190 to 600/200 KB, which goes against
  principle 7. The app entry (164 KB) is still under its own 180 KB budget.
- **Release checklist** shipped in 2.2.0 and was removed after (see CHANGELOG, Unreleased): it
  duplicated existing panels and added a section few people used.
- **Production band** was removed after 2.2.0 too: it shouted on every screen. Production is
  marked by a thin top line, the PROD org chip and the typed confirmation before writes.
  The welcome screen's work-style question went with it; presets live in Settings only.
- **Not done:** `npm run e2e:live` against a real org, and the 5-second and moderated
  user tests in section 5.
- **Reversed in 2.3** (see [`PRODUCT-REVIEW.md`](PRODUCT-REVIEW.md)): pinned sections,
  presets and the 17-section sidebar gave way to nine fixed sections with views, and the
  in-page menu merged into the in-page palette. The "Not doing" decision on reordering
  sections no longer holds.

It follows the rules in [`PLAN.md`](PLAN.md): stay light (no UI library), keep to the
bundle budget (the content script is already 23 KB against a 20 KB target), stay
local-first, and ship every item with tests. Items use the same tags: **E** enhancement,
**O** optimisation, **F** feature; **P0** now, **P1** next, **P2** later.

---

## 1. Personas

### A. Dev Priya: Apex / LWC developer _(primary)_

- **Context:** 1–3 sandboxes and a scratch org, occasional read-only production. Lives in
  VS Code and a Salesforce tab, uses the keyboard first.
- **Opens DevToolkit:** 20–40 times a day, mostly for under a minute.
- **Top jobs:**
  1. Look at a record's real field values and API names *from the record page*.
  2. Run a quick SOQL query and tweak it.
  3. Read a debug log after a failure and find the slow query or the exception.
  4. Run tests and check coverage before a PR.
  5. Find where a field or class is used.
- **Pains:** context switching, mouse trips, re-typing the same query in another org.
- **Risk:** low per action, but high when they are in production without realizing it.

### B. Admin / consultant Marco _(secondary, largest by count)_

- **Context:** 10–40 orgs across clients (production, UAT, dev), and switches clients
  several times a day.
- **Opens DevToolkit:** 5–15 times a day, sessions of 5–30 minutes.
- **Top jobs:**
  1. Log in to the right org fast.
  2. Load, update or fix data (imports, mass edits).
  3. Answer "why can't user X see Y?"
  4. Check flows, limits and users.
  5. Export data for a client.
- **Pains:** OAuth setup per org, losing track of which org a tab is, fear of a bad import
  in production, dense developer jargon.
- **Risk:** **high.** Writes to client production data are their daily work.

### C. Release engineer Dana _(tertiary)_

- **Context:** a pipeline from dev to UAT to production, plus pre-release checks.
- **Opens DevToolkit:** a few times a week, in long, careful sessions.
- **Top jobs:**
  1. Compare metadata between two orgs.
  2. Build a `package.xml` and validate a deployment.
  3. Run test suites and read failures.
  4. Check the change log of what was written.
- **Pains:** context lost between steps; having to know where each step lives.
- **Risk:** high, but deliberate (they read every confirmation).

### Jobs × navigation map (where each persona actually goes)

| Section (Alt key) | Priya | Marco | Dana | Note |
|---|:-:|:-:|:-:|---|
| Query (1) | ●●● | ●● | ● | Hub for everyone |
| Import (2) | | ●●● | | Marco's riskiest flow |
| Saved (3) | ●● | ●● | | Could live inside Query |
| REST Explorer (4) | ●● | | ● | |
| Debug Logs (5) | ●●● | ● | ● | |
| Apex Tests (none) | ●● | | ●●● | **No shortcut** for a daily job |
| Metadata (6) | ● | ● | ●●● | |
| Schema (none) | ● | ●● | | |
| Code search (none) | ●● | | ● | **No shortcut** |
| Users (7) | | ●● | | |
| Security (none) | | ●●● | | **No shortcut** for Marco's #3 job |
| Flows (none) | | ●● | ● | |
| Events (none) | ● | | | Niche |
| Limits (none) | | ● | ● | |
| Orgs (8) | ● | ●●● | ● | Marco's front door, 15th in the list |
| Change log (9) | | ● | ●● | |
| Settings (0) | ● | ● | ● | Rare after setup |

**What this shows:** each persona uses 5–6 of the 17 sections. The flat list makes every
persona scan all 17 every time (Hick's law). Shortcuts were given out by list position,
not by use: Apex Tests, Security and Code search are daily jobs with no key, while Saved
and Settings have one.

---

## 2. What the audit found

Observed in the 2.1.0 build through the e2e shim (`node e2e/server.mjs`): popup, Query on
a sandbox and on production, Orgs, Debug Logs, Import, Settings (light), the command
palette, and the in-page palette and record panel on the fake Lightning page.

**Already good, keep it:** typed-name confirmation for production writes
(`ConfirmWrite.jsx`); the popup's keyboard-first org list; the in-page palette ranks
record context first ("Show all fields of this record", "Toggle field API names"); the
record panel's filter plus Copy JSON/SOQL/Apex; the visible "Local-only" trust marker;
the axe-based accessibility e2e (`e2e/a11y.spec.js`).

| # | Observed issue | Where | Principle | Persona | Severity |
|---|---|---|---|---|---|
| U1 | **No first-run path.** With zero orgs, the user lands on Query with an empty editor. Connecting means finding Orgs (15th item), then a 10-step External Client App setup in the README. Session capture (zero setup) is offered only as one of two equal buttons in the Orgs empty state. | `app.jsx` boot, `OrgsPanel.jsx:219`, README §2 | Progressive disclosure; minimize time to first value (target in ROADMAP: under 30 s to first query) | Marco ●●●, Priya ●● | **High** |
| U2 | **Weak ambient production signal.** In production the only cues are a 2px inset line on the top bar and a small PROD chip. Writes are well guarded, but *reading* or composing in production looks almost the same as in a sandbox. | `app.css:1890` `.shell.env-production` | Visibility of system status; error prevention; pre-attentive color | Marco ●●●, Priya ●● | **High** |
| U3 | **Flat 17-item nav, shortcuts by list position.** See the map above. | `navItems.js` | Hick's law; recognition over recall; 80/20 frequency | All | **High** |
| U4 | **Empty states don't teach.** The Query results area is a blank band before the first run; Debug Logs shows "Select a log" without saying how to make one appear (beyond the small "Start 30 min" button); the main palette opens with a plain "Go to …" list. | `QueryTabContent.jsx:360`, `LogsPanel.jsx`, `CommandPalette.jsx` | Empty states as onboarding; recognition over recall | Priya ●●, Marco ●● | Medium |
| U5 | **The main palette doesn't know what you were doing.** It opens on navigation only. No recent queries, recent records, last org or "continue where you left off". The in-page palette already does this well; the app palette doesn't. | `CommandPalette.jsx` | Recency/frequency ranking; consistency between surfaces | Priya ●●● | Medium |
| U6 | **Panels are islands.** Across all panels, only 14 `navigate(...)` calls exist, and almost all of them go to Orgs. A log's slow SOQL can't open in Query; a record in the grid can't jump to "why can't user X see it"; a Code search hit can't open its tests. | `grep navigate( src/app/panels` | Flow / continuity; reduce memory load between steps | All, Dana ●●● | Medium |
| U7 | **Settings is one long page** with eight sections (General, Help, Appearance, On Salesforce pages, Security & vault, Data management, Zero-trust, Wipe) and no in-page navigation. The setting you came to change is below the fold. | `SettingsPanel.jsx:206–489` | Chunking; scannability | All | Low |
| U8 | **Destructive and safe actions have equal weight** on org cards: Edit and Remove sit side by side at the same size. Remove does open a confirmation (`setDisconnectOrg`), so this is about scanning, not data loss. | `OrgsPanel.jsx:505–525` | Fitts's law; visual hierarchy | Marco ● | Low |
| U9 | **Marketing tone inside the tool.** Import says "BETA" and "Upsert millions of records instantly". In Marco's riskiest flow, the copy should set expectations, not promise speed. | Import header | Trust; match between system and real world | Marco ●● | Low |
| U10 | **Jargon without help for admins.** "Use Tooling API", "Explain", Bulk options and "Populated / Custom / Edited" have no inline description. | Query toolbar, results bar | Help and documentation; match the user's language | Marco ●● | Low |

---

## 3. Design principles for this product

Every item in the plan cites one of these principles, so reviewers can ask "which one?".

1. **Know which org you're in, always.** Environment shows in color, position *and* text
   on every surface: app, popup, Salesforce tab, record panel. Never only one of these, so
   color-blind users and quick glances both work.
2. **The next step is one keystroke away.** Each result offers the persona's likely next
   action (a log's SOQL → Query, a record → Security, a class → Tests).
3. **Show what's frequent, reveal what's rare.** Navigation, palette and toolbars rank by
   real use. Rare features stay reachable through the palette, not shown by default.
4. **Teach in the empty state.** Every empty panel says what it's for, gives one example,
   and has one primary button.
5. **Safe by default, quiet when safe.** Confirmations scale with risk. Production gets
   friction; a scratch org doesn't.
6. **Same idea, same look.** The in-page palette and the app palette rank, label and
   behave the same way.
7. **Stay light.** Every change fits the bundle budget and adds no dependency.

---

## 4. Plan

### Phase 1, 2.2 "First five minutes" (P0, weeks 1–2)

Keep it to the changes that most affect whether a new user stays and whether an existing
user makes a mistake.

| # | Tag | Item | Principle | Done when |
|---|---|---|---|---|
| 1.1 | F · P0 | **First-run welcome** (U1). With zero orgs, open a full-panel welcome instead of Query: (a) "Use a Salesforce tab you're already logged in to" as the primary action (session capture), with a live list of detected tabs; (b) "Connect with OAuth (remembers you)" as the secondary path, opening the existing `OAuthSetup` guide; (c) a three-line explanation of local-only. After the first org connects, go straight to Query with a starter query for that org. | 4, 3 | e2e: empty storage → welcome → capture → first query result, in ≤ 3 clicks; time-to-first-query is logged in a test |
| 1.2 | E · P0 | **Unmistakable production mode** (U2). In production: a 4px top band in `--env-prod` across the full window (not an inset shadow), the org label shown in the band with "PRODUCTION · read carefully", and the Run button outline in the env color. The same treatment in the popup's active row and the record panel header. Text plus color plus position, so it works without color vision. Optional per-org override for teams that find it noisy. | 1, 5 | Visual check in light and dark themes; axe contrast passes; e2e asserts the band and label on `?org=prod1` |
| 1.3 | E · P0 | **Shortcuts follow use, not position** (U3). Keep the 17 sections and their order (muscle memory), but let users **pin** sections to the top of the sidebar; Alt+1…9 map to the pinned list. Ship defaults for Query, Logs, Tests, Code search, Metadata, Import, Security, Orgs and Saved. Show a one-time "Shortcuts changed" toast with the new map and an "Undo" that restores the old map. | 3 | Unit test for the shortcut map; e2e: pin Security → Alt+n opens it; the old map is restorable |
| 1.4 | E · P0 | **Teaching empty states** (U4) for Query results ("Run a query: ⌘↵. Try one:" plus the existing quick starters), Debug Logs ("No logs yet. Start logging for 30 min, then reproduce the issue here."), Code search (before the first index) and Change log. One shared `EmptyState` component (title, one line, one primary action, optional example). | 4 | Component test; every panel's empty view has one primary action (asserted in `a11y.spec.js`) |
| 1.5 | E · P0 | **Context-aware app palette** (U5). With an empty query string, show sections in this order: *Continue* (the last query tab and the last log), *Recent* (the last 5 queries in this org from history, and recent records opened from the grid), *Switch org* (the 3 most recently used), then *Go to*. Use the same ranking module as the in-page palette (`paletteRank.js`). | 3, 6 | Unit tests on ranking; e2e: run a query → ⌘K → Enter re-opens it |

### Phase 2, 2.3 "Connected workflows" (P1, weeks 3–6)

New features, all built by joining existing panels rather than adding new ones (U6).

| # | Tag | Item | Persona | Principle | Done when |
|---|---|---|---|---|---|
| 2.1 | F · P1 | **Log → Query / Code.** In the log analyzer, every SOQL row gets "Open in Query" (with binds turned into `:vars`) and every Apex frame gets "Open source" (Code search view at that line). | Priya | 2 | e2e on the fixture log |
| 2.2 | F · P1 | **Record → "Who can see this?"** From the grid's record inspector and the in-page record panel, "Check access for a user…" opens Security prefilled with the record and object. | Marco | 2 | e2e from grid row to Security result |
| 2.3 | E · P1 | **Run in another org, in one step.** Compare across orgs exists today but takes pin → switch org → run. Add "Run in…" on the query tab: it lists the other orgs (most recently used first), runs there without switching the active org, and opens the existing compare view. | Priya, Dana | 2 | e2e with two shim orgs; compare view opens |
| 2.4 | F · P1 | **Class → Tests.** From Code search or a metadata Apex class: "Run tests that cover this", finding test classes by name convention and `ApexCodeCoverage`. | Priya, Dana | 2 | Unit test for the matcher; e2e on fixtures |
| 2.5 | F · P1 | **Release checklist view** for Dana: one page that strings together Compare → package.xml → Validate → Run tests → Deploy, with the state of each step and links into the existing panels. No new engine, just a guided view. | Dana | 2, 4 | e2e walk-through on fixtures |
| 2.6 | E · P1 | **Import pre-flight summary** before Run: object, operation, row count, target org (with the env band), dry-run result, and whether a rollback file was saved, in one card. Replace "millions instantly" copy with a plain description (U9). | Marco | 5 | e2e: the summary shows on a production import, and Run needs the typed name |

### Phase 3, 2.4 "Polish and help" (P2, weeks 6–9)

| # | Tag | Item | Principle | Done when |
|---|---|---|---|---|
| 3.1 | E · P2 | **Settings with a section index** (U7): a sticky left list of the eight sections and a search filter over setting labels. | 3 | e2e: typing "theme" shows only Appearance |
| 3.2 | E · P2 | **Org card hierarchy** (U8): primary "Query" and "Launch"; Edit and Remove move into a "⋯" menu; Remove stays confirmed. | 5 | Component test |
| 3.3 | E · P2 | **Inline help for jargon** (U10): a small ⓘ with one plain sentence on Tooling API, Explain, Bulk, and the results filters. Links to the docs site recipes. | 4 | Every toolbar toggle has an accessible description (axe `aria-describedby` check) |
| 3.4 | F · P2 | **Persona presets** on first run ("I mostly write code / manage orgs and data / ship releases"). They only choose the default pinned sections and quick starters, and can be changed later in Settings. No feature is hidden. | 3 | Unit test for preset → pins; skippable |
| 3.5 | E · P2 | **Keyboard parity check:** every action in the sidebar sections reachable by keyboard, and the `?` sheet lists the pinned Alt keys dynamically. | 3, 6 | Extend `a11y.spec.js` with tab-order snapshots for Query, Import and Orgs |
| 3.6 | O · P2 | **In-page record panel shows the env band** (1.2) without growing the always-loaded content script: the band lives in the lazily loaded panel chunk. | 1, 7 | `npm run size` passes; always-loaded script does not grow |

### Not doing (by decision)

- **Reordering or renaming the 17 sections.** That would break muscle memory and docs.
  Pinning (1.3) gets the benefit without the cost.
- **Hiding features per persona.** Presets choose defaults only; the palette always
  reaches everything.
- **Product tours and coach marks.** They're skipped and forgotten. Empty states (1.4) teach
  at the moment of need instead.
- **Usage telemetry** to drive ranking. Ranking uses local history only.

---

## 5. How we'll know it worked

There is no telemetry, so measure in tests and with a few real users.

| Measure | How | Target |
|---|---|---|
| Time from install to first query result | e2e timer on 1.1 with session capture | ≤ 30 s, ≤ 3 clicks |
| Keystrokes to re-run yesterday's query | Scripted e2e on 1.5 | ≤ 3 (⌘K, ↓, ↵) |
| Steps from a slow log query to editing it | e2e on 2.1 | 1 click |
| "Which org am I in?" answered at a glance | 5-second test with 5 users on production and sandbox screenshots | 5/5 correct |
| Task success for each persona's top job | Moderated test, 2 users per persona, using the "Top jobs" lists above | ≥ 90% without help |
| Accessibility | `e2e/a11y.spec.js` | Zero serious axe violations, unchanged |

## 6. Order of work if time is short

1. **1.2** Production mode: the biggest risk reduction for the least code.
2. **1.1** First-run welcome: the biggest drop-off point.
3. **1.5 + 1.3** Context-aware palette and pinned shortcuts: daily speed for Priya.
4. **2.1 + 2.2** Log → Query and Record → Security: the first connected workflows.
5. **2.6** Import pre-flight summary: Marco's trust.
