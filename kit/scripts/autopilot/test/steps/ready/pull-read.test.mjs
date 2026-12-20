import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { afterEach, test } from 'node:test';
import { answerLiterally } from '../../support/rest/literal.mjs';
import { BRANCH, C1, HOLDER, NODE_COMMAND, PR, SIX_COMMANDS, arrange, testQueue } from './support.mjs';

process.env.AUTOPILOT_RESOURCES_HOLDER = HOLDER;

const READ = 'gh api repos/{owner}/{repo}/pulls/7205';
const URL_7205 = 'https://github.com/owner/repo/pull/7205';
const OPEN_7205 = { state: 'open', merged: false, mergeable: true, head: { ref: BRANCH, sha: C1 }, body: '- [x] tests', html_url: URL_7205 };
const TOOLS = /^(flutter|dart|node)/;
const filesPage = (page) => `gh api --method GET repos/{owner}/{repo}/pulls/7205/files -F per_page=100 -F page=${page}`;
const DOCS = Array.from({ length: 100 }, (_, index) => `docs/${index + 1}.md`);

let world;

afterEach(() => world?.service.close());

/** The ready world on a fake clock with the REST read of pull request 7205 answering `pull` when given. */
async function readyWorld({ pull, ...options } = {}) {
  world = await arrange(options);
  world.context.queue = testQueue().queue;
  if (pull) answerLiterally({ [READ]: pull });
  return world;
}

const checkFolders = () => world.github.folders.filter(({ line }) => TOOLS.test(line)).map(({ cwd }) => resolve(cwd));

test('TC-rest-pull-reads-01 ready --solo reads pull request 7205 through REST and answers its url after the checks in the worktree of ops/demo-gates', async () => {
  await readyWorld({ pull: OPEN_7205 });

  const result = await world.ready('--solo');

  assert.deepEqual(result, { ok: true, url: URL_7205, row: true });
  assert.deepEqual(world.ran(), SIX_COMMANDS);
  assert.ok(checkFolders().every((folder) => folder.startsWith(resolve(world.worktree))), JSON.stringify(checkFolders()));
  assert.ok(world.github.commands.includes(READ));
});

test('TC-rest-pull-reads-01 ready --solo refuses a pull request REST answers closed and merged', async () => {
  await readyWorld({ pull: { ...OPEN_7205, state: 'closed', merged: true } });

  const result = await world.ready('--solo');

  assert.deepEqual(result, { ok: false, reason: `Pull request #${PR} is not open.` });
  assert.deepEqual(world.ran(), []);
});

test('TC-rest-pull-reads-02 a mergeable of null, GitHub still computing, passes the conflict gate and ready goes on to its checks', async () => {
  await readyWorld({ pull: { ...OPEN_7205, mergeable: null } });

  const result = await world.ready();

  assert.deepEqual(result, { ok: true });
  assert.deepEqual(world.ran(), SIX_COMMANDS);
});

test('TC-rest-pull-reads-02 a mergeable of false refuses with the conflict and runs no check', async () => {
  await readyWorld({ pull: { ...OPEN_7205, mergeable: false } });

  const result = await world.ready();

  assert.deepEqual(result, { ok: false, reason: `Pull request #${PR} conflicts with main: rebase on origin/main and push.` });
  assert.deepEqual(world.ran(), []);
});

test('TC-rest-pull-reads-03 a file on the second REST page of 100 brings in the checks of its area', async () => {
  await readyWorld({ pulls: { 7205: { branch: BRANCH, head: C1, files: [...DOCS, 'app/lib/a.dart'] } } });

  const result = await world.ready();

  assert.deepEqual(result, { ok: true });
  assert.deepEqual(world.ran(), SIX_COMMANDS);
  assert.deepEqual(world.github.commands.filter((line) => line.includes('/pulls/7205/files')).slice(0, 2), [filesPage(1), filesPage(2)]);
});

test('TC-rest-pull-reads-03 the 100 docs files alone run no check of the app area', async () => {
  await readyWorld({ pulls: { 7205: { branch: BRANCH, head: C1, files: DOCS } } });

  const result = await world.ready();

  assert.deepEqual(result, { ok: true });
  assert.deepEqual(world.ran(), ['node scripts/check-repo-form.mjs', NODE_COMMAND]);
  assert.ok(world.github.commands.includes(filesPage(2)));
});

test('TC-task-diff-settings-01 a file moved out of the app area into docs brings in the checks of the area it left', async () => {
  await readyWorld({ pulls: { 7205: { branch: BRANCH, head: C1, files: [{ filename: 'docs/a.md', previous_filename: 'app/lib/a.dart' }] } } });

  const result = await world.ready();

  assert.deepEqual(result, { ok: true });
  assert.deepEqual(world.ran(), SIX_COMMANDS);
});
