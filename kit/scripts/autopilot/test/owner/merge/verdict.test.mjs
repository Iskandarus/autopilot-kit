import './support.mjs';
import { afterEach, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { replaceRunner } from '../../../shell.mjs';
import { steps } from '../../../skill.mjs';
import { reviewOf } from '../../../owner/merge/review.mjs';
import { gitIn } from '../../clean/support.mjs';
import { BRANCH, DIFFERS, PR, pullRequest } from './support.mjs';

const USAGE = 'Usage: verdict <pr> pass|fail <head> [--ux-report <file>]';

let it;
const verdict = (...args) => steps.verdict(it.repos.context, args.map(String));
const headNow = () => it.github.pulls[PR].head;

beforeEach(() => { it = pullRequest(); });
afterEach(() => replaceRunner(null));

let moves = 0;
const moveMain = () => {
  moves += 1;
  const { root } = it.repos;
  gitIn(root, 'checkout', '-q', 'main');
  it.write('other.txt', `newer main ${moves}\n`);
  it.advanceOrigin(it.commit('Move main'));
  gitIn(root, 'checkout', '-q', BRANCH);
};

const rebasedOnNewerMain = () => {
  moveMain();
  gitIn(it.repos.root, 'rebase', '-q', 'main');
  return gitIn(it.repos.root, 'rev-parse', 'HEAD');
};

test('TC-review-verdict-01 verdict pass H posts one comment with the head and the patch id of base..H and answers them', async () => {
  const head = headNow();

  const result = await verdict(PR, 'pass', head);

  assert.deepEqual(result, { ok: true, head, patch: it.patchOf(head) });
  assert.equal(it.posted().length, 1);
  assert.equal(it.posted()[0].body, `Review verdict: pass\nHead: ${head}\nPatch: ${result.patch}\nBy: reviewer`);
});

test('TC-review-verdict-02 a pass counts for the rebased head with the same diff and no longer once one more line changes', async () => {
  await verdict(PR, 'pass', headNow());
  assert.equal(reviewOf(it.repos.root, PR).reviewed, true);

  it.headIs(rebasedOnNewerMain());
  assert.deepEqual(reviewOf(it.repos.root, PR), { reviewed: true, verdict: 'pass', reason: null });

  it.write('notes.txt', 'one\ntwo\n');
  it.headIs(it.commit('One more line'));
  const changed = reviewOf(it.repos.root, PR);
  assert.equal(changed.reviewed, false);
  assert.equal(changed.reason, DIFFERS);
});

test('TC-review-verdict-03 a pass and then a fail on the same patch is not reviewed', async () => {
  await verdict(PR, 'pass', headNow());
  await verdict(PR, 'fail', headNow());

  const read = reviewOf(it.repos.root, PR);

  assert.equal(read.reviewed, false);
  assert.equal(read.verdict, 'fail');
});

test('TC-review-verdict-03 a hand-written pass with no Patch line is not reviewed, even after a real pass', async () => {
  it.say('Review verdict: pass');
  assert.equal(reviewOf(it.repos.root, PR).reviewed, false);

  await verdict(PR, 'pass', headNow());
  assert.equal(reviewOf(it.repos.root, PR).reviewed, true);

  it.say(`Review verdict: pass\nHead: ${headNow()}\nBy: reviewer`);
  const read = reviewOf(it.repos.root, PR);
  assert.equal(read.reviewed, false);
  assert.match(read.reason, /names no patch/);
});

test('TC-review-verdict-03 a pull request with no verdict is not reviewed', () => {
  assert.equal(reviewOf(it.repos.root, PR).reviewed, false);
});

for (const [name, tail] of [['maybe', ['maybe', 'H']], ['no head', ['pass']], ['PASS', ['PASS', 'H']], ['a short head', ['pass', 'abc123']], ['an extra word', ['pass', 'H', 'now']]]) {
  test(`TC-review-verdict-04 verdict ${name} is refused with the usage and posts nothing`, async () => {
    const result = await verdict(PR, ...tail.map((word) => (word === 'H' ? headNow() : word)));

    assert.deepEqual(result, { ok: false, reason: USAGE });
    assert.deepEqual(it.github.restCalls.filter(({ line }) => line.includes('--method POST')), []);
    assert.deepEqual(it.posted(), []);
  });
}

test('TC-review-verdict-07 a pass for head H counts H even when a commit K was pushed since, and the pull request is then not reviewed', async () => {
  const reviewed = headNow();
  it.write('notes.txt', 'one\ntwo\n');
  it.headIs(it.commit('Pushed since'));

  const result = await verdict(PR, 'pass', reviewed);

  assert.equal(result.ok, true);
  assert.equal(result.head, reviewed);
  assert.equal(result.patch, it.patchOf(reviewed));
  assert.match(it.posted()[0].body, new RegExp(`^Review verdict: pass\\nHead: ${reviewed}\\nPatch: ${result.patch}\\n`));
  assert.notEqual(result.patch, it.patchOf(headNow()));
  assert.deepEqual(reviewOf(it.repos.root, PR), { reviewed: false, reason: DIFFERS, verdict: 'pass' });
});

test('a stale origin/main is fetched before the patch is taken, by the step and by the read', async () => {
  const head = headNow();
  assert.equal((await verdict(PR, 'pass', head)).ok, true);

  moveMain();
  gitIn(it.repos.root, 'rebase', '-q', 'main');
  it.headIs(gitIn(it.repos.root, 'rev-parse', 'HEAD'));
  assert.equal(reviewOf(it.repos.root, PR).reviewed, true);

  moveMain();
  const staleHead = gitIn(it.repos.root, 'rev-parse', 'HEAD');
  assert.equal((await verdict(PR, 'pass', staleHead)).patch, it.patchOf(head));
});

test('a failed fetch of origin refuses the step and posts nothing, and leaves the read not reviewed', async () => {
  const head = headNow();
  await verdict(PR, 'pass', head);
  it.breakOrigin();

  const refused = await verdict(PR, 'pass', head);
  const read = reviewOf(it.repos.root, PR);

  assert.equal(refused.ok, false);
  assert.match(refused.reason, /origin could not be fetched/);
  assert.equal(it.posted().length, 1);
  assert.equal(read.reviewed, false);
  assert.match(read.reason, /origin could not be fetched/);
});
