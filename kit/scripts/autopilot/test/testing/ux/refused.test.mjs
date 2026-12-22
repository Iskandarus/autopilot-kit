import { ISSUE, PR, UI_FILE, WAYS, report, uxWorld } from './support.mjs';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { afterEach, test } from 'node:test';
import { ON } from '../../owner/merge/step/support.mjs';

let world = null;

afterEach(async () => {
  await world?.close();
  world = null;
});

const TOUCHES = `The change of pull request #${PR} touches the UI (${UI_FILE}) and has no UX report for its current change:`;
const BY_VERDICT = `${TOUCHES} give one with verdict ${PR} pass <head> --ux-report <file>, then call ready again.`;
const BY_TESTERS = `${TOUCHES} send it to the testers with status ${ISSUE} readytest --test-on <Desktop|Mobile|Both> and give the report with test-done <group> ${ISSUE} pass --ux-report <file>, then call ready again.`;

async function assertRefused(run, reason) {
  const status = world.github.board.get(ISSUE);

  assert.deepEqual(await run(), { ok: false, reason });

  assert.deepEqual(world.checksRun(), []);
  assert.deepEqual(world.cardPosts(), []);
  assert.equal(world.github.board.get(ISSUE), status);
}

const NO_REPORT = [
  { name: 'no report', reason: BY_VERDICT },
  { name: 'one more line committed after the report', prepare: async () => { await world.verdict('pass', report()); world.pushOneMore(); }, reason: BY_VERDICT },
  { name: 'no report and --solo', run: () => world.solo(), reason: BY_VERDICT },
  { name: 'no report and --solo in a team with testers', options: { testers: ['desktop'] }, run: () => world.solo(), reason: BY_VERDICT },
  { name: 'a desktop tester in the team and no report', options: { testers: ['desktop'] }, reason: BY_TESTERS },
  { name: 'a desktop tester in the team and only a report given with verdict', options: { testers: ['desktop'] }, prepare: () => world.verdict('pass', report()), reason: BY_TESTERS },
  { name: 'a stored report that cannot be read', prepare: async () => { await world.verdict('pass', report()); writeFileSync(world.storedPath(), '{'); }, reason: BY_VERDICT },
  { name: 'a stored report with no rule', prepare: async () => { await world.verdict('pass', report()); writeFileSync(world.storedPath(), JSON.stringify({ reports: { reviewer: { head: world.head, at: 'now', rules: {} } } })); }, reason: BY_VERDICT },
];

for (const { name, options, prepare = () => {}, run = () => world.ready(), reason } of NO_REPORT) {
  test(`TC-ux-report-gate-02 with ${name} ready refuses a UI change before any check and any card`, async () => {
    world = await uxWorld(options);
    await prepare();

    await assertRefused(run, reason);
  });
}

test('TC-ux-report-gate-02 with merges by the session on, the refused ready keeps no approval and merge sends nothing', async () => {
  world = await uxWorld({ autoMerge: ON });

  await assertRefused(world.ready, BY_VERDICT);

  assert.deepEqual(await world.merge(), { ok: false, reason: `No passed ready gate for ${world.head} of pull request #${PR}: run ready ${ISSUE} ${PR} first.` });
  assert.deepEqual(world.puts(), []);
});

test('TC-ux-report-gate-02 a report lost after the service refused the card stops the retry of that card', async () => {
  world = await uxWorld();
  await world.verdict('pass', report());
  world.service.state.cardAnswers.push([502, { detail: 'refused by the test' }]);
  assert.equal((await world.ready()).retry, true);
  const ran = world.checksRun().length;
  writeFileSync(world.storedPath(), '{');

  assert.deepEqual(await world.ready(), { ok: false, reason: BY_VERDICT });
  assert.deepEqual(world.cards(), []);
  assert.equal(world.checksRun().length, ran);
});

const failReason = (named) => `The UX report of pull request #${PR} has a fail: ${named}. Fix it on the branch and give a new report, then call ready again.`;

for (const { way, source, options, prepare, give } of WAYS) {
  test(`TC-ux-report-gate-04 a fail of UX-03 given with ${way} pass is refused and nothing is recorded`, async () => {
    world = await uxWorld(options);
    prepare(world);
    const before = world.traces();

    const answer = await give(world, 'pass', report({ 'UX-03': 'fail' }));

    assert.equal(answer.ok, false);
    assert.match(answer.reason, /UX-03/);
    assert.deepEqual(world.traces(), before);
  });

  test(`TC-ux-report-gate-04 a fail of UX-03 given with ${way} fail is stored and ready refuses it`, async () => {
    world = await uxWorld(options);
    prepare(world);

    const given = await give(world, 'fail', report({ 'UX-03': 'fail: the list jumps' }));

    assert.equal(given.ok, true, given.reason);
    assert.equal(world.stored().length, 1);
    await assertRefused(() => world.ready(), failReason(`UX-03 (${source})`));
  });
}

test('TC-ux-report-gate-04 a fail of one tester refuses though the other passed every rule on the same change', async () => {
  world = await uxWorld({ testers: ['desktop', 'mobile'] });
  world.inTest('desktop', 'mobile');
  await world.done('desktop', 'fail', report({ 'UX-03': 'fail' }));
  const mobile = await world.done('mobile', 'pass', report({ 'UX-06': 'pass', 'UX-P01': 'pass' }));
  assert.equal(mobile.ok, true, mobile.reason);

  await assertRefused(() => world.ready(), failReason('UX-03 (desktop)'));
});

test('a fail of the reviewer refuses in a team with testers too', async () => {
  world = await uxWorld({ testers: ['desktop'] });
  world.inTest('desktop');
  await world.done('desktop', 'pass', report());
  await world.verdict('fail', report({ 'UX-05': 'fail' }));

  await assertRefused(() => world.ready(), failReason('UX-05 (reviewer)'));
});
