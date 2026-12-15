import { HOME, mainFolder } from '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { logEvent } from '../../run/events.mjs';
import { startJournal } from '../../run/journal.mjs';
import { DECIDE } from '../../service/events.mjs';
import { steps } from '../../skill.mjs';
import { REST_CARD_WRITE } from '../support/board/card-writes.mjs';
import { fakeGitHub } from '../support/fake-github.mjs';
import { fakeService } from '../support/fake-service.mjs';

const ISSUE = 7012;
const PR = 7205;
const THRESHOLDS = join(HOME, '.claude', 'autopilot-thresholds.json');

let journal;
let service;
let github;
let context;

const posted = () => github.comments.map((comment) => [comment.issue, comment.text]);

function before(first, second) {
  const [a, b] = [journal.indexOf(first), journal.indexOf(second)];
  assert.ok(a !== -1 && b !== -1 && a < b, `"${first}" comes before "${second}" in ${JSON.stringify(journal)}`);
}

beforeEach(async () => {
  journal = [];
  service = await fakeService({ journal, rows: [{ issue: ISSUE, title: 'Pause an upload', status: 'owner' }] });
  github = fakeGitHub({
    journal,
    issues: { [ISSUE]: { state: 'OPEN', labels: [] } },
    board: { [ISSUE]: 'Waiting for owner' },
  });
  context = { ...mainFolder(), service: service.client() };
});

afterEach(() => service.close());

test('a send back comments on the issue, reopens it and puts the card in Todo', async () => {
  service.addEvent('send_back', { issue: ISSUE, pr: PR, data: { text: 'Rename the button.' } });

  const result = await steps.next(context);

  assert.deepEqual(posted(), [[ISSUE, `Owner: send back (in Russian):\n\nRename the button.`]]);
  assert.match(github.comments[0].body, /<!-- autopilot event 1 -->$/);
  assert.deepEqual(github.issues[ISSUE].labels, ['reopened']);
  assert.equal(github.board.get(ISSUE), 'Todo');
  assert.equal(service.state.rows[0].status, 'todo');
  assert.deepEqual(result.reopened.map((row) => row.issue), [ISSUE]);
  before(`comment ${ISSUE}`, `board ${ISSUE} Todo`);
  before(`board ${ISSUE} Todo`, 'ack 1');
});

test('an answer goes on the issue and the task goes back to Todo', async () => {
  service.addEvent('answer', { issue: ISSUE, data: { option: 1, text: 'Use the second name.' } });

  const result = await steps.next(context);

  assert.deepEqual(posted(), [[ISSUE, "Owner's answer:\n\nUse the second name."]]);
  assert.deepEqual(github.issues[ISSUE].labels, []);
  assert.equal(github.board.get(ISSUE), 'Todo');
  assert.deepEqual(result.todo.map((row) => row.issue), [ISSUE]);
  before(`comment ${ISSUE}`, 'ack 1');
});

test('a skip changes nothing on GitHub and is acknowledged', async () => {
  service.addEvent('skip', { issue: ISSUE, pr: PR });

  const result = await steps.next(context);

  assert.deepEqual(result.skipped, [{ issue: ISSUE, pr: PR }]);
  assert.deepEqual(github.comments, []);
  assert.equal(github.board.get(ISSUE), 'Waiting for owner');
  assert.ok(service.state.events[0].acked);
});

test('notes come back to the chat, and one about a task is posted on its issue', async () => {
  const aboutTask = `#${ISSUE} the lock screen flickers`;
  service.addEvent('note', { issue: ISSUE, data: { text: aboutTask } });
  service.addEvent('note', { data: { text: 'Take the Windows rows first.' } });

  const result = await steps.next(context);

  assert.deepEqual(result.notes.map((note) => [note.issue, note.text]), [[ISSUE, aboutTask], [null, 'Take the Windows rows first.']]);
  assert.deepEqual(posted(), [[ISSUE, `Owner's note (in Russian):\n\n${aboutTask}`]]);
  assert.ok(service.state.events.every((event) => event.acked));
});

