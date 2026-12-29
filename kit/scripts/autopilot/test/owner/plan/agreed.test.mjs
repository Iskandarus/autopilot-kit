process.env.TZ = 'Asia/Tashkent';
import { D1, D2, PARENT, planText, planWorld, sha256 } from './support.mjs';
import { LINK, carriedText, fileOf, judgedFile } from './card/support.mjs';
import { agreedShown, russianFor } from './chat/support.mjs';
import { SOURCE, ofLength } from './notices/support.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';

let world;

afterEach(async () => {
  await world?.service.close();
  world = null;
});

const agreeWith = (given) => world.plan(String(PARENT), '--agreed-in-chat', '--ru-file', fileOf(given), '--judged', judgedFile(given));

test('TC-feature-plan-in-chat-01 the agreement in the chat posts one record of six lines and tells the bot the whole plan in Russian', async () => {
  world = await planWorld();
  const given = russianFor(SOURCE);

  const answer = await agreeWith(given);

  assert.deepEqual(answer, { ok: true, plan: 500, version: 1, tasks: 2, told: true });
  assert.deepEqual(world.posted(), [[
    'Plan agreed: version 1',
    'By: the owner in the chat',
    'At: 2026-12-21 14:30 (09:30 UTC)',
    `Plan: ${sha256(planText())}`,
    `Task: 501 core/x-one ${sha256(D1)}`,
    `Task: 502 docs/x-docs ${sha256(D2)}`,
  ].join('\n')]);
  assert.ok(carriedText(given).length > 3500);
  assert.equal(agreedShown(world.notices()), carriedText(given));
  assert.ok(world.notices().every((notice) => notice.startsWith(`${LINK}\n`)));
});

test('TC-feature-plan-in-chat-01 a Russian text of exactly 3,500 characters goes to the bot whole in one notice', async () => {
  const given = ofLength(3500);
  world = await planWorld();

  const answer = await agreeWith(given);

  assert.equal(carriedText(given).length, 3500);
  assert.equal(answer.told, true);
  assert.equal(world.notices().length, 1);
  assert.equal(agreedShown(world.notices()), carriedText(given));
});
