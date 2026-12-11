# OAuth in DevToolkit

DevToolkit logs in with OAuth 2.0 Authorization Code + PKCE through
`chrome.identity.launchWebAuthFlow`. It's a public client: there is no client secret, and
tokens stay in the browser (encrypted if the vault is on).

## Today: bring your own External Client App

Each user (or admin, for a team) creates an External Client App in their org and pastes its
Consumer Key into **Settings → Advanced → Salesforce Client ID**. The **OAuth setup guide**
under that field walks through it:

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

## Step by step: register your OAuth client

This extension never ships with embedded credentials — you register your own OAuth client
in your org so you stay in full control of what's authorized. This takes about 2 minutes.

> ⚠️ **As of the Spring '26 release, Salesforce no longer allows creating new Connected
> Apps in most orgs** — use an **External Client App (ECA)** instead (Setup → App Manager
> → New External Client App). If your org still offers "New Connected App," that works too
> and is slightly simpler. Steps for both are below. Salesforce's own field labels can
> shift between releases — if something's named slightly differently, look for the nearest
> equivalent.

First, grab your callback URL: open the extension popup → it's not shown there, so instead
open the **Orgs** tab inside the app (toolbar icon → "Open DevToolkit" → **Orgs** → **+ Add
org**) — the modal displays the exact callback URL to register, in the form:

```
https://<your-extension-id>.chromiumapp.org/
```

**Option A — External Client App (current orgs, Spring '26+):**

1. Setup → *App Manager* → **New External Client App**.
2. Fill in Name, API name, Contact email → Create.
3. Open the app, expand **API (Enable OAuth Settings)** → check **Enable OAuth**.
4. **Callback URL**: paste the `chromiumapp.org` URL from step above.
5. **OAuth Scopes**: add `api` (Manage user data via APIs) and `refresh_token` (Perform
   requests at any time).
6. **Flow Enablement**: check **Enable Authorization Code and Credentials Flow**.
7. **Security**: check **Require Proof Key for Code Exchange (PKCE) Extension for
   Supported Authorization Flows**. Leave *Require Secret for Web Server Flow* and
   *Require Secret for Refresh Token Flow* **unchecked** — this extension is a public
   client and authenticates with PKCE, not a secret.
8. Save, then go to **External Client App Manager** → your app → **Edit Policies** (or
   similar) and pre-authorize the users/profiles/permission sets who should be able to use
   it. ECAs are closed-by-default, so this step is required or logins will fail with an
   authorization error.
9. New ECAs can take a little while (Salesforce documents up to ~30 minutes) to become
   active. If your first login attempt fails immediately after creating it, wait and retry.
10. Copy the **Consumer Key** (Client ID) — you'll paste it into the extension.

**Option B — Connected App (older orgs where this is still offered):**

1. Setup → *App Manager* → **New Connected App**.
2. Fill in Name, API name, Contact email.
3. Check **Enable OAuth Settings**.
4. **Callback URL**: paste the `chromiumapp.org` URL.
5. **Selected OAuth Scopes**: add `api` and `refresh_token` (and `offline_access` if listed
   separately).
6. Check **Require Proof Key for Code Exchange (PKCE) Extension**. Leave "Require Secret
   for Web Server Flow" unchecked.
7. Save. Connected Apps can take a few minutes to propagate.
8. Copy the **Consumer Key**.

### Then connect

Paste the Consumer Key into **Settings → Advanced → Salesforce Client ID**, then
**Orgs → + Add org** → choose Production / Sandbox / My Domain → **Connect with OAuth**. A Salesforce login window opens; approve
access, and you're in.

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
