process.env.TZ = 'Asia/Tashkent';
import { RU_PARTS, T, carriedText, fileOf, judgedFile } from '../card/support.mjs';
import { D1, D2, PARENT, planWorld, recordOfVersion1 } from '../support.mjs';
import { SOURCE } from '../notices/support.mjs';
import { agreedShown, russianFor } from './support.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';

let world;

afterEach(async () => {
  await world?.service.close();
  world = null;
});

test('TC-chat-plan-in-russian-01 the agreement posts the record of the English plan and then sends the whole plan in Russian, each notice naming its part, with no card', async () => {
  world = await planWorld();
  const given = russianFor(SOURCE);
  assert.ok(given.plan.Implementation.length > 3500);
  const { service } = world.context;
  const postedBefore = [];
  world.context.service = { ...service, notify: (notice) => { postedBefore.push(world.posted().length); return service.notify(notice); } };

  const answer = await world.plan(String(PARENT), '--agreed-in-chat', '--ru-file', fileOf(given), '--judged', judgedFile(given));

  assert.deepEqual(answer, { ok: true, plan: 500, version: 1, tasks: 2, told: true });
  assert.deepEqual(world.posted(), [recordOfVersion1()]);
  assert.deepEqual(postedBefore, [1, 1, 1]);
  const notices = world.notices();
  for (const [index, notice] of notices.entries()) {
    const head = notice.split('\n')[1];
    for (const named of [T, '\u0412\u0435\u0440\u0441\u0438\u044f 1,', `\u0427\u0430\u0441\u0442\u044c ${index + 1} \u0438\u0437 3.`]) assert.ok(head.includes(named), `${head} lacks ${named}`);
  }
  const shown = agreedShown(notices);
  assert.equal(shown, carriedText(given));
  for (const whole of [...Object.values(RU_PARTS), given.tasks[501].doneWhen, given.tasks[502].doneWhen]) assert.ok(shown.includes(whole), whole);
  for (const english of ['Feature X', 'Implementation', 'X one', D1, D2]) assert.ok(!notices.join('\n').includes(english), english);
  assert.deepEqual(world.service.state.requests, ['POST /api/notices', 'POST /api/notices', 'POST /api/notices']);
  assert.deepEqual(world.service.state.plans, []);
  assert.deepEqual(await world.plan('--task', '501'), { ok: true, inPlan: true, plan: 500, version: 1, by: 'chat' });
});
