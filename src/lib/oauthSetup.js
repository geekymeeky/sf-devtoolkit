// Guided OAuth setup: checks for the Consumer Key, the steps to create an External Client
// App, and plain-language explanations for the errors Salesforce returns.

/**
 * A project-owned External Client App's Consumer Key, used when the user hasn't entered
 * their own. Empty until the project decides to own and maintain one (docs/OAUTH.md).
 */
export const PACKAGED_CLIENT_ID = '';

/** The Consumer Key to use: the user's own if set, otherwise the packaged one (if any). */
export function effectiveClientId(settings) {
  return (settings?.clientId || '').trim() || PACKAGED_CLIENT_ID;
}

export const OAUTH_SCOPES = 'api refresh_token offline_access';

/** Local checks on a pasted Consumer Key. */
export function validateClientId(raw) {
  const id = String(raw || '').trim();
  if (!id) return { ok: false, problem: 'No Consumer Key yet.' };
  if (/\s/.test(id))
    return { ok: false, problem: 'It contains spaces or line breaks. Copy it again.' };
  if (/^[0-9A-F]{60,}$/i.test(id) && !/^3MVG/.test(id))
    return {
      ok: false,
      problem: 'That looks like the Consumer Secret. Use the Consumer Key instead.',
    };
  if (!/^3MVG[0-9A-Za-z._]{20,}$/.test(id))
    return {
      ok: false,
      problem: 'Consumer Keys start with "3MVG" and are about 85 characters long.',
    };
  return { ok: true, problem: null };
}

/** Steps for creating the External Client App, with values to copy. */
export function setupSteps(redirectUri) {
  return [
    {
      title: 'Setup → App Manager → New External Client App',
      detail: 'Give it a name and contact email, then Create.',
    },
    { title: 'Enable OAuth', detail: 'Open the app → OAuth Settings → Enable OAuth.' },
    {
      title: 'Callback URL',
      copy: redirectUri,
      detail: 'Paste exactly, including the trailing slash.',
    },
    {
      title: 'OAuth scopes',
      copy: 'api, refresh_token',
      detail:
        'Add "Manage user data via APIs (api)" and "Perform requests at any time (refresh_token, offline_access)".',
    },
    {
      title: 'Flow and security',
      detail:
        'Enable the Authorization Code and Credentials Flow. Check "Require PKCE". Leave both "Require secret" boxes unchecked.',
    },
    {
      title: 'Policies',
      detail:
        'In External Client App Manager → Policies, let the users or profiles who need it use the app (apps are closed by default).',
    },
    {
      title: 'Copy the Consumer Key',
      detail:
        'Settings → OAuth settings → Consumer Key and Secret → copy the Key and paste it below.',
    },
  ];
}

const EXPLAIN = [
  {
    match: /redirect_uri_mismatch|redirect_uri must match|invalid redirect/i,
    title: "The callback URL doesn't match",
    fix: "The app's Callback URL must be exactly the URL shown above, including https:// and the trailing slash. Salesforce can take a few minutes to pick up a change.",
  },
  {
    match: /invalid_client_id|client identifier invalid|unknown client/i,
    title: "Salesforce doesn't recognize this Consumer Key",
    fix: "Check it was copied completely (it's long), from the same org you're logging into. A new app can take up to 30 minutes to become active.",
  },
  {
    match: /code.?challenge|pkce/i,
    title: 'PKCE is not enabled for the app',
    fix: 'Turn on "Require Proof Key for Code Exchange (PKCE)" in the app\'s OAuth settings.',
  },
  {
    match: /invalid_client\b|invalid client credentials|client secret|secret required/i,
    title: 'The app requires a client secret',
    fix: 'DevToolkit is a public client and uses PKCE instead. Uncheck "Require secret for Web Server Flow" and "Require secret for Refresh Token Flow".',
  },
  {
    match:
      /OAUTH_APP_BLOCKED|app.*blocked|OAUTH_APP_ACCESS_DENIED|not approved|user hasn'?t approved|admin.*approv|OAUTH_APPROVAL/i,
    title: "You aren't allowed to use this app",
    fix: "An admin needs to allow your profile or permission set in the app's policies (External Client App Manager → Policies), or unblock it in Connected Apps OAuth Usage.",
  },
  {
    match: /invalid_scope|scope/i,
    title: 'A required scope is missing',
    fix: 'Add the "api" and "refresh_token, offline_access" scopes to the app.',
  },
  {
    match: /inactive user|user is inactive|frozen/i,
    title: 'This user is inactive or frozen',
    fix: 'Log in as an active user, or ask an admin to reactivate this one.',
  },
  {
    match: /ip restricted|restricted ip|login hours|invalid_grant/i,
    title: 'Salesforce refused the login',
    fix: 'This usually means a login IP range, login hours or a session policy blocked it. It can also happen if the login took too long; try again.',
  },
  {
    match: /cancel|closed|did not approve|user denied|access_denied/i,
    title: 'Login was cancelled',
    fix: 'The login window was closed before finishing. Try again when ready.',
  },
  {
    match: /consumer key|client id|missing consumer/i,
    title: 'No Consumer Key yet',
    fix: 'Create an External Client App (steps in Settings → Advanced → OAuth setup guide) and paste its Consumer Key.',
  },
];

/** Plain-language title and fix for an OAuth error message (null if unknown). */
export function explainOAuthError(message) {
  const msg = String(message || '');
  const hit = EXPLAIN.find(e => e.match.test(msg));
  return hit ? { title: hit.title, fix: hit.fix, original: msg } : null;
}
