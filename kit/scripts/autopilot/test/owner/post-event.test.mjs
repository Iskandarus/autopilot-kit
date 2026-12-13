import { mainFolder, worktreeFolder } from '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { openState } from '../../service/state.mjs';
import { steps } from '../../skill.mjs';
import { heldLock } from '../service/state/held-lock.mjs';
import { failure, replaceFs } from '../service/state/support.mjs';
import { fakeGitHub } from '../support/fake-github.mjs';
import { fakeService } from '../support/fake-service.mjs';
import { lockAtMove, openJournal } from './support.mjs';

const ISSUE = 7012;
const PR = 7205;
const BRANCH = 'flutter/pause-upload';
const FIRST = [String(ISSUE), 'Which name?', 'First (recommended)'];
const SECOND = [String(ISSUE), 'Which colour is it?', 'Red (recommended)'];
const OWN_STEPS = [
  { step: 'ready', args: [String(ISSUE), String(PR), 'Adds pause.'], fields: { pr: PR }, posts: () => service.state.cards },
  { step: 'ask', args: SECOND, fields: { question: SECOND[1] }, posts: () => service.state.questions },
];

let service;
let github;
let context;
let lock;
let logged;

beforeEach(async () => {
  service = await fakeService({ rows: [{ issue: ISSUE, title: 'Pause an upload', status: 'review' }] });
  github = fakeGitHub({ issues: { [ISSUE]: { state: 'OPEN', labels: [], title: 'Pause an upload' } }, board: { [ISSUE]: 'In review' }, pulls: { [PR]: { branch: BRANCH } } });
  const folder = mainFolder();
  lock = heldLock(folder);
  context = { ...folder, service: service.client(), stateLock: lock.clock };
  worktreeFolder(context.root, BRANCH);
  logged = openJournal(github);
});

afterEach(() => service.close());

const answered = async (text) => {
  service.addEvent('answer', { issue: ISSUE, data: { option: 1, text } });
  const { answered: [only] } = await steps.next(context);
  return { answer: only.answer, question: only.question };
};

const eventsOf = (step) => logged().filter(({ event }) => event === step);

const UNFINISHED = [
  { name: 'the mark was not cleared', spoil: () => lockAtMove(lock), mend: () => lock.release() },
  { name: 'the card did not move', spoil: () => { github.writesRefused = true; }, mend: () => { github.writesRefused = false; } },
];

for (const { name, spoil, mend } of UNFINISHED) {
  test(`the owner's answer comes with the question just posted when ${name}`, async () => {
    await steps.ask(context, FIRST);
    assert.deepEqual(await answered('Pause'), { answer: 'Pause', question: FIRST[1] });
    spoil();
    assert.equal((await steps.ask(context, SECOND)).retry, true);
    mend();

    assert.deepEqual(await answered('Red'), { answer: 'Red', question: SECOND[1] });
  });

  for (const { step, args, fields, posts } of OWN_STEPS) {
    test(`${step} logs its event with the post when ${name}, and the repeat logs none`, async () => {
      spoil();

      assert.equal((await steps[step](context, args)).retry, true);

      const [{ ts, ...event }, ...rest] = eventsOf(step);
      assert.deepEqual({ ...event, ...fields }, event);
      assert.equal(event.issue, ISSUE);
      assert.deepEqual(rest, []);

      mend();
      assert.deepEqual(await steps[step](context, args), { ok: true });
      assert.equal(eventsOf(step).length, 1);
      assert.equal(posts().length, 1);
    });
  }
}

for (const { step, args, posts } of OWN_STEPS) {
  test(`${step} hands the task over and warns when its event cannot be written`, async (t) => {
    t.mock.method(console, 'warn', () => {});
    replaceFs(t, 'appendFileSync', (original) => (path, ...rest) => {
      if (String(path).endsWith('.events.jsonl')) throw failure('EBUSY');
      return original(path, ...rest);
    });

    const result = await steps[step](context, args);

    assert.deepEqual(result, { ok: true });
    assert.equal(posts().length, 1);
    assert.equal(github.board.get(ISSUE), 'Waiting for owner');
    assert.deepEqual(openState(context.stateDir).data.posted, {});
    assert.deepEqual(console.warn.mock.calls.map((call) => new RegExp(`The ${step} event of issue ${ISSUE} was not written: EBUSY`).test(call.arguments[0])), [true]);
  });
}
