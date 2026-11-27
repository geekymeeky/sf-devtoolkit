import { describe, it, expect } from 'vitest';
import { validateClientId, explainOAuthError, setupSteps, effectiveClientId } from '../src/lib/oauthSetup.js';

const KEY = '3MVG9' + 'a'.repeat(80);

describe('OAuth setup', () => {
  it('validates Consumer Keys', () => {
    expect(validateClientId(KEY).ok).toBe(true);
    expect(validateClientId('').problem).toMatch(/No Consumer Key/);
    expect(validateClientId(`${KEY} x`).problem).toMatch(/spaces/);
    expect(validateClientId('A1B2'.repeat(16)).problem).toMatch(/Consumer Secret/);
    expect(validateClientId('abc').problem).toMatch(/start with "3MVG"/);
  });
  it('explains common errors', () => {
    expect(explainOAuthError('redirect_uri_mismatch').title).toMatch(/callback URL/);
    expect(explainOAuthError('error=invalid_client_id&error_description=client identifier invalid').title).toMatch(/doesn't recognize/);
    expect(explainOAuthError('missing required code challenge').title).toMatch(/PKCE/);
    expect(explainOAuthError('invalid_client: invalid client credentials').title).toMatch(/client secret/);
    expect(explainOAuthError('OAUTH_APP_BLOCKED').title).toMatch(/allowed/);
    expect(explainOAuthError('The user did not approve access').title).toMatch(/cancelled/);
    expect(explainOAuthError('something else entirely')).toBeNull();
  });
  it('lists steps with the callback URL to copy', () => {
    const steps = setupSteps('https://abc.chromiumapp.org/');
    expect(steps.find(s => s.title === 'Callback URL').copy).toBe('https://abc.chromiumapp.org/');
  });
  it('prefers the user key over the packaged one', () => {
    expect(effectiveClientId({ clientId: ' 3MVGx ' })).toBe('3MVGx');
    expect(effectiveClientId({})).toBe('');
  });
});
