// Dedicated Render entry point. Never inherit the single-company service's
// keys, feed, worker, write extensions or sandbox integrations.
import { stageURL } from '../scripts/security/hosted/prepare.mjs';

import {profileVersion,stagingProfiles} from './staging-profiles.mjs';

export function stagingEnvironment(env) {
  const origin = env.RENDER_EXTERNAL_URL;
  if (
    env.RENDER !== 'true' ||
    env.RENDER_SERVICE_NAME !== 'sitefinder-workspace-staging' ||
    env.RENDER_GIT_REPO_SLUG?.toLowerCase() !== 'gregclarkgsd/sitefinder' ||
    env.RENDER_GIT_BRANCH !== 'codex/project-register' ||
    !/^[0-9a-f]{40}$/.test(env.RENDER_GIT_COMMIT ?? '') ||
    !/^https:\/\/sitefinder-workspace-staging(?:-[a-z0-9-]+)?\.onrender\.com$/.test(origin ?? '') ||
    !/^sb_publishable_[\w-]+$/.test(env.SITEFINDER_STAGING_PUBLISHABLE_KEY ?? '')
  ) {
    throw Error('Expected the dedicated SiteFinder staging service, branch and publishable key');
  }
  if (env.SITEFINDER_STAGING_PROFILES !== undefined && env.SITEFINDER_STAGING_PROFILES !== profileVersion)
    throw Error('Expected the reviewed synthetic staging profile version or no profile setting');
  return {
    ...(env.SITEFINDER_STAGING_PROFILES === profileVersion ? {
      SITEFINDER_STAGING_PROFILES: profileVersion,
      SITEFINDER_SHORTLIST_VIEWS: JSON.stringify(stagingProfiles()),
    } : {}),
    NODE_ENV: 'production',
    RENDER: 'true',
    PORT: env.PORT || '10000',
    SITEFINDER_URL: origin,
    SITEFINDER_ACCESS_MODE: 'workspace',
    SITEFINDER_WORKSPACE_UI: 'enabled',
    // Synthetic read projection 20261213004922, verified on this project only.
    SITEFINDER_WORKSPACE_HISTORY: 'enabled',
    ...(env.SITEFINDER_STAGING_FILES === 'read-only' ? {
      SITEFINDER_WORKSPACE_FILES: 'staging-edge',
    } : {}),
    // Opt in only after the synthetic catch-up projection has been applied.
    ...(env.SITEFINDER_STAGING_CATCHUP === 'read-only' ? {
      SITEFINDER_WORKSPACE_IMPORTS: 'enabled',
      SITEFINDER_STAGING_CATCHUP: 'read-only',
    } : {}),
    SITEFINDER_STAGING_REVISION: env.RENDER_GIT_COMMIT,
    VITE_SUPABASE_URL: stageURL('ezkqrrufvstfvbtrdjao'),
    VITE_SUPABASE_PUBLISHABLE_KEY: env.SITEFINDER_STAGING_PUBLISHABLE_KEY,
  };
}
