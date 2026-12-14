import '../../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { before, test } from 'node:test';
import { CONFIG_FILE } from '../../../../config/load.mjs';
import { sandboxConfig, writeConfig } from '../../../config/support.mjs';
import { git, remoteConfig } from '../support.mjs';
import { CHECK, copyScripts, standInAws, twoFolders } from './support.mjs';

const SCRIPT = join('scripts', 'autopilot', 'checks', 'remote', 'remote.mjs');

let folders;

before(() => {
  folders = twoFolders({
    prepare: (root) => {
      git(root, 'config', 'core.autocrlf', 'false');
      copyScripts(root);
      writeConfig(root, remoteConfig());
    },
    own: { [CONFIG_FILE]: JSON.stringify(sandboxConfig()) },
  });
});

const EXAMPLES = [
  { shown: 'the script of the main folder started in the worktree', script: ({ root }) => join(root, SCRIPT), startedIn: ({ worktree }) => worktree, commit: 'w', text: 'W' },
  { shown: 'the script of the worktree by its relative path', script: () => SCRIPT, startedIn: ({ worktree }) => worktree, commit: 'w', text: 'W' },
  { shown: 'the script of the main folder started in api/ of the worktree', script: ({ root }) => join(root, SCRIPT), startedIn: ({ worktree }) => join(worktree, 'api'), commit: 'w', text: 'W' },
  { shown: 'the script of the main folder started there', script: ({ root }) => join(root, SCRIPT), startedIn: ({ root }) => root, commit: 'b', text: 'B', notTested: 'the uncommitted changes of api/app.py' },
];

for (const { shown, script, startedIn, commit, text, notTested } of EXAMPLES) {
  test(`TC-remote-commit-here-02 ${shown} sends the whole commit ${text}`, () => {
    const { env, kept } = standInAws();
    const ran = spawnSync(process.execPath, [script(folders), CHECK, 'HEAD'], { cwd: startedIn(folders), env, encoding: 'utf8' });
    assert.equal(ran.status, 1, ran.stderr);
    const answer = JSON.parse(ran.stdout);
    assert.deepEqual([answer.result, answer.reason, answer.commit, answer.notTested], ['refused', 'the stand-in takes no upload', folders[commit], notTested]);
    const files = kept();
    assert.deepEqual([files.get('api/app.py'), files.get('README.md')], [text, 'sandbox']);
  });
}
