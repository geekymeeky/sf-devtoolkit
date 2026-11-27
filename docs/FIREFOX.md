# Firefox build

DevToolkit builds for Firefox 128+ from the same source.

```bash
npm run build:firefox      # → dist-firefox/
npm run pack:firefox       # → sf-devtoolkit-firefox-v<version>.zip
```

## Try it

1. Open `about:debugging#/runtime/this-firefox` → **Load Temporary Add-on…** → pick
   `dist-firefox/manifest.json`.
2. Firefox doesn't grant site access at install. DevToolkit shows **Allow access to
   Salesforce sites** in the popup and the app; click it (or allow it in
   `about:addons` → DevToolkit → Permissions).
3. Connect an org. For OAuth, the callback URL is different from Chrome's: Settings → OAuth
   setup guide shows Firefox's `https://<id>.extensions.allizom.org/` URL. Add it to the
   External Client App's callback URLs (an app can list both browsers' URLs).

## What differs from Chrome

| Area | Chrome | Firefox |
|---|---|---|
| Background | Service worker | Event page (`background.scripts`), set by `scripts/firefoxManifest.js` |
| Host permissions | Granted at install | Granted by the user; DevToolkit offers the button |
| OAuth callback | `https://<id>.chromiumapp.org/` | `https://<id>.extensions.allizom.org/` |
| Add-on id | From the store | Fixed: `sf-devtoolkit@geekymeeky.github.io` |
| Touch ID unlock | WebAuthn PRF (Chrome 116+) | Depends on Firefox's WebAuthn PRF support; DevToolkit says when it's unavailable |

Everything else uses the same `chrome.*` APIs, which Firefox implements (`storage.session`,
`identity`, `cookies`, `scripting`, `tabs.create`, `windows.create`).

## Status

- Built and unit-tested (the manifest transform; the site-access flow in e2e with a
  simulated Firefox). **Not yet run in a real Firefox** - do the checks below first.
- Manual checks before publishing on addons.mozilla.org:
  - [ ] Load the temporary add-on, allow site access, capture a session from an open
        Salesforce tab, run a query.
  - [ ] OAuth connect with the Firefox callback URL.
  - [ ] Alt+Shift+S, Alt+Shift+F and Alt+Shift+K on a Lightning record page (Firefox may
        reserve some Alt shortcuts; check the menu bar doesn't take them).
  - [ ] Vault lock/unlock; Touch ID shows a clear message if unsupported.
  - [ ] `npx web-ext lint --source-dir dist-firefox` shows no errors.
- Publishing: submit the zip at addons.mozilla.org (source code upload is required for
  bundled code; attach the repository zip and the build command).
