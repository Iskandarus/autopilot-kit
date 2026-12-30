process.env.TZ = 'Asia/Tashkent';
import { LEAD, S1, fileOf, judgedFile, russianText, textsOf } from '../card/support.mjs';
import { LETTER, SOURCE } from '../notices/support.mjs';
import { readSkill } from '../../../release/skill/layout/support.mjs';
import { F, pageWorld } from './support.mjs';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { afterEach, test } from 'node:test';

let world;

afterEach(async () => {
  await world?.close();
  world = null;
});

const WAYS = ['--propose', '--agreed-in-chat'];
const ALL_PATHS = ['short.lead', ...['short.Trade-offs', 'short.Decisions', 'short.Limits'].flatMap((path) => [`${path}.sentence`, `${path}.points`]), ...[501, 502].flatMap((number) => [`short.tasks.${number}.outcome`, `short.tasks.${number}.points`])];

const incomplete = (paths) => `The short texts of plan 500 are not complete, so nothing was sent. Missing: ${paths}.`;
const noPlace = (paths) => `The short texts of plan 500 hold ${paths}, which the page has no place for, so nothing was sent.`;
const withShort = (short) => russianText(SOURCE, { short });
const with501 = (texts) => withShort({ tasks: { 501: texts } });

function changed(change) {
  const given = F();
  change(given);
  return given;
}

const SHORT = [
  { name: 'no short', given: () => changed((given) => { delete given.short; }), reason: incomplete(ALL_PATHS.join(', ')) },
  { name: 'a blank lead', given: () => withShort({ lead: ' \n' }), reason: incomplete('short.lead') },
  { name: 'points that are a string', given: () => withShort({ Limits: { sentence: LEAD, points: LEAD } }), reason: incomplete('short.Limits.points') },
  { name: 'no points in a list', given: () => with501({ points: [] }), reason: incomplete('short.tasks.501.points') },
  { name: 'a point with no Cyrillic letter', given: () => with501({ points: [LEAD, 'x'] }), reason: incomplete('short.tasks.501.points') },
  { name: 'an outcome with no Cyrillic letter', given: () => with501({ outcome: 'It works.' }), reason: incomplete('short.tasks.501.outcome') },
  { name: 'a part and a task the page has no place for', given: () => changed(({ short }) => { short.Implementation = {}; short.tasks[503] = S1; }), reason: noPlace('short.Implementation, short.tasks.503') },
  { name: 'keys the page has no place for inside a part and a task', given: () => changed(({ short }) => { short.Decisions = { ...short.Decisions, note: LEAD }; short.tasks[501].sentence = LEAD; }), reason: noPlace('short.Decisions.note, short.tasks.501.sentence') },
  { name: 'a lead of 501 characters', given: () => withShort({ lead: LETTER.repeat(501) }), reason: 'short.lead has 501 characters, and the page takes 500, so nothing was sent.' },
  { name: '9 points', given: () => with501({ points: Array(9).fill(LEAD) }), reason: 'short.tasks.501.points holds 9 points, and the page takes 8, so nothing was sent.' },
  { name: 'a point of 241 characters', given: () => with501({ points: [LETTER.repeat(241)] }), reason: 'short.tasks.501.points[0] has 241 characters, and the page takes 240, so nothing was sent.' },
];

const OTHER = 'The judgement of plan 500 is of other texts than the file of --ru-file holds, so nothing was sent: have the texts judged again.';
const found = (why) => `The reviewer found that the short texts of plan 500 leave out or change something the owner decides on, so nothing was sent: ${why}`;
const LEFT_OUT = 'The limit of 60 lines is missing.';

