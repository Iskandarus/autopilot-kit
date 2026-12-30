import { NEXT_ON, NO_PLAN, marksOf, numbersOf, planWorld, rowOf } from './support.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { wrapRunner } from '../../../shell.mjs';
import { COMMENTS_READ } from '../../owner/plan/gate/support.mjs';

const FIRST = [501, 502, 503, 504];
const SECOND = [511, 512, 513, 514];
const under = (parent, numbers) => numbers.map((number) => [number, { parent }]);
const EIGHT = { tasks: [...under(500, FIRST), ...under(510, SECOND)], agreed: { 500: FIRST, 510: SECOND.slice(0, 3) } };
const FORBIDDEN = Array(10).fill('gh: Forbidden (HTTP 403)');
const issueRead = (number) => `gh api repos/{owner}/{repo}/issues/${number}`;
const commentsRead = (number) => COMMENTS_READ.replace('/500/', `/${number}/`);

async function readsOf(options) {
  const world = await planWorld(options);
  const answer = await world.next();
  return { answer, reads: world.github.commands.filter((line) => line.startsWith('gh ')) };
}

/** The reads of `more` that `fewer` has not, each as often as it is there beyond them. */
function beyond(more, fewer) {
  const left = [...fewer];
  return more.filter((line) => {
    const at = left.indexOf(line);
    if (at !== -1) left.splice(at, 1);
    return at === -1;
  });
}

test('TC-plan-marks-in-next-06 eight rows under two parents add one read of the account and, for each parent, one of its issue and one of its comments', async () => {
  const on = await readsOf(EIGHT);
  const off = await readsOf({ ...EIGHT, merges: false });

  assert.deepEqual(beyond(on.reads, off.reads).toSorted(), ['gh api user', issueRead(500), issueRead(510), commentsRead(500), commentsRead(510)].toSorted());
  assert.deepEqual(beyond(off.reads, on.reads), []);
  assert.deepEqual(on.answer.toPlan, [{ issue: 514, code: 'notInPlan', parent: 510 }]);
  assert.equal('toPlan' in off.answer, false);
  assert.ok(Object.values(marksOf(off.answer)).every((mark) => mark === undefined));
});

test('TC-plan-marks-in-next-06 rows with no parent add no read, and merges off give neither unplanned nor toPlan', async () => {
  const alone = { tasks: [[601, {}], [602, {}]] };
  const on = await readsOf(alone);
  const off = await readsOf({ ...alone, merges: false });

  assert.deepEqual(on.reads, off.reads);
  assert.deepEqual(marksOf(on.answer), { 601: NO_PLAN, 602: NO_PLAN });
  assert.deepEqual([marksOf(off.answer), 'toPlan' in off.answer], [{ 601: undefined, 602: undefined }, false]);
});

const OUTSIDER = { status: 'Blocked', author: 'outsider', association: 'NONE' };
const readsOfAccount = (reads) => reads.filter((line) => line === 'gh api user').length;

test('the account is read for a Blocked row only when its author is outside and it would get a mark, and once in all', async () => {
  const blockers = Object.fromEntries([601, 602].map((number) => [number, [[8199, 'open']]]));
  const own = await readsOf({ tasks: [[601, { status: 'Blocked' }], [602, { ...OUTSIDER, labels: ['reopened'] }]], blockers });
  const outside = await readsOf({ tasks: [[601, OUTSIDER], [602, OUTSIDER]], blockers });
  const underParents = await readsOf({ ...EIGHT, tasks: [...EIGHT.tasks, [601, OUTSIDER], [602, { ...OUTSIDER, parent: 500 }]], blockers });

  assert.deepEqual([own, outside, underParents].map(({ reads }) => readsOfAccount(reads)), [0, 1, 1]);
  assert.deepEqual(marksOf(own.answer), { 601: NO_PLAN, 602: undefined });
  assert.deepEqual(marksOf(outside.answer), { 601: undefined, 602: undefined });
  assert.deepEqual(underParents.answer.toPlan, [{ issue: 514, code: 'notInPlan', parent: 510 }]);
});

