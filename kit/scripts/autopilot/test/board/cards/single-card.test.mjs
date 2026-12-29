import { mainFolder } from '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { AGENT_FIELD } from '../../../parallel/agent.mjs';
import { openCard, openCardOrThrow } from '../../../parallel/card/open.mjs';
import { readSelect } from '../../../parallel/fields/select.mjs';
import { moveTaskOrFail } from '../../../parallel/tasks.mjs';
import { readCardWith } from '../../../parallel/testing/cards.mjs';
import { steps } from '../../../skill.mjs';
import { isCardWrite } from '../../support/board/card-writes.mjs';
import { fakeGitHub } from '../../support/fake-github.mjs';
import { fakeService } from '../../support/fake-service.mjs';

const ISSUE = 42;
const BRANCH = 'ops/demo-card';
const FILLER = Object.fromEntries(Array.from({ length: 29 }, (_, index) => [100 + index, 'Done']));

let service;
let github;
let context;

async function arrange({ board = { [ISSUE]: 'In progress' }, ...options } = {}) {
  service = await fakeService({ rows: [{ issue: ISSUE, title: 'Demo', status: 'progress' }] });
  github = fakeGitHub({ issues: { [ISSUE]: { state: 'OPEN', labels: [] } }, board: { ...FILLER, ...board }, ...options });
  context = { ...mainFolder(), service: service.client() };
}

afterEach(() => service.close());

const counts = () => ({ itemLists: github.itemLists, cardReads: github.cardReads });

test('TC-pack-autopilot-steps-01 begin, status, agent, test-on and the testers learn a card with one single-card read and no item list', async () => {
  await arrange();
  const reads = [];
  const measure = async (name, call, counter = 'cardReads') => {
    const before = github[counter];
    const result = await call();
    reads.push([name, github[counter] - before]);
    return result;
  };

  assert.equal((await measure('begin', () => steps.begin(context, [String(ISSUE), BRANCH]))).ok, true);
  assert.equal((await measure('status', () => steps.status(context, [String(ISSUE), 'review']))).ok, true);
  assert.equal((await measure('agent', () => steps.agent(context, [String(ISSUE), 'ops']))).ok, true);
  assert.equal((await measure('test-on', () => steps['test-on'](context, [String(ISSUE), 'Mobile']))).ok, true);
  github.board.set(ISSUE, 'Ready for test');
  const card = await measure('readCardWith', async () => readCardWith(context.root, ISSUE), 'graphqlCardReads');

  assert.equal(card.status, 'Ready for test');
  assert.deepEqual(reads, [['begin', 1], ['status', 1], ['agent', 0], ['test-on', 0], ['readCardWith', 0]]);
  assert.equal(counts().itemLists, 0);
});

test('TC-pack-autopilot-steps-01 begin from Backlog still leaves the note of a card taken from there', async () => {
  await arrange({ board: { [ISSUE]: 'Backlog' } });

  const result = await steps.begin(context, [String(ISSUE), BRANCH]);

  assert.equal(result.ok, true);
  assert.equal(github.board.get(ISSUE), 'In progress');
  assert.equal(github.itemLists, 0);
});

test('TC-pack-autopilot-steps-01 next reads the board once', async () => {
  await arrange();

  await steps.next(context);

  assert.equal(github.rowsReads, 1);
});

test('TC-pack-autopilot-steps-02 an issue with no card reads an empty status and the step answers as before', async () => {
  await arrange({ board: {} });

  assert.equal(readCardWith(context.root, ISSUE), null);
  const result = await steps.status(context, [String(ISSUE), 'blocked']);

  assert.equal(result.ok, true);
  assert.equal(github.board.get(ISSUE), 'Blocked');
});

test('TC-pack-autopilot-steps-02 a single-card read that hits the rate limit reads an empty status', async () => {
  await arrange();
  github.limitOut = true;

  assert.equal(readCardWith(context.root, ISSUE).status, 'In progress');
  assert.equal(github.graphqlCardReads, 0);
});

test('TC-pack-autopilot-steps-02 an issue on two projects reads the card of Project 1', async () => {
  await arrange();
  github.foreignCards[ISSUE] = [{ project: 7, status: 'Done' }];

  assert.equal(readCardWith(context.root, ISSUE).status, 'In progress');
});

test('TC-card-read-by-owner-01 the read of one card takes the card of this owner, in any letter case, past the same number of another', async () => {
  await arrange({ board: {} });
  github.foreignCards[ISSUE] = [{ project: 1, owner: 'someone-else', status: 'Done' }, { project: 1, owner: 'Example-Owner', status: 'In progress' }];

  const card = readCardWith(context.root, ISSUE);

  assert.deepEqual([card.status, github.graphqlCardReads], ['In progress', 1]);
  assert.deepEqual(openCardOrThrow(context.root, ISSUE), { itemId: `OTHER-${ISSUE}-Example-Owner`, status: 'In progress', archived: false });
});

test('TC-card-read-by-owner-01 a card opened for a step is read and brought back by its own item, not the one of another owner before it', async () => {
  await arrange({ agents: { [ISSUE]: 'ops' } });
  github.foreignCards[ISSUE] = [{ project: 1, owner: 'someone-else', status: 'Done' }];
  github.archived.add(ISSUE);

  const opened = openCard(context.root, ISSUE);

  assert.equal(opened.card.itemId, `ITEM-${ISSUE}`);
  assert.equal(readSelect(context.root, ISSUE, AGENT_FIELD, opened), 'ops');
  await moveTaskOrFail(context, String(ISSUE), 'blocked');
  assert.deepEqual([github.board.get(ISSUE), github.archived.has(ISSUE)], ['Blocked', false]);
});

test('TC-pack-autopilot-steps-03 status on an archived card answers ok false with archived true and does not bring it back', async () => {
  await arrange({ board: { [ISSUE]: 'Todo' } });
  github.archived.add(ISSUE);

  const result = await steps.status(context, [String(ISSUE), 'blocked']);

  assert.equal(result.ok, false);
  assert.equal(result.archived, true);
  assert.equal(github.board.get(ISSUE), 'Todo');
  assert.deepEqual(github.commands.filter((line) => /item-archive|item-add/.test(line) || isCardWrite(line)), []);
});

test('TC-pack-autopilot-steps-03 begin on an archived card answers ok false with archived true and writes nothing to the card', async () => {
  await arrange({ board: { [ISSUE]: 'Todo' } });
  github.archived.add(ISSUE);

  const result = await steps.begin(context, [String(ISSUE), BRANCH]);

  assert.equal(result.ok, false);
  assert.equal(result.archived, true);
  assert.equal(result.agent, undefined);
  assert.equal(github.board.get(ISSUE), 'Todo');
  assert.deepEqual(github.commands.filter((line) => /item-archive|item-add/.test(line) || isCardWrite(line)), []);
});

test('TC-pack-autopilot-steps-03 next lists an open issue whose card is not on the board under noCard and not under todo', async () => {
  await arrange({ board: { [ISSUE]: 'Todo' } });
  github.board.delete(ISSUE);

  const result = await steps.next(context);

  assert.deepEqual(result.noCard.map((row) => row.issue), [ISSUE]);
  assert.deepEqual(result.todo, []);
});
