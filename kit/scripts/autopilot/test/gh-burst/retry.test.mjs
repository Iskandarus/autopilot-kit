import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { gh, replaceRunner, run, runAsync } from '../../shell.mjs';
import { answering, arrange, refusing } from './support.mjs';

const READ = ['project', 'item-list', '7', '--format', 'json'];
const GRAPHQL_READ = ['api', 'graphql', '-f', 'query=query { viewer { login } }'];
const NOT_BURST_TEXT = 'rate limit guard\tfail\t1m';
const BURSTS = ['GraphQL: API rate limit already exceeded for user ID 1.', 'API rate limit exceeded', 'You have exceeded a secondary rate limit', 'was submitted too quickly'];
const PAUSES = [60000, 120000];

let restore = () => {};
afterEach(() => {
  restore();
  restore = () => {};
});

const setup = (answers) => {
  const fixture = arrange(answers);
  restore = fixture.restore;
  return fixture;
};

for (const text of BURSTS) {
  for (const args of [READ, GRAPHQL_READ]) {
    test(`TC-gh-burst-retry-01 a read refused with "${text}" twice answers the third try (${args[0]} ${args[1]})`, () => {
      const { calls, pauses } = setup([refusing(text), refusing(text), answering('rows')]);
      const result = run('gh', args);

      assert.equal(result.ok, true);
      assert.equal(result.stdout, 'rows');
      assert.equal(calls.length, 3);
      assert.deepEqual(pauses, PAUSES);
    });
  }
}

test('TC-gh-burst-retry-02 a read refused on every try stops at 3 tries and says so', () => {
  const { calls, pauses } = setup([refusing('GraphQL: API rate limit already exceeded')]);
  const result = run('gh', READ);

  assert.equal(result.ok, false);
  assert.equal(calls.length, 3);
  assert.deepEqual(pauses, PAUSES);
  assert.match(result.stderr, /API rate limit already exceeded/);
  assert.match(result.stderr, /tried 3 times/);
});

test('TC-gh-burst-retry-02 the error of gh() names the 3 tries', () => {
  setup([refusing('GraphQL: API rate limit already exceeded')]);

  assert.throws(() => gh(READ), /already exceeded.*tried 3 times/);
});

for (const text of ['GraphQL: Could not resolve to a Repository', 'HTTP 404: Not Found', '']) {
  test(`TC-gh-burst-retry-03 a failure "${text}" that is no refusal answers at once`, () => {
    const { calls, pauses } = setup([refusing(text)]);
    const result = run('gh', READ);

    assert.equal(result.ok, false);
    assert.equal(result.stderr, text);
    assert.equal(calls.length, 1);
    assert.deepEqual(pauses, []);
  });
}

test('TC-gh-burst-retry-03 a failed read whose output only names a check "rate limit guard" answers at once', () => {
  const { calls, pauses } = setup([{ ...refusing('Some checks were not successful'), stdout: NOT_BURST_TEXT }]);
  const result = run('gh', ['pr', 'checks', '5']);

  assert.equal(result.ok, false);
  assert.doesNotMatch(result.stderr, /tried 3 times/);
  assert.equal(calls.length, 1);
  assert.deepEqual(pauses, []);
});

const NOT_REPEATED = [
  ['issue', 'comment', '5', '--body', 'x'],
  ['issue', 'create', '--title', 't'],
  ['pr', 'create', '--title', 't'],
  ['pr', 'comment', '5', '--body', 'x'],
  ['api', '-X', 'POST', 'repos/o/r/issues/5/comments'],
  ['api', '--method=POST', 'repos/o/r/issues/5/comments'],
  ['api', '--method', 'POST', 'repos/o/r/issues/5/comments'],
  ['api', '-XPOST', 'repos/o/r/issues/5/comments'],
  ['api', 'repos/o/r/issues/5/comments', '-f', 'body=x'],
  ['api', 'repos/o/r/issues/5/comments', '-fbody=x'],
  ['api', 'repos/o/r/issues/5/comments', '--raw-field', 'body=x'],
  ['pr', 'merge', '5', '--squash'],
  ['pr', 'review', '5', '--approve'],
  ['release', 'create', 'v1'],
  ['workflow', 'run', 'ci.yml'],
  ['api', 'graphql', '-f', 'query=mutation { addComment(input: {}) { clientMutationId } }'],
];

