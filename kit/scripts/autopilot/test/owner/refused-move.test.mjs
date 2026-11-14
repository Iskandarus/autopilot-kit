import { mainFolder, worktreeFolder } from '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { connect } from '../../service/api.mjs';
import { steps } from '../../skill.mjs';
import { fakeGitHub } from '../support/fake-github.mjs';
import { fakeService } from '../support/fake-service.mjs';
import { openJournal } from './support.mjs';

const ISSUE = 7012;
const PR = 7205;
const BRANCH = 'flutter/pause-upload';
const ASK = [String(ISSUE), 'Which name?', 'First (recommended)'];
const READY = [String(ISSUE), String(PR), 'Adds pause.'];

let service;
let github;
let context;
let logged;

afterEach(() => service.close());

async function arrange({ board, status }) {
  service = await fakeService({ rows: [{ issue: ISSUE, title: 'Pause an upload', status }] });
  github = fakeGitHub({ issues: { [ISSUE]: { state: 'OPEN', labels: [], title: 'Pause an upload' } }, board: { [ISSUE]: board }, pulls: { [PR]: { branch: BRANCH } } });
  context = { ...mainFolder(), service: connect({ url: service.url, token: service.token }) };
  worktreeFolder(context.root, BRANCH);
  logged = openJournal(github);
  github.writesRefused = true;
}

for (const [board, status] of [['In review', 'review'], ['Todo', 'todo']]) {
  test(`TC-drop-needs-owner-label-04 a refused move of the card in ${board} is retried without a second question`, async () => {
    await arrange({ board, status });

    const refused = await steps.ask(context, ASK);

    assert.equal(refused.ok, false);
    assert.equal(refused.retry, true);
    assert.match(refused.reason, new RegExp(`${ISSUE}.*Waiting for owner`));
    assert.equal(github.board.get(ISSUE), board);
    assert.deepEqual(github.issues[ISSUE].labels, []);
    assert.equal(service.state.questions.length, 1);

    github.writesRefused = false;
    const taken = await steps.ask(context, ASK);

    assert.deepEqual(taken, { ok: true });
    assert.equal(github.board.get(ISSUE), 'Waiting for owner');
    assert.equal(service.state.questions.length, 1);
    assert.deepEqual(github.comments.map((comment) => comment.text), ['Which name?']);
    assert.equal(logged().filter((event) => event.event === 'ask').length, 1);
  });
}

test('TC-drop-needs-owner-label-04 a changed question after a refused move is a new question', async () => {
  await arrange({ board: 'In review', status: 'review' });
  await steps.ask(context, ASK);

  github.writesRefused = false;
  const changed = await steps.ask(context, [String(ISSUE), 'Which colour?', 'Red (recommended)']);

  assert.deepEqual(changed, { ok: true });
  assert.equal(service.state.questions.length, 2);
});

test('TC-drop-needs-owner-label-05 a refused move of a ready card is retried without a second card or a second check run', async () => {
  await arrange({ board: 'In review', status: 'review' });

  const refused = await steps.ready(context, READY);

  assert.equal(refused.ok, false);
  assert.equal(refused.retry, true);
  assert.match(refused.reason, new RegExp(`${ISSUE}.*Waiting for owner`));
  assert.equal(github.board.get(ISSUE), 'In review');
  assert.equal(service.state.cards.length, 1);
  const checked = github.commands.filter((line) => line.startsWith('node ')).length;
  assert.ok(checked > 0);

  github.writesRefused = false;
  const taken = await steps.ready(context, READY);

  assert.deepEqual(taken, { ok: true });
  assert.equal(github.board.get(ISSUE), 'Waiting for owner');
  assert.equal(service.state.cards.length, 1);
  assert.equal(github.commands.filter((line) => line.startsWith('node ')).length, checked);
});

test('TC-drop-needs-owner-label-05 ready --solo with a refused move answers retry', async () => {
  await arrange({ board: 'In review', status: 'review' });

  const refused = await steps.ready(context, [String(ISSUE), String(PR), '--solo']);

  assert.equal(refused.ok, false);
  assert.equal(refused.retry, true);
});
