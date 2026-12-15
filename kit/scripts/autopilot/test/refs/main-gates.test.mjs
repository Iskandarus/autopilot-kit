import '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { appendFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { baselineState } from '../../baseline.mjs';
import { updateState } from '../../service/state.mjs';
import { steps } from '../../skill.mjs';
import { fakeGitHub } from '../support/fake-github.mjs';
import { fakeService } from '../support/fake-service.mjs';
import { gitIn } from '../steps/changed-files/support.mjs';
import { pushedWorld } from '../steps/ready/head/support.mjs';
import { advanceMain, testerRepos } from '../testing/support.mjs';
import { REF_KINDS } from './support.mjs';

const MAIN_REFUSAL = 'The branch head does not contain the current origin/main: rebase on origin/main and push, then call ready again.';
const WITH_NONE = [...REF_KINDS, { name: 'no ref', put: () => {} }];

let world = null;
let service = null;

afterEach(async () => {
  await world?.close();
  await service?.close();
  world = null;
  service = null;
});

for (const { name, put } of WITH_NONE) {
  test(`TC-main-read-in-full-01 ready refuses a head without the real origin/main with ${name} named origin/main on the old commit`, async () => {
    world = await pushedWorld();
    const old = gitIn(world.main, 'rev-parse', 'origin/main');
    gitIn(world.main, 'commit', '-q', '--allow-empty', '-m', 'Move main');
    gitIn(world.main, 'push', '-q', 'origin', 'main');
    gitIn(world.worktree, 'fetch', '-q', 'origin');
    put(world.worktree, old);
    world.forget();

    const result = await world.ready();

    assert.deepEqual(result, { ok: false, reason: MAIN_REFUSAL });
    assert.deepEqual(world.ran(), []);
    assert.deepEqual(world.service.state.cards, []);
  });
}

for (const { name, put } of REF_KINDS) {
  test(`TC-main-read-in-full-02 baseline and the baseline read of start skip the commit recorded green with ${name} named origin/main on an older commit`, async () => {
    const repos = testerRepos([]);
    const older = gitIn(repos.root, 'rev-parse', 'origin/main');
    advanceMain(repos, 'docs/guide.md', 'guide\n');
    const current = gitIn(repos.root, 'rev-parse', 'origin/main');
    gitIn(repos.root, 'config', 'branch.main.remote', 'origin');
    gitIn(repos.root, 'config', 'branch.main.merge', 'refs/heads/main');
    appendFileSync(join(repos.root, '.git', 'info', 'exclude'), '.autopilot/\n');
    put(repos.root, older);
    service = await fakeService();
    const github = fakeGitHub({ realGit: true });
    const context = { root: repos.root, stateDir: join(repos.root, '.autopilot'), service: service.client() };
    updateState(context.stateDir, (data) => Object.assign(data, { baselineGreen: current }));

    assert.deepEqual(baselineState(context), { baselineNeeded: false, sha: current });
    assert.deepEqual(await steps.baseline(context), { ok: true, result: 'skipped', sha: current });
    assert.deepEqual(github.commands.filter((line) => /^(flutter|dart|node)/.test(line)), []);
  });
}
