process.env.TZ = 'Asia/Tashkent';
import { carriedText, fileOf, judgedFile, planShown } from '../card/support.mjs';
import { agreedShown } from '../chat/support.mjs';
import { SVC } from '../paths/support.mjs';
import { recordOfVersion1 } from '../support.mjs';
import { F, inTemp, pagePathsWorld, pageWorld, withPaths } from './support.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { connect } from '../../../../service/api.mjs';

const NOTICE = 'POST /api/notices';
const PROPOSED = { ok: true, plan: 500, version: 1, card: 1 };
const AGREED = { ok: true, plan: 500, version: 1, tasks: 2, told: true };
const NO_CARD = "The plan's page did not reach the bot, so no card was sent: ";
const NOT_REACHED = "The plan's page did not reach the bot: ";
const NOT_RECORDED = `The plan names owner paths and the bot did not take its whole text, so the agreement is not recorded: ${NOT_REACHED}`;

let world;

afterEach(async () => {
  await world?.close();
  world = null;
});

/** The answer of the step, after which the temp folder holds what it held before the call. */
async function sent(way, given) {
  const args = ['500', way, '--ru-file', fileOf(given), '--judged', judgedFile(given)];
  const before = inTemp();
  const answer = await world.plan(...args);
  assert.deepEqual(inTemp(), before);
  return answer;
}

test('TC-plan-as-page-06 a service that takes no files gets the notices of a proposed plan whole and then the card', async () => {
  world = await pageWorld();
  world.service.state.filesRoute = false;

  assert.deepEqual(await sent('--propose', F()), PROPOSED);

  assert.deepEqual(world.service.state.requests, ['GET /api/files', NOTICE, NOTICE, NOTICE, 'POST /api/plans', 'GET /api/plans/500']);
  assert.equal(planShown(world.notices()), carriedText(F()));
});

test('TC-plan-as-page-06 a service that takes no files gets the notices of a plan agreed in the chat whole', async () => {
  world = await pageWorld();
  world.service.state.filesRoute = false;

  assert.deepEqual(await sent('--agreed-in-chat', F()), AGREED);

  assert.deepEqual(world.service.state.requests, ['GET /api/files', NOTICE, NOTICE, NOTICE]);
  assert.equal(agreedShown(world.notices()), carriedText(F()));
  assert.deepEqual(world.posted(), [recordOfVersion1()]);
});

const FAILURES = [
  { name: 'a file Telegram refuses', fail: ({ refused }) => refused.add('file'), mend: ({ refused }) => refused.clear(), cause: /^POST \/api\/files answered 502: Telegram did not take the file: refused by the test$/ },
  { name: 'a limit of 10 bytes', fail: (state) => { state.fileLimit = 10; }, mend: (state) => { state.fileLimit = 1 << 20; }, cause: /^plan-500\.html is \d{4,} bytes, over the 10 the service sends\.$/ },
  { name: 'a service that answers 503', fail: ({ unanswered }) => unanswered.add('GET /api/files'), mend: ({ unanswered }) => unanswered.clear(), cause: /^GET \/api\/files answered 503: Not answering in the test\.$/ },
];

function assertCause(told, start, cause) {
  assert.ok(told.startsWith(start), told);
  assert.match(told.slice(start.length), cause);
}

function assertNothingSent() {
  assert.deepEqual(world.files(), []);
  assert.deepEqual(world.notices(), []);
  assert.deepEqual(world.service.state.plans, []);
}

for (const { name, fail, mend, cause } of FAILURES) {
  test(`TC-plan-as-page-06 ${name} stops a proposed plan before its card, and the same call later sends both`, async () => {
    world = await pageWorld();
    fail(world.service.state);

    const { reason, ...answer } = await sent('--propose', F());

    assert.deepEqual(answer, { ok: false });
    assertCause(reason, NO_CARD, cause);
    assertNothingSent();
    assert.equal(world.kept(), undefined);

    mend(world.service.state);
    assert.deepEqual(await sent('--propose', F()), PROPOSED);
    assert.equal(world.files().length, 1);
  });

  test(`TC-plan-as-page-06 ${name} leaves a plan with owner paths agreed in the chat unrecorded, and the same call later records it`, async () => {
    world = await pagePathsWorld();
    const given = withPaths({ 501: [SVC] });
    fail(world.service.state);

    const { reason, ...answer } = await sent('--agreed-in-chat', given);

    assert.deepEqual(answer, { ok: false });
    assertCause(reason, NOT_RECORDED, cause);
    assertNothingSent();
    assert.deepEqual(world.posted(), []);

    mend(world.service.state);
    assert.deepEqual(await sent('--agreed-in-chat', given), AGREED);
    assert.equal(world.posted().length, 1);
  });

  test(`TC-plan-as-page-06 ${name} leaves the record of a plan without owner paths and says the bot was not told, and the same call later sends the page`, async () => {
    world = await pageWorld();
    fail(world.service.state);

    const { toldReason, ...answer } = await sent('--agreed-in-chat', F());

    assert.deepEqual(answer, { ...AGREED, told: false });
    assertCause(toldReason, NOT_REACHED, cause);
    assertNothingSent();
    assert.deepEqual(world.posted(), [recordOfVersion1()]);

    const { toldReason: again, ...repeated } = await sent('--agreed-in-chat', F());
    assert.deepEqual(repeated, { ok: true, version: 1, again: true, told: false });
    assertCause(again, NOT_REACHED, cause);

    mend(world.service.state);
    assert.deepEqual(await sent('--agreed-in-chat', F()), { ok: true, version: 1, again: true });
    assert.equal(world.files().length, 1);
    assert.deepEqual(world.posted(), [recordOfVersion1()]);
  });
}

test('a page that does not reach the bot leaves the card proposed before to be pressed', async () => {
  world = await pageWorld();
  assert.deepEqual(await sent('--propose', F()), PROPOSED);
  const kept = world.kept();
  world.service.state.refused.add('file');

  assert.equal((await sent('--propose', F())).ok, false);

  assert.deepEqual(world.kept(), kept);
});

const UNREACHED = [
  { name: 'no service', service: () => null, cause: 'No service is connected.' },
  { name: 'no address and token', service: () => connect({ urlVariable: 'PLAN_URL', tokenVariable: 'PLAN_TOKEN' }), cause: 'PLAN_URL or PLAN_TOKEN is not set.' },
];

for (const { name, service, cause } of UNREACHED) {
  test(`a plan proposed with ${name} is refused with that cause`, async () => {
    world = await pageWorld();
    world.context.service = service();

    assert.deepEqual(await sent('--propose', F()), { ok: false, reason: `${NO_CARD}${cause}` });
  });
}
