import { BRANCH, ISSUE, PR, TITLE, URL_412, gitIn, mergeWorld } from './support.mjs';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { afterEach, test } from 'node:test';
import { text } from '../../../../service/texts.mjs';
import { MERGE_SHA } from '../../../support/rest/routes/pulls.mjs';

let world = null;

afterEach(async () => {
  await world?.close();
  world = null;
});

test('TC-merge-agreed-plan-01 ready posts no card and answers merge session, then merge squash-merges the checked head, labels, logs and tells the bot once', async () => {
  world = await mergeWorld();
  const { head } = world;

  assert.deepEqual(await world.ready(), { ok: true, merge: 'session', head });
  assert.deepEqual(world.cardPosts(), []);
  assert.deepEqual(world.cards(), []);

  const merged = await world.merge();

  assert.deepEqual(merged, { ok: true, merged: true, sha: MERGE_SHA });
  assert.deepEqual(world.puts(), [{ line: `gh api --method PUT repos/{owner}/{repo}/pulls/${PR}/merge --input -`, body: { merge_method: 'squash', sha: head, commit_title: `${TITLE} (#${PR})`, commit_message: '' } }]);
  assert.deepEqual(world.github.issues[PR].labels, ['auto-merged']);
  assert.deepEqual(world.events('merged').map(({ issue, pr, auto }) => ({ issue, pr, auto })), [{ issue: ISSUE, pr: PR, auto: true }]);
  assert.deepEqual(world.notices().filter((notice) => notice === text('mergedBySession', { url: URL_412, title: TITLE, pr: PR })), [text('mergedBySession', { url: URL_412, title: TITLE, pr: PR })]);
  assert.equal(world.notices().filter((notice) => notice.startsWith(URL_412)).length, 1);
});

test('TC-merge-agreed-plan-05 a repeated merge sends no second PUT, and next ends 501 once as merged on GitHub', async () => {
  world = await mergeWorld();
  world.squashOnMerge();
  assert.equal((await world.ready()).merge, 'session');
  const first = await world.merge();
  assert.equal(first.ok, true, first.reason);

  assert.deepEqual(await world.merge(), { ok: true, merged: true, sha: first.sha, before: true });
  assert.equal(world.puts().length, 1);

  const ended = await world.next();

  assert.deepEqual(ended.merged.filter(({ issue }) => issue === ISSUE).map(({ pr, sha, onGitHub }) => ({ pr, sha, onGitHub })), [{ pr: PR, sha: first.sha, onGitHub: true }]);
  assert.equal(existsSync(world.worktree), false);
  assert.equal(gitIn(world.root, 'branch', '--list', BRANCH), '');
  assert.equal(world.github.board.get(ISSUE), 'Done');
  assert.deepEqual((await world.next()).merged.filter(({ issue }) => issue === ISSUE), []);
});

test('TC-merge-agreed-plan-01 ready on the session path logs its ready event marked merge session and removes the reopened label', async () => {
  world = await mergeWorld();
  world.github.issues[ISSUE].labels = ['reopened'];

  assert.equal((await world.ready()).merge, 'session');

  assert.deepEqual(world.events('ready').map(({ issue, pr, merge }) => ({ issue, pr, merge })), [{ issue: ISSUE, pr: PR, merge: 'session' }]);
  assert.deepEqual(world.github.issues[ISSUE].labels, []);
});

const told = () => text('mergedBySession', { url: URL_412, title: TITLE, pr: PR });

test('TC-merge-agreed-plan-05 a merge whose answer was lost is not sent again, and the repeats add the label, the event and the notice once', async () => {
  world = await mergeWorld();
  assert.equal((await world.ready()).merge, 'session');
  world.loseMergeAnswer();

  const lost = await world.merge();
  assert.equal(lost.retry, true, JSON.stringify(lost));
  assert.deepEqual(world.github.issues[PR]?.labels ?? [], []);

  const repeat = { ok: true, merged: true, sha: MERGE_SHA, before: true };
  assert.deepEqual(await world.merge(), repeat);
  assert.deepEqual(await world.merge(), repeat);

  assert.equal(world.puts().length, 1);
  assert.deepEqual(world.github.issues[PR].labels, ['auto-merged']);
  assert.deepEqual(world.events('merged').map(({ issue, pr, auto }) => ({ issue, pr, auto })), [{ issue: ISSUE, pr: PR, auto: true }]);
  assert.deepEqual(world.notices().filter((notice) => notice === told()), [told()]);
});

test('TC-merge-agreed-plan-05 a pull request the owner merged at the approved head is never labelled, logged or told as merged by the session', async () => {
  world = await mergeWorld();
  assert.equal((await world.ready()).merge, 'session');
  Object.assign(world.github.pulls[PR], { state: 'MERGED', sha: MERGE_SHA });

  assert.deepEqual(await world.merge(), { ok: true, merged: true, sha: MERGE_SHA, before: true });

  assert.deepEqual(world.puts(), []);
  assert.deepEqual(world.github.issues[PR]?.labels ?? [], []);
  assert.deepEqual(world.events('merged'), []);
  assert.deepEqual(world.notices().filter((notice) => notice === told()), []);
});