test('a stop writes the file the loop stops on, and the queue is not built', async () => {
  service.addEvent('stop', { data: { mode: 'now' } });

  const result = await steps.next(context);

  assert.ok(existsSync(join(context.stateDir, 'STOP_NOW')));
  assert.equal(result.todo, undefined);
  service.addEvent('stop', { data: { mode: 'graceful' } });
  await steps.next(context);
  assert.ok(existsSync(join(context.stateDir, 'STOP')));
});

const readThresholds = () => JSON.parse(readFileSync(THRESHOLDS, 'utf8'));

test('TC-limits-per-window-05 a limit event for 7d on a file with 20 and 20 writes 5h 20 and 7d 70 and reports both', async () => {
  writeFileSync(THRESHOLDS, JSON.stringify({ '5h': 20, '7d': 20 }));
  service.addEvent('limit', { data: { window: '7d', percent: 70 } });

  await steps.next(context);

  assert.deepEqual(readThresholds(), { '5h': 20, '7d': 70 });
  assert.deepEqual(service.state.limits.thresholds, { '5h': 20, '7d': 70 });
  assert.ok(service.state.events[0].acked);
});

test('TC-limits-per-window-05 a limit event with only a percent sets both windows', async () => {
  writeFileSync(THRESHOLDS, JSON.stringify({ '5h': 20, '7d': 70 }));
  service.addEvent('limit', { data: { percent: 35 } });

  await steps.next(context);

  assert.deepEqual(readThresholds(), { '5h': 35, '7d': 35 });
  assert.ok(service.state.events[0].acked);
});

test('an event is acknowledged only once it is carried out, and is tried again on the next read', async () => {
  github.failing.add(`gh api --method POST repos/{owner}/{repo}/issues/${ISSUE}/comments`);
  service.addEvent('answer', { issue: ISSUE, data: { option: null, text: 'Yes.' } });
  service.addEvent('skip', { issue: ISSUE, pr: PR });

  const first = await steps.next(context);

  assert.deepEqual(first.failed.map((failure) => [failure.id, failure.kind]), [[1, 'answer']]);
  assert.deepEqual(service.state.events.map((event) => event.acked), [false, true]);
  assert.deepEqual(posted(), []);

  github.failing.clear();
  const second = await steps.next(context);

  assert.deepEqual(second.failed, []);
  assert.deepEqual(service.state.events.map((event) => event.acked), [true, true]);
  assert.deepEqual(posted(), [[ISSUE, "Owner's answer (in Russian):\n\nYes."]]);
});

test('a board step that fails once is tried again, and the comment comes before it exactly once', async () => {
  github.failing.add(REST_CARD_WRITE);
  service.addEvent('send_back', { issue: ISSUE, pr: PR, data: { text: 'Rename the button.' } });

  const first = await steps.next(context);

  assert.match(first.failed[0].reason, /did not move to Todo/);
  assert.deepEqual(posted(), [[ISSUE, 'Owner: send back (in Russian):\n\nRename the button.']]);
  assert.equal(service.state.events[0].acked, false);

  github.failing.clear();
  await steps.next(context);

  assert.equal(github.board.get(ISSUE), 'Todo');
  assert.equal(github.comments.length, 1);
  assert.ok(service.state.events[0].acked);
});

for (const [name, kind, data] of [
  ['a send back', 'send_back', { text: 'Rename the button.' }],
  ['an answer', 'answer', { option: 0, text: 'The first name.' }],
  ['a note', 'note', { text: `#${ISSUE} the lock screen flickers` }],
]) {
  test(`${name} whose acknowledgement fails is acknowledged by the next next without a second comment`, async () => {
    service.state.failingAcks = 1;
    service.addEvent(kind, { issue: ISSUE, pr: PR, data });

    const first = await steps.next(context);
    const second = await steps.next(context);

    assert.equal(first.failed.length, 1);
    assert.deepEqual(second.failed, []);
    assert.ok(service.state.events[0].acked);
    assert.equal(github.comments.length, 1);
  });
}

