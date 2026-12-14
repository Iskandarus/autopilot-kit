import '../../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { MADE, OPTIONS, QUESTION, TASK, TITLE, questionRun } from '../support.mjs';

const ANSWERED = 'POST /api/questions answered';
const refusedFor = (cause) => `The question is on the issue, but the service refused what was sent: ${cause}. The same words are refused again: fix what it names and call ask again; with the same English question the comment is not repeated.`;
const notTaken = (message) => `The question is on the issue, but the service did not take it: ${message}. Call ask again once it answers; the comment is not repeated.`;
const first = (length) => `${'x'.repeat(length - 14)} (recommended)`;

const notString = (option, form = 'constrained-str') => ({ type: 'string_type', loc: ['body', 'options', option, form], msg: 'Input should be a valid string', input: { label: 'y'.repeat(320), text: 'z' } });
const longOption = (option) => ({ type: 'string_too_long', loc: ['body', 'options', option, 'Option', 'text'], msg: 'String should have at most 120 characters', input: 'x'.repeat(130) });
const longQuestion = { type: 'string_too_long', loc: ['body', 'question'], msg: 'String should have at most 3000 characters', input: QUESTION };

let run;

beforeEach(async () => {
  run = await questionRun();
});

afterEach(() => run.service.close());

const ask = (options = OPTIONS) => run.ask(String(TASK), QUESTION, ...options);
const answerNext = (status, detail) => run.service.state.questionAnswers.push([status, { detail }]);

function assertNotAsked(result, answer) {
  assert.deepEqual(result, answer);
  assert.deepEqual(run.counts(), [0, 1, 0]);
  assert.equal(run.github.board.get(TASK), 'In progress');
}

test('TC-ask-text-limits-04 an option the service finds too long is told by its field and limit, and goes through once it is cut', async () => {
  answerNext(422, [notString(0), longOption(0)]);

  assertNotAsked(await ask([first(130), 'Keep it open']), { ok: false, reason: refusedFor(`${ANSWERED} 422: options.0.Option.text: String should have at most 120 characters`) });

  assert.deepEqual(await ask([first(110), 'Keep it open']), { ok: true });
  assert.deepEqual(run.counts(), [0, 1, 1]);
});

const CAUSES = [
  ['TC-ask-text-limits-04 one entry alone', [longQuestion], 'question: String should have at most 3000 characters'],
  ['the form errors of two options of which one is too long', [notString(0), notString(1), longOption(1)], 'options.0.constrained-str: Input should be a valid string; options.1.Option.text: String should have at most 120 characters'],
  ['two form errors of the same option', [notString(0), notString(0, 'Option')], 'options.0.constrained-str: Input should be a valid string; options.0.Option: Input should be a valid string'],
  ['an entry that names no field', [{ type: 'value_error', loc: ['body'], msg: 'Not a question' }], 'Not a question'],
];

for (const [name, entries, cause] of CAUSES) {
  test(`${name} is told in full`, async () => {
    answerNext(422, entries);

    assertNotAsked(await ask(), { ok: false, reason: refusedFor(`${ANSWERED} 422: ${cause}`) });
  });
}

const ODD_LISTS = [
  ['of another shape alone', ['too long'], '["too long"]'],
  ['of another shape beside a good one with a long input', [notString(0), 'too long'], '[{"type":"string_type","loc":["body","options",0,"constrained-str"],"msg":"Input should be a valid string"},"too long"]'],
  ['of another shape after 300 characters', ['z'.repeat(400), 'too long'], `["${'z'.repeat(400)}","too long"]`],
];

for (const [name, entries, cause] of ODD_LISTS) {
  test(`an entry ${name} is told in full and without an input`, async () => {
    answerNext(422, entries);

    assertNotAsked(await ask(), { ok: false, reason: refusedFor(`${ANSWERED} 422: ${cause}`) });
  });
}

const BODIES = [
  ['no words', '', `${ANSWERED} 404`],
  ['several lines', '<html>\r\n  <h1>404</h1>\n</html>\n', `${ANSWERED} 404: <html> <h1>404</h1> </html>`],
];

for (const [name, detail, cause] of BODIES) {
  test(`a refusal with ${name} is told on one line`, async () => {
    answerNext(404, detail);

    assertNotAsked(await ask(), { ok: false, reason: refusedFor(cause) });
  });
}

test('ask --new refused by the service asks on the same issue once the option is cut', async () => {
  const askNew = (option) => run.ask('--new', TITLE, QUESTION, option, 'Keep it open');
  answerNext(422, [notString(0), longOption(0)]);

  assert.deepEqual(await askNew(first(130)), { ok: false, issue: MADE, reason: refusedFor(`${ANSWERED} 422: options.0.Option.text: String should have at most 120 characters`) });
  assert.deepEqual(run.counts(), [1, 1, 0]);

  assert.deepEqual(await askNew(first(110)), { ok: true, issue: MADE });
  assert.deepEqual(run.counts(), [1, 1, 1]);
  assert.equal(run.service.state.questions[0].issue, MADE);
});

const REFUSED = [
  [401, 'A bearer token is required.', 'A bearer token is required'],
  [404, 'Not Found', 'Not Found'],
];

for (const [status, detail, cause] of REFUSED) {
  test(`TC-ask-text-limits-05 an answer ${status} is a refusal with the words of the service and no retry`, async () => {
    answerNext(status, detail);

    assertNotAsked(await ask(), { ok: false, reason: refusedFor(`${ANSWERED} ${status}: ${cause}`) });
  });
}

for (const status of [408, 429, 502]) {
  test(`TC-ask-text-limits-05 an answer ${status} can pass and is called again`, async () => {
    answerNext(status, 'Not now');

    assertNotAsked(await ask(), { ok: false, retry: true, reason: notTaken(`${ANSWERED} ${status}: Not now`) });

    assert.deepEqual(await ask(), { ok: true });
    assert.deepEqual(run.counts(), [0, 1, 1]);
  });
}

test('TC-ask-text-limits-05 a service that is closed can come back and is called again', async () => {
  await run.service.close();

  assertNotAsked(await ask(), { ok: false, retry: true, reason: notTaken(`The service at ${run.service.url} does not answer: ECONNREFUSED`) });
});
