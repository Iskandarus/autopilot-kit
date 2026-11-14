import { mainFolder } from '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { writeFileSync } from 'node:fs';
import { readEvents } from '../../analyze/read/journal.mjs';
import { questionMark } from '../../parallel/issues.mjs';
import { ensureDecisions } from '../../run/decisions/files.mjs';
import { eventsPathOf, startJournal } from '../../run/journal.mjs';
import { connect } from '../../service/api.mjs';
import { RECOMMENDED_RU } from '../../service/texts.mjs';
import { steps } from '../../skill.mjs';
import { childEnvironment } from '../support/cli-shim.mjs';
import { fakeGitHub } from '../support/fake-github.mjs';
import { fakeService } from '../support/fake-service.mjs';

const ISSUE = 7012;
const SKILL = fileURLToPath(new URL('../../skill.mjs', import.meta.url));
const run = promisify(execFile);

let service;
let github;
let context;

beforeEach(async () => {
  service = await fakeService({ rows: [{ issue: ISSUE, title: 'Gates', status: 'progress' }] });
  github = fakeGitHub({ issues: { [ISSUE]: { state: 'OPEN', labels: [] } }, board: { [ISSUE]: 'In progress' } });
  context = { ...mainFolder(), service: connect({ url: service.url, token: service.token }) };
});

afterEach(() => service.close());

test('TC-quality-gates-05 ask refuses options whose first one is not recommended, and posts nothing', async () => {
  const result = await steps.ask(context, [String(ISSUE), 'When to ship?', 'Wait', 'Ship now (recommended)']);

  assert.equal(result.ok, false);
  assert.match(result.reason, /\(recommended\)/);
  assert.deepEqual(github.comments, []);
  assert.deepEqual(service.state.questions, []);
  assert.equal(github.board.get(ISSUE), 'In progress');
});

test('TC-quality-gates-05 ask posts the question when the first option is the recommended one', async () => {
  const result = await steps.ask(context, [String(ISSUE), 'When to ship?', 'Ship now (recommended)', 'Wait']);

  assert.deepEqual(result, { ok: true });
  assert.equal(github.comments.length, 1);
  assert.deepEqual(service.state.questions.map((question) => question.options), [['Ship now (recommended)', 'Wait']]);
});

test('ask without options posts the question as before', async () => {
  assert.deepEqual(await steps.ask(context, [String(ISSUE), 'What is the name?']), { ok: true });
  assert.equal(service.state.questions.length, 1);
});

const RU_QUESTION = '\u041e\u0441\u0442\u0430\u0432\u0438\u0442\u044c \u0438\u043c\u044f?';
const RU_KEEP = `\u041e\u0441\u0442\u0430\u0432\u0438\u0442\u044c ${RECOMMENDED_RU}`;
const RU_RENAME = '\u041f\u0435\u0440\u0435\u0438\u043c\u0435\u043d\u043e\u0432\u0430\u0442\u044c';
const RU_TITLE = '\u0418\u043c\u044f';
const RU_FLAGS = ['--ru-question', RU_QUESTION, '--ru-option', RU_KEEP, '--ru-option', RU_RENAME, '--ru-title', RU_TITLE];
const ENGLISH = [String(ISSUE), 'Keep the name?', 'Keep (recommended)', 'Rename'];

test('TC-steps-in-russian-01 ask posts the English question on the issue and the Russian question, title and label-text options to the service', async () => {
  const result = await steps.ask(context, [...ENGLISH, ...RU_FLAGS]);

  assert.deepEqual(result, { ok: true });
  assert.deepEqual(github.comments.map((comment) => [comment.issue, comment.text]), [[ISSUE, 'Keep the name?']]);
  assert.ok(github.comments[0].body.endsWith(`\n\n<!-- autopilot ${questionMark('Keep the name?')} -->`));
  const [question] = service.state.questions;
  assert.equal(question.question, RU_QUESTION);
  assert.equal(question.title, RU_TITLE);
  assert.deepEqual(question.options, [{ label: RU_KEEP, text: 'Keep (recommended)' }, { label: RU_RENAME, text: 'Rename' }]);
  assert.equal(JSON.stringify(question).includes('Keep the name?'), false);
  assert.equal(JSON.stringify(github.comments).includes(RU_QUESTION), false);
});

test('TC-steps-in-russian-01 ask without --ru-title sends the English issue title with the Russian question', async () => {
  await steps.ask(context, [...ENGLISH, '--ru-question', RU_QUESTION, '--ru-option', RU_KEEP, '--ru-option', RU_RENAME]);

  assert.equal(service.state.questions[0].title, `Task ${ISSUE}`);
});

const refused = [
  ['3 English options and 2 --ru-option', [String(ISSUE), 'Q?', 'A (recommended)', 'B', 'C', '--ru-question', RU_QUESTION, '--ru-option', RU_KEEP, '--ru-option', RU_RENAME], /Russian side/],
  ['2 English options and 3 --ru-option', [...ENGLISH, '--ru-question', RU_QUESTION, '--ru-option', RU_KEEP, '--ru-option', RU_RENAME, '--ru-option', RU_RENAME], /Russian side/],
  ['a first --ru-option without the Russian recommended suffix', [...ENGLISH, '--ru-question', RU_QUESTION, '--ru-option', RU_RENAME, '--ru-option', RU_KEEP], /Russian side/],
  ['--ru-option without --ru-question', [...ENGLISH, '--ru-option', RU_KEEP, '--ru-option', RU_RENAME], /Russian side/],
  ['a first English option without the recommended suffix', [String(ISSUE), 'Q?', 'Rename', 'Keep (recommended)', ...RU_FLAGS], /English side/],
  ['a flag with no value', [...ENGLISH, '--ru-title'], /--ru-title needs a value/],
];

