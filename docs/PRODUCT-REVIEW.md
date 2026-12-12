# SF DevToolkit: Product review after 2.2.1

_Written 2026-12-11 · Baseline: `main` @ `fdb4ae2` (2.2.1) · Read alongside
[`UX-PLAN.md`](UX-PLAN.md) and [`ROADMAP.md`](ROADMAP.md)_

This review looks at the product, not the code. It's based on the running 2.2.1 build
(through the e2e shim: app, first run, popup, Orgs, Settings, palette, and the in-page
menu on a fake Lightning page), the README, the changelog and the two plans above. The
idea of product principles comes from Department of Product's article on
[product principles](https://departmentofproduct.com/blog/product-principles-examples-for-product-managers):
principles exist to settle real decisions quickly and the same way every time. If a
principle doesn't help you decide something, it isn't doing its job.

## Status (2026-12-11)

Steps 1–4 of the 2.3 plan in §7 shipped in 2.1.0, the first store release since 1.0.0 (built as 2.3.0; see CHANGELOG). Differences from this review:
- **Limits** became a tab in Orgs rather than a per-org Health view.
- **Change log** got a top-bar icon, and write toasts link to it.
- **In-page:** Alt+Shift+K and the edge tab open the one search; Alt+Shift+F stays as a
  direct shortcut to all fields, and Alt+Shift+S opens the search for old muscle memory.
- **Fill rate and the new-field wizard** moved with Schema into Metadata → Relationships;
  their review dates still apply.
- **AI assistant:** the claims about it are now true; keep or cut is still open.
- **API versions** were already one setting with auto-detect; the override is under
  Advanced.
- **§6 is in place:** the usage summary is in the `?` sheet (counts of fixed section and
  command ids only, never labels), and `.github/pull_request_template.md` carries the
  five-line check.
- **Measures in §7:** sidebar 9, in-page entry points 1, settings sections 6, export
  downloads 3 plus "Copy as", README claims the code doesn't enforce 0, and an e2e test
  checks that every name that left the sidebar is the first ⌘K result. The content
  script went from 23.4 to 18.3 KB. The app total is about the same (568.7/190.2 →
  566.5/190.3 KB, with the usage summary added); the budget is lowered to 580/195, still
  above the 560/190 goal.
- **Not done:** step 5, the five user calls, and the keep-or-cut call on AI.

---

## 1. The short version

- **The problem isn't polish any more. It's scope.** 2.2.1 has 17 sidebar sections, 3
  in-page shortcuts plus a floating handle, 7 export formats, 9 settings sections, and
  a pinning system that only exists because 17 sections is too many. In `UX-PLAN.md`'s
  own map, each persona uses 5–6 of them.
- **There are design principles but no product principles.** `UX-PLAN.md` §3 covers
  *how* things should look and behave (env colour, empty states, stay light). Nothing
  says who the product is for, what it will never be, or what earns a feature a place.
  So when a decision comes up, the answer defaults to "add it". `ROADMAP.md` gave a
  section to each competitor's best feature, and that's how there came to be 17.
- **The changelog shows the cost.** 2.2.0 and 2.2.1 are both dated 2026-12-07. The
  release checklist, the production band and the work-style question shipped and were
  removed the same day. The 5-second test and the moderated tests in `UX-PLAN.md` §5
  never ran. Features are going out without anyone checking first whether they're
  wanted.
- **One trust claim is false.** The README says `connect-src` is limited to Salesforce
  hosts and that no request goes anywhere other than your org. `manifest.json` also
  allows `https://api.anthropic.com`, and it does so even when the AI assistant is off.
  For a product whose pitch is trust, fix this first.

**Recommendation:** make 2.3 a release about *less*. Adopt the principles in §3, cut the
sidebar from 17 to 9, give the in-page features one entry point instead of four, and
fix the trust gaps. No new features until the user conversations in §7 have happened.

---

## 2. Positioning: what it is, what it isn't

> **SF DevToolkit is the fastest safe way for Salesforce developers and admins to see,
> query and fix what's in the org they're working in, without anything leaving their
> browser.**

Who it's for, in order: **Priya** (developer, 20–40 opens a day, under a minute each),
then **Marco** (admin or consultant, many orgs, writes data in production). **Dana**
(release engineer) is served where her work overlaps theirs (compare, where-used,
tests), and not as a persona of her own.

What it **is not**:
- **Not a release or deployment tool.** Release teams use SF CLI, DevOps Center, Gearset
  or Copado. We won't win there, and 2.2.1 already pulled back the release checklist.
- **Not a replacement for Setup.** Links that copy Salesforce's own navigation add
  nothing.
- **Not an AI product.** The AI assistant may be useful, but it isn't the reason anyone
  installs this, and it's the one exception to "nothing leaves your browser".
- **Not "everything Inspector Reloaded, ORGanizer and Workbench do".** Matching
  competitors feature for feature is how we ended up with 17 sections. We win on
  trust, speed and handling many orgs well, not on having more sections.

---

## 3. Product principles

Each principle says what it makes us do and what it rules out. Every row in §4 cites one.

### P1. Seconds, not sessions
The core job is done in under 30 seconds from wherever the user is: a Salesforce tab,
the popup, or ⌘K.
- **So we will** keep investing in Query, the palette, the record panel and the popup.
- **So we won't** build guided multi-step workflows (like the release checklist) that
  belong in CI or the CLI.

### P2. Nothing leaves the path to your org, and every claim we make is true
- **So we will** keep the product free of any backend. Any exception (today, AI) is
  opt-in and disclosed word for word in the security model, and the CSP and README say
  the same thing.
- **So we won't** store Salesforce passwords, or make a security claim the code doesn't
  enforce.

### P3. Opinionated by default, complete underneath
(Borrowed from Intercom's design principles.) Pick one good default rather than adding
an option.
- **So we will** auto-detect API versions, offer 3 export formats, and use one fixed
  sidebar.
- **So we won't** add a setting for something we can decide ourselves: presets, pins,
  "use the old shortcuts", a manual API version.

### P4. Friction only where it matters
(Slack's "don't make me think", except before an action that matters.)
- **So we will** keep the typed-name confirmation before production writes, the change
  log and undo.
- **So we won't** shout on every screen. The production band taught us this.

### P5. A sidebar section has to earn its place
A section exists only if a primary persona uses it **weekly**. Everything else becomes a
tab inside a section, or a command in the palette.
- **So we will** fold low-frequency tools into the section they belong to.
- **So we won't** add a section per competitor feature, or a section that only links to
  other sections.

### P6. Ship to learn, cut what doesn't earn its place
Every new feature starts with a short brief (§6) that names the job it does, how we'll
know it worked, and a review date. If it hasn't earned its place by that date, it goes.

---

## 4. Keep / merge / demote / cut

### Sidebar: 17 → 9

| Today | Decision | Becomes | Why (principle, evidence) |
|---|---|---|---|
| Query | **Keep** | Query | P1. Everyone's main section. The 2.2.1 toolbar works well. |
| Saved | **Merge** | A "Saved & history" drawer inside Query | P5. It only holds queries; `UX-PLAN.md` already says it "could live inside Query". The palette shows recents already. |
| Import | **Keep** | Import | P1, P4. Marco's most important and riskiest job. |
| Debug Logs | **Keep** | Debug Logs | P1. Priya ●●●. |
| Apex Tests | **Keep** | Apex Tests | Priya ●●, Dana ●●●. |
| Code search | **Keep** | Code search | Priya ●●. |
| Metadata | **Keep, absorb** | Metadata (with Object, Relationships, Flows tabs) | Dana ●●●; where-used and compare are used often. |
| Schema | **Merge** | Metadata → object → Relationships tab | P5. Schema is always about one object, which Metadata already shows. |
| Flows | **Merge** | Metadata → Flows tab | P5. Marco ●●. Flows are a metadata type; version cleanup and interview errors fit there. |
| REST Explorer | **Keep** | REST Explorer | Priya ●●. It also holds anonymous Apex. |
| Security | **Merge** | **Access** | Marco ●●●: "why can't user X see Y?" |
| Users | **Merge** | Access → Users tab | P5. `UsersPanel.jsx` is a searchable user list with "Log in as", which is the first step of the same job as Security. |
| Orgs | **Keep, absorb** | Orgs (each org gets a Health view) | Marco's front door. |
| Limits | **Merge** | Orgs → org → Health | P5. The top-bar API meter already covers the number people check daily. Trends and expiring certificates go in Health. |
| Events | **Demote** | Palette only ("Subscribe to an event…") | P5. One dot in the persona map. Review in 2 releases and cut if nobody asks for it. |
| Change log | **Demote** | A history icon in the top bar, plus "View" in every write toast | P4. Keep it, because it's a trust feature, but it's something you reach *from* a write, not a place you visit. |
| Settings | **Demote** | A gear in the sidebar footer | It's rarely used once setup is done. |

That leaves **9 sections**: Query, Import, Debug Logs, Apex Tests, Code search, Metadata,
REST Explorer, Access, Orgs. Alt+1…9 map to them, fixed, the same for everyone.

**This reverses two "Not doing" decisions in `UX-PLAN.md` §4.**
- *"Reordering or renaming the 17 sections."* Pinning was chosen to avoid breaking
  muscle memory, but the clutter stayed, and pinning brought its own settings, a
  migration notice and an "old shortcuts" switch. Breaking muscle memory costs once;
  clutter costs every day. To soften it: old routes redirect (`#/users` → `#/access`,
  `#/saved` → `#/query`), and the palette keeps the old names as aliases ("Users",
  "Schema", "Limits", "Saved" all still find the right place).
- *"Hiding features per persona."* This still holds. Nothing is hidden per persona: the
  sidebar is the same for everyone, and everything removed from it is still two
  keystrokes away in ⌘K.

### Features inside sections

| Feature | Decision | Why |
|---|---|---|
| **Smart Launch saved passwords** (with injection into the login form) | **Cut** | P2. A stored Salesforce password is the biggest trust liability in the product, and `ROADMAP.md` S3 flagged it. OAuth refresh and session capture cover the same need. |
| **Pinned sections, work-style presets, "use the old shortcuts"** | **Cut** | P3. They only exist to manage 17 sections. With 9 fixed ones, they have nothing to do. |
| **In-page: 4 entry points** (Alt+Shift+K palette, Alt+Shift+S menu, Alt+Shift+F record panel, floating edge handle) | **Merge into one** | P1, P3. One shortcut and one handle open one palette, led by "This record" actions (all fields, copy ID, API names, Query, Who can see this). The menu's "Salesforce" block (Setup, Object Manager, Users, Permission sets, Flows, Developer Console) **is cut**: it repeats Salesforce's own navigation. LWC debug mode becomes a palette command. |
| **Export formats** (CSV, JSON, XLSX, Markdown, TSV, SQL, Apex) | **Keep 3, move the rest** | P3. Keep the downloads people want: CSV, XLSX, JSON. Markdown and TSV become "Copy as…", since those are clipboard formats. SQL and Apex inserts move under "Copy as…" too, and get cut if no issue mentions them. |
| **Two ways to compare results** (pin-and-compare, and "Run in another org and compare") | **Keep one** | P3. Keep "Run in another org", which covers the real job (does prod match UAT?). |
| **New-field wizard, field fill-rate report** | **Demote** | P1, §2 (not a replacement for Setup). Fill rate goes on the Metadata object view as an action. Review the wizard in 2 releases and cut it if unused. |
| **Two API version settings** | **Merge** | P3. Auto-detect per org by default, and put the override under Advanced. |
| **AI assistant** | **Make the call explicitly** | P2. If it stays: correct the README now; explain in the security model that the CSP allows `api.anthropic.com` even when AI is off (MV3 CSP is static); give it a review date under P6. If it can't show it's being used, cut it and remove the host from the CSP, so "nothing leaves your browser" is literally true again. |
| Typed-name production confirmation, change log and undo, vault, popup, ⌘K with recents | **Keep** | P4, P1. These are the best things in the product. |

---

## 5. Experience fixes I saw in the build

| # | What I saw | Fix | Principle |
|---|---|---|---|
| X1 | **First run with zero orgs shows all 17 sidebar sections**, and every one of them leads to the same "Connect an org" screen. | Until the first org connects, show only the welcome. The sidebar appears once there's something to use. | P1 |
| X2 | **Org cards have 5 controls**: "Set active", "Query →", "Launch ↗", an unlabeled icon, and "⋯". "Set active" and "Query →" do nearly the same thing. | One primary action ("Open": make it active and go to Query), "Launch ↗", then "⋯". Label every icon or move it into the menu. | P3 |
| X3 | **Settings opens with API version and Client ID**, developer config that most people never change, ahead of Appearance or On Salesforce pages. There are 9 sections plus AI, including "How this stays zero-trust", which is an explanation and not a setting. | Order: Appearance, On Salesforce pages, Security & vault, Backup, AI, Advanced (API version, Client ID, data management, wipe). Move the zero-trust explanation to the privacy page and link it from the "Local-only" badge. Help & feedback goes in the `?` menu. | P3 |
| X4 | **The "Org" sidebar group is a grab-bag**: Users, Flows, Events, Limits, Change log, Settings. | §4 fixes this. | P5 |
| X5 | **Results filter labels** ("Populated", "Custom", "Edited") need a ⓘ to be understood. | Use plainer labels ("Hide empty columns", "Custom fields only", "Changed rows"), which make the ⓘ unnecessary. | P3 |
| X6 | **The README is 17 rows of features** before the quick start, and setup is a 10-step OAuth walkthrough. | Lead with the one-line positioning and "log in to Salesforce, click Connect from open tabs". Move the feature table below the quick start, and the OAuth steps into `docs/OAUTH.md`. | P1 |

What already works and should stay as it is: the Query toolbar after 2.2.1, the popup's
keyboard-first org list with PROD marked, ⌘K opening on recent queries and orgs, the
in-page palette's record context, and the typed confirmation before production writes.

---

## 6. Process: a gate for new features

The same-day add-and-remove in 2.2.0 → 2.2.1 wasn't a mistake in the ideas. Nothing
required them to be checked before they shipped. Before anything new ships (a section,
a sidebar item, a setting, an in-page entry point), write five lines in the PR:

1. **Job:** which persona's top job, quoted from §2 or `UX-PLAN.md` §1.
2. **Principle:** which one it serves, and why it doesn't break any other.
3. **Where it lives:** inside an existing section or command (the default), or why it
   needs a new place.
4. **Signal:** how we'll know it's being used.
5. **Review date:** when we keep it or cut it.

**Evidence without telemetry.** The product promises no telemetry, and that promise
stays. Instead:
- **Local usage summary.** Settings → Help → "Copy my usage summary": counts per
  section and command, kept only on this device and shown in full before copying. Users
  can paste it into an issue if they want to. Nothing is sent automatically.
- **Five user calls per release**, two each with a Priya and a Marco and one with a
  Dana, run as the moderated test that's already written in `UX-PLAN.md` §5.
- **Chrome Web Store reviews and GitHub issues,** tagged by section, read before
  planning.

---

## 7. Plan for 2.3 "Less"

No new features in this release. In order:

1. **Trust fixes** (small, do first): correct the README's CSP and "no other server"
   claims, remove saved passwords and Smart Launch's password fallback, and decide on AI.
2. **Sidebar 17 → 9** with redirects and palette aliases; remove pins, presets and the
   old-shortcuts switch.
3. **One in-page entry point**; cut the menu's Salesforce links.
4. **Settings reorder, export trim, org card actions, first run without the sidebar.**
5. **Run the five user calls** before planning 2.4.

### How we'll know it worked

| Measure | Now | Target |
|---|---|---|
| Sidebar sections | 17 | 9 |
| In-page entry points | 4 | 1 |
| Settings sections | 9 + AI | 6 |
| Export choices in the menu | 7 | 3, plus "Copy as…" |
| Anything removed from the sidebar | | still found in ⌘K in ≤ 2 keystrokes (e2e) |
| Time to first query on first run | ≤ 30 s | unchanged or better (e2e) |
| Security claims in README that the code doesn't enforce | 1 | 0 |
| Bundle size | 600/200 KB budget | goes down. Return to the original 560/190 budget |
