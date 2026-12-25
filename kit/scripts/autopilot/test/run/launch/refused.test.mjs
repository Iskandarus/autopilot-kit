import { ISSUE, launchWorld } from './support.mjs';
import assert from 'node:assert/strict';
import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';

let world;

afterEach(() => world.close());

const KINDS = /review\|fixer\|qa\|owner\|conflict/;
const handBack = () => world.pass('a1');

const EXAMPLES = [
  ['the last author ended done and no kind is named', { given: handBack, args: ['ops'], reason: KINDS }],
  ['an unused qa round and another kind', { given: async () => { await handBack(); await world.call('round', ISSUE, 'qa'); }, args: ['ops', '--round', 'review'], reason: /\bqa\b/ }],
  ['an author not ended', { given: async () => { await world.launch('ops'); await world.launch('ops', '--started', 'a77'); }, args: ['fixer'], reason: /a77/ }],
  ['an author written by hand and not ended', { given: () => world.edit((text) => text.replace(/^(- worktree: .*)$/m, '$1\n- agent: h5 | ops | sonnet | 2026-12-24T09:00:00Z | 100')), args: ['ops'], reason: /h5/ }],
  ['an author whose line was ended by hand, with no outcome recorded', { given: async () => { await world.launch('ops'); await world.launch('ops', '--started', 'a78'); world.edit((text) => text.replace(/^(- agent: a78 .*)$/m, '$1 | ended')); }, args: ['ops'], reason: /a78/ }],
  ['no begin event', { world: { begun: false }, args: ['ops'], reason: /has no begin event/ }],
  ['the worktree folder gone', { given: () => rmSync(world.worktree, { recursive: true, force: true }), args: ['ops'], reason: /does not exist/ }],
  ['a tester', { args: ['qa-desktop'], reason: /test-take/ }],
  ['Explore', { args: ['Explore'], reason: /Explore/ }],
  ['a role nobody has', { args: ['painter'], reason: /painter is not a role launch starts/ }],
  ['a file that is missing', { args: ['ops', '--add-file', join('nowhere', 'findings.md')], reason: /findings\.md to add is not readable: ENOENT/ }],
  ['a kind for the reviewer', { args: ['reviewer', '--round', 'review'], reason: /not a round/ }],
  ['an unknown kind', { args: ['ops', '--round', 'rebase'], reason: KINDS }],
  ['uncommitted changes under the reviewer', { given: () => writeFileSync(join(world.worktree, 'new.txt'), ''), args: ['reviewer'], reason: /uncommitted changes/ }],
  ['an issue whose text is held', { world: { issue: { author: 'stranger', association: 'NONE' }, begun: false }, args: ['test-designer'], reason: /is held/ }],
  ['an issue that cannot be read', { given: () => world.github.failing.add('gh api'), args: ['ops'], reason: /could not be read/ }],
];

for (const [name, { world: options, given = () => {}, args, reason }] of EXAMPLES) {
  test(`TC-agent-launch-05 a launch that cannot be made is refused with its reason and writes nothing: ${name}`, async () => {
    world = await launchWorld(options);
    await given();
    const before = world.bytes();

    const answer = await world.launch(...args);

    assert.equal(answer.ok, false);
    assert.match(answer.reason, reason);
    assert.ok(!('brief' in answer));
    assert.deepEqual(world.bytes(), before);
  });
}

test('TC-agent-launch-05 with no run journal open the three calls say to run start first', async () => {
  world = await launchWorld({ run: false, begun: false });

  for (const args of [['ops'], ['ops', '--started', 'a1'], ['--ended', 'a1', 'done']]) {
    assert.deepEqual(await world.launch(...args), { ok: false, reason: 'There is no run journal: run start first.' });
  }
});

test('a journal with no section State refuses the three calls of every role before anything is written', async () => {
  world = await launchWorld();
  await world.launch('ops');
  await world.launch('ops', '--started', 'a1');
  await world.launch('test-designer');
  world.edit((text) => text.replace('## State', '## Statement'));
  const before = world.bytes();

  for (const args of [['ops'], ['reviewer'], ['test-designer'], ['test-designer', '--started', 't1'], ['--ended', 'a1', 'done']]) {
    const answer = await world.launch(...args);
    assert.equal(answer.ok, false, args.join(' '));
    assert.match(answer.reason, /has no section State/);
  }
  assert.deepEqual(world.bytes(), before);
});

test('a call in another form answers the usage and writes nothing', async () => {
  world = await launchWorld();
  const before = world.bytes();

  for (const args of [[], ['ops', '--round'], ['ops', '--round', 'qa', '--round', 'qa'], ['ops', 'now'], ['ops', '--started'], ['ops', '--started', 'a | b'], ['--ended', 'a1'], ['--ended', 'a1', 'fine'], ['--started', 'a1']]) {
    const answer = await world.launch(...args);
    assert.equal(answer.ok, false);
    assert.match(answer.reason, /^Usage: launch /, args.join(' '));
  }
  assert.deepEqual(world.bytes(), before);
});
