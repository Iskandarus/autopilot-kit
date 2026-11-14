import { mainFolder, worktreeFolder } from '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { worktreePath } from '../../parallel/worktrees.mjs';
import { connect } from '../../service/api.mjs';
import { steps } from '../../skill.mjs';
import { fakeGitHub } from '../support/fake-github.mjs';
import { fakeService } from '../support/fake-service.mjs';

const BEGUN = 7301;
const MERGED = 7302;
const PR = 7205;
const BRANCH = 'flutter/pause-upload';
const NOTES = join('.scratch', 'task-notes.md');

let service;
let github;
let context;

beforeEach(async () => {
  service = await fakeService({ rows: [{ issue: BEGUN, title: 'Pause an upload' }, { issue: MERGED, title: 'Resume an upload', status: 'owner' }] });
  github = fakeGitHub({
    issues: { [MERGED]: { state: 'OPEN', labels: [] } },
    board: { [BEGUN]: 'Todo', [MERGED]: 'Waiting for owner' },
    pulls: { [PR]: { branch: BRANCH, closes: [MERGED] } },
  });
  context = { ...mainFolder(), service: connect({ url: service.url, token: service.token }) };
});

afterEach(() => service.close());

const holdings = [
  ['the file exists', '*.log\n', '*.log\n.scratch/\n'],
  ['the file and its folder do not exist', null, '.scratch/\n'],
];

for (const [name, before, after] of holdings) {
  test(`TC-token-economy-01 begin keeps the line .scratch/ once in the shared exclude file when ${name}`, async () => {
    if (before !== null) {
      mkdirSync(dirname(github.excludeFile), { recursive: true });
      writeFileSync(github.excludeFile, before);
    }

    const created = await steps.begin(context, [String(BEGUN), BRANCH]);
    mkdirSync(worktreePath(context.root, BRANCH), { recursive: true });
    const existing = await steps.begin(context, [String(BEGUN), BRANCH]);

    assert.equal(created.ok, true);
    assert.equal(created.created, true);
    assert.equal(existing.ok, true);
    assert.equal(existing.created, false);
    assert.equal(readFileSync(github.excludeFile, 'utf8'), after);
  });
}

const removals = [
  ['the stand-in removes the worktree', [], null],
  ['the stand-in fails git worktree remove as for a locked file', ['git worktree remove'], /refused by the test/],
];

for (const [name, failing, reason] of removals) {
  test(`TC-token-economy-06 a merge deletes the task notes even when ${name}`, async () => {
    github.failing = new Set(failing);
    const path = worktreeFolder(context.root, BRANCH);
    mkdirSync(join(path, '.scratch'), { recursive: true });
    writeFileSync(join(path, NOTES), '# notes');
    service.addEvent('merge', { issue: MERGED, pr: PR, data: { ok: true, sha: 'abc1234', refusal: null, reason: null } });

    const result = await steps.next(context);

    assert.ok(!existsSync(join(path, NOTES)));
    assert.equal(service.state.events[0].acked, true);
    if (reason) {
      assert.equal(result.merged[0].worktreeNotRemoved.path, path);
      assert.match(result.merged[0].worktreeNotRemoved.reason, reason);
    } else {
      assert.equal(result.merged[0].worktreeNotRemoved, undefined);
    }
  });
}
