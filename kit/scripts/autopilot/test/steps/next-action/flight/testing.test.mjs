import { HEAD, ISSUE, LEAD, OLD_HEAD, PUSHED, begun, ended, event, historyOf, pushed, round, runFlight, stateOf, verdict, worked } from './support.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { task } from '../support.mjs';

const TESTERS = { desktop: { agent: 'qa-desktop', description: 'Tests on Windows' }, mobile: { agent: 'qa-mobile', description: 'Tests on Android' } };

const on = (value) => ({ testOn: { [ISSUE]: value } });
const qa = (minute, result, group = 'desktop', head = HEAD) => event(minute, 'qa', { group, result, head });
const queued = (minute, ...needs) => event(minute, 'test_queue', { needs });
const flight = (status, options) => runFlight({ status, events: PUSHED, testers: TESTERS, ...options });
const passed = (options) => flight('In review', { comments: [verdict('pass')], ...options });
const waiting = (number, status = 'Ready for test') => ({ others: { [number]: { ...task(number), status } } });
const PASS = [...PUSHED, queued(6, 'desktop'), event(7, 'test_take', { group: 'desktop', head: HEAD }), qa(8, 'pass')];
const LEFT_NONE = stateOf('- tests: passed desktop; failed none; left none; at feedfee');

const ONE = [{ path: 'app/lib/x.dart', lines: 1 }];
const TWO = [{ path: 'app/lib/x.dart', lines: 2 }];
const NEEDS_NONE = [begun(), ...worked(2), pushed(5, OLD_HEAD), queued(6)];
const pushedAgain = (before) => ({ events: [...NEEDS_NONE, round(7), ...worked(8, 'a2'), pushed(10)], changes: { [OLD_HEAD]: before, [HEAD]: TWO } });

const STATES = [
  ['a pass and Test on Desktop', () => passed(on('Desktop')), ['test', 'desktop'], /^the review passed and desktop is still to check it: run status 7301 readytest$/],
  ['left none in the journal and the pass still covering the head', () => passed({ events: PASS, state: LEFT_NONE }), ['ready', 'lead'], /nothing is left to test/],
  ['Ready for test with the group free', () => flight('Ready for test', on('Desktop')), ['test', 'desktop'], /^Test on names desktop and its place is free$/],
  ['Ready for test with its place taken by a card in In test', () => flight('Ready for test', { ...waiting(7302, 'In test'), testOn: { [ISSUE]: 'Desktop', 7302: 'Desktop' }, agents: { 7302: 'qa-desktop' } }), ['wait', 'desktop'], /^a tester of desktop is on another card$/],
  ['Ready for test with its tester not ended in the journal', () => flight('Ready for test', { ...on('Desktop'), state: ['### 7399', '- agent: q1 | qa-desktop | sonnet'] }), ['wait', 'desktop'], /^the tester q1 of desktop is not ended in the run journal, under 7399$/],
  ['In test with a counting fail and Agent empty', () => flight('In test', { ...on('Desktop'), events: [...PUSHED, qa(8, 'fail')] }), ['reopen', 'lead'], /^desktop failed it and no tester is on it$/],
  ['In test with a tester on the card', () => flight('In test', { ...on('Desktop'), agents: { [ISSUE]: 'qa-desktop' } }), ['wait', 'desktop'], /^the tester of desktop is on it$/],
  ['In test with both testers on the card', () => flight('In test', { ...on('Both'), agents: { [ISSUE]: 'qa-both' } }), ['wait', 'desktop, mobile'], /desktop, mobile/],
  ['a pass and a change of the app with no Test on yet', () => passed({}), ['test', 'desktop'], /desktop is still to check it/],
  ['a pass of the tester for another change', () => passed({ events: [...PUSHED, queued(6, 'desktop'), qa(8, 'pass', 'desktop', OLD_HEAD)], changes: { [HEAD]: [{ path: 'app/lib/x.dart', lines: 2 }], [OLD_HEAD]: [{ path: 'app/lib/x.dart', lines: 1 }] } }), ['test', 'desktop'], /desktop is still/],
  ['a pass and no need recorded for this change', () => passed({ events: [...PUSHED, queued(6)] }), ['ready', 'lead'], /nothing is left to test/],
  ['a pass, no need recorded and another change pushed since', () => passed(pushedAgain(ONE)), ['test', 'desktop'], /desktop is still to check it/],
  ['a pass, no need recorded and the same change pushed since', () => passed(pushedAgain(TWO)), ['ready', 'lead'], /nothing is left to test/],
  ['a pass, no need recorded before the first push the log holds', () => passed({ events: [begun(), ...worked(2), queued(4), pushed(5)] }), ['test', 'desktop'], /desktop is still/],
  ['one group of two that passed', () => passed({ events: [...PUSHED, queued(6, 'desktop', 'mobile'), qa(8, 'pass')] }), ['test', 'mobile'], /mobile is still/],
  ['Test on Both with one place taken', () => flight('Ready for test', { ...on('Both'), state: ['### 7399', '- agent: q1 | qa-desktop | sonnet'] }), ['test', 'mobile'], /^Test on names mobile/],
];

