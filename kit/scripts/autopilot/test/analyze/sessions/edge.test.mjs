import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { OPUS, SONNET, analyzeSessions, limits, ready, start } from './support.mjs';

const A = 'aaaaaaaa-0000-4000-8000-00000000000a';
const B = 'bbbbbbbb-0000-4000-8000-00000000000b';
const WORK = [{ id: 'a1', messages: [{ model: SONNET, output: 1000 }] }];
const LEAD = [{ model: OPUS, output: 1000 }];

const rowOf = (spec) => analyzeSessions(spec).metrics.sessions;

test('TC-relay-lead-model-06 a session with nothing handed has null per-task figures and a count of 0', () => {
  const [row] = rowOf({ sessions: [{ id: A, lead: LEAD, agents: WORK }], events: [start(A, 0), limits(1, 10, 20), limits(30, 20, 30)] });

  assert.deepEqual([row.handed, row.leadShare5h, row.leadShare7d, row.rounds], [0, null, null, null]);
  assert.equal(row.leadModel, OPUS);
});

test('TC-relay-lead-model-06 fewer than two limits samples leave the shares null and the rest known', () => {
  const [row] = rowOf({ sessions: [{ id: A, lead: LEAD, agents: WORK }], events: [start(A, 0), ready(7401, 5), limits(1, 10, 20)] });

  assert.deepEqual([row.handed, row.leadShare5h, row.leadShare7d, row.rounds], [1, null, null, 0]);
});

test('TC-relay-lead-model-06 a session without its Lead transcript has no model and no shares, and stays in missingSessions', () => {
  const { metrics } = analyzeSessions({ sessions: [{ id: A, agents: WORK }], events: [start(A, 0), ready(7401, 5), limits(1, 10, 20), limits(30, 30, 40)] });

  const [row] = metrics.sessions;
  assert.deepEqual([row.leadModel, row.leadShare5h, row.leadShare7d, row.handed], [null, null, null, 1]);
  assert.deepEqual(metrics.missingSessions, [A]);
});

test('TC-relay-lead-model-06 a Lead on an unpriced model has null shares and the model is listed as unpriced', () => {
  const { metrics } = analyzeSessions({ sessions: [{ id: A, lead: [{ model: 'claude-unknown-9', output: 5 }], agents: WORK }], events: [start(A, 0), ready(7401, 5), limits(1, 10, 20), limits(30, 30, 40)] });

  const [row] = metrics.sessions;
  assert.deepEqual([row.leadModel, row.leadShare5h, row.leadShare7d], ['claude-unknown-9', null, null]);
  assert.deepEqual(metrics.unpriced, ['claude-unknown-9']);
});

test('TC-relay-lead-model-06 one session id in two session_start events is one row and its transcript counts once', () => {
  const events = [start(A, 0), ready(7401, 5), start(B, 10), start(A, 20), ready(7402, 25)];
  const sessions = [{ id: A, lead: LEAD }, { id: B, lead: LEAD }];

  const { metrics } = analyzeSessions({ sessions, events });

  assert.deepEqual(metrics.sessions.map((row) => [row.id, row.handed]), [[A, 2], [B, 0]]);
  assert.equal(metrics.roles.lead.tokens.output, 2000);
});

test('TC-relay-lead-model-06 a run with no session_start has no rows and nothing throws', () => {
  const { metrics, md } = analyzeSessions({ sessions: [], events: [ready(7401, 5), limits(1, 10, 20)] });

  assert.deepEqual(metrics.sessions, []);
  assert.doesNotMatch(md, /Per session/);
});

test('TC-relay-lead-model-06 the model of a session is the most frequent one among its Lead messages, a tie going to the name that sorts first', () => {
  const lead = [{ model: SONNET }, { model: OPUS }];

  const [row] = rowOf({ sessions: [{ id: A, lead }], events: [start(A, 0)] });

  assert.equal(row.leadModel, OPUS);
});
