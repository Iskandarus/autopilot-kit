import { ISSUE, PR, UI_FILE, WAYS, notCheckedBy, report, uxLine, uxWorld } from './support.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { text } from '../../../service/texts.mjs';
import { ON, commitAll, gitIn } from '../../owner/merge/step/support.mjs';

let world = null;

afterEach(async () => {
  await world?.close();
  world = null;
});

const assertPassed = (answer, source) => {
  assert.equal(answer.ok, true, answer.reason);
  assert.deepEqual(answer.ux, { rules: 8, notChecked: notCheckedBy(source) });
  assert.deepEqual(world.summaries(), [`Adds x.\n${uxLine(2, 8)}`]);
};

for (const { way, source, options, prepare, give } of WAYS) {
  test(`TC-ux-report-gate-01 a complete report given with ${way} passes ready, and the card counts the rules not checked`, async () => {
    world = await uxWorld(options);
    prepare(world);
    const given = await give(world, 'pass', report());
    assert.equal(given.ok, true, given.reason);

    assertPassed(await world.ready(), source);
  });
}

test('TC-ux-report-gate-01 the report counts after the branch is rebased on a newer main', async () => {
  world = await uxWorld();
  await world.verdict('pass', report());
  commitAll(world.root, { 'docs/other.md': 'other' }, 'Move main');
  gitIn(world.root, 'push', '-q', 'origin', 'main');
  gitIn(world.worktree, 'rebase', '-q', 'origin/main');
  gitIn(world.worktree, 'push', '-q', '--force-with-lease', 'origin', 'core/x-one');
  world.github.pulls[PR].head = gitIn(world.worktree, 'rev-parse', 'HEAD');

  assertPassed(await world.ready(), 'reviewer');
});

test('TC-ux-report-gate-01 the retry of a card the service refused carries the same line and runs no check again', async () => {
  world = await uxWorld();
  await world.verdict('pass', report());
  world.service.state.cardAnswers.push([502, { detail: 'refused by the test' }]);
  const first = await world.ready();
  assert.equal(first.retry, true, JSON.stringify(first));
  const ran = world.checksRun().length;
  assert.ok(ran > 0);

  const second = await world.ready();

  assertPassed(second, 'reviewer');
  assert.equal(world.checksRun().length, ran);
});

test('TC-ux-report-gate-01 ready --solo answers the rules not checked', async () => {
  world = await uxWorld();
  await world.verdict('pass', report());

  const answer = await world.solo();

  assert.equal(answer.ok, true, answer.reason);
  assert.deepEqual(answer.ux, { rules: 8, notChecked: notCheckedBy('reviewer') });
});

test('TC-ux-report-gate-08 a rule one of two testers left unchecked counts as not checked', async () => {
  world = await uxWorld({ testers: ['desktop', 'mobile'] });
  world.inTest('desktop', 'mobile');
  await world.done('desktop', 'pass', report({ 'UX-P01': 'pass' }));
  await world.done('mobile', 'pass', report({ 'UX-P01': 'pass', 'UX-02': 'not checked: no slow network' }));

  const answer = await world.ready();

  assert.equal(answer.ok, true, answer.reason);
  assert.deepEqual(world.summaries(), [`Adds x.\n${uxLine(2, 8)}`]);
  assert.deepEqual(answer.ux.notChecked.map(({ id }) => id).sort(), ['UX-02', 'UX-06']);
  assert.deepEqual(answer.ux.notChecked.find(({ id }) => id === 'UX-06').reasons, { desktop: 'nothing here is removed', mobile: 'nothing here is removed' });
});

test('TC-ux-report-gate-08 a newer report of the same group on the same change replaces its older one', async () => {
  world = await uxWorld({ testers: ['desktop', 'mobile'] });
  world.inTest('desktop', 'mobile');
  await world.done('desktop', 'pass', report({ 'UX-P01': 'pass' }));
  await world.done('mobile', 'fail', report({ 'UX-P01': 'pass', 'UX-02': 'fail', 'UX-04': 'not checked: no time' }));
  assert.match((await world.ready()).reason, /UX-02 \(mobile\)/);
  world.inTest('mobile');
  await world.done('mobile', 'pass', report({ 'UX-P01': 'pass' }));

  const answer = await world.ready();

  assert.equal(answer.ok, true, answer.reason);
  assert.equal(world.stored().length, 1);
  assert.deepEqual(world.summaries(), [`Adds x.\n${uxLine(1, 8)}`]);
});

test('a report that checked every rule puts no UX line on the card', async () => {
  world = await uxWorld();
  await world.verdict('pass', report({ 'UX-06': 'pass', 'UX-P01': 'pass' }));

  const answer = await world.ready();

  assert.deepEqual(answer.ux, { rules: 8, notChecked: [] });
  assert.deepEqual(world.summaries(), ['Adds x.']);
});

test('TC-ux-report-gate-09 a merge by the session posts no card and answers the rules not checked', async () => {
  world = await uxWorld({ autoMerge: ON });
  await world.verdict('pass', report());

  const answer = await world.ready();

  assert.deepEqual(answer, { ok: true, merge: 'session', head: world.head, ux: { rules: 8, notChecked: notCheckedBy('reviewer') } });
  assert.deepEqual(world.cardPosts(), []);
});

test('TC-ux-report-gate-09 when a rule of the merge breaks, the UX line stands before the line of the session merge', async () => {
  world = await uxWorld({ autoMerge: { ...ON, enabled: false } });
  await world.verdict('pass', report());

  const answer = await world.ready();

  assert.equal(answer.sessionMerge.code, 'off');
  assert.deepEqual(world.summaries(), [`Adds x.\n${uxLine(2, 8)}\n${text('sessionMergeOff')}`]);
});

test('a UI file moved out of the UI paths still asks for a report', async () => {
  world = await uxWorld({ files: { 'kit/other.txt': 'home' } });
  world.github.pulls[PR].files = [{ filename: 'kit/other.txt', previous_filename: UI_FILE }];

  const answer = await world.ready();

  assert.equal(answer.ok, false);
  assert.match(answer.reason, new RegExp(`touches the UI \\(${UI_FILE}\\)`));
  assert.equal(world.github.board.get(ISSUE), 'In progress');
});
