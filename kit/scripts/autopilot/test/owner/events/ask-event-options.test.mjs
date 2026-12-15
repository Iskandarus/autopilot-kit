import { mainFolder } from '../../support/sandbox.mjs';
process.env.CLAUDE_CODE_SESSION_ID = 'S1';
import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { RECOMMENDED_RU } from '../../../service/texts.mjs';
import { steps } from '../../../skill.mjs';
import { heldLock } from '../../service/state/held-lock.mjs';
import { fakeGitHub } from '../../support/fake-github.mjs';
import { fakeService } from '../../support/fake-service.mjs';
import { openJournal } from '../support.mjs';

const ISSUE = 7012;
const TITLE = 'Pause an upload';
const RU_TITLE = '\u041f\u0430\u0443\u0437\u0430 \u0437\u0430\u0433\u0440\u0443\u0437\u043a\u0438';
const RU_QUESTION = '\u041a\u0430\u043a\u043e\u0435 \u0438\u043c\u044f?';
const RU_LABELS = [`\u041f\u0435\u0440\u0432\u043e\u0435 ${RECOMMENDED_RU}`, '\u0412\u0442\u043e\u0440\u043e\u0435', '\u0422\u0440\u0435\u0442\u044c\u0435', '\u0427\u0435\u0442\u0432\u0451\u0440\u0442\u043e\u0435', '\u041f\u044f\u0442\u043e\u0435'];
const ENGLISH = ['First (recommended)', 'Second', 'Third', 'Fourth', 'Fifth'];

let service;
let context;
let logged;

beforeEach(async () => {
  service = await fakeService({ rows: [{ issue: ISSUE, title: TITLE, status: 'review' }] });
  const github = fakeGitHub({ issues: { [ISSUE]: { state: 'OPEN', labels: [], title: TITLE } }, board: { [ISSUE]: 'In review' } });
  const folder = mainFolder();
  context = { ...folder, service: service.client(), stateLock: heldLock(folder).clock };
  logged = openJournal(github);
});

afterEach(() => service.close());

const askEvent = () => logged().filter(({ event }) => event === 'ask');
const russian = (count, title = []) => ['--ru-question', RU_QUESTION, ...RU_LABELS.slice(0, count).flatMap((label) => ['--ru-option', label]), ...title];

test('TC-event-log-notices-01 ask logs the options in order and the title the service got beside the unchanged fields', async () => {
  await steps.ask(context, [String(ISSUE), 'Which name?', 'First (recommended)', 'Second']);

  const [{ ts, ...event }, ...rest] = askEvent();
  assert.deepEqual(rest, []);
  assert.equal(typeof ts, 'string');
  assert.deepEqual(event, { issue: ISSUE, question: 'Which name?', title: TITLE, options: ['First (recommended)', 'Second'], event: 'ask', session: 'S1' });
  assert.equal(service.state.questions[0].title, TITLE);
});

test('TC-event-log-notices-02 a question with no options logs no options key', async () => {
  await steps.ask(context, [String(ISSUE), 'Which name?']);

  const [event] = askEvent();
  assert.equal('options' in event, false);
  assert.equal(event.title, TITLE);
});

test('TC-event-log-notices-02 five given options log the first four', async () => {
  await steps.ask(context, [String(ISSUE), 'Which name?', ...ENGLISH]);

  assert.deepEqual(askEvent()[0].options, ENGLISH.slice(0, 4));
});

test('TC-event-log-notices-02 with the Russian side the log keeps the English options and the Russian title', async () => {
  await steps.ask(context, [String(ISSUE), 'Which name?', ...ENGLISH.slice(0, 2), ...russian(2, ['--ru-title', RU_TITLE])]);

  const [event] = askEvent();
  assert.deepEqual(event.options, ENGLISH.slice(0, 2));
  assert.equal(event.title, RU_TITLE);
  assert.equal(service.state.questions[0].title, RU_TITLE);
});
