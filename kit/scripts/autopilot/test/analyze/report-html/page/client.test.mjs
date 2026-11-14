import '../../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { agentsView, sessionOfHash, sessionsView } from '../../../../analyze/html/client/model.mjs';
import { text as ru } from '../../../../service/texts.mjs';
import { A, B, C, build, fixture } from '../support.mjs';

const ROWS = [
  { id: 'k1', role: 'ops', tokens: 50000, share: 0.3, requests: 5, task: '7401' },
  { id: 'k2', role: 'qa', tokens: 9000, share: 0.1, requests: 3, task: '7402' },
  { id: 'z0', role: 'ops', tokens: 0, share: 0, requests: 0, task: '7403' },
];
const ids = (rows) => rows.map((row) => row.id);

test('TC-run-report-glance-09 the agents filter by role, search and sort, ties keep the id order, no options give all', () => {
  assert.deepEqual(ids(agentsView(ROWS, { role: 'ops' })), ['k1', 'z0']);
  assert.deepEqual(ids(agentsView(ROWS, { sort: 'tokens', dir: 'desc' })), ['k1', 'k2', 'z0']);
  assert.deepEqual(ids(agentsView(ROWS, { sort: 'tokens', dir: 'asc' })), ['z0', 'k2', 'k1']);
  assert.deepEqual(ids(agentsView(ROWS, { query: 'k2' })), ['k2']);
  assert.deepEqual(ids(agentsView(ROWS, { query: '7401' })), ['k1']);
  assert.deepEqual(ids(agentsView(ROWS)), ['k1', 'k2', 'z0']);
  const ties = [{ id: 'b', tokens: 1 }, { id: 'a', tokens: 1 }];
  assert.deepEqual(ids(agentsView(ties, { sort: 'tokens' })), ['a', 'b']);
});

test('TC-run-report-glance-09 a query with no match gives nothing and the page holds the Russian no-data text for the script to show', () => {
  assert.deepEqual(agentsView(ROWS, { query: 'nothing here' }), []);
  assert.ok(build().includes(`<p class="agents-empty" hidden>${ru('reportNoData')}</p>`));
  assert.ok(build(fixture({ agentContexts: [] })).includes(`<p class="agents-empty">${ru('reportNoData')}</p>`));
});

test('TC-run-report-glance-09 only the sessions that handed are kept, and a hash names the session to open', () => {
  const sessions = [{ id: C, handed: 1 }, { id: B, handed: 0 }, { id: A, handed: 1 }];

  assert.deepEqual(ids(sessionsView(sessions, { onlyHanded: true })), [C, A]);
  assert.deepEqual(ids(sessionsView(sessions)), [C, B, A]);
  assert.equal(sessionOfHash('#s-cccccccc'), 's-cccccccc');
  assert.equal(sessionOfHash('#t-7401'), null);
  assert.equal(sessionOfHash(''), null);
});
