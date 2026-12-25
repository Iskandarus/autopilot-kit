import { ISSUE, LEAD, TORN, begun, conflicted, ended, launched, pushed, round, runFlight, sentBack, started, stateOf, worked, worktreeOf } from '../support.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sharedPairs } from './shared.mjs';

const BY_HAND = '- agent: h1 | core | sonnet | ended';
const LAUNCH_OFF = { flow: { next: true, review: true } };
const dirty = ({ model }) => { model.dirtyIn[worktreeOf(ISSUE)] = ' M app/x.mjs'; };
const FIRST = [begun(), ...worked(2), pushed(4)];
const SPENT = [...FIRST, round(5), ...worked(6, 'a2'), pushed(8), round(9, 'fixer'), ...worked(10, 'a3'), pushed(12), round(13), ...worked(14, 'a4'), pushed(16)];
const NO_ROLE = { role: null, files: ['tools/x/'] };

const PAIRS = [
  ...sharedPairs([begun()], 'progress'),
  ['its worktree gone and an agent not ended', { gone: [ISSUE], events: [begun(), started(2)] }, LEAD, /is gone: begin it again/],
  ['its worktree gone and the run journal not readable', { gone: [ISSUE], text: '# Autopilot run\n' }, LEAD, /is gone: begin it again/],
  ['its issue not readable and its worktree gone', { gone: [ISSUE], marks: { missing: true }, restFailures: { [`gh api repos/{owner}/{repo}/issues/${ISSUE}`]: [null, { stderr: 'gh: refused by the test (HTTP 502)' }] } }, LEAD, /^the issue is not readable/],
  ['a launch that waits and a torn line of the event log', { events: [begun(), launched(2), TORN] }, LEAD, /^a launch of core waits/],
  ['a torn line of the event log and flow.launch off', { events: [begun(), TORN], ...LAUNCH_OFF }, LEAD, /cannot be read/],
  ['flow.launch off and an agent ended by hand', { state: stateOf(BY_HAND), ...LAUNCH_OFF }, LEAD, /^flow\.launch is off/],
  ['an agent ended by hand and a push that conflicted', { events: [begun(), conflicted(2)], state: stateOf(BY_HAND) }, LEAD, /^how its agent h1 ended/],
  ['a push that conflicted and an agent that was cut', { events: [begun(), started(2), ended(3, 'a1', 'cut'), conflicted(4)] }, LEAD, /^its last push conflicts with origin\/main in app\/x\.mjs: a round conflict of 7301/],
  ['a push that conflicted and an agent ended done', { events: [begun(), ...worked(2), conflicted(4)] }, LEAD, /conflicts/],
  ['a push that conflicted and work sent back', { events: [begun(), ...worked(2), conflicted(4), sentBack(5)] }, LEAD, /^its last push conflicts/],
  ['work sent back and an agent that was cut', { events: [begun(), started(2), ended(3, 'a1', 'cut'), sentBack(4)] }, LEAD, /after the event sent_back/],
  ['a push no agent is recorded for and 3 used rounds', { events: [...SPENT, begun(18), pushed(19)] }, LEAD, /^it was pushed since its last begin or round, and no agent/],
  ['3 used rounds and no role that fits', { events: [...SPENT, begun(18)], parts: NO_ROLE }, ['ask', 'lead'], /^it has had 3 rounds and the owner has not acted since the last$/],
  ['3 used rounds and no agent since the begin', { events: [...SPENT, begun(18)] }, ['ask', 'lead'], /3 rounds/],
  ['no role that fits and no agent since the begin', { parts: NO_ROLE }, LEAD, /role/i],
  ['no agent since the begin and changes in the worktree', { prepare: dirty }, ['author', 'core'], /no agent worked/],
  ['changes in the worktree and an agent ended done', { events: [begun(), ...worked(2)], prepare: dirty }, LEAD, /uncommitted changes/],
];

for (const [name, options, action, reason] of PAIRS) {
  test(`TC-next-action-flight-01 in In progress of ${name} the first line wins: ${action.join(', ')}`, async () => {
    const run = await runFlight({ status: 'In progress', events: [begun()], ...options });
    assert.deepEqual(run.named, action);
    assert.match(run.reason, reason);
  });
}
