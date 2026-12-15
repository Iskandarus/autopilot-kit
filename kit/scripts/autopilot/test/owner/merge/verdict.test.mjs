import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { replaceRunner } from '../../../shell.mjs';
import { steps } from '../../../skill.mjs';
import { reviewOf } from '../../../owner/merge/review.mjs';
import { gitIn, makeRepo } from '../../clean/support.mjs';
import { fakeGitHub } from '../../support/fake-github.mjs';

const PR = 412;
const BRANCH = 'docs/fix-release-steps';
const DIFFERS = 'the change differs from the reviewed one: review it again';

let repos;
let github;

const write = (name, text) => writeFileSync(join(repos.root, name), text);
const commit = (message) => {
  gitIn(repos.root, 'add', '.');
  gitIn(repos.root, 'commit', '-q', '-m', message);
  return gitIn(repos.root, 'rev-parse', 'HEAD');
};
const originMain = (sha) => gitIn(repos.root, 'update-ref', 'refs/remotes/origin/main', sha);
const headIs = (sha) => { github.pulls[PR].head = sha; };
const say = (body) => github.comments.push({ issue: PR, body, text: body });
const patchIdOf = (head) => execFileSync('git', ['patch-id', '--stable'], { cwd: repos.root, input: gitIn(repos.root, 'diff', `refs/remotes/origin/main...${head}`) + '\n', encoding: 'utf8' }).split(/\s+/)[0];
const posted = () => github.comments.filter((comment) => comment.issue === PR);

beforeEach(() => {
  repos = makeRepo();
  originMain(gitIn(repos.root, 'rev-parse', 'HEAD'));
  gitIn(repos.root, 'checkout', '-q', '-b', BRANCH);
  write('notes.txt', 'one\n');
  const head = commit('Add notes');
  github = fakeGitHub({ realGit: true, pulls: { [PR]: { branch: BRANCH, head } } });
});

afterEach(() => replaceRunner(null));

const rebasedOnNewerMain = () => {
  gitIn(repos.root, 'checkout', '-q', 'main');
  write('other.txt', 'newer main\n');
  originMain(commit('Move main'));
  gitIn(repos.root, 'checkout', '-q', BRANCH);
  gitIn(repos.root, 'rebase', '-q', 'main');
  return gitIn(repos.root, 'rev-parse', 'HEAD');
};

test('TC-review-verdict-01 verdict pass posts one comment with the head and the patch id of base..head and answers them', async () => {
  const head = github.pulls[PR].head;
  const patch = patchIdOf(head);

  const result = await steps.verdict(repos.context, [String(PR), 'pass']);

  assert.equal(result.ok, true);
  assert.equal(result.head, head);
  assert.equal(result.patch, patch);
  assert.equal(posted().length, 1);
  assert.equal(posted()[0].body, `Review verdict: pass\nHead: ${head}\nPatch: ${result.patch}\nBy: reviewer`);
});

test('TC-review-verdict-02 a pass counts for the rebased head with the same diff and no longer once one more line changes', async () => {
  await steps.verdict(repos.context, [String(PR), 'pass']);
  assert.equal(reviewOf(repos.root, PR).reviewed, true);

  headIs(rebasedOnNewerMain());
  assert.deepEqual(reviewOf(repos.root, PR), { reviewed: true, verdict: 'pass', reason: null });

  write('notes.txt', 'one\ntwo\n');
  headIs(commit('One more line'));
  const changed = reviewOf(repos.root, PR);
  assert.equal(changed.reviewed, false);
  assert.equal(changed.reason, DIFFERS);
});

test('TC-review-verdict-03 a pass and then a fail on the same patch is not reviewed', async () => {
  await steps.verdict(repos.context, [String(PR), 'pass']);
  await steps.verdict(repos.context, [String(PR), 'fail']);

  const read = reviewOf(repos.root, PR);

  assert.equal(read.reviewed, false);
  assert.equal(read.verdict, 'fail');
});

test('TC-review-verdict-03 a hand-written pass with no Patch line is not reviewed, even after a real pass', async () => {
  say('Review verdict: pass');
  assert.equal(reviewOf(repos.root, PR).reviewed, false);

  await steps.verdict(repos.context, [String(PR), 'pass']);
  assert.equal(reviewOf(repos.root, PR).reviewed, true);

  say(`Review verdict: pass\nHead: ${github.pulls[PR].head}\nBy: reviewer`);
  const read = reviewOf(repos.root, PR);
  assert.equal(read.reviewed, false);
  assert.match(read.reason, /names no patch/);
});

test('TC-review-verdict-03 a pull request with no verdict is not reviewed', () => {
  assert.equal(reviewOf(repos.root, PR).reviewed, false);
});

for (const word of ['maybe', undefined, 'PASS']) {
  test(`TC-review-verdict-04 verdict with ${word ?? "no result"} is refused with the usage and posts nothing`, async () => {
    const result = await steps.verdict(repos.context, word === undefined ? [String(PR)] : [String(PR), word]);

    assert.deepEqual(result, { ok: false, reason: 'Usage: verdict <pr> pass|fail' });
    assert.deepEqual(github.restCalls.filter(({ line }) => line.includes('--method POST')), []);
    assert.deepEqual(posted(), []);
  });
}
