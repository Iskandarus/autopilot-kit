import { DOC, ISSUE, PR, lines, reviewWorld } from './support.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { config, useConfig } from '../../../config/active.mjs';
import { ON } from '../merge/step/support.mjs';
import { D1, taskBody } from '../plan/support.mjs';

let world = null;

afterEach(async () => {
  await world?.close();
  world = null;
});

const LIGHT = { files: { 'docs/new.md': lines(12) } };

async function assertCardAtHead() {
  const answer = await world.ready();
  assert.equal(answer.ok, true, answer.reason);
  assert.deepEqual(world.cards().map(({ head }) => head), [world.headNow()]);
  assert.equal(world.github.board.get(ISSUE), 'Waiting for owner');
  return answer;
}

test('TC-review-by-code-03 a pass of the reviewer on a change of core lets the card out', async () => {
  world = await reviewWorld();
  assert.equal((await world.verdict('pass')).ok, true);

  await assertCardAtHead();
});

test('TC-review-by-code-03 a pass of the reviewer still counts after a plain rebase on a newer main', async () => {
  world = await reviewWorld();
  await world.verdict('pass');
  const reviewed = world.headNow();
  world.moveMain({ 'docs/other.md': 'other' });
  assert.notEqual(world.rebase(), reviewed);

  await assertCardAtHead();
});

test('TC-review-by-code-03 a pass of the reviewer counts for a change the Lead may review', async () => {
  world = await reviewWorld(LIGHT);
  assert.equal((await world.reviewer()).by, 'lead');
  await world.verdict('pass');

  await assertCardAtHead();
});

test('TC-review-by-code-03 a pass of the Lead lets the card out and never a merge by the session', async () => {
  const branch = 'docs/x-one';
  world = await reviewWorld({ ...LIGHT, branch, autoMerge: ON, bodies: { [ISSUE]: taskBody({ role: 'docs', slug: 'x-one', doneWhen: D1 }) } });
  assert.deepEqual(Object.keys(await world.verdict('pass', '--by', 'lead')), ['ok', 'head', 'patch']);
  assert.match(world.github.comments.at(-1).body, /\nBy: lead$/);

  const answer = await assertCardAtHead();

  assert.equal(answer.sessionMerge.code, 'notReviewed');
  const merged = await world.merge();
  assert.deepEqual({ ok: merged.ok, code: merged.code }, { ok: false, code: 'notReviewed' });
  assert.deepEqual(world.puts(), []);

  assert.equal((await world.verdict('pass')).ok, true);
  assert.equal((await world.call('merge', ISSUE, PR)).code, undefined, 'the pass of the reviewer was the one rule left');
});

test('TC-review-by-code-03 a reviewed change goes through ready --solo', async () => {
  world = await reviewWorld(LIGHT);
  await world.verdict('pass', '--by', 'lead');

  const answer = await world.solo();

  assert.equal(answer.ok, true, answer.reason);
  assert.equal(world.github.board.get(ISSUE), 'Waiting for owner');
});

test('flow.review on origin/main alone keeps the gate on for a chat whose own configuration turned it off', async () => {
  world = await reviewWorld({ files: { [DOC]: lines(3, 'new') } });
  useConfig({ ...config(), flow: { review: false } });

  const answer = await world.ready();

  assert.equal(answer.ok, false);
  assert.match(answer.reason, /has no pass verdict for its current change/);
  world.assertNothingSent();
});
