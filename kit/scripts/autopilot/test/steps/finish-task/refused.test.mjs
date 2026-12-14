import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { rmSync } from 'node:fs';
import { worktreeFolder } from '../../support/sandbox.mjs';
import { BRANCH, ISSUE, PR, TICKED, UNTICKED, assertUntouched, finishWorld, mergedPull } from './support.mjs';

let world;

afterEach(() => world.service.close());

const CASES = [
  ['a newer open pull request of the branch', { pulls: { [PR]: mergedPull(), [PR + 1]: { branch: BRANCH, state: 'OPEN' } } }, () => `Issue ${ISSUE} has the open pull request #${PR + 1} of ${BRANCH}, so it was not finished.`],
  ['a pull request closed with no merge', { pulls: { [PR]: mergedPull({ state: 'CLOSED' }) } }, () => `Issue ${ISSUE} has no merged pull request on ${BRANCH}, so it was not finished. Use status cancelled for a task that is dropped.`],
  ['no pull request', { pulls: {} }, () => `Issue ${ISSUE} has no merged pull request on ${BRANCH}, so it was not finished. Use status cancelled for a task that is dropped.`],
  ['a worktree folder', {}, () => `Issue ${ISSUE} still has its worktree at ${worktreeFolder(world.context.root, BRANCH)}, so it was not finished. The merge removes it: finish a task only once it is gone.`],
  ['a card waiting for the owner', {}, () => {
    world.github.board.set(ISSUE, 'Waiting for owner');
    return `Issue ${ISSUE} waits for the owner (a card or a question is open), so it was not finished.`;
  }],
];

for (const [name, start, reason] of CASES) {
  test(`TC-finish-task-02 ${name} refuses the task with its reason and changes nothing`, async () => {
    world = await finishWorld(start);
    const expected = reason();

    const answer = await world.finish();

    assert.deepEqual([answer.ok, answer.reason], [false, expected]);
    assert.deepEqual(world.comments(), []);
    assert.equal(world.state(), 'OPEN');
    assert.deepEqual(world.rows(), [ISSUE]);
    assert.deepEqual(world.ledger(), ['in use']);
    assert.deepEqual(world.merged(), []);
    if (name !== 'a card waiting for the owner') assert.deepEqual(world.card(), ['Todo', 'flutter']);
  });
}

test('TC-finish-task-03 an unticked criterion refuses the task, and once ticked through edit-body the same call ends it', async () => {
  world = await finishWorld({ body: UNTICKED });

  const answer = await world.finish();

  assert.deepEqual([answer.ok, answer.reason], [false, `Issue ${ISSUE} has unticked criteria: - [ ] AC2: the first run ends in Done. Tick them with edit-body once they are proved, then call finish again.`]);
  assertUntouched(world, assert);

  assert.equal((await world.edit(TICKED)).ok, true);
  const ended = await world.finish();

  assert.deepEqual([ended.ok, ended.commented, ended.closed, ended.card], [true, true, true, 'Done']);
});

const USAGE = 'Name the issue and its evidence: finish <issue> --evidence-file <file>.';

for (const [name, args] of [['no arguments', () => []], ['no flag', () => [String(ISSUE)]], ['no number', () => ['--evidence-file', world.file]], ['a flag with no file', () => [String(ISSUE), '--evidence-file']]]) {
  test(`TC-finish-task-03 ${name} answers the usage and reads no issue`, async () => {
    world = await finishWorld();

    const answer = await world.finish(args());

    assert.deepEqual([answer.ok, answer.reason], [false, USAGE]);
    assert.equal(world.issueReads(), 0);
    assertUntouched(world, assert);
  });
}

for (const [name, text, says] of [['an empty file', '', /is empty, so nothing was sent/], ['a whitespace file', ' \n\t\n', /is empty, so nothing was sent/], ['a missing file', null, /is not readable: ENOENT/]]) {
  test(`TC-finish-task-03 ${name} is refused with the reason of comment and no issue is read`, async () => {
    world = await finishWorld({ text: text ?? 'x' });
    if (text === null) rmSync(world.file);

    const answer = await world.finish();

    assert.equal(answer.ok, false);
    assert.match(answer.reason, says);
    assert.equal(world.issueReads(), 0);
    assertUntouched(world, assert);
  });
}
