import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterEach, test } from 'node:test';
import { ROOT_VARIABLE } from '../../../parallel/worktrees/folder.mjs';
import { connect } from '../../../service/api.mjs';
import { replaceRunner } from '../../../shell.mjs';
import { steps } from '../../../skill.mjs';
import { snapshot } from '../../clean/support.mjs';
import { fakeGitHub } from '../../support/fake-github.mjs';
import { fakeService } from '../../support/fake-service.mjs';
import { caseFolder, initRepo, withFolder, withRoot } from './support.mjs';

const ISSUE = 7301;
const BRANCH = 'ops/refused-task';
const START = process.cwd();

let service;

afterEach(async () => {
  process.chdir(START);
  replaceRunner(null);
  await service?.close();
  service = null;
});

const values = ['relative-wt', '..\\tmp', '.', '   '];

const folders = ['..', '../wt/..'];

async function refusedEverywhere({ value, folder }) {
  const t = caseFolder();
  const root = join(t, 'autopilot-repo-x', 'main');
  const { head } = initRepo(root);
  service = await fakeService({ rows: [{ issue: ISSUE, title: 'A task' }] });
  fakeGitHub({ realGit: true, board: { [ISSUE]: 'Todo' } });
  const context = { root, stateDir: join(t, 'state'), service: connect({ url: service.url, token: service.token }) };
  process.chdir(t);
  const before = snapshot(t);
  const answers = await withFolder(folder, () => withRoot(value(t), async () => [
    await steps.begin(context, [String(ISSUE), BRANCH]),
    await steps['qa-folder'](context, ['desktop', head]),
    await steps.clean(context, ['--yes']),
  ]));
  return { t, answers, unchanged: snapshot(t) === before };
}

for (const value of values) {
  test(`TC-machine-worktrees-root-02 the value ${JSON.stringify(value)} is refused by begin, qa-folder and clean --yes and nothing is made`, async () => {
    const { t, answers, unchanged } = await refusedEverywhere({ value: () => value, folder: '../example-wt' });

    for (const answer of answers) {
      assert.equal(answer.ok, false);
      assert.equal(answer.reason, `${ROOT_VARIABLE} must be an absolute path: ${value}.`);
    }
    assert.equal(unchanged, true);
    assert.equal(existsSync(join(t, 'autopilot-repo-x', 'example-wt')), false);
    assert.equal(existsSync(join(resolve(t, value), 'example-wt')), false);
    if (value.trim() !== '' && value !== '.') assert.equal(existsSync(resolve(t, value)), false);
  });
}

for (const folder of folders) {
  test(`TC-machine-worktrees-root-02 worktrees.folder ${folder} ends in no folder name and is refused by begin, qa-folder and clean --yes`, async () => {
    const { t, answers, unchanged } = await refusedEverywhere({ value: (t) => join(t, 'machine'), folder });

    for (const answer of answers) {
      assert.equal(answer.ok, false);
      assert.equal(answer.reason, `worktrees.folder ${folder} ends in no folder name to put under ${ROOT_VARIABLE} ${join(t, 'machine')}.`);
    }
    assert.equal(unchanged, true);
    assert.equal(existsSync(join(t, 'machine')), false);
  });
}
