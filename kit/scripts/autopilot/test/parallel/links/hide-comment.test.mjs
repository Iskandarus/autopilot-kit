import { mainFolder } from '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { steps } from '../../../skill.mjs';
import { fakeGitHub } from '../../support/fake-github.mjs';

const hide = steps['hide-comment'];
const mutations = (journal) => journal.filter((line) => line.startsWith('minimizeComment'));
const shown = (issue = 625) => ({ issue, hidden: false });

test('TC-subissue-and-hide-comment-04 hides a comment with the reason, resolved by default, and answers already for a hidden one', async () => {
  const journal = [];
  const github = fakeGitHub({ journal, commentNodes: { IC_a: shown(), IC_b: shown(), IC_c: shown(), IC_d: { issue: 625, hidden: true } } });
  const context = mainFolder();

  assert.deepEqual(await hide(context, ['IC_a']), { ok: true });
  assert.deepEqual(await hide(context, ['IC_b', 'outdated']), { ok: true });
  assert.deepEqual(await hide(context, ['IC_c', 'duplicate']), { ok: true });
  assert.deepEqual(mutations(journal), ['minimizeComment IC_a RESOLVED', 'minimizeComment IC_b OUTDATED', 'minimizeComment IC_c DUPLICATE']);

  assert.deepEqual(await hide(context, ['IC_d']), { ok: true, already: true });
  assert.deepEqual(await hide(context, ['IC_a']), { ok: true, already: true });
  assert.equal(mutations(journal).length, 3);
  assert.equal(github.commentNodes.IC_d.hidden, true);
});

for (const args of [[], ['IC_a', 'nope'], ['PR_x'], ['IC_missing']]) {
  test(`TC-subissue-and-hide-comment-05 hide-comment ${args.join(' ') || 'with no id'} answers ok false and sends nothing`, async () => {
    const journal = [];
    fakeGitHub({ journal, commentNodes: { IC_a: shown(), PR_x: { type: 'PullRequest' } } });

    const result = await hide(mainFolder(), args);

    assert.equal(result.ok, false);
    assert.ok(result.reason.length > 0);
    assert.deepEqual(mutations(journal), []);
  });
}

test('TC-subissue-and-hide-comment-05 hide-comment answers ok false for a spent limit and for a mutation with errors, the comment still shown', async () => {
  const journal = [];
  const github = fakeGitHub({ journal, commentNodes: { IC_a: shown() } });
  const context = mainFolder();

  github.limitOut = true;
  const spent = await hide(context, ['IC_a']);
  github.limitOut = false;
  github.mutationErrors = 'Resource not accessible';
  const refused = await hide(context, ['IC_a']);

  assert.equal(spent.ok, false);
  assert.match(spent.reason, /rate limit exceeded/);
  assert.equal(refused.ok, false);
  assert.match(refused.reason, /Resource not accessible/);
  assert.deepEqual(mutations(journal), []);
  assert.equal(github.commentNodes.IC_a.hidden, false);
});

test('TC-subissue-and-hide-comment-08 hide-comment refuses a comment on a pull request and one of another repository, sends nothing, and still hides one of this repository', async () => {
  const journal = [];
  const github = fakeGitHub({ journal, commentNodes: { IC_pr: { pullRequest: 735, hidden: false }, IC_other: { issue: 5, hidden: false, repository: 'example-owner/other' }, IC_ok: shown() } });
  const context = mainFolder();

  const onPull = await hide(context, ['IC_pr']);
  const elsewhere = await hide(context, ['IC_other']);

  assert.equal(onPull.ok, false);
  assert.match(onPull.reason, /pull request/);
  assert.equal(elsewhere.ok, false);
  assert.match(elsewhere.reason, /example-owner\/other/);
  assert.deepEqual(mutations(journal), []);
  assert.equal(github.commentNodes.IC_pr.hidden, false);
  assert.equal(github.commentNodes.IC_other.hidden, false);
  assert.deepEqual(await hide(context, ['IC_ok']), { ok: true });
});
