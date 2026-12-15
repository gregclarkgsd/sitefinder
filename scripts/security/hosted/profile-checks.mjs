// Pure checks only. No account, deployment or service selection.
import assert from 'node:assert/strict';
import {profileVersion,stagingProfiles} from '../../../deploy/staging-profiles.mjs';
import {settingsVersion} from '../../../workspace-views.js';
import {createHash} from 'node:crypto';
import {canonical,focusFor} from '../../../src/teamFocus.js';
import {pursuitSignal} from '../../../src/pursuitReview.js';
import {siteCheckNeeded} from '../../../src/projectInbox.js';

// This switch only adds checks to an already valid operation. Never turn
// an unrecognised option into a new credential rotation or account action.
export function profileArgs(args) {
  if (!args.includes('--profiles')) return {argv:args,profiles:false};
  const argv=args.slice(0,-1);
  const [, ,mode,direction,revision]=argv;
  const flags=argv.slice(4);
  if (args.at(-1)!=='--profiles' || argv.includes('--profiles') ||
      !(mode==='candidate' ||
        (mode==='check' && ['--reconnect','--reconnect-birch'].includes(direction) && revision) ||
        (mode==='viewer' && flags.includes('--files')) ||
        (['render','render-ui'].includes(mode) && flags.includes('--files') && flags.includes('--catchup'))))
    throw Error('Unexpected profile option.');
  return {argv,profiles:true};
}

export function matchesProfileMode(config,profiles=false) {
  return typeof profiles==='boolean' && config?.stagingProfiles===(profiles?profileVersion:undefined);
}

export function checkProfile(feed,access,index,profiles) {
  const {origin,workspaces}=stagingProfiles();
  const entry=profiles?workspaces[index]:undefined;
  assert.equal(feed.workspace,workspaces[index].workspace_id);
  assert.equal(access.workspace,feed.workspace);
  assert.equal(access.role,feed.role);
  assert.deepEqual(feed.shortlistProfile,entry);
  assert.equal(access.profileDigest,feed.profileDigest);
  assert.equal(access.settingsVersion,feed.settingsVersion);
  if (feed.role==='admin') {
    assert.equal(feed.profileDigest,undefined);
    assert.equal(feed.settingsVersion,settingsVersion(origin,feed.workspace,entry));
  } else {
    assert.equal(feed.role,'viewer');
    assert.equal(feed.settingsVersion,undefined);
    if (profiles) assert.equal(feed.profileDigest,createHash('sha256')
      .update(JSON.stringify(['team-profile-v1',feed.workspace,canonical(entry)])).digest('hex'));
    else assert.equal(feed.profileDigest,undefined);
  }
  return entry;
}

// Compare the full shared part of both representations, then require the
// view-specific fields to agree with the signed-in register independently.
export function checkTaskRows(feed,brief,context) {
  const profile=feed.shortlistProfile;
  assert.deepEqual(brief.workspace_morning,profile?.morning);
  assert.deepEqual(brief.workspace_focus,profile?.focus);
  assert.deepEqual(brief.workspace_shortlists,profile?.views);
  assert.equal(context.task_context_digest,brief.task_context_digest);
  assert.equal(context.staging_revision,brief.staging_revision);
  const p=feed.projects[0];
  const {team_focus,...common}=brief.buyer_checks.examples[0];
  assert.deepEqual(team_focus,profile?.focus?focusFor(p,profile.focus):undefined);
  const row={matched:true,...common,site_status:p.SiteClosed===true?'closed':siteCheckNeeded(p)?'check':'open',
    ...(profile?.focus?.qualification && {qualification_checks:pursuitSignal(p,profile.focus)})};
  assert.deepEqual(context.results,[row,{matched:false,site_id:'999999'},row]);
}
