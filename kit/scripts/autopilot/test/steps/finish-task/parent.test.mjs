import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { steps } from '../../../skill.mjs';
import { fakeGitHub } from '../../support/fake-github.mjs';
import { fakeService } from '../../support/fake-service.mjs';
import { mainFolder } from '../../support/sandbox.mjs';
import { entryOf, ledgerEntries, seed } from '../../leftovers/marks/support.mjs';
import { EVIDENCE } from './support.mjs';

const PARENT = 7010;
const BODY = '## Done when\n\n- [ ] Its sub-issues are closed\n';
const services = [];

afterEach(async () => {
  await Promise.all(services.splice(0).map((service) => service.close()));
});

async function parentWorld(closedParts, column = 'Blocked') {
  const service = await fakeService({ rows: [] });
  services.push(service);
  const parts = { 7011: 'CLOSED', 7012: 'CLOSED', 7013: 'CLOSED' };
  const issues = { [PARENT]: { state: 'OPEN', labels: [], body: BODY } };
  for (const [number, state] of Object.entries(parts)) issues[number] = { state: closedParts.includes(Number(number)) ? state : 'OPEN', labels: [] };
  const github = fakeGitHub({ issues, board: { [PARENT]: column }, agents: { [PARENT]: 'flutter' }, parents: { 7011: PARENT, 7012: PARENT, 7013: PARENT } });
  const context = { ...mainFolder(), service: service.client(), ledgerLock: {} };
  await steps.start(context);
  seed([entryOf('parent', { task: 9999 })]);
  github.commands.length = 0;
  const scratch = join(context.root, '..', 'scratch');
  mkdirSync(scratch, { recursive: true });
  const file = join(scratch, 'evidence.md');
  writeFileSync(file, EVIDENCE);
  return { github, run: () => steps.finish(context, [String(PARENT), '--evidence-file', file]) };
}

test('TC-finish-task-04 a parent with no begin event and all its parts closed ends in Done, with no pull request read and no worktree looked at', async () => {
  const { github, run } = await parentWorld([7011, 7012, 7013]);

  const answer = await run();

  assert.deepEqual([answer.ok, answer.commented, answer.closed, answer.card, answer.ledger], [true, true, true, 'Done', { ok: true, marked: 0 }]);
  assert.equal(github.issues[PARENT].state, 'CLOSED');
  assert.deepEqual([github.board.get(PARENT), github.agents.get(PARENT) ?? null], ['Done', null]);
  assert.deepEqual(github.comments.map(({ text }) => text), [EVIDENCE]);
  assert.equal(github.commands.some((line) => line.includes('/pulls') || line.includes('worktree')), false);
  assert.deepEqual(ledgerEntries().map(({ state }) => state), ['in use']);
});

test('TC-finish-task-04 a parent with two of three parts open is refused with the bullet named, and nothing changes', async () => {
  const { github, run } = await parentWorld([7011]);

  const answer = await run();

  assert.deepEqual([answer.ok, answer.reason], [false, `Issue ${PARENT} has unticked criteria: - [ ] Its sub-issues are closed (2 of 3 parts are still open). Tick them with edit-body once they are proved, then call finish again.`]);
  assert.deepEqual([github.comments, github.issues[PARENT].state, github.board.get(PARENT)], [[], 'OPEN', 'Blocked']);
});

test('TC-finish-task-08 a parent in progress with all its parts closed is finished', async () => {
  const { github, run } = await parentWorld([7011, 7012, 7013], 'In progress');

  const answer = await run();

  assert.deepEqual([answer.ok, answer.card], [true, 'Done']);
  assert.equal(github.issues[PARENT].state, 'CLOSED');
});

test('TC-finish-task-08 a parent in progress with a part open is refused as at work', async () => {
  const { github, run } = await parentWorld([7011, 7012], 'In progress');

  const answer = await run();

  assert.deepEqual([answer.ok, answer.reason], [false, `Issue ${PARENT} is at work (In progress), so it was not finished.`]);
  assert.deepEqual([github.comments, github.issues[PARENT].state, github.board.get(PARENT)], [[], 'OPEN', 'In progress']);
});
