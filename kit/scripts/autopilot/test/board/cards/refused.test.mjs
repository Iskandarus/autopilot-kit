import { mainFolder } from '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, mock, test } from 'node:test';
import { STATUS } from '../../../parallel/project.mjs';
import { replacePause } from '../../../shell.mjs';
import { steps } from '../../../skill.mjs';
import { ISSUE as PUSHED, taskRepos } from '../../push/support.mjs';
import { fakeGitHub } from '../../support/fake-github.mjs';
import { fakeService } from '../../support/fake-service.mjs';
import { ISSUE, cardWorld } from './support.mjs';

const BASE = 'users/example-owner/projectsV2/1';
const patchLine = (issue, base = BASE) => `gh api --method PATCH ${base}/items/${500000 + issue} --input -`;
const closers = [];
let restorePause;

afterEach(async () => {
  restorePause?.();
  restorePause = null;
  mock.restoreAll();
  for (const close of closers.splice(0)) await close();
});

const made = async (options) => {
  const world = await cardWorld(options);
  closers.push(() => world.close());
  return world;
};

const recordPauses = () => {
  const pauses = [];
  const replaced = replacePause((ms) => pauses.push(ms));
  restorePause = () => replacePause(replaced);
  return pauses;
};

const noGhProject = (world) => assert.deepEqual(world.github.commands.filter((line) => line.startsWith('gh project ')), []);

test('TC-card-catches-up-10 a third PATCH refused with 422 leaves the card in Ready for test and names the PATCH in the reason of Test on', async () => {
  const world = await made({ restFailures: { [patchLine(ISSUE)]: [null, null, 'gh: Validation Failed (HTTP 422)'] } });

  const result = await steps.status(world.context, [String(ISSUE), 'readytest', '--test-on', 'Desktop']);

  assert.equal(result.ok, true);
  assert.equal(world.github.board.get(ISSUE), 'Ready for test');
  assert.deepEqual(result.testOn, { ok: false, reason: `gh api --method PATCH ${BASE}/items/507012 --input - failed: gh: Validation Failed (HTTP 422)` });
  noGhProject(world);
});

test('TC-card-catches-up-10 a PATCH refused with 502 answers ok false and leaves the card, and the same call again moves it', async () => {
  const world = await made({ restFailures: { [patchLine(ISSUE)]: ['gh: Bad Gateway (HTTP 502)'] } });

  const refused = await steps.status(world.context, [String(ISSUE), 'blocked']);

  assert.equal(refused.ok, false);
  assert.equal(world.github.board.get(ISSUE), 'In review');

  const again = await steps.status(world.context, [String(ISSUE), 'blocked']);

  assert.equal(again.ok, true);
  assert.equal(world.github.board.get(ISSUE), 'Blocked');
  noGhProject(world);
});

test('TC-card-catches-up-10 a search refused with 502 answers ok false and sends no PATCH and no gh project command', async () => {
  const search = `gh api --method GET ${BASE}/items -F q=${ISSUE} -F per_page=100`;
  const world = await made({ restFailures: { [search]: ['gh: Bad Gateway (HTTP 502)'] } });

  const result = await steps.status(world.context, [String(ISSUE), 'blocked']);

  assert.equal(result.ok, false);
  assert.equal(world.github.board.get(ISSUE), 'In review');
  assert.deepEqual(world.github.commands.filter((line) => line.includes('--method PATCH')), []);
  noGhProject(world);
});

test('TC-card-catches-up-10 a board with no option In review answers ok false, sends no PATCH and warns with the missing status', async () => {
  const warnings = [];
  mock.method(console, 'warn', (text) => warnings.push(text));
  const world = await made({ board: 'In progress', statusOptions: ['Todo', 'In progress', 'Done'] });

  const result = await steps.status(world.context, [String(ISSUE), 'review']);

  assert.equal(result.ok, false);
  assert.deepEqual(world.github.commands.filter((line) => line.includes('--method PATCH')), []);
  assert.ok(warnings.some((text) => text.includes('Project 1 has no status "In review".')), warnings.join('\n'));
  noGhProject(world);
});

for (const [kind, projectsOn] of [['users', 'users'], ['orgs', 'orgs']]) {
  test(`TC-card-catches-up-11 a PATCH under ${kind} refused once as too quick is sent again after 60 s and the step answers ok true`, async () => {
    const pauses = recordPauses();
    const world = await made({ restFailures: { [patchLine(ISSUE, `${kind}/example-owner/projectsV2/1`)]: ['gh: was submitted too quickly (HTTP 403)'] } });
    world.github.projectsOn = projectsOn;

    const result = await steps.status(world.context, [String(ISSUE), 'blocked']);

    assert.equal(result.ok, true);
    assert.deepEqual(pauses, [60000]);
    assert.equal(world.github.board.get(ISSUE), 'Blocked');
  });
}

for (const [kind, projectsOn] of [['users', 'users'], ['orgs', 'orgs']]) {
  test(`TC-card-catches-up-11 three refusals of the PATCH under ${kind} make push answer retry, and the next push moves the card and opens no second pull request`, async () => {
    const pauses = recordPauses();
    const service = await fakeService({ rows: [{ issue: PUSHED, title: 'Push demo', status: 'progress' }] });
    closers.push(() => service.close());
    const tooQuick = 'gh: was submitted too quickly (HTTP 403)';
    const github = fakeGitHub({ realGit: true, board: { [PUSHED]: STATUS.progress }, restFailures: { [patchLine(PUSHED, `${kind}/example-owner/projectsV2/1`)]: [tooQuick, tooQuick, tooQuick] } });
    github.projectsOn = projectsOn;
    const repos = taskRepos();
    const context = { ...mainFolder(), root: repos.root, service: service.client() };
    const args = [String(PUSHED), '--title', 'Push demo', '--body-file', repos.bodyFile];
    const creations = () => github.commands.filter((line) => line.startsWith('gh api --method POST repos/{owner}/{repo}/pulls'));

    const refused = await steps.push(context, args);

    assert.deepEqual([refused.ok, refused.retry], [false, true]);
    assert.deepEqual(pauses, [60000, 120000]);
    assert.equal(github.board.get(PUSHED), STATUS.progress);

    const again = await steps.push(context, args);

    assert.equal(again.ok, true);
    assert.equal(github.board.get(PUSHED), STATUS.review);
    assert.equal(creations().length, 1);
  });
}
