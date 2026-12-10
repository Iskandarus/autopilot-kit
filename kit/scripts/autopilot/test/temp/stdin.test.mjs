import '../support/temp.mjs';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { afterEach, test } from 'node:test';
import { comment } from '../../parallel/issues.mjs';
import { ensureStatuses } from '../../parallel/project.mjs';
import { replaceRunner } from '../../shell.mjs';

const ok = (stdout = '') => ({ ok: true, status: 0, timedOut: false, stdout, stderr: '' });

function recording(answer = () => ok()) {
  const calls = [];
  replaceRunner((command, args, options = {}) => {
    calls.push({ line: [command, ...args].join(' '), input: options.input });
    return answer(args);
  });
  return calls;
}

function boardWithTodoOnly(args) {
  if (args[1] === 'view') return ok(JSON.stringify({ id: 'PROJECT' }));
  if (args[1] === 'field-list') return ok(JSON.stringify({ fields: [{ name: 'Status', id: 'STATUS', options: [{ id: 'T', name: 'Todo' }] }] }));
  if (args[1] === 'item-list') return ok(JSON.stringify({ items: [] }));
  if (args[1] === 'graphql') return ok(JSON.stringify({ data: { rateLimit: { remaining: 5000, resetAt: '2026-11-05T12:00:00Z' }, node: { options: [{ id: 'T', name: 'Todo', color: 'GRAY', description: '' }], project: { id: 'PROJECT', items: { nodes: [{ id: 'ITEM-1', value: null }], pageInfo: { hasNextPage: false, endCursor: null } } } } } }));
  return ok();
}

afterEach(() => replaceRunner(null));

test('TC-tests-clean-temp-02 a comment goes to gh on stdin and writes no file', () => {
  const before = readdirSync(tmpdir());
  const calls = recording();

  comment('D:/repo', 7, 'text');

  assert.deepEqual(calls, [{ line: 'gh api --method POST repos/{owner}/{repo}/issues/7/comments --input -', input: '{"body":"text"}' }]);
  assert.deepEqual(readdirSync(tmpdir()), before);
});

test('TC-tests-clean-temp-02 a project GraphQL call goes to gh on stdin and writes no file', () => {
  const before = readdirSync(tmpdir());
  const calls = recording(boardWithTodoOnly);

  ensureStatuses('D:/repo');

  const queries = calls.filter((call) => call.line.startsWith('gh api graphql'));
  assert.equal(queries.length, 2);
  for (const { line, input } of queries) {
    assert.equal(line, 'gh api graphql --input -');
    const sent = JSON.parse(input);
    assert.match(sent.query, /^(query|mutation)\(/);
    assert.equal(typeof sent.variables, 'object');
  }
  assert.deepEqual(JSON.parse(queries[0].input).variables, { id: 'STATUS' });
  assert.deepEqual(readdirSync(tmpdir()), before);
});
