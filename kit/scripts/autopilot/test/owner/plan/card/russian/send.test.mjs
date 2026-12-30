process.env.TZ = 'Asia/Tashkent';
import { T, T1, T2, W1, W2, cardWorld, carriedText, fileOf, judgedFile, planShown, russianText, taskShown } from '../support.mjs';
import { D1, D2, PARENT, planText, sha256 } from '../../support.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';

const USAGE = 'Usage: plan <parent> --agreed-in-chat --ru-file <file> --judged <file>, plan <parent> --propose --ru-file <file> --judged <file>, plan <parent> --refined --judged <file> --ru-file <file>, or plan --task <issue>.';

let world;

afterEach(async () => {
  await world?.service.close();
  world = null;
});

const source = { plan: sha256(planText()), tasks: { 501: sha256(D1), 502: sha256(D2) } };

test('TC-plan-in-russian-01 a complete file sends the whole plan and every task in Russian in the notices, then the card with the Russian titles', async () => {
  world = await cardWorld();
  const title = T1.padEnd(100, '\u0430');
  const doneWhen = W1.padEnd(3000 - 101, '\u0431');
  const given = russianText(source, { tasks: { 501: { title, doneWhen } } });
  assert.ok(given.plan.Implementation.length > 3500);
  assert.equal(`${title}\n${doneWhen}`.length, 3000);

  const answer = await world.proposeFile(fileOf(given));

  assert.deepEqual(answer, { ok: true, plan: 500, version: 1, card: 1 });
  const notices = world.notices();
  const shown = planShown(notices);
  assert.equal(shown, carriedText(given));
  assert.ok(notices.every((notice) => notice.includes(T)));
  assert.ok(Object.values(given.plan).slice(1).every((part) => shown.includes(part)));
  assert.ok(shown.endsWith(`${taskShown(501, 'core/x-one', { title, doneWhen })}\n\n${taskShown(502, 'docs/x-docs', { title: T2, doneWhen: W2 })}`));
  assert.deepEqual(world.service.state.plans.map(({ tasks }) => tasks), [[
    { issue: 501, role: 'core', slug: 'x-one', doneWhen: `${title}\n${doneWhen}` },
    { issue: 502, role: 'docs', slug: 'x-docs', doneWhen: `${T2}\n${W2}` },
  ]]);
  const sent = [...notices, ...world.service.state.plans[0].tasks.map((task) => task.doneWhen)].join('\n');
  for (const english of ['Feature X', 'Implementation', 'X one', D1, D2]) assert.ok(!sent.includes(english), english);
  assert.deepEqual(world.posted(), []);
});

test('a title with line breaks goes to the bot in one line', async () => {
  world = await cardWorld();

  await world.propose({ title: T.replace(' ', '\r\n'), tasks: { 501: { title: `${T1}\n${T2}\u2028${T2}\n` } } });

  assert.ok(world.notices().every((notice) => notice.includes(T)));
  assert.equal(world.service.state.plans[0].tasks[0].doneWhen, `${T1} ${T2} ${T2}\n${W1}`);
});

test('a file that starts with a BOM is read', async () => {
  world = await cardWorld();

  assert.equal((await world.proposeFile(fileOf(`\ufeff${JSON.stringify(russianText(source))}`))).ok, true);
});

test('--ru-file with no value, given twice, or beside another form of the step answers the usage line', async () => {
  world = await cardWorld();
  const file = fileOf(russianText(source));

  for (const args of [
    ['500', '--propose', '--ru-file'],
    ['500', '--propose', '--ru-file', ''],
    ['500', '--ru-file', '--propose'],
    ['500', '--propose', '--ru-file', file, '--ru-file', file],
    ['--task', '501', '--ru-file', file],
  ]) assert.deepEqual(await world.plan(...args), { ok: false, reason: USAGE }, args.join(' '));

  assert.deepEqual(world.service.state.requests, []);
  assert.deepEqual(world.posted(), []);
  assert.equal((await world.plan(String(PARENT), '--ru-file', file, '--propose', '--judged', judgedFile(russianText(source)))).ok, true);
});