const JUDGED = [
  { name: 'no --judged', judged: () => null, reason: () => 'Plan 500 goes to the owner with short texts, so nothing was sent: give the judgement of a separate reviewer on them with --judged <file>.' },
  { name: 'a file that is not JSON', judged: () => fileOf('same: true'), reason: (file) => `The file ${file} of --judged is not JSON, so nothing was sent.` },
  { name: 'a letter of a Done when changed since', given: changed(({ tasks }) => { tasks[501].doneWhen += LETTER; }), judged: () => judgedFile(F()), reason: () => OTHER },
  { name: 'a letter of an outcome changed since', given: with501({ outcome: `${S1.outcome}${LETTER}` }), judged: () => judgedFile(F()), reason: () => OTHER },
  { name: 'no texts', judged: (given) => judgedFile(given, { texts: undefined }), reason: () => OTHER },
  { name: 'no why', judged: (given) => judgedFile(given, { why: undefined }), reason: () => 'The judgement of plan 500 gives no reason in "why", so nothing was sent.' },
  ...[false, 'true', undefined].map((same) => ({ name: `same ${JSON.stringify(same)}`, judged: (given) => judgedFile(given, { same, why: LEFT_OUT }), reason: () => found(LEFT_OUT) })),
];

const stateOf = ({ stateFile }) => (existsSync(stateFile) ? readFileSync(stateFile, 'utf8') : null);

async function assertRefused(way, args, answer) {
  world = await pageWorld();
  world.service.state.requests.length = 0;
  const state = stateOf(world);

  assert.deepEqual(await world.plan('500', way, ...args), answer);

  assert.deepEqual(world.service.state.requests, []);
  assert.deepEqual(world.posted(), []);
  assert.equal(stateOf(world), state);
}

for (const way of WAYS) {
  for (const { name, given, reason } of SHORT) {
    test(`TC-plan-as-page-04 ${way} with ${name} is refused, and nothing is sent`, async () => {
      const file = fileOf(given());

      await assertRefused(way, ['--ru-file', file, '--judged', judgedFile(F())], { ok: false, reason, source: SOURCE });
    });
  }

  for (const { name, given = F(), judged, reason } of JUDGED) {
    test(`TC-plan-as-page-04 ${way} with a judgement with ${name} is refused with the hash of the texts, and nothing is sent`, async () => {
      const file = judged(given);

      await assertRefused(way, ['--ru-file', fileOf(given), ...(file === null ? [] : ['--judged', file])], { ok: false, reason: reason(file), source: { ...SOURCE, texts: textsOf(given) } });
    });
  }

  test(`TC-plan-as-page-04 ${way} takes the same texts in another layout under the same judgement`, async () => {
    world = await pageWorld();
    const { short, tasks, plan, title } = F();
    const again = fileOf(JSON.stringify({ short: Object.fromEntries(Object.entries(short).toReversed()), tasks, plan: Object.fromEntries(Object.entries(plan).toReversed()), title }, null, 7));

    assert.equal((await world.plan('500', way, '--judged', judgedFile(F()), '--ru-file', again)).ok, true);
  });

  test(`TC-plan-as-page-04 ${way} takes texts exactly at their limits`, async () => {
    world = await pageWorld();
    const given = withShort({ lead: LETTER.repeat(500), tasks: { 501: { outcome: LETTER.repeat(160), points: Array(8).fill(LETTER.repeat(240)) } } });

    assert.equal((await world.send(way, given)).ok, true);
  });
}

const pathsOf = (value, path = []) => (typeof value === 'object' && !Array.isArray(value) ? Object.entries(value).flatMap(([key, inner]) => pathsOf(inner, [...path, key])) : [path.join('.')]);

test('TC-plan-as-page-04 the JSON examples of the short texts and the judgement in steps/owner.md have exactly the keys the step asks for', () => {
  const section = readSkill('references/steps/owner.md').split(/^(?=## )/m).find((part) => part.startsWith('## `plan <parent>'));
  const examples = [...section.matchAll(/^```json\n([\s\S]+?)^```$/gm)].map(([, example]) => JSON.parse(example));
  const short = examples.find((example) => example.short);
  const judged = examples.find((example) => example.texts);

  assert.deepEqual(pathsOf(short), ALL_PATHS.filter((path) => !path.startsWith('short.tasks.502')));
  assert.deepEqual(Object.keys(judged), ['texts', 'same', 'why']);
  assert.equal(judged.same, true);
});
