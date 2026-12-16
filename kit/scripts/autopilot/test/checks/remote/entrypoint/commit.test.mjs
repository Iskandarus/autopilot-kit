import '../../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { runCloud, world } from '../../../resources/in-cloud/support.mjs';
import { entrypoint, serveCommit } from '../image/support.mjs';
import { fakeAws, restoreRunner, runStep, stoppedTask } from '../support.mjs';
import { probeProject, probeThroughGates, restoreWorld, sentOverride } from './support.mjs';

afterEach(() => {
  restoreRunner();
  restoreWorld();
});

const PRINT = ['node', '-e', "process.stdout.write(process.env.AUTOPILOT_COMMIT + '|' + (process.env.AUTOPILOT_ARCHIVE_URL ?? 'none'))"];
const NAMES = ['AUTOPILOT_ARCHIVE_URL', 'AUTOPILOT_CHECK_FOLDER', 'AUTOPILOT_LIMIT_SECONDS', 'AUTOPILOT_COMMIT'];
const FULL_SHA = /^[0-9a-f]{40}$/;

const passing = () => fakeAws({ script: { 'ecs describe-tasks': [stoppedTask()] } });

const WAYS = {
  'remote.mjs probe <a>': (where) => runStep(['probe', where.commit], { root: where.root }),
  'a gate with commitChoice(a)': (where) => probeThroughGates(where),
};

for (const [way, run] of Object.entries(WAYS)) {
  test(`TC-container-commit-steps-01 ${way} gives the container AUTOPILOT_COMMIT, the full sha of a, and its command sees it`, async (t) => {
    const where = probeProject(PRINT);
    const fake = passing();
    await run(where);

    const { command, env } = sentOverride(fake);
    assert.deepEqual(Object.keys(env), NAMES);
    assert.match(env.AUTOPILOT_COMMIT, FULL_SHA);
    assert.equal(env.AUTOPILOT_COMMIT, where.commit);

    const container = await entrypoint(command, { ...process.env, ...env, AUTOPILOT_ARCHIVE_URL: await serveCommit(t) });
    assert.deepEqual(container, { code: 0, stdout: `${where.commit}|none`, stderr: '' });
  });
}

test('TC-container-commit-steps-01 run cloud from a worktree with uncommitted changes gives the container AUTOPILOT_COMMIT, the full sha of HEAD', async () => {
  const { api, b } = world();
  const fake = fakeAws();

  const { code, stderr } = await runCloud(['--cwd', api, '--', ...PRINT]);

  assert.equal(code, 0, stderr.join('\n'));
  const { env } = sentOverride(fake);
  assert.deepEqual(Object.keys(env), NAMES);
  assert.match(env.AUTOPILOT_COMMIT, FULL_SHA);
  assert.equal(env.AUTOPILOT_COMMIT, b);
});
