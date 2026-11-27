# Live-org testing

The regular test suites (`npm test`, `npm run e2e`) use fake Chrome and Salesforce APIs.
The live suite loads the real built extension into Chromium and drives it against real
orgs. It never runs in CI, and credentials stay in your shell.

## What it covers

| Plan item | Spec | What it checks |
|---|---|---|
| 1.2 | `e2e/live/connect.spec.js` | Session capture adds the org and queries work. Launch org opens a logged-in tab, and the token isn't in the URL when the Single Access bridge is available. OAuth connect (interactive, opt-in). |
| 1.3 | `e2e/live/guardrails.spec.js` | With the org marked production in DevToolkit, an inline edit needs the org name typed, is written to the org, shows in the change log, and Undo restores the old value. |
| 1.4 | `e2e/live/guardrails.spec.js` | With the org read-only, inline edit, import and anonymous Apex are refused, and no write request reaches the org. |
| 1.5 | `e2e/live/apexLogs.spec.js` | Anonymous Apex creates a debug log; the analyzer's SOQL count matches the raw log. |
| 1.6 | `e2e/live/deploy.spec.js` | Validate-only deploy of two Apex classes into a second org passes; validating one without its dependency fails and lists the component. |
| 1.7 | `e2e/live/recordPage.spec.js` | Alt+Shift+F loads every field of a real Lightning record; the API-name overlay shows only real field API names. |
| 4.x | `e2e/live/features.spec.js` | Apex tests (one pass, one fail, coverage), security analyzer for the connected user, schema relationships, flows list, CDC subscription, and the in-page palette navigating to a Setup page. |

## Setup

1. A **Developer Edition org** (sign up at developer.salesforce.com). For the deploy test, a
   second org: another Developer Edition org or a scratch org.
2. The Salesforce CLI, logged in to both:

   ```bash
   sf org login web --alias dt-live
   ```

   ```bash
   sf org login web --alias dt-live-target
   ```

3. Export the variables. Access tokens expire after a few hours; re-run when they do.

   ```bash
   export SF_LIVE_INSTANCE_URL=$(sf org display -o dt-live --json | jq -r .result.instanceUrl)
   export SF_LIVE_ACCESS_TOKEN=$(sf org display -o dt-live --json | jq -r .result.accessToken)
   export SF_LIVE_TARGET_URL=$(sf org display -o dt-live-target --json | jq -r .result.instanceUrl)
   export SF_LIVE_TARGET_TOKEN=$(sf org display -o dt-live-target --json | jq -r .result.accessToken)
   ```

4. Run:

   ```bash
   npm run e2e:live
   ```

Optional: `SF_LIVE_HEADED=1` shows the browser; `SF_LIVE_OAUTH=1 SF_LIVE_HEADED=1` also runs
the OAuth test, where you complete the Salesforce login yourself.

## Safety

- `e2e/live/globalSetup.js` refuses to run unless every org is a **Developer Edition org or
  a sandbox** (override with `SF_LIVE_ALLOW_ANY_ORG=1`, which you shouldn't need).
- The suite creates a few `DevToolkit Live …` Accounts and `DevToolkitLive…` Apex classes and
  deletes them afterwards. If a run is interrupted, delete leftovers by name.
- Without the variables, every live test is skipped.

## Manual checks (1.8)

Sign these off before each release; they need real hardware or an old build.

- [ ] **Vault from 1.4.0.** Install 1.4.0, connect an org, turn on vault encryption, then
      update to the new build (load unpacked over it). The vault unlocks with the same
      recovery key, the org still works, and the vault is migrated (re-locking and unlocking
      works without errors).
- [ ] **Touch ID on macOS.** Settings → Security → enable Touch ID. Lock the vault; unlock
      with Touch ID. Then on a machine or Chrome version without WebAuthn PRF support, the
      enable button shows a clear "not supported" message instead of failing silently.
- [ ] **Lightning page types.** The API-name overlay labels fields on a record page built
      with Dynamic Forms and on one using a classic page layout.
- [ ] **Session capture without cookies.** With an org open only in a Lightning tab (enhanced
      domains), capture from the popup still finds the session (this uses `tabs.query` and
      `scripting`, now that the `tabs` permission is gone).
- [ ] **Incognito launch.** "Open in incognito" works when "Allow in Incognito" is on, and
      shows a clear message when it's off.

Record results in the release PR.