test('an outside author in Todo and the plans of the other rows share one read of the account', async () => {
  const { answer, reads } = await readsOf({ ...EIGHT, tasks: [...EIGHT.tasks, [601, { ...OUTSIDER, status: 'Todo' }]] });

  assert.equal(readsOfAccount(reads), 1);
  assert.deepEqual(numbersOf(answer.held), [601]);
});

test('a Blocked row of an outside author whose plan cannot be read is held and not named as unread', async () => {
  const { answer } = await readsOf({ tasks: [[501, { parent: 500 }], [601, { ...OUTSIDER, parent: 500 }]], blockers: { 601: [[8199, 'open']] }, restFailures: { [COMMENTS_READ]: FORBIDDEN } });

  assert.deepEqual(marksOf(answer), { 501: { code: 'unread' }, 601: undefined });
  assert.match(answer.warning, /whether 501 is in a plan/);
});

test('TC-plan-marks-in-next-06 with the comments of 500 refused 501 is unread, named in the warning and left to the Lead', async () => {
  const { answer } = await readsOf({ flow: NEXT_ON, tasks: [...under(500, [501]), [601, {}]], agreed: { 500: [501, 502] }, restFailures: { [COMMENTS_READ]: FORBIDDEN } });

  assert.deepEqual(rowOf(answer, 501).unplanned, { code: 'unread' });
  assert.deepEqual(numbersOf(answer.toPlan), [601]);
  assert.match(answer.warning, /\b501\b.*Forbidden/);
  assert.deepEqual([rowOf(answer, 501).action.name, rowOf(answer, 501).action.by], ['lead', 'lead']);
});

test('a refused read of a parent is made once for all its rows, which one warning names', async () => {
  const { answer, reads } = await readsOf({ tasks: under(500, FIRST), agreed: { 500: FIRST }, restFailures: { [issueRead(500)]: ['gh: Not Found (HTTP 404)'] } });

  assert.equal(reads.filter((line) => line === issueRead(500)).length, 1);
  assert.ok(Object.values(marksOf(answer)).every(({ code }) => code === 'unread'));
  assert.match(answer.warning, /^whether 501, 502, 503, 504 are in a plan the owner agreed could not be read: .*404/);
});

test('with the batched read of the rows refused every row is unread and nothing more is asked', async () => {
  const refused = { ...EIGHT, rowsReadRefusal: 'gh: refused by the test' };
  const on = await readsOf(refused);
  const off = await readsOf({ ...refused, merges: false });

  assert.deepEqual(on.reads, off.reads);
  assert.ok(Object.values(marksOf(on.answer)).every((mark) => mark?.code === 'unread'));
  assert.equal('toPlan' in on.answer, false);
});

test('a parent lost in a batched read that came with an error is read alone, never taken for none', async () => {
  const { answer } = await readsOf({ tasks: [[501, { parent: 500, nulled: ['parent'] }], [502, { parent: 500 }]], agreed: { 500: [501, 502] } });

  assert.deepEqual([marksOf(answer), answer.warning, 'toPlan' in answer], [{ 501: undefined, 502: undefined }, null, false]);
});

test('branches git cannot list leave every row unread', async () => {
  const world = await planWorld({ tasks: [[601, {}], [602, {}]] });
  const unwrap = wrapRunner((next, command, args, options) => (args[0] === 'for-each-ref' ? { ok: false, status: 128, timedOut: false, stdout: '', stderr: 'fatal: no refs\n' } : next(command, args, options)));
  try {
    const answer = await world.next();
    assert.deepEqual(marksOf(answer), { 601: { code: 'unread' }, 602: { code: 'unread' } });
    assert.match(answer.warning, /whether 601, 602 are in a plan .*fatal: no refs/);
  } finally {
    unwrap();
  }
});
