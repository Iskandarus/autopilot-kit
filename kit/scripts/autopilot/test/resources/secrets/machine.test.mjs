import { TEMP } from '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, test } from 'node:test';
import { CONFIG_FILE } from '../../../config/load.mjs';
import { COMMAND, SCRIPT, exampleScript } from '../../checks/remote/command/support.mjs';
import { sandboxConfig, writeConfig, writeFiles } from '../../config/support.mjs';
import { historyLines, runLines } from '../history/lines.mjs';
import { world } from '../in-cloud/support.mjs';
import { queueFolder, readState } from '../support.mjs';
import { NAMED, OTHER, RAW_WORD, leaksIn, machineCopy, plant } from './support.mjs';

beforeEach(plant);

const COPY = machineCopy();
const OF_ANOTHER_PROJECT = machineCopy();
writeConfig(OF_ANOTHER_PROJECT.root, { ...sandboxConfig(), secretVariables: ['EXAMPLE_OTHER'] });

const PROBE = { 'probe.mjs': "process.exit(Number(process.argv.find((word) => word.startsWith('--n='))?.slice('--n='.length) ?? 0));\n" };
const WORDS = ['node', 'probe.mjs', RAW_WORD, `--other=${OTHER}`];
const KEPT = `node probe.mjs --db=<hidden> --other=${OTHER}`;

/** The project of the cases, `change` over its configuration, with the probe and the example script of the provider. */
function project(change = {}) {
  const { root } = world({ remote: COMMAND, project: { ...NAMED, ...change } });
  writeFiles(root, { ...PROBE, [SCRIPT]: exampleScript() });
  return root;
}

/** Runs `words` on `resource` in `folder` with the scripts of `copy`, started from a folder outside the project, on a queue of its own. */
function ran(resource, folder, { copy = COPY, words = WORDS } = {}) {
  const dir = queueFolder();
  const { status, stderr } = spawnSync(process.execPath, [copy.entry, 'run', resource, '--holder', 'session-a', '--cwd', folder, '--', ...words], {
    cwd: TEMP, encoding: 'utf8', windowsHide: true, env: { ...process.env, AUTOPILOT_RESOURCES_DIR: dir },
  });
  return { status, stderr, dir, what: [...new Set(historyLines(dir).map(({ what }) => what))] };
}

for (const resource of ['cpu', 'cloud']) {
  for (const { name, copy } of [{ name: 'with no configuration above them', copy: COPY }, { name: 'of another project that names another variable', copy: OF_ANOTHER_PROJECT }]) {
    test(`TC-secrets-in-the-queue-05 run ${resource} of the scripts ${name} hides the value by the configuration of the project it runs for`, () => {
      const { status, stderr, dir, what } = ran(resource, project(), { copy });

      assert.equal(status, 0, stderr);
      assert.deepEqual(what, [KEPT]);
      assert.deepEqual(leaksIn(dir), []);
    });
  }
}

test('TC-secrets-in-the-queue-05 a configuration with a field of a newer kit still names the variables of a run here', () => {
  const { status, stderr, dir, what } = ran('cpu', project({ fieldOfANewerKit: true }));

  assert.equal(status, 0, stderr);
  assert.deepEqual(what, [KEPT]);
  assert.deepEqual(leaksIn(dir), []);
});

test('TC-secrets-in-the-queue-05 a configuration that is not JSON leaves the program and <hidden> of a run here', () => {
  const root = project();
  writeConfig(root, '{ "secretVariables": ["EXAMPLE_DATABASE"');

  const { status, stderr, dir, what } = ran('cpu', root);

  assert.equal(status, 0, stderr);
  assert.deepEqual(what, ['node <hidden>']);
  assert.deepEqual(leaksIn(dir), []);
});

/** A repository with the probe and no configuration. */
function unconfigured() {
  const root = project();
  rmSync(join(root, CONFIG_FILE));
  return root;
}

/** A folder outside git with the probe. */
function outsideGit() {
  const folder = mkdtempSync(join(TEMP, 'no-repository-'));
  writeFiles(folder, PROBE);
  return folder;
}

for (const { name, folder } of [{ name: 'a repository with no configuration', folder: unconfigured }, { name: 'a folder outside git', folder: outsideGit }]) {
  test(`TC-secrets-in-the-queue-05 a run here in ${name} goes on with its words as they are and prints nothing more`, () => {
    const { status, stderr, what } = ran('cpu', folder(), { words: ['node', 'probe.mjs', '--n=1'] });

    assert.deepEqual([status, stderr], [1, '']);
    assert.deepEqual(what, ['node probe.mjs --n=1']);
  });
}

test('TC-secrets-in-the-queue-05 run cloud in a repository with no configuration is refused before it takes a place', () => {
  const { status, stderr, dir } = ran('cloud', unconfigured(), { words: ['node', 'probe.mjs', '--n=1'] });

  assert.deepEqual([status, stderr.trimEnd()], [2, `resources run: this project has no cloud: ${CONFIG_FILE}: the file is missing at the root of the project`]);
  assert.deepEqual([readState(dir), historyLines(dir), runLines(dir)], [[], [], []]);
});
