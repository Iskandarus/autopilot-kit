import '../../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SESSION_SCHEMA } from '../../../support/fake-service.mjs';
import { schemaFaults } from './check.mjs';

const VALID = { schema_version: 1, session_id: 'S1', project: 'owner/project', started_at: '2026-10-20T09:00:00.000Z', handed: 0, merged: 0, begun: 0, tasks: {}, run: { id: '2026-10-20', handed: 0, merged: 0 } };

test('the checker takes a body with only the required keys', () => {
  assert.deepEqual(schemaFaults(VALID, SESSION_SCHEMA), []);
});

test('the checker names a missing required key, an unknown key, a negative count and a bad time', () => {
  const body = { ...VALID, handed: -1, started_at: 'yesterday', extra: 1 };
  delete body.run;

  const faults = schemaFaults(body, SESSION_SCHEMA);

  assert.deepEqual(faults.map(({ field }) => field).sort(), ['extra', 'handed', 'run', 'started_at']);
});

test('the checker follows references and null branches into nested values', () => {
  const nested = { ...VALID, ended_at: null, cost: null, tokens: { input: 1, output: 1, cache_write: 0, cache_read: 0 }, end_reason: 'r'.repeat(201) };

  const faults = schemaFaults(nested, SESSION_SCHEMA);

  assert.deepEqual(faults.map(({ field }) => field).sort(), ['end_reason', 'tokens.total']);
});
