import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { TEMP, git, install, releaseSource, sampleProject } from './support.mjs';
import { NO_GIT_REASON, hasGit } from './source/kit-repository.mjs';

const SOURCE_TREE = join(import.meta.dirname, '..', '..', '..', '..');

function hookExit(project, text) {
  const message = join(mkdtempSync(join(TEMP, 'release-message-')), 'MSG');
  writeFileSync(message, text);
  return spawnSync('sh', ['.githooks/commit-msg', message], { cwd: project, encoding: 'utf8', windowsHide: true });
}

test('TC-kit-to-autopilot-repo-03 the source tree records both hooks as executable', { skip: !hasGit(join(SOURCE_TREE, '..')) && NO_GIT_REASON }, () => {
  const listed = git(['ls-tree', 'HEAD', '--', '.githooks/commit-msg', '.githooks/pre-push'], SOURCE_TREE).trim().split('\n');
  assert.equal(listed.length, 2);
  for (const line of listed) assert.match(line, /^100755 blob /);
});

test('TC-kit-to-autopilot-repo-03 the installed commit-msg hook rejects a co-author trailer and accepts a plain message', () => {
  const project = sampleProject();
  const done = install(project, releaseSource().url);
  assert.equal(done.code, 0, done.stderr);

  const rejected = hookExit(project, 'Add a file\n\nCo-Authored-By: A <a@b.c>\n');
  const accepted = hookExit(project, 'Add a file\n');

  assert.equal(rejected.status, 1, rejected.stderr);
  assert.equal(accepted.status, 0, accepted.stderr);
});
