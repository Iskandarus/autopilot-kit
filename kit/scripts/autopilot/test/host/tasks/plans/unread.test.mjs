import { AGREED, FORBIDDEN, THREE, commentsOf, notCounted, planHost, waitsForPlan } from './support.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { wrapRunner } from '../../../../shell.mjs';

const UNREAD = 'whether it is in a plan the owner agreed could not be read: ';
const issueRead = (number) => `gh api repos/{owner}/{repo}/issues/${number}`;

test('TC-host-waits-for-plans-04 a task whose plan cannot be read is in neither list and named in one warning', async () => {
  const { ask } = await planHost({ tasks: THREE, agreed: AGREED, proposed: [620], restFailures: { [commentsOf(500)]: FORBIDDEN } });

  const { answer } = await ask();

  assert.equal(answer.ok, true);
  assert.deepEqual([answer.takeable, answer.waiting], [[601], [waitsForPlan(621, 620)]]);
  assert.equal(answer.warnings.length, 1);
  assert.ok(answer.warnings[0].startsWith('issue 501 is not counted as a task that can be taken: '));
  assert.match(answer.warnings[0], /whether it is in a plan the owner agreed could not be read: .*Forbidden/);
});

test('each task whose plan cannot be read is named with the reason of its own plan', async () => {
  const tasks = [[501, { parent: 500 }], [502, { parent: 500 }], [511, { parent: 510 }], [601, {}]];
  const { ask } = await planHost({ tasks, agreed: { 500: [501, 502], 510: [511] }, restFailures: { [commentsOf(500)]: FORBIDDEN, [issueRead(510)]: ['gh: Not Found (HTTP 404)'] } });

  const { answer } = await ask();

  assert.deepEqual([answer.takeable, answer.waiting, answer.warnings.length], [[601], [], 3]);
  for (const [at, issue, why] of [[0, 501, 'HTTP 403'], [1, 502, 'HTTP 403'], [2, 511, 'HTTP 404']]) {
    assert.ok(answer.warnings[at].startsWith(notCounted(issue, UNREAD)), answer.warnings[at]);
    assert.ok(answer.warnings[at].includes(why), answer.warnings[at]);
  }
});

test('with branches git cannot list no task is taken for one that can be', async () => {
  const { ask } = await planHost({ tasks: [[601, {}], [602, {}]] });
  const unwrap = wrapRunner((next, command, args, options) => (args[0] === 'for-each-ref' ? { ok: false, status: 128, timedOut: false, stdout: '', stderr: 'fatal: no refs\n' } : next(command, args, options)));
  try {
    const { answer } = await ask();
    assert.deepEqual([answer.takeable, answer.waiting], [[], []]);
    assert.deepEqual(answer.warnings, [601, 602].map((issue) => notCounted(issue, `${UNREAD}the branches cannot be read: fatal: no refs`)));
  } finally {
    unwrap();
  }
});

test('a plan that is read again after a refusal answers as before it', async () => {
  const { ask, github } = await planHost({ tasks: [[501, { parent: 500 }]], agreed: AGREED });
  const { answer: before } = await ask();
  github.restFailures[commentsOf(500)] = [...FORBIDDEN];
  assert.deepEqual((await ask()).answer.takeable, []);
  delete github.restFailures[commentsOf(500)];

  assert.deepEqual((await ask()).answer, before);
});
