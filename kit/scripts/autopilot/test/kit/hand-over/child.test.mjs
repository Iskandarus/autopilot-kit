import '../../support/temp.mjs';
import { INSTALLER, TEMP, WORKTREE_CLI, blobOf, cli, linesOf, projectAtH0, projectCli, source, tempListing } from './fixture.mjs';
import assert from 'node:assert/strict';
import { renameSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, sep } from 'node:path';
import { test } from 'node:test';
import { lockOf, porcelain, sampleProject, sha256, snapshot } from '../support.mjs';

const ODD_NAME = "p q&r'$s%PATH%;t";
const PARENT_ENV = { ...process.env, HAND_OVER_TEST_MARK: 'present' };

const withoutDriveNames = (env) => Object.fromEntries(Object.entries(env).filter(([name]) => !name.startsWith('=')));

function freshOddProject() {
  const plain = sampleProject();
  const root = join(dirname(plain), ODD_NAME);
  renameSync(plain, root);
  return root;
}

function assertTheStubAnswered(result, mode, root) {
  assert.equal(result.code, 3, result.stderr);
  assert.equal(result.stderr, 'stub stderr\n');
  const seen = JSON.parse(result.stdout);
  assert.equal(result.stdout, `${JSON.stringify(seen)}\n`);
  assert.deepEqual(seen.args, [mode, '--from', source.url, '--ref', 'hs', '--project', root]);
  const inTemp = relative(TEMP, seen.entry);
  assert.ok(!isAbsolute(inTemp) && !inTemp.startsWith('..'), seen.entry);
  assert.match(inTemp.split(sep)[0], /^autopilot-kit-/);
  assert.equal(seen.entrySha256, sha256(blobOf('hs', INSTALLER)));
  assert.deepEqual(seen.execArgv, []);
  assert.equal(seen.cwd, root);
  assert.equal(seen.env.HAND_OVER_TEST_MARK, 'present');
  assert.deepEqual(withoutDriveNames(seen.env), withoutDriveNames(PARENT_ENV));
}

const runs = {
  update: () => {
    const root = projectAtH0(ODD_NAME);
    return { root, run: () => cli(projectCli(root), ['update', '--ref', 'hs'], { cwd: root, env: PARENT_ENV }) };
  },
  install: () => {
    const root = freshOddProject();
    return { root, run: () => cli(WORKTREE_CLI, ['install', '--from', source.url, '--ref', 'hs'], { cwd: root, env: PARENT_ENV }) };
  },
};

for (const [mode, prepare] of Object.entries(runs)) {
  test(`TC-installer-hand-over-02 an ${mode} to hs runs the installer of hs as a plain node child with the parent's environment and passes its answer through`, () => {
    const { root, run } = prepare();
    const files = snapshot(root);
    const status = porcelain(root);
    const temp = tempListing();

    const result = run();

    assertTheStubAnswered(result, mode, root);
    assert.deepEqual(snapshot(root), files);
    assert.deepEqual(porcelain(root), status);
    assert.deepEqual(tempListing(), temp);
  });
}

test('TC-installer-hand-over-03 a handed-over run whose tag moved meanwhile refuses and hands over no further', () => {
  const root = projectAtH0();
  const files = snapshot(root);
  const status = porcelain(root);
  const temp = tempListing();

  const result = cli(projectCli(root), ['update', '--ref', 'hm'], { cwd: root });

  assert.equal(result.code, 1, result.stdout);
  assert.deepEqual(linesOf(result.stderr), ['kit: update refused, nothing changed:', `- the tag hm of ${source.url} changed while it was handed over: run the command again`]);
  assert.doesNotMatch(result.stdout, /entrySha256/);
  assert.deepEqual(snapshot(root), files);
  assert.deepEqual(porcelain(root), status);
  assert.equal(lockOf(root).tag, 'h0');
  assert.deepEqual(tempListing(), temp);
});
