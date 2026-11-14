import '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { worktreePath } from '../../parallel/worktrees.mjs';
import { steps } from '../../skill.mjs';
import { fakeGitHub, pullUrl } from '../support/fake-github.mjs';
import { BRANCH, ISSUE, PR, contextOf, serviceWithRow } from './support.mjs';

const SCRIPT_CHECKS = /^node (scripts\/check-repo-form\.mjs|--test)/;
const OUTSIDE_THE_ROADMAP = (request) => !/^\S+ \/api\/roadmap/.test(request);

let service;

afterEach(() => service.close());

test('TC-solo-main-folder-04 ready runs every check in the main folder that holds the branch, makes no worktree and posts the card', async () => {
  service = await serviceWithRow('progress');
  const github = fakeGitHub({ branch: BRANCH, board: { [ISSUE]: 'In progress' }, pulls: { [PR]: { branch: BRANCH, files: ['app/lib/x.dart', 'scripts/x.mjs'] } } });
  const context = contextOf(service);
  const app = join(context.root, 'app');

  const result = await steps.ready(context, [String(ISSUE), String(PR), 'Done.']);

  assert.equal(result.ok, true);
  assert.deepEqual(github.folders.filter(({ line }) => /^(flutter|dart|node)/.test(line)), [
    { line: 'node scripts/check-repo-form.mjs', cwd: context.root },
    { line: 'flutter pub get', cwd: app },
    { line: 'dart format --output=none --set-exit-if-changed lib test integration_test', cwd: app },
    { line: 'flutter analyze', cwd: app },
    { line: 'flutter test', cwd: app },
    { line: 'node --test scripts/**/*.test.mjs', cwd: context.root },
  ]);
  assert.deepEqual(github.commands.filter((line) => line.startsWith('git worktree')), []);
  assert.equal(existsSync(worktreePath(context.root, BRANCH)), false);
  assert.deepEqual(service.state.cards.map(({ issue, pr }) => ({ issue, pr })), [{ issue: ISSUE, pr: PR }]);
});

async function arrangeSolo({ pull = {}, ...options } = {}) {
  service = await serviceWithRow('progress');
  const github = fakeGitHub({ branch: BRANCH, board: { [ISSUE]: 'In progress' }, pulls: { [PR]: { branch: BRANCH, files: ['scripts/x.mjs'], ...pull } }, ...options });
  return { github, context: contextOf(service) };
}

test('TC-solo-no-bot-01 ready --solo runs every check in the main folder, moves the card to Waiting for owner and gives the link, with no card and no label', async () => {
  const { github, context } = await arrangeSolo({ pull: { body: '## Done\n\n- [x] AC1 done\n' } });

  const result = await steps.ready(context, [String(ISSUE), String(PR), '--solo']);

  assert.deepEqual(result, { ok: true, url: pullUrl(PR), row: true });
  assert.deepEqual(github.folders.filter(({ line }) => SCRIPT_CHECKS.test(line)), [
    { line: 'node scripts/check-repo-form.mjs', cwd: context.root },
    { line: 'node --test scripts/**/*.test.mjs', cwd: context.root },
  ]);
  assert.deepEqual(github.commands.filter((line) => line.startsWith('git worktree')), []);
  assert.equal(github.board.get(ISSUE), 'Waiting for owner');
  assert.equal(service.state.rows[0].status, 'owner');
  assert.deepEqual(service.state.cards, []);
  assert.deepEqual(github.issues[ISSUE].labels, []);
});

const refusals = [
  { name: 'an unticked line in the description', pull: { body: '- [x] AC1 done\n- [ ] AC2 covered by a test\n' }, reason: /unticked items: - \[ \] AC2 covered by a test/ },
  { name: 'a failing node --test', options: { failing: ['node --test'] }, reason: /Failed on the branch head: node --test/ },
  { name: 'a summary', words: ['Done.'], reason: /ready --solo takes no summary and no --ru-title/ },
  { name: 'a --ru-title', words: ['--ru-title', 'X'], reason: /ready --solo takes no summary and no --ru-title/ },
];

for (const { name, pull, options, words = [], reason } of refusals) {
  test(`TC-solo-no-bot-02 ready --solo refuses ${name}, leaves the card In progress and sends the service nothing outside the roadmap`, async () => {
    const { github, context } = await arrangeSolo({ pull, ...options });

    const result = await steps.ready(context, [String(ISSUE), String(PR), ...words, '--solo']);

    assert.equal(result.ok, false);
    assert.match(result.reason, reason);
    assert.equal(github.board.get(ISSUE), 'In progress');
    assert.equal(service.state.rows[0].status, 'progress');
    assert.deepEqual(service.state.requests.filter(OUTSIDE_THE_ROADMAP), []);
  });
}