for (const [name, args, reason] of refused) {
  test(`TC-steps-in-russian-02 ask with ${name} posts nothing and names the wrong side`, async () => {
    const result = await steps.ask(context, args);

    assert.equal(result.ok, false);
    assert.match(result.reason, reason);
    assert.deepEqual(github.comments, []);
    assert.deepEqual(service.state.questions, []);
    assert.equal(github.board.get(ISSUE), 'In progress');
  });
}

test('TC-steps-in-russian-06 a Cyrillic argument passes through skill.mjs run as a child process to the service body byte for byte', async () => {
  const { cwd, env } = childEnvironment({ AUTOPILOT_API_URL: service.url, AUTOPILOT_API_TOKEN: service.token });

  await run(process.execPath, [SKILL, 'ask', String(ISSUE), 'Keep the name?', 'Keep (recommended)', 'Rename', ...RU_FLAGS], { cwd, env });

  assert.equal(service.state.questions.length, 1);
  assert.equal(service.state.questions[0].question, RU_QUESTION);
  assert.deepEqual(service.state.questions[0].options.map((option) => option.label), [RU_KEEP, RU_RENAME]);
  assert.equal(service.state.questions[0].title, RU_TITLE);
});

const SIGN_IN = 'A Telegram sign-in code for QA is typed on the emulator by the owner';
const askEvents = (journal) => readEvents(eventsPathOf(journal)).events.filter((event) => event.event === 'ask');

test('TC-decide-after-answers-02 ask names the decisions that share words with the question, posts nothing, and posts once they were read', async () => {
  const journal = startJournal(context.root);
  writeFileSync(ensureDecisions(context.root), `- ${SIGN_IN}\n`);
  const args = [String(ISSUE), 'Should QA type the sign-in code on the emulator?'];

  const first = await steps.ask(context, args);

  assert.equal(first.ok, false);
  assert.deepEqual(first.decisions, [SIGN_IN]);
  assert.deepEqual(github.comments, []);
  assert.deepEqual(service.state.questions, []);
  assert.equal(github.board.get(ISSUE), 'In progress');

  const second = await steps.ask(context, [...args, '--decisions-read']);

  assert.deepEqual(second, { ok: true });
  assert.equal(service.state.questions.length, 1);
  assert.deepEqual(askEvents(journal).map(({ issue, question, decisions }) => ({ issue, question, decisions })), [{ issue: ISSUE, question: args[1], decisions: [SIGN_IN] }]);
});

for (const [name, text] of [['an empty decisions file', ''], ['an entry with no shared word', '- Keep drive C: free\n'], ['an entry sharing one word', '- Ship only signed builds\n']]) {
  test(`TC-decide-after-answers-03 ask posts at once over ${name}`, async () => {
    const journal = startJournal(context.root);
    writeFileSync(ensureDecisions(context.root), text);

    const result = await steps.ask(context, [String(ISSUE), 'When to ship the build?']);

    assert.deepEqual(result, { ok: true });
    assert.equal(service.state.questions.length, 1);
    const [event] = askEvents(journal);
    assert.equal(event.question, 'When to ship the build?');
    assert.equal('decisions' in event, false);
  });
}

test('TC-decide-after-answers-06 a question holding three of an entry\'s ten words posts at once, one holding four is held', async () => {
  startJournal(context.root);
  const limits = 'Limits /limit buttons: the 5-hour row 20/30/40/50, the week row 50/60/70/80, each setting its own window, plus Defaults (owner, 368, 2026-10-26)';
  writeFileSync(ensureDecisions(context.root), `- ${limits}\n`);

  const three = await steps.ask(context, [String(ISSUE), 'Should the library buttons keep their defaults, plus a new one?']);
  const four = await steps.ask(context, [String(ISSUE), 'Should the limit buttons show the week window first?']);

  assert.deepEqual(three, { ok: true });
  assert.equal(four.ok, false);
  assert.deepEqual(four.decisions, [limits.slice(0, 100)]);
  assert.equal(service.state.questions.length, 1);
});

test('TC-decide-after-answers-02 a question over several lines is kept on one line in its ask event', async () => {
  const journal = startJournal(context.root);

  await steps.ask(context, [String(ISSUE), 'The build is red.\n\nShip it   anyway?']);

  assert.equal(askEvents(journal)[0].question, 'The build is red. Ship it anyway?');
});

const UNINSTALL = 'Never run flutter integration test on the emulator, it uninstalls the app';

test('TC-decisions-per-role-04 ask checks every decisions file, names the entry, posts nothing until it was read, and a single shared word posts at once', async () => {
  const journal = startJournal(context.root);
  writeFileSync(ensureDecisions(context.root, 'qa'), `- ${UNINSTALL}\n`);
  const args = [String(ISSUE), 'May the flutter integration test run on the emulator?'];

  const first = await steps.ask(context, args);

  assert.equal(first.ok, false);
  assert.deepEqual(first.decisions, [UNINSTALL]);
  assert.deepEqual(service.state.questions, []);

  const second = await steps.ask(context, [...args, '--decisions-read']);

  assert.deepEqual(second, { ok: true });
  assert.equal(service.state.questions.length, 1);
  assert.deepEqual(askEvents(journal).map(({ decisions }) => decisions), [[UNINSTALL]]);

  const one = await steps.ask(context, [String(ISSUE), 'Where does the emulator keep its screenshots?']);

  assert.deepEqual(one, { ok: true });
  assert.equal(service.state.questions.length, 2);
});
