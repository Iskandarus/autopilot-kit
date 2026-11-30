import '../../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { afterEach, test } from 'node:test';
import { fakeService } from '../../../support/fake-service.mjs';
import { SESSION_POST, reportRequests, sendByCommand } from '../support.mjs';

const GOLDEN = JSON.parse(readFileSync(new URL('../../fixtures/session-body-basic.json', import.meta.url), 'utf8'));

let service;

afterEach(() => service.close());

test('TC-analyze-from-service-06 the relay call sends the same body as before and prints no html key, and no html file is written', async () => {
  service = await fakeService();

  const { printed, journal } = await sendByCommand(service);

  assert.deepEqual(Object.keys(printed).sort(), ['md', 'metrics', 'ok', 'sent']);
  assert.deepEqual([printed.ok, printed.sent], [true, true]);
  assert.deepEqual(readdirSync(dirname(journal)).filter((name) => name.endsWith('.html')), []);
  assert.deepEqual(reportRequests(service).filter((request) => request === SESSION_POST), [SESSION_POST]);
  assert.deepEqual(service.state.sessions[0].body, GOLDEN);
});

test('TC-session-task-figures-06 the golden body holds the figures of each task and the rest of it as before', async () => {
  service = await fakeService();

  await sendByCommand(service);

  const { tasks, tokens, rounds, run } = service.state.sessions[0].body;
  assert.deepEqual([tasks['7401'].cost, tasks['7401'].questions, tasks['7401'].agents, tasks['7401'].wake_ups, tasks['7401'].pr, tasks['7401'].outcome, tasks['7401'].sent_back], [0.042, 0, 1, 0, 55, 'merged', 0]);
  assert.deepEqual([tasks['7402'].cost, tasks['7402'].questions, tasks['7402'].agents, tasks['7402'].wake_ups, tasks['7402'].pr, tasks['7402'].outcome, tasks['7402'].sent_back], [null, 0, 0, 0, 56, 'waiting', 0]);
  assert.deepEqual([tasks['7401'].tokens.total, tasks['7401'].rounds, tasks['7401'].share_5h, tasks['7401'].run_share, tokens.total, rounds], [27000, 1, 6.8, 0.375, 40500, 0.5]);
  assert.deepEqual(service.state.sessions[0].body, GOLDEN);
  assert.equal(run.merged, 1);
});