for (const args of NOT_REPEATED) {
  test(`TC-gh-burst-retry-04 a write that is not the same on a repeat is tried once (${args.slice(0, 4).join(' ')})`, () => {
    const { calls, pauses } = setup([refusing('was submitted too quickly')]);
    const result = run('gh', args);

    assert.equal(result.ok, false);
    assert.equal(result.stderr, 'was submitted too quickly');
    assert.equal(calls.length, 1);
    assert.deepEqual(pauses, []);
  });
}

test('TC-gh-burst-retry-04 a mutation sent on stdin is tried once and a query on stdin is retried', () => {
  const mutation = setup([refusing('was submitted too quickly')]);
  const refused = run('gh', ['api', 'graphql', '--input', '-'], { input: JSON.stringify({ query: 'mutation { addComment(input: {}) { clientMutationId } }' }) });

  assert.equal(refused.ok, false);
  assert.equal(mutation.calls.length, 1);
  assert.deepEqual(mutation.pauses, []);
  restore();

  const query = setup([refusing('was submitted too quickly'), answering('data')]);
  const answered = run('gh', ['api', 'graphql', '--input', '-'], { input: JSON.stringify({ query: 'query { viewer { login } }' }) });

  assert.equal(answered.ok, true);
  assert.equal(query.calls.length, 2);
  assert.deepEqual(query.pauses, [60000]);
});

const REPEATED = [
  ['issue', 'reopen', '5'],
  ['pr', 'checks', '5'],
  ['api', 'repos/o/r/issues/5', '--jq', '.id'],
  ['api', '-X', 'GET', 'repos/o/r/issues/5'],
  ['project', 'item-edit', '--id', 'x', '--field-id', 'f', '--single-select-option-id', 'o'],
  ['project', 'item-add', '7', '--url', 'u'],
  ['issue', 'edit', '5', '--title', 't'],
  ['issue', 'edit', '5', '--add-label', 'l'],
  ['issue', 'edit', '5', '--remove-label', 'l'],
  ['issue', 'close', '5'],
];

for (const args of REPEATED) {
  test(`TC-gh-burst-retry-04 a write that is the same on a repeat is retried (${args.slice(0, 4).join(' ')})`, () => {
    const { calls, pauses } = setup([refusing('was submitted too quickly'), answering('done')]);
    const result = run('gh', args);

    assert.equal(result.ok, true);
    assert.equal(calls.length, 2);
    assert.deepEqual(pauses, [60000]);
  });
}

test('TC-gh-burst-retry-05 the async path and gh() pause once on a fake clock and git is run once', async () => {
  const asynchronous = setup([refusing('API rate limit exceeded'), answering('ok')]);
  const result = await runAsync('gh', READ);

  assert.equal(result.stdout, 'ok');
  assert.equal(asynchronous.calls.length, 2);
  assert.deepEqual(asynchronous.pauses, [60000]);
  restore();

  const wrapped = setup([refusing('API rate limit exceeded'), answering('out\n')]);
  assert.equal(gh(READ), 'out');
  assert.deepEqual(wrapped.pauses, [60000]);
  restore();

  const git = setup([refusing('API rate limit exceeded')]);
  assert.equal((await runAsync('git', ['status'])).ok, false);
  assert.equal(run('git', ['status']).ok, false);
  assert.equal(git.calls.length, 2);
  assert.deepEqual(git.pauses, []);
});

test('TC-gh-burst-retry-07 after a call used all its tries the next read of the process answers at once', () => {
  const { calls, pauses } = setup([refusing('API rate limit already exceeded')]);
  const first = run('gh', READ);
  const second = run('gh', READ);

  assert.equal(first.ok, false);
  assert.equal(second.ok, false);
  assert.equal(calls.length, 4);
  assert.deepEqual(pauses, PAUSES);
  assert.equal(pauses.reduce((sum, ms) => sum + ms, 0), 180000);
});

test('a fake runner without a clock never waits for real', () => {
  const previous = replaceRunner(() => refusing('API rate limit exceeded'));
  restore = () => replaceRunner(previous);
  const result = run('gh', READ);

  assert.match(result.stderr, /tried 3 times/);
});
