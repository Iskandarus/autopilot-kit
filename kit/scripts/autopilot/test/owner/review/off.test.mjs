import { ISSUE, PR, reviewWorld } from './support.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { ON } from '../merge/step/support.mjs';

let world = null;

afterEach(async () => {
  await world?.close();
  world = null;
});

const OFF = [
  { name: 'false', config: { flow: { review: false } } },
  { name: 'no section flow', config: { flow: undefined } },
];

for (const { name, config } of OFF) {
  test(`TC-review-by-code-06 with ${name} ready posts the card with no verdict, and answers as before`, async () => {
    world = await reviewWorld({ config });

    assert.deepEqual(await world.ready(), { ok: true });
    assert.deepEqual(world.cards().map(({ head, summary }) => ({ head, summary })), [{ head: world.head, summary: 'Adds x.' }]);
    assert.equal(world.github.restCalls.some(({ line }) => line.includes(`/issues/${PR}/comments`)), false);
  });

  test(`TC-review-by-code-06 with ${name} reviewer is refused, and --by lead answers the usage of today and posts nothing`, async () => {
    world = await reviewWorld({ config });

    assert.deepEqual(await world.reviewer(), { ok: false, reason: 'flow.review is off in autopilot.config.json: the Lead decides by The light path.' });
    assert.deepEqual(await world.verdict('pass', '--by', 'lead'), { ok: false, reason: 'Usage: verdict <pr> pass|fail <head> [--ux-report <file>]' });
    assert.deepEqual(world.github.comments.filter(({ issue }) => issue === PR), []);
  });
}

test('with it off here and no configuration on origin/main ready posts the card with no verdict', async () => {
  world = await reviewWorld({ config: { flow: undefined } });
  world.moveMain({ 'autopilot.config.json': null });
  const head = world.rebase();

  assert.deepEqual(await world.ready(), { ok: true });
  assert.deepEqual(world.cards().map((card) => card.head), [head]);
});

test("TC-review-by-code-06 with it off a comment marked By: lead reads as before, a verdict that names no patch", async () => {
  world = await reviewWorld({ config: { flow: { review: false } }, autoMerge: ON });
  await world.verdict('pass');
  const [posted] = world.github.comments.filter(({ issue }) => issue === PR);
  const body = posted.body.replace('By: reviewer', 'By: lead');
  world.github.comments.push({ issue: PR, body, text: body });

  assert.deepEqual(await world.call('merge', ISSUE, PR), { ok: false, code: 'notReviewed', reason: 'the newest verdict names no patch: review it again' });
});
