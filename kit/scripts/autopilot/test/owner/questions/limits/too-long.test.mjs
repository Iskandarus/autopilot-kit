import '../../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { RECOMMENDED_RU } from '../../../../service/texts.mjs';
import { MADE, QUESTION, TASK, TITLE, questionRun } from '../support.mjs';

const RECOMMENDED = ' (recommended)';
const EMOJI = '\u{1F600}';
const RU_LETTER = '\u0430';
const RU_QUESTION = '\u0417\u0430\u043a\u0440\u044b\u0442\u044c?';
const RU_YES = `\u0414\u0430 ${RECOMMENDED_RU}`;
const RU_NO = '\u041d\u0435\u0442';
const YES = `Close it${RECOMMENDED}`;
const NO = 'Keep it open';

const text = (length, { end = '', letter = 'x' } = {}) => `${letter.repeat(length - end.length)}${end}`;
const first = (length) => text(length, { end: RECOMMENDED });
const firstLabel = (length) => text(length, { end: RECOMMENDED_RU, letter: RU_LETTER });
const label = (length) => text(length, { letter: RU_LETTER });
const russian = ({ question = RU_QUESTION, labels = [RU_YES, RU_NO], title = null } = {}) => ['--ru-question', question, ...labels.flatMap((words) => ['--ru-option', words]), ...(title === null ? [] : ['--ru-title', title])];
const tooLong = (named) => `Too long for the service: ${named}. Nothing was posted. Call ask again with this fixed.`;

let run;

beforeEach(async () => {
  run = await questionRun();
});

afterEach(() => run.service.close());

function assertRefused(result, named) {
  assert.deepEqual(result, { ok: false, reason: tooLong(named) });
  assert.deepEqual(run.counts(), [0, 0, 0]);
  assert.deepEqual([...run.github.board], [[TASK, 'In progress']]);
}

const LONG_OPTIONS = [
  ['a first option and a second label of 201', [first(201), NO, ...russian({ labels: [RU_YES, label(201)] })], 'option 1 is 201 characters, the limit is 200; --ru-option 2 is 201 characters, the limit is 200'],
  ['only a second option of 240 beside its label', [YES, text(240), ...russian()], 'option 2 is 240 characters, the limit is 200'],
  ['a first option of 201 and no Russian side', [first(201), NO], 'option 1 is 201 characters, the limit is 200'],
];

for (const [name, words, named] of LONG_OPTIONS) {
  test(`TC-ask-text-limits-01 ask with ${name} is refused before anything is posted`, async () => {
    assertRefused(await run.ask(String(TASK), QUESTION, ...words), named);
  });
}

const pairs = (texts, labels) => texts.map((words, index) => ({ label: labels[index], text: words }));
const emojiLabel = `${EMOJI}${label(199)}`;
const spaced = ` ${text(200)} `;
const five = [YES, 'B', 'C', 'D', text(300)];
const fiveLabels = [RU_YES, RU_NO, RU_NO, RU_NO, label(300)];
const longRussian = { question: label(3000), title: label(300) };

const AT_THE_LIMIT = [
  ['options and labels of 200', [first(200), text(200), ...russian({ labels: [firstLabel(200), label(200)] })], { options: pairs([first(200), text(200)], [firstLabel(200), label(200)]) }],
  ['a label of 200 characters with an emoji', [YES, NO, ...russian({ labels: [RU_YES, emojiLabel] })], { options: pairs([YES, NO], [RU_YES, emojiLabel]) }],
  ['options of 200 and no Russian side', [first(200), text(200)], { question: QUESTION, options: [first(200), text(200)] }],
  ['an option of 200 between two spaces', [YES, spaced, ...russian()], { options: pairs([YES, spaced], [RU_YES, RU_NO]) }],
  ['a fifth option of 300', [...five, ...russian({ labels: fiveLabels })], { options: pairs(five.slice(0, 4), fiveLabels) }],
  ['a Russian question of 3000 and a Russian title of 300', [YES, NO, ...russian(longRussian)], { ...longRussian }],
];

