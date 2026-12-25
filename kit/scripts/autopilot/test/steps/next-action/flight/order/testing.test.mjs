import { HEAD, ISSUE, LEAD, PUSHED, TORN, conflicted, event, launched, round, runFlight, stateOf, worktreeOf } from '../support.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { agentHeld, sharedPairs } from './shared.mjs';

const TESTERS = { desktop: { agent: 'qa-desktop', description: 'Tests on Windows' } };
const DESKTOP = { testOn: { [ISSUE]: 'Desktop' } };
const dirty = ({ model }) => { model.dirtyIn[worktreeOf(ISSUE)] = ' M app/x.mjs'; };
const FAILED = event(8, 'qa', { group: 'desktop', result: 'fail', head: HEAD });
const ON_IT = { agents: { [ISSUE]: 'qa-desktop' } };
const ROLE_ON_IT = { agents: { [ISSUE]: 'core' }, agentOptions: ['core', 'qa-desktop'] };

const READY_FOR_TEST = [
  ...sharedPairs(PUSHED, 'readytest'),
  ['a launch that waits and a torn line of the event log', { events: [...PUSHED, launched(6), TORN] }, LEAD, /^a launch of core waits/],
  ['a torn line of the event log and changes in the worktree', { events: [...PUSHED, TORN], prepare: dirty }, LEAD, /cannot be read/],
  ['changes in the worktree and a round after the last push', { events: [...PUSHED, round(6)], prepare: dirty }, LEAD, /uncommitted changes/],
  ['a round after the last push and its card not readable', { events: [...PUSHED, round(6)], prepare: agentHeld }, LEAD, /after the event round/],
  ['its card not readable and a Test on of no group', { testOn: { [ISSUE]: 'Browser' }, prepare: agentHeld }, LEAD, /^the fields Agent and Test on/],
  ['a Test on of no group and no group to test', { testOn: { [ISSUE]: 'Browser' } }, LEAD, /^Test on holds Browser/],
  ['a group with no tester and one that is free', { testOn: { [ISSUE]: 'Both' } }, LEAD, /^Test on names mobile, and the project has no such tester$/],
  ['its tester still in Agent', { ...DESKTOP, ...ON_IT }, LEAD, /^no tester takes it: its Agent is qa-desktop and its Test on Desktop$/],
];

const IN_TEST = [
  ...sharedPairs(PUSHED, 'test'),
  ['a launch that waits and its card not readable', { events: [...PUSHED, launched(6)], prepare: agentHeld }, LEAD, /^a launch of core waits/],
  ['its card not readable and a tester on it', { ...ON_IT, prepare: agentHeld }, LEAD, /^the fields Agent and Test on/],
  ['a tester on it and a torn line of the event log', { ...ON_IT, events: [...PUSHED, TORN] }, ['wait', 'desktop'], /is on it$/],
  ['a torn line of the event log and a role in Agent', { ...ROLE_ON_IT, events: [...PUSHED, TORN] }, LEAD, /cannot be read/],
  ['a role in Agent and a counting fail', { ...ROLE_ON_IT, ...DESKTOP, events: [...PUSHED, FAILED] }, LEAD, /^its Agent is core/],
  ['a counting fail and nobody on it', { ...DESKTOP, events: [...PUSHED, FAILED] }, ['reopen', 'lead'], /failed it/],
  ['a torn line of the event log and a counting fail', { ...DESKTOP, events: [...PUSHED, FAILED, TORN] }, LEAD, /cannot be read/],
  ['a tester not ended in the journal and a counting fail', { ...DESKTOP, events: [...PUSHED, FAILED], state: stateOf('- agent: q1 | qa-desktop | sonnet') }, ['wait', 'desktop'], /q1$/],
];

for (const [column, pairs] of [['Ready for test', READY_FOR_TEST], ['In test', IN_TEST]]) {
  for (const [name, options, action, reason] of pairs) {
    test(`TC-next-action-flight-03 in ${column} of ${name} the first line wins: ${action.join(', ')}`, async () => {
      const run = await runFlight({ status: column, events: PUSHED, testers: TESTERS, ...options });
      assert.deepEqual(run.named, action);
      assert.match(run.reason, reason);
    });
  }
}

test('a push that conflicted before the last one that went through holds no row in Ready for test', async () => {
  const run = await runFlight({ status: 'Ready for test', events: [PUSHED[0], conflicted(2), ...PUSHED.slice(1)], testers: TESTERS, ...DESKTOP });
  assert.deepEqual(run.named, ['test', 'desktop']);
});
