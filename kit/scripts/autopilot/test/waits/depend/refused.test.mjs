import { BODY, LINK, otherReads, READ_LINE, world, writes } from './support.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { steps } from '../../../skill.mjs';
import { readState } from '../../../parallel/waits/state.mjs';
import { replaceRunner } from '../../../shell.mjs';

const OUTSIDER = { author: 'outsider', association: 'NONE' };
const RELEASED = { ...OUTSIDER, labels: ['owner-released'], releasedAt: '2026-12-15T10:00:00Z' };
const UNTIL = ['--until', '2099-01-01T00:00:00Z'];

const HELD = [
  { name: 'an issue by an outsider', fields: OUTSIDER },
  { name: 'a released issue an outsider edited after the label', fields: { ...RELEASED, editor: 'outsider', editedAt: '2026-12-15T11:00:00Z' } },
];

for (const { name, fields } of HELD) {
  for (const args of [[LINK], UNTIL]) {
    test(`TC-outside-waits-record-04 depend with ${args[0]} refuses ${name}, writes nothing and asks no other repository`, async () => {
      const { github, context } = world(fields);

      const result = await steps.depend(context, ['7501', ...args]);

      assert.equal(result.ok, false);
      assert.match(result.reason, /Issue 7501 is held/);
      assert.equal(writes(github).length, 0);
      assert.equal(otherReads(github).length, 0);
      assert.equal(github.issues[7501].body, BODY);
    });
  }
}

test('a released issue nobody else edited since is written', async () => {
  const { github, context } = world(RELEASED);

  const result = await steps.depend(context, ['7501', LINK]);

  assert.equal(result.ok, true);
  assert.ok(github.issues[7501].body.includes(LINK));
});

const CASES = [
  { name: 'the address of a pull request', args: [LINK.replace('issues', 'pull')], reason: /not the address of a GitHub issue/ },
  { name: 'an address of another tracker', args: ['https://example.org/T-1'], reason: /not the address of a GitHub issue/ },
  { name: 'an issue number GitHub answers as a pull request', args: [LINK], elsewhere: { state: 'open', pull: true }, reason: /pull request/ },
  { name: 'a 404 on the other issue', args: [LINK], elsewhere: null, reason: /404/ },
  { name: 'a spent rate limit on the other issue', args: [LINK], failure: 'gh: API rate limit already exceeded (HTTP 403)', reason: /API rate limit/, retry: true },
  { name: 'an address together with --until', args: [LINK, ...UNTIL], reason: /one thing to wait for/ },
  { name: 'its own issue being a pull request', args: [LINK], fields: { pull: true }, reason: /7501 is a pull request/ },
  { name: 'its own issue being a pull request, with --until', args: UNTIL, fields: { pull: true }, reason: /7501 is a pull request/ },
];

for (const { name, args, fields, elsewhere, failure, reason, retry } of CASES) {
  test(`TC-outside-waits-record-04 depend refuses ${name} and writes nothing`, async () => {
    const { github, context } = world(fields, failure ? { restFailures: { [READ_LINE]: [failure] } } : {});
    if (elsewhere !== undefined) github.elsewhere = elsewhere ? { 'other-owner/other-repo#593': elsewhere } : {};

    const result = await steps.depend(context, ['7501', ...args]);

    assert.equal(result.ok, false);
    assert.match(result.reason, reason);
    assert.equal(result.retry, retry);
    assert.equal(writes(github).length, 0);
    assert.ok(otherReads(github).length <= 1);
    assert.equal(github.issues[7501].body, BODY);
  });
}

test('depend with a blocking issue and --until is refused and calls nothing', async () => {
  const { github, journal, context } = world();

  const result = await steps.depend(context, ['7501', '7500', ...UNTIL]);

  assert.equal(result.ok, false);
  assert.match(result.reason, /one thing to wait for/);
  assert.deepEqual(github.commands, []);
  assert.deepEqual(journal, []);
});

test('a held issue whose label event cannot be found is refused with no retry', async () => {
  const { context } = world({ ...OUTSIDER, labels: ['owner-released'], editor: 'outsider', editedAt: '2026-12-15T11:00:00Z' });

  const result = await steps.depend(context, ['7501', ...UNTIL]);

  assert.match(result.reason, /no event of that label/);
  assert.equal(result.retry, undefined);
});

const EVENTS_READ = 'gh api --method GET repos/{owner}/{repo}/issues/7501/events -F per_page=100 -F page=1';
const EDITED = { ...RELEASED, editor: 'outsider', editedAt: '2026-12-15T09:00:00Z' };

const HELD_UNREAD = [
  { name: 'last edit', fail: (github) => { github.rowsReadRefusal = 'gh: Bad Gateway (HTTP 502)'; }, reason: /its last edit could not be read/ },
  { name: 'time of the label', fail: (github) => { github.restFailures[EVENTS_READ] = ['gh: Bad Gateway (HTTP 502)']; }, reason: /the time of that label could not be read/ },
];

for (const { name, fail, reason } of HELD_UNREAD) {
  test(`depend refuses an issue held since the ${name} could not be read, with a later call to work`, async () => {
    const { github, context } = world(EDITED);
    fail(github);

    const result = await steps.depend(context, ['7501', LINK]);

    assert.equal(result.ok, false);
    assert.match(result.reason, reason);
    assert.equal(result.retry, true);
    assert.equal(writes(github).length, 0);
    assert.equal(otherReads(github).length, 0);
  });
}

for (const stdout of ['<html>Sign in to the network</html>', '', 'null', '[]']) {
  test(`depend refuses with a plain reason when its own issue is answered "${stdout}"`, async (t) => {
    const { github, context } = world();
    const answer = replaceRunner(null);
    replaceRunner((command, args, options) => (args.at(-1) === 'repos/{owner}/{repo}/issues/7501' ? { ok: true, status: 0, timedOut: false, stdout, stderr: '' } : answer(command, args, options)));
    t.after(() => replaceRunner(null));

    const result = await steps.depend(context, ['7501', LINK]);

    assert.deepEqual(result, { ok: false, retry: true, reason: 'GitHub answered no readable JSON for issue 7501, so nothing was written.' });
    assert.equal(writes(github).length, 0);
  });
}

const LOST = 'error connecting to api.github.com\ncheck your internet connection or https://githubstatus.com';
const PASSING = [
  { name: 'a lost connection on the other issue', read: READ_LINE, failure: LOST },
  { name: 'a lost connection on its own issue', read: 'gh api repos/{owner}/{repo}/issues/7501', failure: LOST },
];

for (const { name, read, failure } of PASSING) {
  test(`depend says a later call may work after ${name}`, async () => {
    const { github, context } = world({}, { restFailures: { [read]: [failure] } });

    const result = await steps.depend(context, ['7501', LINK]);

    assert.equal(result.ok, false);
    assert.equal(result.retry, true);
    assert.equal(writes(github).length, 0);
  });
}

for (const stdout of ['<html>Sign in to the network</html>', '', 'null']) {
  test(`readState of an answer "${stdout}" is unknown with a reason`, (t) => {
    const before = replaceRunner(() => ({ ok: true, status: 0, timedOut: false, stdout, stderr: '' }));
    t.after(() => replaceRunner(before));

    const read = readState(process.cwd(), { kind: 'by', issue: { owner: 'other-owner', repo: 'other-repo', number: 593 } });

    assert.equal(read.state, 'unknown');
    assert.match(read.why, /no readable JSON/);
    assert.equal(read.retry, true);
  });
}
