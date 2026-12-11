import { mainFolder } from '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { config, useConfig } from '../../../config/active.mjs';
import { STATUS } from '../../../parallel/project.mjs';
import { connect } from '../../../service/api.mjs';
import { setMainFolderTask } from '../../../service/state.mjs';
import { steps } from '../../../skill.mjs';
import { startedRun } from '../../journal/support.mjs';
import { ISSUE as PUSHED, taskRepos } from '../../push/support.mjs';
import { BRANCH as HERE, ISSUE as SOLO, PR as SOLO_PR, contextOf, serviceWithRow } from '../../solo/support.mjs';
import { HOLDER, SIX_COMMANDS, arrange, testQueue } from '../../steps/ready/support.mjs';
import { fakeGitHub, pullUrl } from '../../support/fake-github.mjs';
import { fakeService } from '../../support/fake-service.mjs';
import { recordGh } from './record.mjs';
import { BOARD_BEFORE } from './board-before.mjs';

process.env.AUTOPILOT_RESOURCES_HOLDER = HOLDER;

const closers = [];

afterEach(async () => {
  for (const close of closers.splice(0)) await close();
});

function assertSweep(name, record) {
  assert.deepEqual(record.issueOrPull(), [], name);
  assert.deepEqual(record.board(), BOARD_BEFORE[name], name);
}

for (const solo of [false, true]) {
  const name = solo ? 'ready --solo' : 'ready';
  test(`TC-rest-pull-reads-05 ${name} 7012 7205 sends no gh issue or gh pr command and the board commands as before`, async () => {
    const world = await arrange();
    closers.push(() => world.service.close());
    world.context.queue = testQueue().queue;
    const record = recordGh();

    const result = solo ? await world.ready('--solo') : await world.ready();

    assert.deepEqual(world.ran(), SIX_COMMANDS);
    assert.deepEqual(result, solo ? { ok: true, url: pullUrl(7205), row: true } : { ok: true });
    assert.equal(world.github.board.get(7012), STATUS.owner);
    assertSweep(name, record);
  });
}

test('TC-rest-pull-reads-05 push 7455 sends no gh issue or gh pr command and the board commands as before', async () => {
  const previous = useConfig({ ...config(), repository: 'example-owner/repo' });
  const service = await fakeService({ rows: [{ issue: PUSHED, title: 'Push demo', status: 'progress' }] });
  closers.push(async () => {
    await service.close();
    useConfig(previous);
  });
  fakeGitHub({ realGit: true, board: { [PUSHED]: STATUS.progress }, pulls: { 7206: { branch: 'ops/demo' } } });
  const repos = taskRepos();
  const context = { ...mainFolder(), root: repos.root, service: connect({ url: service.url, token: service.token }) };
  const record = recordGh();

  const result = await steps.push(context, [String(PUSHED)]);

  assert.deepEqual(result, { ok: true, pr: 7206, url: pullUrl(7206), rebased: false, pushed: true, created: false });
  assertSweep('push', record);
});

test('TC-rest-pull-reads-05 promoted --pr 120 sends no gh issue or gh pr command and the board commands as before', async () => {
  const run = await startedRun('2026-12-10T10:00:00.000Z');
  closers.push(() => run.close());
  writeFileSync(join(run.folder, 'decisions', 'qa.md'), '- D keeps the emulator awake\n- F signs the build\n');
  run.github.pulls[120] = { branch: 'core/x', state: 'MERGED' };
  const record = recordGh();

  const result = await steps.promoted(run.context, ['qa', 'F signs the build', '--to', '.claude/agents/tester.md', '--pr', '120']);

  assert.equal(result.ok, true);
  assertSweep('promoted', record);
});

test('TC-rest-pull-reads-05 done-here sends no gh issue or gh pr command and the board commands as before', async () => {
  const service = await serviceWithRow('owner');
  closers.push(() => service.close());
  const github = fakeGitHub({ branch: HERE, issues: { [SOLO]: { state: 'CLOSED', labels: [] } }, board: { [SOLO]: 'Waiting for owner' }, pulls: { [SOLO_PR]: { branch: HERE, closes: [SOLO], state: 'MERGED' } } });
  const context = contextOf(service);
  setMainFolderTask(context.stateDir, { issue: SOLO, branch: HERE });
  const record = recordGh();

  const result = await steps['done-here'](context);

  assert.deepEqual({ ok: result.ok, pr: result.pr, issue: result.issue, card: result.card, row: result.row }, { ok: true, pr: SOLO_PR, issue: SOLO, card: 'moved', row: 'removed' });
  assert.equal(github.board.get(SOLO), 'Done');
  assertSweep('done-here', record);
});
