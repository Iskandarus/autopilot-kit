import { ISSUE, LEAD, at, begun, ended, launched, plantOlderLog, pushed, round, runFlight, sentBack, started, stateOf, worked, worktreeOf } from './support.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';

const WAIT = ['wait', 'core'];
const AUTHOR = ['author', 'core'];
const PUSH = ['push', 'lead'];
const byHand = (minute, agent, began) => ({ ...ended(minute, agent), began: began && at(began, '').ts });

const STATES = [
  ['an author started and not ended', { events: [begun(), launched(2), started(3)] }, WAIT, /not ended in the run journal: a1$/],
  ['an author at work by its line alone', { state: stateOf('- agent: a1 | core | sonnet | 2026-12-01T09:03:00.000Z') }, WAIT, /a1$/],
  ['no agent since the begin', {}, AUTHOR, /^no agent worked on it since its last begin or round$/],
  ['no agent since the last round', { events: [begun(), ...worked(2), pushed(5), round(6)] }, AUTHOR, /^no agent worked on it since/],
  ['a second begin after the work of the first', { events: [begun(), ...worked(2), begun(5)] }, AUTHOR, /names its round with --round <kind>$/],
  ['the last agent ended done', { events: [begun(), launched(2), started(3), ended(4)] }, PUSH, /^its last agent a1 handed the work back$/],
  ['the agent of a round ended done', { events: [begun(), ...worked(2), pushed(5), round(6), ...worked(7, 'a2')] }, PUSH, /a2/],
  ['the last agent ended cut', { events: [begun(), started(3), ended(4, 'a1', 'cut')] }, LEAD, /^its last agent a1 ended cut$/],
  ['the last agent ended with cases to add', { events: [begun(), started(3), ended(4, 'a1', 'cases')] }, LEAD, /^its last agent a1 ended cases$/],
  ['an agent that ended done and one after it that was cut', { events: [begun(), ...worked(2), started(4, 'a2'), ended(5, 'a2', 'cut')] }, LEAD, /a2 ended cut/],
  ['its worktree gone', { gone: [ISSUE] }, LEAD, /its worktree .* is gone: begin it again$/],
  ['no begin event', { events: [] }, LEAD, /^issue 7301 has no begin event in the run journals$/],
];

for (const [name, options, action, reason] of STATES) {
  test(`TC-next-action-flight-01 a row in In progress with ${name}: ${action.join(', ')}`, async () => {
    const run = await runFlight(options);
    assert.deepEqual(run.named, action);
    assert.match(run.reason, reason);
  });
}

const NOT_RECORDED = [
  ['a launch that waits for its agent by its event', { events: [begun(), launched(2)] }, /^a launch of core waits for its agent: record its start with launch 7301 core --started <agent id>/],
  ['a launch that waits for its agent by its line', { state: stateOf('- launch: core | sonnet | 2026-12-01T09:03:00.000Z') }, /^a launch of core waits/],
  ['an agent ended by hand that no event knows', { state: stateOf('- agent: h1 | core | sonnet | ended') }, /^how its agent h1 ended is not recorded: run launch 7301 --ended h1 <done\|cases\|cut>$/],
  ['an ended agent line with no id', { state: stateOf('- agent: | core | ended') }, /^how its agent of an ended line ended is not recorded: /],
  ['an ended agent line in another form', { state: stateOf('- agent: h1, core | ended') }, /has another form than the kit writes: - agent: h1, core \| ended$/],
  ['the line of its agent ended and no event of its end', { events: [begun(), started(3)], state: stateOf('- agent: a1 | core | sonnet | ended') }, /^the line of a1 is ended and its end is not recorded: run launch 7301 --ended a1 <outcome>$/],
  ['an end whose agent nothing shows to have begun since the last round', { events: [begun(), ...worked(2), pushed(5), round(6), byHand(7, 'h1', null)] }, /^its agent h1 ended, and whether it began since the last begin or round is not recorded$/],
  ['two tasks named by one heading of State', { state: [`### ${ISSUE} and 7302`, '', '- agent: a1 | core | sonnet'] }, /has another form than the kit writes: ### 7301 and 7302$/],
  ['a journal with no State', { text: '# Autopilot run\n' }, /^the run journal is not readable$/],
  ['no run open', { text: 'Status: finished\n# Autopilot run\n' }, /^no run journal is open, so its agents are not known: run start$/],
  ['its worktree on another branch', { on: { [ISSUE]: 'core/other' } }, /its worktree is on core\/other, not on core\/t7301$/],
  ['the work handed back uncommitted', { events: [begun(), ...worked(2)], prepare: ({ model }) => { model.dirtyIn[worktreeOf(ISSUE)] = ' M app/x.mjs'; } }, /has uncommitted changes/],
  ['the end of an agent with an outcome of another form', { events: [begun(), started(3), ended(4, 'a1', 'ok')] }, /^its last agent a1 ended ok$/],
  ['work the owner sent back and no begin since', { events: [begun(), ...worked(2), pushed(5), sentBack(6)] }, /^no begin and no round is recorded after the event sent_back of its work: begin 7301 again$/],
  ['work a tester failed, reopened with no begin since', { events: [begun(), ...worked(2), pushed(5), round(6), ...worked(7, 'a2'), sentBack(9, 'reopen')] }, /after the event reopen of its work/],
  ['the end of an agent with no outcome', { events: [begun(), started(3), { ...ended(4), outcome: undefined }] }, /^how its last agent a1 ended is not recorded: run launch 7301 --ended a1 </],
];

for (const [name, options, reason] of NOT_RECORDED) {
  test(`TC-next-action-flight-04 a row in In progress with ${name} goes to the Lead`, async () => {
    const run = await runFlight(options);
    assert.deepEqual(run.named, LEAD);
    assert.match(run.reason, reason);
  });
}

for (const since of [begun(7), round(7, 'owner')]) {
  test(`work sent back and a ${since.event} since names its author again`, async () => {
    assert.deepEqual((await runFlight({ events: [begun(), ...worked(2), pushed(5), sentBack(6), since] })).named, AUTHOR);
  });
}

test('the open run is read last though a clock set back named it before an older one', async () => {
  const older = [begun(), ...worked(2), pushed(5)];
  const run = await runFlight({ events: [round(6)], prepare: ({ model }) => plantOlderLog(model, older) });
  assert.deepEqual(run.named, AUTHOR);
});

test('an agent of a round that began before it is the hand-back the round answers, and its author is still to start', async () => {
  const run = await runFlight({ events: [begun(), launched(2), started(3), round(4), { ...ended(5), began: at(3, '').ts }] });
  assert.deepEqual(run.named, AUTHOR);
});