for (const [name, words, sent] of AT_THE_LIMIT) {
  test(`TC-ask-text-limits-02 ask with ${name} reaches the bot as it was given`, async () => {
    assert.deepEqual(await run.ask(String(TASK), QUESTION, ...words), { ok: true });
    assert.deepEqual(run.counts(), [0, 1, 1]);
    const { url, issue, ...question } = run.service.state.questions[0];
    assert.deepEqual(question, { title: 'Pause an upload', question: RU_QUESTION, options: pairs([YES, NO], [RU_YES, RU_NO]), ...sent });
  });
}

test('TC-ask-text-limits-02 an English question of 5000 characters beside a short Russian one goes to the issue alone', async () => {
  const question = text(5000);

  assert.deepEqual(await run.ask(String(TASK), question, YES, NO, ...russian()), { ok: true });
  assert.deepEqual(run.counts(), [0, 1, 1]);
  assert.equal(run.github.comments[0].text, question);
  assert.equal(run.service.state.questions[0].question, RU_QUESTION);
});

test('TC-ask-text-limits-03 ask --new with a long option makes no issue and keeps no question, and asks once the option is cut', async () => {
  const asked = (length) => run.ask('--new', TITLE, QUESTION, first(length), NO, ...russian());

  assertRefused(await asked(201), 'option 1 is 201 characters, the limit is 200');
  const kept = existsSync(join(run.context.stateDir, 'service.json')) ? run.state().questions ?? {} : {};
  assert.deepEqual(kept, {});

  assert.deepEqual(await asked(200), { ok: true, issue: MADE });
  assert.deepEqual(run.counts(), [1, 1, 1]);
});

const LONG_WORDS = [
  ['a Russian title of 301', [String(TASK), QUESTION, YES, NO, ...russian({ title: label(301) })], '--ru-title is 301 characters, the limit is 300'],
  ['a Russian question of 3001', [String(TASK), QUESTION, YES, NO, ...russian({ question: label(3001) })], '--ru-question is 3001 characters, the limit is 3000'],
  ['a question of 3001 and no Russian side', [String(TASK), text(3001), YES, NO], 'the question is 3001 characters, the limit is 3000'],
  ['a title of --new of 301 and no Russian title', ['--new', text(301), QUESTION, YES, NO], 'the title is 301 characters, the limit is 256'],
];

for (const [name, args, named] of LONG_WORDS) {
  test(`TC-ask-text-limits-06 ask with ${name} is refused before anything is posted`, async () => {
    assertRefused(await run.ask(...args), named);
  });
}

const NEW_TITLE_TAIL = [QUESTION, YES, NO];

test('TC-ask-new-title-limit-01 ask --new with a title of 257 characters and no Russian title is refused before anything is made', async () => {
  assertRefused(await run.ask('--new', text(257), ...NEW_TITLE_TAIL), 'the title is 257 characters, the limit is 256');
});

test('TC-ask-new-title-limit-01 ask --new with a title of 301 characters and no Russian title is refused before anything is made', async () => {
  assertRefused(await run.ask('--new', text(301), ...NEW_TITLE_TAIL), 'the title is 301 characters, the limit is 256');
});

test('TC-ask-new-title-limit-02 ask --new with a Russian side and an English title of 257 is refused before anything is made', async () => {
  assertRefused(await run.ask('--new', text(257), ...NEW_TITLE_TAIL, ...russian({ title: label(20) })), 'the title is 257 characters, the limit is 256');
});

test('TC-ask-new-title-limit-02 ask --new with both titles of 301 names both limits and makes nothing', async () => {
  assertRefused(await run.ask('--new', text(301), ...NEW_TITLE_TAIL, ...russian({ title: label(301) })), 'the title is 301 characters, the limit is 256; --ru-title is 301 characters, the limit is 300');
});

const EDGE_TITLES = [
  ['a title of exactly 256 characters', text(256)],
  ['a title of 256 characters with an emoji counted as one', `${EMOJI}${text(255)}`],
];

for (const [name, title] of EDGE_TITLES) {
  for (const [side, words] of [['no Russian title', []], ['a Russian title of 20 characters', russian({ title: label(20) })]]) {
    test(`TC-ask-new-title-limit-03 ask --new with ${name} and ${side} is made once`, async () => {
      assert.deepEqual(await run.ask('--new', title, ...NEW_TITLE_TAIL, ...words), { ok: true, issue: MADE });
      assert.deepEqual(run.counts(), [1, 1, 1]);
    });
  }
}
