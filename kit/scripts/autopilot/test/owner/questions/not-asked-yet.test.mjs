import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { text } from '../../../service/texts.mjs';
import { steps } from '../../../skill.mjs';
import { ASK_NEW, MADE, OPTIONS, TITLE, asSession, questionRun } from './support.mjs';

const LONG = `The parent is finished.\n\n${'It has many parts. '.repeat(20)}\n\nClose it now?`;
const ASK_LONG = ['--new', TITLE, LONG, ...OPTIONS];
const COMMENT = `gh api --method POST repos/{owner}/{repo}/issues/${MADE}/comments --input -`;
const CUTS = [
  { name: 'before its comment', cut: () => { run.github.restFailures[COMMENT] = ['refused by the test']; } },
  { name: 'before the service took it', cut: () => { run.service.state.refused.add('question'); } },
];

let run;

beforeEach(async () => {
  run = await questionRun();
  asSession('S1');
});

afterEach(async () => {
  asSession(null);
  await run.service.close();
});

const listed = async () => {
  const { openQuestions = [] } = await steps.start(run.context);
  return openQuestions.map(({ at, ...question }) => question);
};
const lastNotice = () => run.service.state.notices.at(-1).text;

async function stop(cut, args = ASK_LONG) {
  cut();
  assert.equal((await run.ask(...args)).retry, true);
  run.github.restFailures = {};
  run.service.state.refused.clear();
  asSession('S2');
}

for (const { name, cut } of CUTS) {
  test(`a question cut ${name} is listed whole at the next start as not asked, is not named to the owner, and is asked from there`, async () => {
    await stop(cut);

    const [question, ...others] = await listed();

    assert.deepEqual(question, { issue: MADE, title: TITLE, question: LONG, options: OPTIONS, session: 'S1', status: '', asked: false });
    assert.deepEqual(others, []);
    assert.equal(lastNotice(), text('startEditor'));

    assert.deepEqual(await run.ask('--new', question.title, question.question, ...question.options), { ok: true, issue: question.issue });
    assert.deepEqual(run.counts(), [1, 1, 1]);
    const [asked] = await listed();
    assert.deepEqual(['asked' in asked, asked.status, asked.question.length], [false, 'Waiting for owner', 200]);
  });

  test(`a question cut ${name} whose issue was closed by hand leaves the list, and the same call asks it on a new issue`, async () => {
    await stop(cut);
    run.github.issues[MADE].state = 'CLOSED';

    assert.deepEqual(await run.ask(...ASK_LONG), { ok: true, issue: MADE + 1 });

    assert.deepEqual((await listed()).map(({ issue, asked }) => [issue, asked]), [[MADE + 1, undefined]]);
    assert.equal(run.service.state.questions.length, 1);
  });
}

test('a question not asked yet keeps its English title, which the repeat needs, and takes the one of the bot once it is asked', async () => {
  const args = [...ASK_LONG, '--ru-title', 'Shown in the bot'];
  await stop(CUTS[1].cut, args);

  assert.equal(run.state().questions[MADE].title, TITLE);

  await run.ask(...args);
  assert.equal(run.state().questions[MADE].title, 'Shown in the bot');
});

test('a refused read of the board names no question to the owner that was not asked', async () => {
  await stop(CUTS[1].cut);
  run.github.rowsReadRefusal = 'refused by the test';

  const [question] = await listed();

  assert.deepEqual([question.status, question.asked], [null, false]);
  assert.equal(lastNotice(), text('startEditor'));
});

test('unplaced skips the card the board made by itself for a question not asked yet', async () => {
  await stop(CUTS[1].cut, ASK_NEW);
  run.github.board.set(MADE, 'Backlog');

  const { missing, skipped } = await steps.unplaced(run.context);

  assert.deepEqual(missing, []);
  assert.deepEqual(skipped, [{ issue: MADE, title: TITLE, reason: 'question' }]);
});
