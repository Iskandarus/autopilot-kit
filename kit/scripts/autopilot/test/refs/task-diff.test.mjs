import '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { verdictsOf } from '../../parallel/testing/verdicts.mjs';
import { steps } from '../../skill.mjs';
import { fakeGitHub } from '../support/fake-github.mjs';
import { fakeService } from '../support/fake-service.mjs';
import { at, gitIn, writeEvents } from '../testing/support.mjs';
import { ISSUE, taskOnMovedMain } from './support.mjs';

let service = null;

afterEach(async () => {
  await service?.close();
  service = null;
});

const RESTING = [
  { name: 'a tag on the commit before the docs change', ref: (folder, { older }) => gitIn(folder, 'tag', 'origin/main', older) },
  { name: 'a local branch on the commit before the docs change', ref: (folder, { older }) => gitIn(folder, 'branch', 'origin/main', older) },
  { name: 'a tag on the head of the task', ref: (folder) => gitIn(folder, 'tag', 'origin/main', gitIn(folder, 'rev-parse', 'HEAD')) },
  { name: 'a local branch on the head of the task', ref: (folder) => gitIn(folder, 'branch', 'origin/main', gitIn(folder, 'rev-parse', 'HEAD')) },
];

for (const { name, ref } of RESTING) {
  test(`TC-main-read-in-full-03 recover and the verdict count keep the task diff with ${name} named origin/main`, async () => {
    const world = taskOnMovedMain();
    const { repos, worktree } = world;
    writeEvents(repos, { ts: at('10'), event: 'test_queue', issue: ISSUE, needs: ['desktop'] });
    service = await fakeService({ rows: [{ issue: ISSUE, title: 'Task', status: 'readytest' }] });
    fakeGitHub({ realGit: true, board: { [ISSUE]: 'Ready for test' }, testOn: { [ISSUE]: 'Desktop' } });
    const context = { root: repos.root, stateDir: join(repos.root, '.autopilot'), service: service.client() };
    await steps['test-take'](context, ['desktop']);
    await steps['test-done'](context, ['desktop', String(ISSUE), 'pass']);
    assert.deepEqual(verdictsOf(repos.root, ISSUE).passed, ['desktop']);

    ref(worktree, world);
    const recovered = await steps.recover({ root: repos.root, stateDir: join(repos.root, '.autopilot') });

    assert.match(recovered.tasks[0].diff, /1 file changed, 1 insertion\(\+\)/);
    assert.deepEqual(verdictsOf(repos.root, ISSUE).passed, ['desktop']);
  });
}
