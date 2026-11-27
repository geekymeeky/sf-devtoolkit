# OAuth in DevToolkit

DevToolkit logs in with OAuth 2.0 Authorization Code + PKCE through
`chrome.identity.launchWebAuthFlow`. It's a public client: there is no client secret, and
tokens stay in the browser (encrypted if the vault is on).

## Today: bring your own External Client App

Each user (or admin, for a team) creates an External Client App in their org and pastes its
Consumer Key into **Settings → Salesforce Client ID**. The **OAuth setup guide** under that
field walks through it:

- every step, with copy buttons for the callback URL and scopes
- a local check of the Consumer Key (catches pasted secrets, spaces and truncation)
- **Test login**, which runs the real login, revokes the token, and explains any error

Errors from a failed connect (in Settings or **Orgs → Add org**) are translated into a
cause and a fix by `src/lib/oauthSetup.js` (`explainOAuthError`):

| Salesforce says | Meaning | Fix |
|---|---|---|
| `redirect_uri_mismatch` | Callback URL differs | Paste the exact `https://<id>.chromiumapp.org/` URL |
| `invalid_client_id` / client identifier invalid | Unknown Consumer Key | Re-copy it; new apps take up to 30 minutes |
| missing code challenge | PKCE not enabled | Turn on "Require PKCE" |
| `invalid_client` / invalid client credentials | App requires a secret | Uncheck both "Require secret" options |
| `OAUTH_APP_BLOCKED`, not approved | Policy blocks the user | Allow the profile/permission set in the app's policies |
| `invalid_grant`, IP restricted | Login policy refused it | Check IP ranges, login hours, session policy |

## Decision pending: a project-owned External Client App (plan item 4.2)

A packaged External Client App would let people connect without creating anything.
It needs:

- a project-owned org to own and package the app, kept alive and on a supported release
- someone to handle support when Salesforce changes ECA behavior, and to rotate or revoke
  the key if it's abused
- admins in each customer org still have to install or allow the app (ECAs are closed by
  default), so it removes less setup than it seems

**Until the project decides to take that on, DevToolkit ships no embedded key.** The code is
ready for it: set `PACKAGED_CLIENT_ID` in `src/lib/oauthSetup.js`, and
`effectiveClientId()` uses it whenever the user hasn't entered their own key. If you do
this:

1. Create the ECA in the packaging org with the steps above, PKCE on, no secret, scopes
   `api refresh_token offline_access`.
2. Register the Chrome Web Store extension's callback URL
   (`https://<store-extension-id>.chromiumapp.org/`); unpacked builds have different IDs and
   still need their own key.
3. Package it (second-generation managed package) and publish install instructions for
   admins.
4. Add the key, update the privacy policy (`docs/privacy.html`) to name the app, and
   release.

## Session capture (no OAuth)

Users can also capture a session from an open Salesforce tab (the `cookies` and `scripting`
permissions). Captured sessions live in memory only and expire with the browser session;
they can't be refreshed and some APIs (such as the Single Access UI bridge used for
"Launch org" without a token in the URL) may refuse them.
