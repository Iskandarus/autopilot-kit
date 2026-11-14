import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { closing, relayHarness, until } from '../support.mjs';

let harness;

afterEach(() => harness.service.close());

async function runWithLaterResult(laterResults) {
  harness = await relayHarness({
    ids: ['S1', 'S2'],
    sessions: [{ closing: closing('batch_done', 0), laterResults }, { closing: closing('nothing_left', 0) }],
  });
  const entries = [];
  const finished = harness.start({ batch: 2, log: (entry) => { entries.push(entry); } });
  await until(() => harness.counter.polls === 1, 'the relay waiting');
  harness.service.addEvent('stop', { data: { mode: 'graceful' } });
  assert.equal(await finished, 0);
  return { session: entries.find((entry) => entry.event === 'session'), next: harness.calls()[1] };
}

for (const [name, laterResults] of [['empty', ['']], ['a short reply', ['Already handled.']]]) {
  test(`TC-relay-idle-cut-07 the closing line counts when a later result of a second wake-up is ${name}`, async () => {
    const { session, next } = await runWithLaterResult(laterResults);
    assert.equal(session.cut, null);
    assert.match(next.prompt, /continue from the journal/);
    assert.doesNotMatch(next.prompt, /recover|was cut/);
  });
}
