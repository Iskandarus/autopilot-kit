import { HOME, mainFolder, worktreeFolder } from '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { connect } from '../../service/api.mjs';
import { openState } from '../../service/state.mjs';
import { steps } from '../../skill.mjs';
import { fakeClock } from '../support/clock/fake-clock.mjs';
import { heldEvents } from '../support/clock/held-events.mjs';
import { fakeGitHub, issueUrl } from '../support/fake-github.mjs';
import { fakeService } from '../support/fake-service.mjs';

const ISSUE = 7012;
const PR = 7205;
const BRANCH = 'flutter/pause-upload';

let journal;
let service;
let github;
let context;

beforeEach(async () => {
  journal = [];
  service = await fakeService({ journal, rows: [{ issue: ISSUE, title: 'Pause an upload', status: 'test' }] });
  github = fakeGitHub({
    journal,
    issues: { [ISSUE]: { state: 'OPEN', labels: ['reopened'], title: 'Pause an upload' } },
    board: { [ISSUE]: 'In test' },
    pulls: { [PR]: { branch: BRANCH } },
  });
  context = { ...mainFolder(), service: connect({ url: service.url, token: service.token }) };
  worktreeFolder(context.root, BRANCH);
});

afterEach(() => {
  rmSync(join(HOME, '.claude', 'autopilot-thresholds.json'), { force: true });
  return service.close();
});

async function closedService() {
  const gone = await fakeService();
  await gone.close();
  return connect({ url: gone.url, token: gone.token });
}

test('ready posts the card, then puts the task with the owner on the board and in its row', async () => {
  const result = await steps.ready(context, [String(ISSUE), String(PR), 'Adds', 'pause.']);

  assert.deepEqual(result, { ok: true });
  assert.deepEqual(service.state.cards, [{ issue: ISSUE, pr: PR, title: 'Pause an upload', summary: 'Adds pause.', url: issueUrl(ISSUE) }]);
  assert.deepEqual(github.issues[ISSUE].labels, []);
  assert.equal(github.board.get(ISSUE), 'Waiting for owner');
  assert.equal(service.state.rows[0].status, 'owner');
  assert.ok(journal.indexOf(`card ${ISSUE}`) < journal.indexOf(`board ${ISSUE} Waiting for owner`));
});

test('a card the service does not take leaves the task where it was', async () => {
  service.state.refused.add('card');

  const result = await steps.ready(context, [String(ISSUE), String(PR), 'Adds pause.']);

  assert.equal(result.ok, false);
  assert.equal(result.retry, true);
  assert.match(result.reason, /did not take the card/);
  assert.deepEqual(github.issues[ISSUE].labels, ['reopened']);
  assert.equal(github.board.get(ISSUE), 'In test');
  assert.equal(service.state.rows[0].status, 'test');
});

test('ready posts no card when a check fails on the branch head', async () => {
  github.failing.add('node scripts/check-repo-form.mjs');

  const result = await steps.ready(context, [String(ISSUE), String(PR), 'Adds pause.']);

  assert.equal(result.ok, false);
  assert.match(result.reason, /check-repo-form/);
  assert.deepEqual(service.state.cards, []);
});

test('ask puts the question on the issue and in the bot with at most four options', async () => {
  const options = ['First (recommended)', 'Second', 'Third', 'Fourth', 'Fifth'];

  const result = await steps.ask(context, [String(ISSUE), 'Which name?', ...options]);

  assert.deepEqual(result, { ok: true });
  assert.deepEqual(github.comments.map((comment) => comment.text), ['Which name?']);
  assert.deepEqual(github.issues[ISSUE].labels, ['reopened']);
  assert.deepEqual(service.state.questions, [{ issue: ISSUE, title: 'Pause an upload', question: 'Which name?', options: options.slice(0, 4), url: issueUrl(ISSUE) }]);
  assert.equal(github.board.get(ISSUE), 'Waiting for owner');
  assert.equal(service.state.rows[0].status, 'owner');
  assert.ok(journal.indexOf(`question ${ISSUE}`) < journal.indexOf(`board ${ISSUE} Waiting for owner`));
});

test('a question the service refuses stays on the issue once, and the task moves only when a retry is taken', async () => {
  service.state.refused.add('question');

  const refused = await steps.ask(context, [String(ISSUE), 'Which name?', 'First (recommended)']);

  assert.equal(refused.ok, false);
  assert.equal(refused.retry, true);
  assert.match(refused.reason, /question is on the issue/);
  assert.equal(github.board.get(ISSUE), 'In test');
  assert.equal(service.state.rows[0].status, 'test');

  service.state.refused.clear();
  const taken = await steps.ask(context, [String(ISSUE), 'Which name?', 'First (recommended)']);

  assert.deepEqual(taken, { ok: true });
  assert.deepEqual(github.comments.map((comment) => comment.text), ['Which name?']);
  assert.equal(service.state.questions.length, 1);
  assert.equal(github.board.get(ISSUE), 'Waiting for owner');
});

test('a question the service does not answer is still on the issue, and ask says so', async () => {
  const result = await steps.ask({ ...context, service: await closedService() }, [String(ISSUE), 'Which name?']);

  assert.equal(result.ok, false);
  assert.match(result.reason, /question is on the issue/);
  assert.deepEqual(github.comments.map((comment) => comment.text), ['Which name?']);
});

test('wait returns as soon as the owner does something new', async () => {
  const clock = fakeClock();
  const held = heldEvents(clock, (poll) => (poll === 2 ? [{ id: 1, kind: 'note' }] : undefined));

  const result = await steps.wait({ ...context, service: held, clock }, ['0.5']);

  assert.deepEqual(result, { ownerActed: true });
  assert.equal(held.polls.length, 2);
  assert.equal(clock.now(), 5000);
  assert.deepEqual(held.acks, []);
});

test('wait does not wake for an event the last read already saw', async () => {
  const seen = service.addEvent('mystery');
  const state = openState(context.stateDir);
  state.data.lastSeen = seen.id;
  state.save();

  const result = await steps.wait(context, ['0.02']);

  assert.deepEqual(result, { ownerActed: false });
});

