import { mainFolder } from '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { steps } from '../../../skill.mjs';
import { fakeGitHub } from '../../support/fake-github.mjs';

const mutations = (journal) => journal.filter((line) => /^(addSubIssue|removeSubIssue|minimizeComment)/.test(line));

test('TC-subissue-and-hide-comment-01 links a child under a parent with the node ids of both', async () => {
  const journal = [];
  const github = fakeGitHub({ journal });

  const result = await steps.subissue(mainFolder(), ['732', '733']);

  assert.deepEqual(result, { ok: true, parent: 732, child: 733 });
  assert.deepEqual(mutations(journal), ['addSubIssue I_732 I_733 replaceParent:false']);
  assert.equal(github.parents[733], 732);
});

test('TC-subissue-and-hide-comment-02 answers already for a linked child and unlinks with --remove', async () => {
  const journal = [];
  const github = fakeGitHub({ journal, parents: { 733: 732 } });
  const context = mainFolder();

  const again = await steps.subissue(context, ['732', '733']);
  assert.deepEqual(again, { ok: true, parent: 732, child: 733, already: true });
  assert.deepEqual(mutations(journal), []);

  const removed = await steps.subissue(context, ['732', '733', '--remove']);
  assert.deepEqual(removed, { ok: true, parent: 732, child: 733 });
  assert.deepEqual(mutations(journal), ['removeSubIssue I_732 I_733']);
  assert.equal(github.parents[733], undefined);

  const removedAgain = await steps.subissue(context, ['--remove', '732', '733']);
  assert.deepEqual(removedAgain, { ok: true, parent: 732, child: 733, already: true });
  assert.equal(mutations(journal).length, 1);
});

test('TC-subissue-and-hide-comment-03 refuses a child with another parent unless --replace is given', async () => {
  const journal = [];
  const github = fakeGitHub({ journal, parents: { 733: 700 } });
  const context = mainFolder();

  const refused = await steps.subissue(context, ['732', '733']);
  assert.equal(refused.ok, false);
  assert.match(refused.reason, /700/);
  assert.deepEqual(mutations(journal), []);
  assert.equal(github.parents[733], 700);

  const replaced = await steps.subissue(context, ['732', '733', '--replace']);
  assert.deepEqual(replaced, { ok: true, parent: 732, child: 733 });
  assert.deepEqual(mutations(journal), ['addSubIssue I_732 I_733 replaceParent:true']);
  assert.equal(github.parents[733], 732);
});

const BAD_SUBISSUE = [[], ['7', 'x'], ['7', '7'], ['-7', '8'], ['7', '8', '--bogus'], ['7', '8', '--remove', '--replace']];

for (const args of BAD_SUBISSUE) {
  test(`TC-subissue-and-hide-comment-05 subissue ${args.join(' ') || 'with no issues'} answers ok false and sends nothing`, async () => {
    const journal = [];
    const github = fakeGitHub({ journal });

    const result = await steps.subissue(mainFolder(), args);

    assert.equal(result.ok, false);
    assert.ok(result.reason.length > 0);
    assert.deepEqual(mutations(journal), []);
    assert.deepEqual(github.commands, []);
  });
}

test('TC-subissue-and-hide-comment-05 subissue answers ok false for a spent limit and for a mutation with errors, the model unchanged', async () => {
  const journal = [];
  const github = fakeGitHub({ journal });
  const context = mainFolder();

  github.limitOut = true;
  const spent = await steps.subissue(context, ['732', '733']);
  github.limitOut = false;
  github.mutationErrors = 'Sub-issues are disabled';
  const refused = await steps.subissue(context, ['732', '733']);

  assert.equal(spent.ok, false);
  assert.match(spent.reason, /rate limit exceeded/);
  assert.equal(refused.ok, false);
  assert.match(refused.reason, /Sub-issues are disabled/);
  assert.deepEqual(mutations(journal), []);
  assert.deepEqual(github.parents, {});
});
