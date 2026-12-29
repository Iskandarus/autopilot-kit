process.env.TZ = 'Asia/Tashkent';
import { PARENT } from '../../support.mjs';
import { D1R, S1, S3, body501, body503, inPlan, judgedFile, outside, russianFile, splitFiles, splitWorld } from '../support.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { config } from '../../../../../config/active.mjs';
import { steps } from '../../../../../skill.mjs';

let world = null;

afterEach(async () => {
  await world?.service.close();
  world = null;
});

const FIRST = S1.replace('ok', 'ok with exit code 0');
const REFUSAL = D1R.split('\n')[1];
const PULLS_OF_503 = `gh api --method GET repos/{owner}/{repo}/pulls -F head=${config().repository.split('/')[0]}:core/x-three -F state=all -F per_page=100`;

const close = (number) => { world.github.issues[number].state = 'CLOSED'; };
const unlink = (number) => steps.subissue(world.context, [String(PARENT), String(number), '--remove']);
const begin = (branch, state = 'OPEN') => { world.github.pulls[7] = { branch, state }; };

const inNewPart = () => {
  world.setBody(501, body501(FIRST));
  world.add(506, body503(REFUSAL, { slug: 'x-six' }));
  return splitFiles({ first: FIRST, others: { 506: REFUSAL } });
};

const backInSource = () => {
  world.setBody(501, body501(D1R));
  return { judged: judgedFile(), russian: russianFile() };
};

const MOVES = [
  { to: 'a new part', move: inNewPart, split: [506] },
  { to: 'its source', move: backInSource, split: [] },
];

async function recordedSplit(others = { 503: S3 }) {
  world = await splitWorld();
  if (others[504]) world.add(504, body503(others[504], { slug: 'x-four' }));
  assert.equal((await world.refine(splitFiles({ others }))).ok, true);
}

async function assertRefused(answer, reason, records = 1) {
  assert.equal(answer.ok, false);
  assert.match(answer.reason, reason);
  assert.deepEqual([world.sent().length, world.recorded().length], [records, records]);
}

const BEGUN = /^The work on issue 503, split out of issue 501 before, has begun \(pull request .7 comes from core\/x-three\).*plan 500 --propose/;

const DROPPED = [
  { name: 'closed with its pull request merged', drop: () => { begin('core/x-three', 'MERGED'); close(503); } },
  { name: 'unlinked with its pull request open', drop: () => { begin('core/x-three'); return unlink(503); } },
];

for (const { to, move, split } of MOVES) {
  for (const { name, drop } of DROPPED) {
    test(`the criterion of 503 ${name} is not reworded in ${to}`, async () => {
      await recordedSplit();
      await drop();

      await assertRefused(await world.refine(move()), BEGUN);

      assert.deepEqual(await world.task(501), outside('criteriaChanged'));
    });
  }

  test(`the criterion of 503 closed is not reworded in ${to} when its pull requests cannot be read`, async () => {
    await recordedSplit();
    close(503);
    world.github.restFailures[PULLS_OF_503] = ['gh: Service Unavailable (HTTP 503)'];

    await assertRefused(await world.refine(move()), /^Whether the work on issue 503 has begun cannot be told, as the pull requests of core\/x-three cannot be read/);
  });

  test(`the criterion of 503 closed before any work goes to ${to}`, async () => {
    await recordedSplit();
    close(503);

    const answer = await world.refine(move());

    assert.deepEqual([answer.ok, answer.change, answer.reworded, answer.split], [true, 2, [501], split]);
    assert.deepEqual(await world.task(501), inPlan({ change: 2 }));
  });
}

test('503 dropped by change 2 and begun since still keeps 501 from another wording', async () => {
  await recordedSplit();
  close(503);
  assert.equal((await world.refine(backInSource())).change, 2);
  begin('core/x-three');

  await assertRefused(await world.refine(inNewPart()), BEGUN, 2);
});

const [HALF, REST] = ['- [ ] AC2: the first part refuses an empty input.', '- [ ] AC3: the first part refuses a wrong type.'];

test('of several parts dropped the one whose work has begun is found', async () => {
  await recordedSplit({ 503: S3, 504: REST });
  close(503);
  begin('core/x-four');
  await unlink(504);

  await assertRefused(await world.refine(backInSource()), /^The work on issue 504, split out of issue 501 before, has begun/);
});

test('504 is reworded while the work on 501 and 503 is over only with 503 named and both as recorded', async () => {
  await recordedSplit({ 503: S3, 504: HALF });
  begin('core/x-three', 'MERGED');
  world.github.pulls[8] = { branch: 'core/x-one', state: 'OPEN' };
  close(503);
  world.setBody(504, body503(REFUSAL, { slug: 'x-four' }));

  await assertRefused(await world.refine(splitFiles({ others: { 504: REFUSAL } })), BEGUN);
  const answer = await world.refine(splitFiles({ others: { 503: S3, 504: REFUSAL } }));

  assert.deepEqual([answer.ok, answer.change, answer.split], [true, 2, [503, 504]]);
});

async function droppedAndBack() {
  await recordedSplit();
  close(503);
  assert.equal((await world.refine(backInSource())).change, 2);
  world.github.issues[503].state = 'OPEN';
}

test('503 dropped by change 2 does not come back with the text of change 1 once its work has begun', async () => {
  await droppedAndBack();
  begin('core/x-three');
  world.setBody(501, body501(S1));

  await assertRefused(await world.refine(splitFiles()), /^The work on issue 503 has begun \(pull request .7 comes from core\/x-three\)/, 2);

  assert.deepEqual(await world.task(503), outside('notInPlan'));
});

test('503 dropped by change 2 comes back before its work, only out of a source whose text changes', async () => {
  await droppedAndBack();

  for (const text of [HALF, S3]) {
    world.setBody(503, body503(text));
    await assertRefused(await world.refine(splitFiles({ first: D1R, others: { 503: text } })), /^Issue 501 still reads as its refinement holds it/, 2);
  }
  world.setBody(501, body501(S1));

  assert.deepEqual([(await world.refine(splitFiles())).change, await world.task(503)], [3, inPlan({ change: 3 })]);
});

test('501 unlinked after its work began gives no part to the plan', async () => {
  await recordedSplit();
  begin('core/x-one');
  await unlink(501);
  world.setBody(502, world.github.issues[502].body.replace('docs name', 'pages name'));

  await assertRefused(await world.refine(splitFiles()), /judges issue 501, which plan 500 does not have to refine/);
});
