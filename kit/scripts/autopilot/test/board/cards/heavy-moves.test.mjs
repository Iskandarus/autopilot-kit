import { mainFolder } from '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { config, useConfig } from '../../../config/active.mjs';
import { STATUS } from '../../../parallel/project.mjs';
import { steps } from '../../../skill.mjs';
import { ISSUE as PUSHED, taskRepos } from '../../push/support.mjs';
import { HOLDER, arrange, testQueue } from '../../steps/ready/support.mjs';
import { fakeGitHub, pullUrl } from '../../support/fake-github.mjs';
import { fakeService } from '../../support/fake-service.mjs';
import { oldWayCommands } from './support.mjs';

process.env.AUTOPILOT_RESOURCES_HOLDER = HOLDER;

const closers = [];

afterEach(async () => {
  for (const close of closers.splice(0)) await close();
});

for (const solo of [false, true]) {
  test(`TC-card-catches-up-07 ready 7012 7205${solo ? ' --solo' : ''} from In review puts the card in Waiting for owner while GraphQL is refused`, async () => {
    const world = await arrange({ board: { 7012: 'In review' }, agents: { 7012: 'flutter' } });
    closers.push(() => world.service.close());
    world.context.queue = testQueue().queue;
    world.github.limitOut = true;

    const result = solo ? await world.ready('--solo') : await world.ready();

    assert.deepEqual(result, solo ? { ok: true, url: pullUrl(7205), row: true } : { ok: true });
    assert.equal(world.github.board.get(7012), STATUS.owner);
    assert.equal(world.github.agents.get(7012), 'flutter');
    assert.equal(world.service.state.rows.find((row) => row.issue === 7012).status, 'owner');
    assert.deepEqual(oldWayCommands(world.github), []);
  });
}

test('TC-card-catches-up-07 push 7455 puts the card in In review while GraphQL is refused', async () => {
  const previous = useConfig({ ...config(), repository: 'example-owner/repo' });
  const service = await fakeService({ rows: [{ issue: PUSHED, title: 'Push demo', status: 'progress' }] });
  closers.push(async () => {
    await service.close();
    useConfig(previous);
  });
  const github = fakeGitHub({ realGit: true, board: { [PUSHED]: STATUS.progress }, pulls: { 7206: { branch: 'ops/demo' } } });
  github.limitOut = true;
  const repos = taskRepos();
  const context = { ...mainFolder(), root: repos.root, service: service.client() };

  const result = await steps.push(context, [String(PUSHED)]);

  assert.deepEqual(result, { ok: true, pr: 7206, url: pullUrl(7206), rebased: false, pushed: true, created: false });
  assert.equal(github.board.get(PUSHED), STATUS.review);
  assert.equal(service.state.rows.find((row) => row.issue === PUSHED).status, 'review');
  assert.deepEqual(oldWayCommands(github), []);
});
