import '../../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { connect } from '../../../../service/api.mjs';
import { steps } from '../../../../skill.mjs';
import { fakeService } from '../../../support/fake-service.mjs';
import { relayHarness, sessionLayout, write } from '../../../relay/support.mjs';
import { copyRun } from '../../support.mjs';
import { SCHEMA_GET, SESSION_POST, reportRequests, sendRun } from '../support.mjs';

let service;

afterEach(() => service.close());

const DUPLICATES = [
  ['200 with duplicate true', [200, { session_id: 'S1', duplicate: true }]],
  ['201 with duplicate true and a message', [201, { duplicate: true, message_id: 702 }]],
];

for (const [name, second] of DUPLICATES) {
  test(`TC-session-data-send-06 a session sent twice reads the schema before each post, and a second answer of ${name} is a sent duplicate`, async () => {
    service = await fakeService({ sessionAnswers: [[201, { session_id: 'S1', duplicate: false, message_id: 701 }], second] });
    const run = copyRun('basic');

    const first = await sendRun(service, run);
    const again = await sendRun(service, run);

    assert.deepEqual(reportRequests(service), [SCHEMA_GET, SESSION_POST, SCHEMA_GET, SESSION_POST]);
    assert.equal(first.ok, true);
    assert.equal(first.sent, true);
    assert.equal('duplicate' in first, false);
    assert.equal(again.ok, true);
    assert.equal(again.sent, true);
    assert.equal(again.duplicate, true);
  });
}

test('TC-session-data-send-06 cleanup S1 on a duplicate answer clears the session', async () => {
  const harness = await relayHarness({ ids: [], sessions: [] });
  service = harness.service;
  write(sessionLayout(harness, 'S1'));
  writeFileSync(join(harness.runs, 'run-2026-10-18-1100.events.jsonl'), '{"ts":"2026-10-18T11:00:00.000Z","event":"session_start","session":"S1"}\n');
  service.state.sessionAnswers.push([200, { session_id: 'S1', duplicate: true }]);

  const result = await steps.cleanup({ root: harness.root, stateDir: harness.stateDir, service: connect({ url: service.url, token: service.token }) }, ['S1']);

  assert.equal(result.ok, true);
  assert.equal(result.cleared, true);
  assert.equal(service.state.sessions.length, 1);
});
