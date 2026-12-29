process.env.TZ = 'Asia/Tashkent';
import { LEAD, T, T1, T2, W1, W2 } from '../card/support.mjs';
import { recordOfVersion1 } from '../support.mjs';
import { pageWorld } from './support.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { text } from '../../../../service/texts.mjs';

let world;

afterEach(async () => {
  await world?.close();
  world = null;
});

test('TC-plan-as-page-01 a proposed plan goes to the bot as one page with its caption and then the card, with no notice, and a press on the card is recorded', async () => {
  world = await pageWorld();

  const answer = await world.send('--propose');

  assert.deepEqual(answer, { ok: true, plan: 500, version: 1, card: 1 });
  assert.deepEqual(world.service.state.requests, ['GET /api/files', 'POST /api/files', 'POST /api/plans', 'GET /api/plans/500']);
  const [{ name, caption }, ...more] = world.files();
  assert.deepEqual(more, []);
  assert.equal(name, 'plan-500.html');
  assert.equal(caption, [text('planPageProposed', { plan: 500, title: T, tasks: 2 }), LEAD, text('planPageOpenCard')].join('\n\n'));
  assert.deepEqual(world.notices(), []);
  assert.deepEqual(world.service.state.plans, [{ plan: 500, tasks: [{ issue: 501, role: 'core', slug: 'x-one', doneWhen: `${T1}\n${W1}` }, { issue: 502, role: 'docs', slug: 'x-docs', doneWhen: `${T2}\n${W2}` }] }]);

  world.agree();
  assert.deepEqual((await world.next()).plansAgreed, [{ plan: 500, version: 1, serviceVersion: 1 }]);
  assert.deepEqual(world.posted(), [recordOfVersion1().replace('By: the owner in the chat', 'By: the owner in the bot, version 1 of the service')]);
});
