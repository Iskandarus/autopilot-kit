import '../../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { text } from '../../../../service/texts.mjs';
import { MERGE_SHA } from '../../../support/rest/routes/pulls.mjs';
import { ISSUE as MERGE_ISSUE, PR as MERGE_PR, mergeWorld } from '../../../owner/merge/step/support.mjs';
import { short } from '../head/support.mjs';
import { cardOf, cardWorld } from './support.mjs';

const LIMIT = 3000;
const LONG = 'x'.repeat(LIMIT + 1);
const LONG_TITLE = 't'.repeat(301);
const SUMMARY_NAMED = 'the summary is 3001 characters, the limit is 3000';
const TITLE_NAMED = '--ru-title is 301 characters, the limit is 300';
const EMOJI = '\u{1F600}';
const OFF = { enabled: false, maxChangedLines: 60 };

const tooLong = (named) => ({ ok: false, reason: `Too long for the service: ${named}. No check ran and nothing went to the owner. Call ready again with this fixed.` });

let world = null;

afterEach(async () => {
  await world?.close();
  world = null;
});

const LONG_TEXTS = [
  ['a summary of 3001', [LONG], SUMMARY_NAMED],
  ['a summary in two words of 1500', ['x'.repeat(1500), 'y'.repeat(1500)], SUMMARY_NAMED],
  ['a --ru-title of 301', ['Adds pause.', '--ru-title', LONG_TITLE], TITLE_NAMED],
  ['both', [LONG, '--ru-title', LONG_TITLE], `${SUMMARY_NAMED}; ${TITLE_NAMED}`],
];

for (const [name, words, named] of LONG_TEXTS) {
  test(`TC-ready-card-refused-for-good-01 ready refuses a text over its limit before anything is read or run: ${name}`, async () => {
    world = await cardWorld();
    world.forget();

    const result = await world.ready(...words);

    assert.deepEqual(result, tooLong(named));
    world.assertNothingRan();
    assert.deepEqual(world.github.commands, []);
    assert.deepEqual(world.service.state.requests, []);
    assert.equal(world.column(), 'In progress');
  });
}

test('TC-ready-card-refused-for-good-02 ready posts a summary of 3000 with an emoji and spaces around it and a --ru-title of 300 as they were given', async () => {
  world = await cardWorld();
  const summary = ` ${EMOJI} ${'x'.repeat(LIMIT - 2)} `;
  const title = 't'.repeat(300);

  const result = await world.ready(summary, '--ru-title', title);

  assert.deepEqual(result, { ok: true });
  assert.equal(world.cardPosts(), 1);
  assert.deepEqual(world.service.state.cards, [{ ...cardOf(world.head), summary, title }]);
});

test('ready --solo refuses a summary and a --ru-title over the limit as it refuses any, since it posts no card', async () => {
  world = await cardWorld();

  const result = await world.ready(LONG, '--ru-title', LONG_TITLE, '--solo');

  assert.deepEqual(result, { ok: false, reason: 'ready --solo takes no summary and no --ru-title: it sends nothing to the bot. Give the owner the link in the chat.' });
  world.assertNothingRan();
});

const offLine = text('sessionMergeOff');
const readyWith = (summary) => world.call('ready', MERGE_ISSUE, MERGE_PR, summary);

test('TC-ready-card-refused-for-good-05 ready refuses after the checks a summary that passes the limit only with the line it adds, and posts no card', async () => {
  world = await mergeWorld({ autoMerge: OFF });

  const result = await readyWith('x'.repeat(2990));

  assert.deepEqual(result, { ok: false, reason: `The checks passed on ${short(world.head)}, but the card is too long for the service: the summary with the lines ready adds to it is ${2991 + offLine.length} characters, the limit is 3000. Nothing went to the owner and the card is not marked sent: shorten the summary and call ready again.` });
  assert.deepEqual(world.cardPosts(), []);
  assert.equal(world.github.board.get(MERGE_ISSUE), 'In progress');
});

test('ready posts the card once the summary is shortened to fit with the line it adds, with no check run again', async () => {
  world = await mergeWorld({ autoMerge: OFF });
  const fitting = 'x'.repeat(LIMIT - 1 - offLine.length);
  const checks = () => world.github.commands.filter((line) => line.includes('check-repo-form'));
  const refused = await readyWith(`${fitting}x`);
  assert.equal(refused.ok, false);
  assert.match(refused.reason, /is 3001 characters, the limit is 3000\./);
  assert.notDeepEqual(checks(), []);
  world.github.commands.length = 0;

  const result = await readyWith(fitting);

  assert.equal(result.ok, true, result.reason);
  assert.deepEqual(checks(), []);
  assert.deepEqual(world.cards().map(({ summary }) => summary), [`${fitting}\n${offLine}`]);
});

test('ready refused for a text over its limit keeps the approval of the merge by the session', async () => {
  world = await mergeWorld();
  assert.equal((await world.ready()).merge, 'session');

  assert.deepEqual(await readyWith(LONG), tooLong(SUMMARY_NAMED));

  assert.deepEqual(await world.merge(), { ok: true, merged: true, sha: MERGE_SHA });
});
