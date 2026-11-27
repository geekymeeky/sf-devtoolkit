// Refuses to run against anything but a Developer Edition org or a sandbox, because the
// suite creates, edits and deletes a test Account and runs anonymous Apex.
import { existsSync } from 'node:fs';
import { liveEnv, hasLiveEnv, soql } from './env.js';

export default async function globalSetup() {
  if (!existsSync(new URL('../../dist/manifest.json', import.meta.url))) {
    throw new Error('dist/ is missing. Run `npm run build` (npm run e2e:live does it for you).');
  }
  if (!hasLiveEnv()) {
    console.log('\n[live] SF_LIVE_INSTANCE_URL / SF_LIVE_ACCESS_TOKEN not set: live tests will be skipped.');
    console.log('[live] See docs/LIVE_TESTING.md.\n');
    return;
  }
  const env = liveEnv();
  const orgs = [env, env.target].filter(Boolean);
  for (const org of orgs) {
    const { records } = await soql(org, 'SELECT Id, Name, OrganizationType, IsSandbox FROM Organization');
    const o = records[0];
    const safe = o.IsSandbox || /Developer Edition/i.test(o.OrganizationType);
    console.log(`[live] ${org.instanceUrl}: ${o.Name} (${o.OrganizationType}${o.IsSandbox ? ', sandbox' : ''})`);
    if (!safe && !env.allowAnyOrg) {
      throw new Error(
        `${org.instanceUrl} is a ${o.OrganizationType} org. Live tests only run against Developer ` +
          'Edition orgs or sandboxes (set SF_LIVE_ALLOW_ANY_ORG=1 to override).'
      );
    }
  }
}
