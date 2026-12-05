# Releasing

Every release goes through this list in order. Copy it into the release PR description and
tick it off there.

## 1. Prepare

- [ ] Branch `release/<version>` from `main`.
- [ ] Bump the version in **both** `package.json` and `manifest.json` (they must match).
- [ ] Add a `## [<version>] - <date>` section to `CHANGELOG.md`: Added / Changed / Fixed /
      Security, written for users.
- [ ] Add a row to the version table in `CHROMEWEBSTORE.md`.
- [ ] If permissions changed, update the justification table in `CHROMEWEBSTORE.md` and
      `docs/privacy.html`.

## 2. Verify

- [ ] `npm ci`
- [ ] `npm run lint` and `npx prettier --check "src/**/*.{js,jsx,css}"`
- [ ] `npm test`
- [ ] `npm run build`, then check the bundle budget: `npm run size` (fails above
      300 KB raw / 90 KB gzipped for the app chunks; CI runs it too)
- [ ] `npm run e2e`
- [ ] `npm run e2e:live` against a Developer Edition org and a second org
      (see `docs/LIVE_TESTING.md`)
- [ ] Manual checks in `docs/LIVE_TESTING.md` (vault migration, Touch ID, page types)
- [ ] Load `dist/` unpacked in a clean Chrome profile and click through each section once

## 3. Package and tag

- [ ] `npm run pack:extension` → `sf-devtoolkit-v<version>.zip`
- [ ] Firefox: `npm run pack:firefox` → `sf-devtoolkit-firefox-v<version>.zip`, after the
      checks in `docs/FIREFOX.md`
- [ ] Merge the release PR into `main` (CI green).
- [ ] Tag the merge commit and push the tag:

  ```bash
  git tag -a v<version> -m "v<version>"
  ```

  ```bash
  git push origin v<version>
  ```

- [ ] Pushing the tag runs `.github/workflows/release.yml`: it checks the tag matches
  `package.json`, runs lint, typecheck, tests, build and the bundle budget, builds both
  zips, and drafts a GitHub Release with the matching CHANGELOG section. Review the draft
  and publish it. (The heading must be `## [<version>]`, so rename "Unreleased" first.)
- [ ] Without the workflow, create the release by hand:

  ```bash
  gh release create v<version> sf-devtoolkit-v<version>.zip --title "v<version>" --notes-file <notes.md>
  ```

## 4. Publish

- [ ] Chrome Web Store developer dashboard → the item → **Package** → upload the zip.
- [ ] Store listing: update the description if features changed; replace screenshots if the
      UI changed (`npm run store:assets` regenerates them into `docs/store/`).
- [ ] Privacy tab: the policy URL points to the GitHub Pages copy of `docs/privacy.html`;
      permission justifications match `CHROMEWEBSTORE.md`.
- [ ] Submit for review. Note the submission date in `CHROMEWEBSTORE.md`.

## 5. After

- [ ] When the store approves it, set the version's status to "Published" in
      `CHROMEWEBSTORE.md`.
- [ ] Delete the release branch.
