import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { closing, relayHarness, until } from '../support.mjs';

const LINE = JSON.stringify(closing('batch_done', 4));
const SUMMARY = 'Four tasks went to the owner.';

let harness;

afterEach(() => harness.service.close());

const result = (text) => `${JSON.stringify({ type: 'result', subtype: 'success', is_error: false, result: text })}\n`;

async function firstSession(results) {
  harness = await relayHarness({ ids: ['S1', 'S2'], sessions: [{ chunks: results.map(result) }, { closing: closing('nothing_left', 0) }] });
  const entries = [];
  const finished = harness.start({ batch: 2, log: (entry) => { entries.push(entry); } });
  await until(() => harness.counter.polls === 1, 'the relay waiting');
  harness.service.addEvent('stop', { data: { mode: 'graceful' } });
  assert.equal(await finished, 0);
  return { session: entries.find((entry) => entry.event === 'session' && entry.session === 'S1'), next: harness.calls()[1] };
}

test('TC-closing-line-anywhere-05 a result with the closing line, a blank line and a summary is the closing, not cut, and the relay goes on to the next prompt', async () => {
  const { session, next } = await firstSession([`${LINE}\n\n${SUMMARY}`]);

  assert.deepEqual(session.closing, closing('batch_done', 4));
  assert.equal(session.cut, null);
  assert.match(next.prompt, /continue from the journal/);
  assert.doesNotMatch(next.prompt, /recover|was cut/);
});

for (const [name, later] of [['empty', ''], ['a short reply', 'Already handled.']]) {
  test(`TC-closing-line-anywhere-05 a closing line in the first result still counts when the second result is ${name}`, async () => {
    const { session, next } = await firstSession([`${LINE}\n\n${SUMMARY}`, later]);

    assert.deepEqual(session.closing, closing('batch_done', 4));
    assert.equal(session.cut, null);
    assert.match(next.prompt, /continue from the journal/);
  });
}
