import { TEMP } from '../test/support/sandbox.mjs';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { verdictsOf } from '../parallel/testing/verdicts.mjs';
import { steps } from '../skill.mjs';
import { fakeGitHub } from '../test/support/fake-github.mjs';
import { fakeService } from '../test/support/fake-service.mjs';
import { at, gitIn, testerRepos, writeEvents } from '../test/testing/support.mjs';
import { settingsIn } from '../test/task-diff/settings.mjs';

const ISSUE = 7440;

let service = null;

afterEach(async () => {
  await service?.close();
  service = null;
});

async function arrange() {
  const repos = testerRepos([ISSUE]);
  writeEvents(repos, { ts: at('10'), event: 'test_queue', issue: ISSUE, needs: ['desktop'] });
  service = await fakeService({ rows: [{ issue: ISSUE, title: 'Task', status: 'readytest' }] });
  fakeGitHub({ realGit: true, board: { [ISSUE]: 'Ready for test' }, testOn: { [ISSUE]: 'Desktop' } });
  const context = { root: repos.root, stateDir: join(repos.root, '.autopilot'), service: service.client() };
  return { repos, context, git: (...args) => gitIn(repos.worktrees[ISSUE], ...args) };
}

const passedGroups = (repos) => verdictsOf(repos.root, ISSUE).passed;

async function record(context) {
  await steps['test-take'](context, ['desktop']);
  await steps['test-done'](context, ['desktop', String(ISSUE), 'pass']);
}

for (const [name, settings] of settingsIn(TEMP)) {
  test(`TC-task-diff-settings-03 a verdict recorded and read back with ${name} counts, and still counts with no setting`, async () => {
    const { repos, context, git } = await arrange();
    for (const [key, value] of settings) git('config', key, value);
    await record(context);
    assert.deepEqual(passedGroups(repos), ['desktop']);
    for (const [key] of settings) git('config', '--unset', key);
    assert.deepEqual(passedGroups(repos), ['desktop']);
  });
}
