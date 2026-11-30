import '../../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { appendFileSync } from 'node:fs';
import { afterEach, test } from 'node:test';
import { SESSION_SCHEMA, fakeService } from '../../../support/fake-service.mjs';
import { copyRun } from '../../support.mjs';
import { schemaFaults } from '../schema/check.mjs';
import { SESSION } from '../support.mjs';
import { r2, sent } from './support.mjs';

let service;

afterEach(() => service.close());

test('TC-session-end-figures-05 a model with no price leaves the cost of its figures null and the others as they were', async () => {
  service = await fakeService();

  const { body } = await sent(service, r2({ a8Model: 'claude-haiku-9' }), 'S2');

  assert.equal(body.cost, null);
  assert.equal(body.roles.ops.cost, null);
  assert.equal(body.models['claude-haiku-9'].cost, null);
  assert.equal(body.models['claude-sonnet-5-5'].cost, 0.045);
  assert.equal(body.tokens.total, 5000);
  assert.deepEqual(schemaFaults(body, SESSION_SCHEMA), []);
});

test('TC-session-end-figures-05 a session with no Lead transcript sends no totals and keeps its end, its events and its agents', async () => {
  service = await fakeService();

  const { body } = await sent(service, r2({ leadOfS2: false }), 'S2');

  assert.equal(body.lead_model ?? null, null);
  for (const key of ['tokens', 'cost', 'roles', 'models', 'lead_share']) assert.equal(key in body, false, key);
  assert.equal(body.ended_at, '2026-10-20T10:40:03.000Z');
  assert.equal(body.events.ready, 2);
  assert.deepEqual(body.agents.map((entry) => entry.id), ['a7', 'a8']);
  assert.deepEqual(schemaFaults(body, SESSION_SCHEMA), []);
});

test('TC-session-end-figures-06 a handoff reason of 250 characters is cut to 200 and the service takes the body', async () => {
  service = await fakeService();
  const basic = copyRun('basic');
  const reason = 'r'.repeat(250);
  appendFileSync(basic.journal.replace(/\.md$/, '.events.jsonl'), `${JSON.stringify({ ts: '2026-10-16T15:20:00.000Z', event: 'handoff', reason })}\n`);

  const { printed, body } = await sent(service, basic, SESSION);

  assert.equal(printed.ok, true);
  assert.equal(body.end_reason, 'r'.repeat(200));
  assert.deepEqual(schemaFaults(body, SESSION_SCHEMA), []);
  assert.equal(service.state.stored.length, 1);
});
