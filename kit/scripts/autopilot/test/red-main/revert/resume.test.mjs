import { RED_CHECK, redWorld } from './support.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { ONLY_OWNER } from '../../../red-main/automerge.mjs';
import { RESUME, pauseMerges } from '../../../red-main/pause.mjs';

const REASON = 'main is red after 2 merges since the last green commit';
const KEEP = 'Keep merges by the session paused (recommended)';

let world = null;

afterEach(async () => {
  await world?.close();
  world = null;
});

/** The world of 01 before its merge, with merges by the session paused as baseline pauses them: answers the issue of the pause question. */
async function pausedWorld() {
  world = await redWorld();
  const paused = await pauseMerges(world.context, { reason: REASON, sha: world.main, failures: [RED_CHECK], merges: [{ sha: world.main, subject: 'Start', pr: null, auto: true }] });
  assert.equal(paused.paused, true, JSON.stringify(paused));
  return paused.issue;
}

const press = (issue, option, words) => world.service.addEvent('answer', { issue, data: { kind: 'option', option, text: words } });

test('TC-revert-red-auto-merge-06 automerge resume refuses without the owner, and the owner Resume in the bot lets next lift the pause so ready answers merge session', async () => {
  const issue = await pausedWorld();

  assert.deepEqual(await world.automerge('resume'), { ok: false, paused: true, pausedFor: REASON, sha: world.main, issue, reason: ONLY_OWNER });
  assert.equal(ONLY_OWNER, 'Only the owner resumes merges by the session: answer the pause question in the bot.');
  assert.equal(world.state().mergesPaused.reason, REASON);

  press(issue, 1, RESUME);
  const ended = await world.next();

  assert.deepEqual(ended.answered.map(({ issue: answered, mergesResumed }) => ({ issue: answered, mergesResumed })), [{ issue, mergesResumed: true }]);
  assert.equal(world.state().mergesPaused, undefined);
  assert.deepEqual(await world.automerge(), { ok: true, paused: false });
  assert.deepEqual(await world.ready(), { ok: true, merge: 'session', head: world.head });
});

test('TC-revert-red-auto-merge-06 an answer in the chat, a typed answer or a press of Keep leaves merges by the session paused', async () => {
  const issue = await pausedWorld();

  assert.equal((await world.call('answered', issue, RESUME)).ok, true);
  assert.equal(world.state().mergesPaused.reason, REASON);

  world.service.addEvent('answer', { issue, data: { kind: 'text', text: RESUME } });
  await world.next();
  assert.equal(world.state().mergesPaused.reason, REASON);

  press(issue, 0, KEEP);
  await world.next();
  assert.equal(world.state().mergesPaused.reason, REASON);

  assert.equal((await world.ready()).sessionMerge?.code, 'paused');
});
