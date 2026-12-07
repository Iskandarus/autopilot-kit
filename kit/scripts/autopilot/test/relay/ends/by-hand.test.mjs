import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { NOTHING_HANDED } from '../../../relay/owner.mjs';
import { connect } from '../../../service/api.mjs';
import { STOPPED_BY_OWNER, stopped } from '../../support/notices.mjs';
import { drive } from '../interactive/fake-window.mjs';
import { IDS, bridgeSession, closedByHand, costState, endsRelay, exitsWith, fileHistory, lastPrompt, notices, promptOf, sessionLine, stoppedAtOpen } from './support.mjs';
import { CASE_TIMEOUT_MS } from '../wait/wait.mjs';

const [FIRST, SECOND, THIRD, FOURTH] = IDS;

let current = null;

afterEach(() => current?.harness.service.close());

const ENDS = [
  ['the X', 129, [costState(), lastPrompt(), costState()]],
  ['/exit', 0, [fileHistory(), lastPrompt(), costState()]],
  ['Ctrl+C twice', 0, [bridgeSession(), costState(), lastPrompt(), costState()]],
  ['an exit 0 with no cost-state', 0, []],
];

for (const [end, code, tail] of ENDS) {
  test(`TC-relay-session-ends-01 a window ended by hand (${end}) is cut, reported and cleared, tells the owner once and opens nothing until a note, then recovers`, { timeout: CASE_TIMEOUT_MS }, async () => {
    current = await endsRelay([exitsWith(code, tail), stoppedAtOpen]);
    const { harness, logged } = current;
    const why = `it was ended by hand in its window (exit ${code})`;

    const running = drive(harness.sessionClock, current.start());
    await harness.pollOrEnd(running);

    const line = sessionLine(logged, FIRST);
    assert.equal(line.cut, why);
    assert.equal(line.code, code);
    assert.equal(line.handedOver, 0);
    assert.equal(harness.host.opened.length, 1);
    assert.equal(harness.host.opened[0].ends, 1);
    assert.deepEqual(notices(harness), [closedByHand(why)]);
    const steps = harness.order.filter((entry) => /^(session|report|cleared|waiting) /.test(entry)).map((entry) => entry.replace(/^report .*/, 'report'));
    assert.deepEqual(steps, [`session ${FIRST}`, 'report', `cleared ${FIRST}`, `waiting ${FIRST}`]);
    assert.deepEqual(logged.find((entry) => entry.event === 'waiting'), { event: 'waiting', reason: 'ended_by_hand', session: FIRST });
    assert.match(current.printed[1], new RegExp(`^== session 1 ended after 0 min \\| none \\| cut: ${why.replace(/[()]/g, '\\$&')}; waiting for the owner ==$`));

    harness.service.addEvent('note', { data: { text: 'go on' } });

    assert.equal(await running, 0);
    assert.equal(harness.host.opened.length, 2);
    assert.equal(harness.host.opened[1].title, `example-project relay 2 recover ${SECOND.slice(0, 8)}`);
    assert.match(promptOf(harness, SECOND), new RegExp(`\\nThe last session was cut: ${why.replace(/[()]/g, '\\$&')}\\.\\n`));
    assert.deepEqual(notices(harness), [closedByHand(why), STOPPED_BY_OWNER]);
  });
}

test('TC-relay-session-ends-01 a service that does not answer when the window is closed by hand is asked again, so an older event does not start the next session', { timeout: CASE_TIMEOUT_MS }, async () => {
  let older = null;
  const oldNote = (current) => ({ ...exitsWith(129, [costState(), lastPrompt(), costState()]), onOpen: () => { older = current().service.addEvent('note', { data: { text: 'older' } }); } });
  current = await endsRelay([oldNote, stoppedAtOpen]);
  const { harness } = current;
  const client = connect({ url: harness.service.url, token: harness.service.token });
  let failures = 0;
  const polls = [];
  let firstPoll;
  const polled = new Promise((resolve) => { firstPoll = resolve; });
  const service = {
    ...client,
    pendingEvents: async () => {
      if (failures === 0) return client.pendingEvents();
      failures -= 1;
      throw new Error('the service did not answer');
    },
    events: (query = {}) => {
      if ((query.wait ?? 0) > 0) { polls.push(query.after); firstPoll(); }
      return client.events(query);
    },
  };
  const log = (entry) => { if (entry.event === 'cleared' && entry.session === FIRST) failures = 2; };

  const running = drive(harness.sessionClock, current.start({ service, log }));
  await Promise.race([polled, running.then(() => { throw new Error('The relay ended before its owner poll.'); })]);
  assert.equal(failures, 0);
  assert.deepEqual(polls, [older.id]);
  assert.equal(harness.host.opened.length, 1);
  harness.service.addEvent('note', { data: { text: 'go on' } });

  assert.equal(await running, 0);
  assert.equal(harness.host.opened.length, 2);
});

test('TC-relay-session-ends-01 a session ended by hand leaves the count of sessions that handed nothing as it was', { timeout: CASE_TIMEOUT_MS }, async () => {
  current = await endsRelay([exitsWith(1, []), exitsWith(1, []), exitsWith(129, [costState(), lastPrompt(), costState()]), exitsWith(1, [])]);
  const { harness, logged } = current;

  const running = drive(harness.sessionClock, current.start());
  await harness.pollOrEnd(running);
  assert.equal(harness.host.opened.length, 3);
  harness.service.addEvent('note', { data: { text: 'go on' } });

  assert.equal(await running, 0);
  assert.equal(harness.host.opened.length, 4);
  assert.deepEqual([FIRST, SECOND, THIRD, FOURTH].map((id) => sessionLine(logged, id).cut), [
    'it exited with code 1 without its closing line',
    'it exited with code 1 without its closing line',
    'it was ended by hand in its window (exit 129)',
    'it exited with code 1 without its closing line',
  ]);
  assert.deepEqual(notices(harness), [closedByHand('it was ended by hand in its window (exit 129)'), stopped(NOTHING_HANDED)]);
});
