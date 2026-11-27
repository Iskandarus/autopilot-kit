import { mainFolder } from '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { STATUS } from '../../../parallel/project.mjs';
import { connect } from '../../../service/api.mjs';
import { steps } from '../../../skill.mjs';
import { fakeGitHub } from '../../support/fake-github.mjs';
import { fakeService } from '../../support/fake-service.mjs';
import { ISSUE, gitIn, taskRepos } from '../../push/support.mjs';

const MERGED = 7601;
const PR = 7602;
const MERGED_BRANCH = 'flutter/x';

let service;
let github;
let repos;
let context;
let commit;

const folderOf = (group) => join(repos.base, 'example-wt', `qa-${group}`);
const listed = () => gitIn(repos.root, 'worktree', 'list', '--porcelain');
const detachedAt = (group) => gitIn(folderOf(group), 'rev-parse', 'HEAD') === commit && gitIn(folderOf(group), 'branch', '--show-current') === '';

beforeEach(async () => {
  service = await fakeService({ rows: [{ issue: ISSUE, title: 'Push demo', status: 'progress' }, { issue: MERGED, title: 'Merged demo', status: 'owner' }] });
  github = fakeGitHub({
    realGit: true,
    board: { [ISSUE]: STATUS.progress, [MERGED]: STATUS.owner },
    issues: { [MERGED]: { state: 'OPEN', labels: [] } },
    pulls: { [PR]: { branch: MERGED_BRANCH, closes: [MERGED] } },
  });
  repos = taskRepos();
  context = { ...mainFolder(), root: repos.root, service: connect({ url: service.url, token: service.token }) };
  commit = gitIn(repos.root, 'rev-parse', 'origin/main');
  gitIn(repos.root, 'worktree', 'add', '-q', '--no-track', '-b', MERGED_BRANCH, join(repos.base, 'example-wt', 'flutter-x'), 'origin/main');
  for (const group of ['desktop', 'mobile']) await steps['qa-folder'](context, [group, commit]);
});

afterEach(() => service.close());

const mergeEvent = () => service.addEvent('merge', { issue: MERGED, pr: PR, data: { ok: true, sha: commit, refusal: null, reason: null } });

test('TC-qa-own-folder-space-04 the tidy-up after a merge leaves both QA folders in place, detached at their commit, and listed by git', async () => {
  mergeEvent();

  const result = await steps.next(context);

  assert.equal(result.merged[0].pr, PR);
  assert.ok(!existsSync(join(repos.base, 'example-wt', 'flutter-x')));
  for (const group of ['desktop', 'mobile']) {
    assert.ok(detachedAt(group));
    assert.ok(listed().includes(`qa-${group}`));
  }
});

const afterwards = [
  ['next', () => steps.next(context)],
  ['push of another task', () => steps.push(context, [String(ISSUE), '--title', 'Push demo', '--body-file', repos.bodyFile])],
  ['round', () => steps.round(context, [String(ISSUE), 'review'])],
  ['settled', () => steps.settled(context, [`shift=${ISSUE}`])],
  ['recover', () => steps.recover(context)],
];

for (const [name, step] of afterwards) {
  test(`TC-qa-own-folder-space-05 ${name} neither names a QA folder or a detached head nor switches the QA folders`, async () => {
    const result = await step();

    assert.doesNotMatch(JSON.stringify(result), /qa-desktop|qa-mobile|detached/i);
    assert.ok(detachedAt('desktop'));
    assert.ok(detachedAt('mobile'));
  });
}

test('TC-qa-own-folder-space-05 a QA folder missing on disk is pruned by the tidy-up without an error and the next qa-folder recreates it', async () => {
  rmSync(folderOf('mobile'), { recursive: true, force: true });
  mergeEvent();

  const result = await steps.next(context);

  assert.equal(result.merged[0].pr, PR);
  assert.equal(result.merged[0].worktreeNotRemoved, undefined);
  assert.ok(!listed().includes('qa-mobile'));

  const again = await steps['qa-folder'](context, ['mobile', commit]);

  assert.deepEqual(again, { ok: true, created: true, head: commit, path: folderOf('mobile') });
  assert.ok(detachedAt('mobile'));
});
