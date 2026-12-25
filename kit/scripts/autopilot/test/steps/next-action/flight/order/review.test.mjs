import { FLOW, HEAD, ISSUE, LEAD, OLD_HEAD, PR, PUSHED, SHOW_CONFIG, TORN, begun, conflicted, ended, event, launched, pushed, round, runFlight, started, verdict, worked, worktreeOf } from '../support.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { agentHeld, sharedPairs } from './shared.mjs';

const COMMENTS_REFUSED = ['gh api --method GET repos/{owner}/{repo}/issues/7205/comments'];
const DESKTOP = { desktop: { agent: 'qa-desktop', description: 'Tests on Windows' } };
const NO_REVIEW = { flow: { ...FLOW, review: false } };
const REVIEWED = [started(6, 'r1', 'reviewer'), ended(7, 'r1', 'done', 'reviewer')];
const REPUSHED = { ...pushed(5), ts: '2026-12-15T10:30:00.000Z' };
const FIXED_FAIL = verdict('fail', { head: OLD_HEAD, change: [{ path: 'app/lib/x.dart', lines: 9 }] });
const PASS = { comments: [verdict('pass')] };
const MOVED = { pulls: { [PR]: { head: OLD_HEAD } } };
const FAILED = event(8, 'qa', { group: 'desktop', result: 'fail', head: HEAD });
const MIXED = '## Test cases\n\n| ID | Kind | Level | Case | Covers |\n|---|---|---|---|---|\n| TC-a-01 | happy | device-android | x | AC1 |\n| TC-a-02 | happy | device-browser | x | AC1 |\n';
const dirty = ({ model }) => { model.dirtyIn[worktreeOf(ISSUE)] = ' M app/x.mjs'; };

const PAIRS = [
  ...sharedPairs(PUSHED, 'review'),
  ['a launch that waits and a torn line of the event log', { events: [...PUSHED, launched(6, 'reviewer'), TORN] }, LEAD, /^a launch of reviewer waits/],
  ['a torn line of the event log and changes in the worktree', { events: [...PUSHED, TORN], prepare: dirty }, LEAD, /cannot be read/],
  ['changes in the worktree and a push that conflicted', { events: [...PUSHED, conflicted(6)], prepare: dirty }, LEAD, /uncommitted changes/],
  ['a push that conflicted and a round after the last push', { events: [...PUSHED, round(6), ...worked(7, 'a2'), conflicted(9)] }, LEAD, /^its last push conflicts/],
  ['a round after the last push and a pull request that is closed', { events: [...PUSHED, round(6)], pulls: { [PR]: { state: 'CLOSED' } } }, LEAD, /after the event round/],
  ['a pull request that is closed at another commit', { pulls: { [PR]: { state: 'CLOSED', head: OLD_HEAD } } }, LEAD, /is closed$/],
  ['a worktree at another commit and a fail', { ...MOVED, comments: [verdict('fail')] }, LEAD, /^its worktree is at/],
  ['a fail and flow.review off', { ...NO_REVIEW, comments: [verdict('fail')] }, LEAD, /^triage/],
  ['a fixed fail and flow.review off', { ...NO_REVIEW, events: [...PUSHED, REPUSHED], comments: [FIXED_FAIL] }, LEAD, /^flow\.review is off/],
  ['a fixed fail and a reviewer that ended', { events: [...PUSHED, REPUSHED, ...REVIEWED], comments: [FIXED_FAIL] }, LEAD, /^the reviewer r1 handed/],
  ['the comments refused and flow.review off', { ...NO_REVIEW, failing: COMMENTS_REFUSED }, LEAD, /could not be read/],
  ['the account refused and flow.review off', { ...NO_REVIEW, failing: ['gh api user'] }, LEAD, /^its review could not be read/],
  ['flow.review off and a reviewer that ended', { ...NO_REVIEW, events: [...PUSHED, ...REVIEWED] }, LEAD, /^flow\.review is off/],
  ['a reviewer that ended and an empty change', { events: [...PUSHED, ...REVIEWED], changes: { [HEAD]: [] } }, LEAD, /^the reviewer r1 handed/],
  ['an empty change and no verdict', { changes: { [HEAD]: [] } }, LEAD, /no verdict can cover it/],
  ['no verdict and its card not readable', { prepare: agentHeld }, ['review', 'reviewer'], /no review verdict/],
  ['its card not readable and a Test on of no group', { ...PASS, testers: DESKTOP, testOn: { [ISSUE]: 'Browser' }, prepare: agentHeld }, LEAD, /^the fields Agent and Test on/],
  ['its card not readable and nothing to test', { ...PASS, prepare: agentHeld }, LEAD, /^the fields Agent and Test on/],
  ['a Test on of no group and nothing to test', { ...PASS, testers: DESKTOP, testOn: { [ISSUE]: 'Browser' } }, LEAD, /^Test on holds Browser, which names no tester group/],
  ['browser and device cases in one task', { ...PASS, testers: DESKTOP, parts: { cases: MIXED } }, LEAD, /a task is tested in the browser or on a device, not both/],
  ['a counting fail and a group with no tester', { ...PASS, testers: DESKTOP, testOn: { [ISSUE]: 'Mobile' }, events: [...PUSHED, FAILED] }, LEAD, /^a fail of desktop counts/],
  ['a group with no tester and one with a tester', { ...PASS, testers: DESKTOP, testOn: { [ISSUE]: 'Both' } }, LEAD, /^mobile is still to check it, and the project has no such tester$/],
  ['a group still to check and nothing else', { ...PASS, testers: DESKTOP, testOn: { [ISSUE]: 'Desktop' } }, ['test', 'desktop'], /desktop is still/],
];

for (const [name, options, action, reason] of PAIRS) {
  test(`TC-next-action-flight-02 in In review of ${name} the first line wins: ${action.join(', ')}`, async () => {
    const run = await runFlight({ status: 'In review', events: PUSHED, ...options });
    assert.deepEqual(run.named, action);
    assert.match(run.reason, reason);
  });
}

test('with flow.review off here and a configuration on origin/main that cannot be read the row goes to the Lead', async () => {
  const run = await runFlight({ status: 'In review', events: PUSHED, ...NO_REVIEW, onMain: null, failing: [SHOW_CONFIG, 'git ls-tree'] });
  assert.deepEqual(run.named, LEAD);
  assert.match(run.reason, /autopilot\.config\.json on origin\/main cannot be read/);
});

test('with flow.review off here and on on origin/main the review is required', async () => {
  const run = await runFlight({ status: 'In review', events: PUSHED, ...NO_REVIEW, onMain: { flow: { review: true } } });
  assert.deepEqual(run.named, ['review', 'reviewer']);
});

test('a pass counts with flow.review off', async () => {
  assert.deepEqual((await runFlight({ status: 'In review', events: [begun(), pushed()], ...NO_REVIEW, ...PASS })).named, ['ready', 'lead']);
});
