import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { steps } from '../../../skill.mjs';
import { ASK_NEW, MADE, MARKER, OPTIONS, QUESTION, TITLE, openIssue, questionRun } from './support.mjs';

const OTHER_TITLE = 'Drop the old branch';
const OTHER = ['--new', OTHER_TITLE, QUESTION, ...OPTIONS];
const SIGNED_IN_READ = 'gh api user';

let run;

beforeEach(async () => {
  run = await questionRun();
});

afterEach(() => run.service.close());

const forget = () => writeFileSync(join(run.context.stateDir, 'service.json'), '{}');
const inTheBot = () => run.service.state.questions.map(({ issue, title }) => [issue, title]);

async function answerTheFirst() {
  run.service.addEvent('answer', { issue: MADE, data: { kind: 'option', option: 0, text: OPTIONS[0] } });
  assert.deepEqual((await steps.next(run.context)).failed, []);
}

for (const { name, arrange } of [
  { name: 'waits for the owner', arrange: () => {} },
  { name: 'was answered and its issue is not closed yet', arrange: answerTheFirst },
]) {
  test(`the same words under another title are another question with an issue of its own while the first ${name}`, async () => {
    await run.ask(...ASK_NEW);
    await arrange();

    assert.deepEqual(await run.ask(...OTHER), { ok: true, issue: MADE + 1 });

    assert.deepEqual(inTheBot(), [[MADE, TITLE], [MADE + 1, OTHER_TITLE]]);
    assert.equal(run.github.board.get(MADE + 1), 'Waiting for owner');
  });
}

test('the same title and question with other options is a repeat', async () => {
  await run.ask(...ASK_NEW);

  assert.deepEqual(await run.ask('--new', TITLE, QUESTION, 'Close both (recommended)'), { ok: true, issue: MADE, already: true });
  assert.deepEqual(run.counts(), [1, 1, 1]);
});

test('a refused read of the card of an issue the state file does not know is to be tried again and asks nothing twice', async () => {
  await run.ask(...ASK_NEW);
  forget();
  const search = `gh api --method GET users/example-owner/projectsV2/1/items -F q=${MADE} -F per_page=100`;
  run.github.restFailures[search] = Array(20).fill('refused by the test');

  const refused = await run.ask(...ASK_NEW);

  assert.deepEqual([refused.ok, refused.retry, refused.issue], [false, true, MADE]);
  assert.deepEqual(run.counts(), [1, 1, 1]);

  delete run.github.restFailures[search];
  assert.deepEqual(await run.ask(...ASK_NEW), { ok: true, issue: MADE, already: true });
  assert.deepEqual(run.counts(), [1, 1, 1]);
});

test('an issue whose author cannot be compared is named with the ways on and is not to be tried again', async () => {
  run.github.issues[MADE] = openIssue(TITLE, { body: `Asked before.\n\n${MARKER}`, author: 'an-app' });
  run.github.restFailures[SIGNED_IN_READ] = ['Resource not accessible by integration (HTTP 403)'];

  const refused = await run.ask(...ASK_NEW);

  assert.deepEqual([refused.ok, 'retry' in refused, refused.issue], [false, false, MADE]);
  assert.match(refused.reason, new RegExp(`an-app.*Resource not accessible by integration.*ask ${MADE}.*close it`));
  assert.deepEqual(run.counts(), [0, 0, 0]);

  assert.deepEqual(await run.ask(String(MADE), QUESTION, ...OPTIONS), { ok: true });
  assert.equal(run.state().questions[MADE].noTask, true);
});

test('an account that cannot be read finds the issue of its question through the state file', async () => {
  run.github.restFailures[SIGNED_IN_READ] = ['Resource not accessible by integration (HTTP 403)'];
  run.service.state.refused.add('question');
  await run.ask(...ASK_NEW);
  run.service.state.refused.clear();

  assert.deepEqual(await run.ask(...ASK_NEW), { ok: true, issue: MADE });
  assert.deepEqual(run.counts(), [1, 1, 1]);
});
