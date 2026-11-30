import '../../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { SESSION_SCHEMA, fakeService } from '../../../support/fake-service.mjs';
import { schemaFaults } from '../schema/check.mjs';
import { r2, sent } from './support.mjs';

let service;

afterEach(() => service.close());

test('TC-session-end-figures-04 the body of S2 carries the figures of S2 and none of S1', async () => {
  service = await fakeService();

  const { body } = await sent(service, r2(), 'S2');

  assert.deepEqual(body.tokens, { input: 0, output: 5000, cache_write: 0, cache_read: 0, total: 5000 });
  assert.equal(body.cost, 0.11);
  assert.deepEqual(body.roles.lead, { tokens: { input: 0, output: 1000, cache_write: 0, cache_read: 0, total: 1000 }, cost: 0.05, share_5h: null, share_7d: 4.5, run_share: 0.204 });
  assert.deepEqual([body.roles.ops.tokens.total, body.roles.ops.cost, body.roles.ops.share_7d, body.roles.ops.run_share], [4000, 0.06, 5.5, 0.245]);
  assert.deepEqual(Object.keys(body.roles).sort(), ['lead', 'ops']);
  assert.deepEqual(Object.keys(body.models).sort(), ['claude-opus-5-5', 'claude-sonnet-5-5']);
  assert.deepEqual(body.models['claude-opus-5-5'], body.roles.lead);
  assert.deepEqual(body.models['claude-sonnet-5-5'], body.roles.ops);
  assert.equal(body.lead_share, 0.455);
  assert.equal(body.questions, 1);
  assert.deepEqual(body.events, { session_start: 1, limits: 2, begin: 1, ready: 2, ask: 1, handoff: 1 });
  assert.deepEqual(body.limit_samples, [{ at: '2026-10-20T10:01:02.000Z', used_5h: null, used_7d: 50 }, { at: '2026-10-20T10:30:02.000Z', used_5h: null, used_7d: 60 }]);
  assert.deepEqual(body.agents.map((entry) => entry.id), ['a7', 'a8']);
  assert.deepEqual(body.agents.map((entry) => entry.session), ['S2', 'S2']);
  assert.deepEqual(schemaFaults(body, SESSION_SCHEMA), []);
});

test('TC-session-end-figures-04 the body of S1 holds the figures of S1 and its own agent', async () => {
  service = await fakeService();

  const { body } = await sent(service, r2(), 'S1');

  assert.deepEqual([body.tokens.total, body.cost, body.questions], [9000, 0.135, 0]);
  assert.deepEqual(body.agents.map((entry) => entry.id), ['a5']);
  assert.deepEqual(schemaFaults(body, SESSION_SCHEMA), []);
});
