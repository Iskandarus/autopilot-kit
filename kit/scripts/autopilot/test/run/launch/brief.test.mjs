import { BRANCH, ISSUE, bodyOf, launchWorld } from './support.mjs';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';

let world;

afterEach(() => world.close());

const slashed = (path) => path.replaceAll('\\', '/');

const assertHolds = (brief, parts) => parts.forEach((part) => assert.ok(brief.includes(part), `the brief lacks ${part}`));

test('TC-agent-launch-01 the first launch of an author answers the strength of its tier and a brief that is complete, with no round', async () => {
  world = await launchWorld();
  const file = world.write('findings.md', 'Keep the name of the file.\n\n- And its size.\n');

  const { brief, ...answer } = await world.launch('ops', '--add-file', file);

  assert.deepEqual(answer, { ok: true, issue: ISSUE, role: 'ops', round: null, tier: 'main', model: 'sonnet', effort: 'medium' });
  const main = slashed(world.root);
  const worktree = slashed(world.worktree);
  assertHolds(brief, [
    BRANCH, worktree, `${main}/.git/autopilot/decisions/`, 'decisions/archive/ops.md', `${main}/.git/autopilot/lessons.md`,
    `skill.mjs checks ${ISSUE}`, 'run cpu --short', `leftovers.mjs add <path> --task ${ISSUE}`, `${worktree}/.scratch/task-notes.md`,
    'Start no agent. A question that needs research beyond your task comes back to the Lead', 'Keep the name of the file.\n\n- And its size.',
  ]);
  assert.deepEqual(world.kinds(), []);
});

test('the brief names the cloud and the record of kinds only in a project whose checks can go there', async () => {
  world = await launchWorld();
  const { brief } = await world.launch('ops');
  assert.ok(!brief.includes('run cloud'));
  await world.close();

  world = await launchWorld({ config: { remote: { account: 'main', image: 'autopilot/x:1', cpu: 1024, memory: 2048 } } });
  assertHolds((await world.launch('ops')).brief, ['`run cloud`', '--out <path>', 'resources.mjs kinds']);
});

test('the brief of the fixer leaves the full run and the notes to the author, and holds no word of the issue', async () => {
  world = await launchWorld({ issue: { body: `${bodyOf()}\nA sentence of the issue.\n` } });

  const { brief } = await world.launch('fixer');

  assert.match(brief, /it is not yours: run only what your agent file names/);
  assert.match(brief, /add your line to its Log/);
  assert.ok(!brief.includes('A sentence of the issue'));
  assert.ok(!brief.includes('Pause an upload'));
});

test('a file of the Lead that is a secret file or holds the value of a secret variable is refused, and the value is in no answer', async () => {
  world = await launchWorld();
  const secret = 'tr0ub4dor-and-3';
  process.env.LAUNCH_TEST_SECRET = secret;
  try {
    const before = world.bytes();
    const holding = await world.launch('ops', '--add-file', world.write('log.txt', `signed in with ${secret}\n`));
    mkdirSync(join(world.worktree, 'ops'), { recursive: true });
    writeFileSync(join(world.worktree, 'ops', 'keys.json'), '{"key":"abc"}\n');
    const named = await world.launch('ops', '--add-file', join(world.worktree, 'ops', 'keys.json'));

    assert.match(holding.reason, /holds the value of LAUNCH_TEST_SECRET/);
    assert.ok(!JSON.stringify(holding).includes(secret));
    assert.deepEqual(named, { ok: false, reason: 'The file keys.json is one of secretFiles, so it is not put into a brief.' });
    assert.deepEqual(world.bytes(), before);
  } finally {
    delete process.env.LAUNCH_TEST_SECRET;
  }
});
