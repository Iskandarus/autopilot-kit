import '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { useConfig } from '../../config/active.mjs';
import { steps } from '../../skill.mjs';
import { gitIn, realWorld } from '../steps/changed-files/support.mjs';
import { ISSUE } from '../steps/ready/support.mjs';
import { modeConfig } from '../steps/run-on/support.mjs';

let world = null;

afterEach(async () => {
  await world?.close();
  world = null;
});

const withAreas = (desktopPaths) => (raw) => {
  raw.checks.areas = [
    { folder: 'api', paths: ['api/'], checks: [{ run: ['ruff', 'check', '.'] }, { run: ['pytest', '-q'] }] },
    { folder: 'docs', paths: ['docs/'], checks: [{ run: ['node', '--test'] }] },
  ];
  raw.testCases.desktopPaths = desktopPaths;
};

/** Moves main by a change of docs/guide.md, puts the task on it and answers the commit main had before. */
async function arrange(desktopPaths) {
  world = await realWorld({ runOn: 'local' });
  useConfig(modeConfig({ runOn: 'local', change: withAreas(desktopPaths) }));
  const older = gitIn(world.main, 'rev-parse', 'origin/main');
  mkdirSync(join(world.main, 'docs'), { recursive: true });
  writeFileSync(join(world.main, 'docs', 'guide.md'), 'guide\n');
  gitIn(world.main, 'add', 'docs/guide.md');
  gitIn(world.main, 'commit', '-q', '-m', 'Add the guide');
  gitIn(world.main, 'push', '-q', 'origin', 'main');
  gitIn(world.worktree, 'fetch', '-q', 'origin');
  gitIn(world.worktree, 'rebase', '-q', 'origin/main');
  return older;
}

async function plannedAndTestOn() {
  world.forget();
  world.github.testOn.delete(ISSUE);
  const checked = await world.checks();
  assert.equal(checked.ok, true, checked.reason);
  const ran = world.github.commands.filter((line) => /^(node|ruff|pytest)/.test(line));
  const moved = await steps.status(world.context, [String(ISSUE), 'readytest']);
  return { ran, moved, testOn: world.github.testOn.get(ISSUE) ?? null };
}

const REFS = [
  { name: 'a tag on the commit before the docs change', desktopPaths: ['docs/'], target: (older) => older },
  { name: 'a tag on the head of the task', desktopPaths: ['api/'], target: (older, head) => head },
];

for (const { name, desktopPaths, target } of REFS) {
  for (const kind of ['tag', 'branch']) {
    test(`TC-main-read-in-full-03 checks plans and status sets Test on as without it with ${kind === 'tag' ? 'a tag' : 'a local branch'} on ${name.replace(/^a tag on /, '')} named origin/main`, async () => {
      const older = await arrange(desktopPaths);
      const without = await plannedAndTestOn();

      gitIn(world.worktree, kind, 'origin/main', target(older, gitIn(world.worktree, 'rev-parse', 'HEAD')));
      const withRef = await plannedAndTestOn();

      assert.deepEqual(withRef.ran, without.ran);
      assert.equal(withRef.testOn, without.testOn);
    });
  }
}