test('a marker past the thirtieth comment of the issue still keeps the comment from repeating', async () => {
  for (let index = 1; index <= 35; index += 1) {
    const body = index === 33 ? "Owner's answer:\n\nYes.\n\n<!-- autopilot event 1 -->" : `Comment ${index}`;
    github.comments.push({ issue: ISSUE, body, text: body });
  }
  service.addEvent('answer', { issue: ISSUE, data: { option: null, text: 'Yes.' } });

  const result = await steps.next(context);

  assert.deepEqual(result.failed, []);
  assert.equal(github.comments.length, 35);
  assert.ok(service.state.events[0].acked);
});

test('an event of an unknown kind is left for a newer autopilot', async () => {
  service.addEvent('mystery', { issue: ISSUE });

  const result = await steps.next(context);

  assert.equal(result.failed[0].kind, 'mystery');
  assert.equal(service.state.events[0].acked, false);
});

const RUSSIAN_WORDS = '\u041f\u0435\u0440\u0435\u0438\u043c\u0435\u043d\u0443\u0439\u0442\u0435 \u043a\u043d\u043e\u043f\u043a\u0443.';

test('TC-steps-in-russian-03 a pressed option goes on the issue as the English option, once with its event marker', async () => {
  service.addEvent('answer', { issue: ISSUE, data: { kind: 'option', option: 1, text: 'Rename' } });

  await steps.next(context);
  await steps.next(context);

  assert.deepEqual(posted(), [[ISSUE, "Owner's answer:\n\nRename"]]);
  assert.match(github.comments[0].body, /<!-- autopilot event 1 -->$/);
});

test('TC-steps-in-russian-03 typed words go on the issue as typed under the in-Russian heading, once with their event marker', async () => {
  service.addEvent('answer', { issue: ISSUE, data: { kind: 'text', option: null, text: RUSSIAN_WORDS } });

  await steps.next(context);
  await steps.next(context);

  assert.deepEqual(posted(), [[ISSUE, `Owner's answer (in Russian):\n\n${RUSSIAN_WORDS}`]]);
  assert.match(github.comments[0].body, /<!-- autopilot event 1 -->$/);
});

test('TC-steps-in-russian-03 an old answer with no kind and a numeric option stays a button answer, carried out once', async () => {
  service.addEvent('answer', { issue: ISSUE, data: { option: 0, text: 'Rename' } });

  await steps.next(context);
  await steps.next(context);

  assert.deepEqual(posted(), [[ISSUE, "Owner's answer:\n\nRename"]]);
});

test('TC-steps-in-russian-03 a send back and a note carry the typed words under their in-Russian headings, once each', async () => {
  service.addEvent('send_back', { issue: ISSUE, pr: PR, data: { text: RUSSIAN_WORDS } });
  service.addEvent('note', { issue: ISSUE, data: { text: RUSSIAN_WORDS } });

  await steps.next(context);
  await steps.next(context);

  assert.deepEqual(posted(), [
    [ISSUE, `Owner: send back (in Russian):\n\n${RUSSIAN_WORDS}`],
    [ISSUE, `Owner's note (in Russian):\n\n${RUSSIAN_WORDS}`],
  ]);
  assert.match(github.comments[0].body, /<!-- autopilot event 1 -->$/);
  assert.match(github.comments[1].body, /<!-- autopilot event 2 -->$/);
});

test('TC-decide-after-answers-01 next returns each answer with the question the run asked and the mark to decide whether it lasts', async () => {
  startJournal(context.root);
  service.addEvent('answer', { issue: ISSUE, data: { kind: 'option', option: 1, text: 'Rename' } });
  const unasked = await steps.next(context);
  logEvent(context.root, 'ask', { issue: ISSUE, question: 'Keep the name?' });
  service.addEvent('answer', { issue: ISSUE, data: { kind: 'option', option: 1, text: 'Rename' } });
  const asked = await steps.next(context);

  assert.deepEqual(unasked.answered, [{ issue: ISSUE, answer: 'Rename', decide: DECIDE }]);
  assert.deepEqual(asked.answered, [{ issue: ISSUE, answer: 'Rename', question: 'Keep the name?', decide: DECIDE }]);
  assert.match(DECIDE, /decisions files with decide/);
});
