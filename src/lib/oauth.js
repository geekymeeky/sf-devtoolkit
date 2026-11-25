// src/lib/oauth.js
// OAuth 2.0 Authorization Code + PKCE flow, run entirely inside the browser via
// chrome.identity.launchWebAuthFlow. The extension never sees or stores a client
// secret because none is used — PKCE is what makes a "public client" like this safe.
//
// You must create your own Salesforce Connected App and supply its Consumer Key
// (Client ID) in Settings. See README.md for the exact steps. This is deliberate:
// this extension ships with zero embedded credentials of any kind.

import { randomCodeVerifier, codeChallengeFromVerifier } from './crypto.js';

export function getRedirectUri() {
  return chrome.identity.getRedirectURL(); // https://<extension-id>.chromiumapp.org/
}

function loginHostFor(env, customDomain) {
  if (env === 'sandbox') return 'https://test.salesforce.com';
  if (env === 'custom' && customDomain) return customDomain.replace(/\/+$/, '');
  return 'https://login.salesforce.com';
}

/**
 * Launches the interactive login window and exchanges the resulting code for tokens.
 * @param {{env: 'production'|'sandbox'|'custom', customDomain?: string, clientId: string}} opts
 * @returns {Promise<{accessToken, refreshToken, instanceUrl, identityUrl, issuedAt}>}
 */
export async function login({ env, customDomain, clientId }) {
  if (!clientId) throw new Error('Missing Consumer Key (Client ID). Set it under Settings first.');

  const redirectUri = getRedirectUri();
  const verifier = randomCodeVerifier();
  const challenge = await codeChallengeFromVerifier(verifier);
  const host = loginHostFor(env, customDomain);

  const authUrl = new URL(host + '/services/oauth2/authorize');
  authUrl.searchParams.set('response_type', 'code');
  authUrl.searchParams.set('client_id', clientId);
  authUrl.searchParams.set('redirect_uri', redirectUri);
  authUrl.searchParams.set('scope', 'api refresh_token offline_access');
  authUrl.searchParams.set('code_challenge', challenge);
  authUrl.searchParams.set('code_challenge_method', 'S256');
  authUrl.searchParams.set('prompt', 'login consent');

  const responseUrl = await new Promise((resolve, reject) => {
    chrome.identity.launchWebAuthFlow(
      { url: authUrl.toString(), interactive: true },
      redirectedTo => {
        if (chrome.runtime.lastError || !redirectedTo) {
          reject(new Error(chrome.runtime.lastError?.message || 'Login was cancelled.'));
          return;
        }
        resolve(redirectedTo);
      }
    );
  });

  const url = new URL(responseUrl);
  const code = url.searchParams.get('code');
  const errorDesc = url.searchParams.get('error_description') || url.searchParams.get('error');
  if (!code) throw new Error(errorDesc || 'No authorization code returned.');

  const tokenRes = await fetch(host + '/services/oauth2/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      client_id: clientId,
      redirect_uri: redirectUri,
      code_verifier: verifier,
    }),
  });

  const body = await tokenRes.json();
  if (!tokenRes.ok) {
    throw new Error(body.error_description || body.error || 'Token exchange failed.');
  }

  return {
    accessToken: body.access_token,
    refreshToken: body.refresh_token || null,
    instanceUrl: body.instance_url,
    identityUrl: body.id,
    issuedAt: Date.now(),
    clientId,
    loginHost: host,
  };
}

/** Exchanges a refresh_token for a new access_token. No user interaction required. */
export async function refreshAccessToken({ loginHost, clientId, refreshToken }) {
  if (!refreshToken) throw new Error('No refresh token on file — please reconnect this org.');
  const res = await fetch(loginHost + '/services/oauth2/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      client_id: clientId,
      refresh_token: refreshToken,
    }),
  });
  const body = await res.json();
  if (!res.ok) throw new Error(body.error_description || body.error || 'Refresh failed.');
  return {
    accessToken: body.access_token,
    // Only present when the connected app rotates refresh tokens.
    refreshToken: body.refresh_token || null,
    instanceUrl: body.instance_url,
    issuedAt: Date.now(),
  };
}

/** Calls the org's identity URL to resolve a friendly username/display name post-login. */
export async function fetchIdentity(identityUrl, accessToken) {
  const res = await fetch(identityUrl, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) return null;
  return res.json();
}

/** Best-effort revoke — clears the token server-side too, not just locally. */
export async function revoke({ loginHost, accessToken }) {
  try {
    await fetch(`${loginHost}/services/oauth2/revoke`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ token: accessToken }),
    });
  } catch {
    // best-effort only — local deletion still proceeds either way
  }
}
