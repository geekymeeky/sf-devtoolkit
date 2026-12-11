## What this changes

<!-- One or two sentences. Link the issue if there is one. -->

## New feature check

<!--
Fill this in if the PR adds something people will see: a section, a sidebar item, a
setting, a command, an export, or an entry point on Salesforce pages. Delete it for
fixes, refactors and docs. Background: docs/PRODUCT-REVIEW.md §3 and §6.
-->

1. **Job:** which persona's top job it serves (Priya, Marco or Dana; see `docs/UX-PLAN.md` §1).
2. **Principle:** which product principle (P1–P6) it serves, and why it doesn't break another.
3. **Where it lives:** inside an existing section or ⌘K command (the default), or why it needs a new place.
4. **Signal:** how we'll know it's used (issues, store reviews, user calls, the local usage summary).
5. **Review date:** the release in which we keep it or cut it.

## Checks

- [ ] `npm run lint && npm run typecheck && npm test`
- [ ] `npm run build && npm run size && npm run e2e`
- [ ] CHANGELOG `Unreleased` updated
- [ ] Any claim about privacy or security in the README, store listing or app still matches the code