for (const [name, run, action, reason] of STATES) {
  test(`TC-next-action-flight-03 in a team with testers ${name}: ${action.join(', ')}`, async () => {
    const answer = await run();
    assert.deepEqual(answer.named, action);
    assert.match(answer.reason, reason);
  });
}

test('one tester of a group is given to one row: the next one in Ready for test waits for it', async () => {
  const events = [...PUSHED, ...historyOf(7302, 7206)];
  const { actions, result } = await flight('Ready for test', { events, ...waiting(7302), testOn: { [ISSUE]: 'Desktop', 7302: 'Desktop' } });
  assert.deepEqual(result.testersToStart, ['desktop']);
  assert.deepEqual([actions[ISSUE].name, actions[7302].name, actions[7302].by], ['test', 'wait', 'desktop']);
  assert.match(actions[7302].reason, /^the tester of desktop starts for 7301$/);
});

const UNKNOWN = [
  ['Ready for test with Test on empty', () => flight('Ready for test', {}), /^Test on is empty, so no tester takes it$/],
  ['Ready for test for a group the project has no tester of', () => flight('Ready for test', { ...on('Mobile'), testers: { desktop: TESTERS.desktop } }), /^Test on names mobile, and the project has no such tester$/],
  ['Ready for test with a round after the last push', () => flight('Ready for test', { ...on('Desktop'), events: [...PUSHED, round(6)] }), /after the event round/],
  ['In test with nobody on it and no fail', () => flight('In test', on('Desktop')), /^no tester is on it and no fail of a tester counts$/],
  ['In test with a role in Agent', () => flight('In test', { ...on('Desktop'), agents: { [ISSUE]: 'core' }, agentOptions: ['core', 'qa-desktop', 'qa-mobile'] }), /^its Agent is core, which is no tester$/],
  ['In test with a fail of another change', () => flight('In test', { ...on('Desktop'), events: [...PUSHED, qa(8, 'fail', 'desktop', OLD_HEAD)], changes: { [HEAD]: [{ path: 'app/a', lines: 2 }], [OLD_HEAD]: [{ path: 'app/a', lines: 1 }] } }), /no fail of a tester counts$/],
  ['In review with a counting fail', () => passed({ events: [...PUSHED, queued(6, 'desktop'), qa(8, 'fail')] }), /^a fail of desktop counts for this change, though the card is in In review$/],
  ['a pass and a group the project has no tester of', () => passed({ ...on('Mobile'), testers: { desktop: TESTERS.desktop } }), /^mobile is still to check it, and the project has no such tester$/],
];

for (const [name, run, reason] of UNKNOWN) {
  test(`TC-next-action-flight-04 in a team with testers ${name} goes to the Lead`, async () => {
    const answer = await run();
    assert.deepEqual(answer.named, LEAD);
    assert.match(answer.reason, reason);
  });
}

test('a team with no testers is not sent to test, whatever the change', async () => {
  const run = await passed({ testers: {}, events: [begun(), ...worked(2), pushed(), ended(6, 'r1', 'done', 'reviewer')] });
  assert.deepEqual(run.named, ['ready', 'lead']);
});
