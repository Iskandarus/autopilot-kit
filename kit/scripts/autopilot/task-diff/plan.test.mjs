import { TEMP } from '../test/support/sandbox.mjs';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { useConfig } from '../config/active.mjs';
import { PR } from '../test/steps/ready/support.mjs';
import { modeConfig } from '../test/steps/run-on/support.mjs';
import { gitIn, realWorld } from '../test/steps/changed-files/support.mjs';
import { settingsIn, withSettings } from '../test/task-diff/settings.mjs';

let world = null;

afterEach(async () => {
  await world?.close();
  world = null;
});

const withAreas = (raw) => {
  raw.checks.areas = [
    { folder: 'api', paths: ['api/'], checks: [{ run: ['ruff', 'check', '.'] }] },
    { folder: 'web', paths: ['web/'], checks: [{ run: ['pytest', '-q'] }] },
  ];
};

async function movedFileWorld() {
  world = await realWorld({ runOn: 'local' });
  useConfig(modeConfig({ runOn: 'local', change: withAreas }));
  gitIn(world.worktree, 'rm', '-q', 'api/y.py');
  mkdirSync(join(world.worktree, 'web'), { recursive: true });
  gitIn(world.worktree, 'mv', 'api/x.py', 'web/x.py');
  gitIn(world.worktree, 'commit', '-q', '-m', 'Move x out of the api area');
  world.github.pulls[PR].head = gitIn(world.worktree, 'rev-parse', 'HEAD');
}

async function planned() {
  world.forget();
  const checked = await world.checks();
  assert.equal(checked.ok, true, checked.reason);
  return world.github.commands.filter((line) => /^(ruff|pytest)/.test(line));
}

const git = (...args) => gitIn(world.worktree, ...args);

for (const [name, settings] of settingsIn(TEMP).filter(([label]) => /^(no setting|diff\.renames|core\.quotePath=true|diff\.relative)/.test(label))) {
  test(`TC-task-diff-settings-01 checks plans the checks of api/ and of web/ for a file moved from one to the other with ${name}`, async () => {
    await movedFileWorld();
    const ran = await withSettings(git, settings, planned);
    assert.deepEqual(ran, ['ruff check .', 'pytest -q']);
  });
}
