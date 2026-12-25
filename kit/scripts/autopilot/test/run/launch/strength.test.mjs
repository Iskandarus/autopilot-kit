import { BRANCH, ISSUE, bodyOf, launchWorld } from './support.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';

let world;

afterEach(() => world.close());

const strengthOf = ({ tier, model, effort }) => [tier, model, effort];

const EXAMPLES = [
  ['Suggested model Opus is strong', { body: bodyOf({ model: 'Opus' }) }, 'ops', ['strong', 'opus', 'high']],
  ['Haiku with a security path in its files is strong', { body: bodyOf({ model: 'Haiku', files: ['ops/gate/lock.mjs'] }) }, 'ops', ['strong', 'opus', 'high']],
  ['Haiku with other files is light', { body: bodyOf({ model: 'Haiku' }) }, 'ops', ['light', 'haiku', 'low']],
  ['the fixer stays light on a security path', { body: bodyOf({ model: 'Opus', files: ['ops/gate/lock.mjs'] }) }, 'fixer', ['light', 'haiku', 'low']],
  ['the test designer is main on a task of Opus', { body: bodyOf({ model: 'Opus' }) }, 'test-designer', ['main', 'sonnet', 'medium']],
  ['the test designer is strong on a security path', { body: bodyOf({ files: ['ops/gate/lock.mjs'] }) }, 'test-designer', ['strong', 'opus', 'high']],
];

for (const [name, issue, role, strength] of EXAMPLES) {
  test(`TC-agent-launch-06 the strength follows the task: ${name}`, async () => {
    world = await launchWorld({ issue });

    const answer = await world.launch(role);

    assert.equal(answer.ok, true, answer.reason);
    assert.deepEqual(strengthOf(answer), strength);
  });
}

test('TC-agent-launch-06 the reviewer has the tier of reviewer N for the diff, and its brief names no notes', async () => {
  world = await launchWorld({ flow: { launch: true, review: true } });
  world.commit('ops/pause.mjs');
  assert.deepEqual(strengthOf(await world.launch('reviewer')), ['main', 'sonnet', 'medium']);

  world.commit('ops/gate/lock.mjs');
  const answer = await world.launch('reviewer');

  assert.deepEqual(strengthOf(answer), ['strong', 'opus', 'high']);
  assert.equal((await world.call('reviewer', ISSUE)).tier, 'strong');
  assert.ok(!answer.brief.includes('task-notes.md'));
  assert.ok(answer.brief.includes(BRANCH));
});

test('TC-agent-launch-06 the brief of a test designer before begin names the main folder and no branch', async () => {
  world = await launchWorld({ begun: false });

  const { ok, brief } = await world.launch('test-designer');

  assert.equal(ok, true);
  assert.ok(brief.includes(world.root.replaceAll('\\', '/')));
  assert.ok(!brief.includes(BRANCH));
  assert.ok(!brief.includes('task-notes.md'));
  assert.equal(world.block().length, 1);
});

for (const [name, flow] of [['false', { launch: false }], ['not set', {}]]) {
  test(`TC-agent-launch-06 with flow.launch ${name} launch writes nothing, and round, reopen and test-take answer and write as before`, async () => {
    world = await launchWorld({ flow });
    const before = world.bytes();

    for (const args of [['ops'], ['ops', '--started', 'a1'], ['--ended', 'a1', 'done']]) {
      const answer = await world.launch(...args);
      assert.equal(answer.ok, false);
      assert.match(answer.reason, /^flow\.launch is off in autopilot\.config\.json/);
    }
    assert.deepEqual(world.bytes(), before);

    assert.deepEqual(await world.call('round', ISSUE, 'review'), { ok: true, issue: ISSUE, kind: 'review', rounds: 1, left: 2 });
    world.commit('ops/pause.mjs', 'the branch\n');
    assert.deepEqual(await world.sentBackByTester(), { rounds: 2, left: 1 });
    await world.call('status', ISSUE, 'readytest', '--test-on', 'Desktop');
    world.commitOnMain('ops/pause.mjs', 'main\n');
    assert.deepEqual((await world.call('test-take', 'desktop')).conflicts, [{ issue: ISSUE, files: ['ops/pause.mjs'] }]);
    assert.deepEqual(world.kinds(), ['review', 'qa', 'conflict']);
    assert.equal(world.block()[2], '- rounds: 3 (review, qa, conflict)');
    assert.ok(!world.events().some(({ event, by }) => event.startsWith('launch') || by));
  });
}
