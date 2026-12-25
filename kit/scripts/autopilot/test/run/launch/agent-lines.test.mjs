import { ISSUE, NOW, bodyOf, launchWorld } from './support.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { parseJournal } from '../../../analyze/read/journal.mjs';
import { readState } from '../../../parallel/rows/action/journal.mjs';
import { rotateJournal } from '../../../run/rotate.mjs';

const OLDER = '- agent: a0 | ops | sonnet | 2026-12-24T08:00:00.000Z | 40000 | ended';
const PENDING = `- launch: ops | sonnet | ${NOW}`;
const AT_WORK = `- agent: a1 | ops | sonnet | ${NOW} | -`;

let world;

afterEach(() => world.close());

const stalled = async () => (await world.call('stalled')).stalled.map(({ agent }) => agent);
const recovered = async () => (await world.call('recover')).tasks.map(({ issue, worktree }) => ({ issue, worktree }));
const atWork = () => readState(world.text());

async function withOlder() {
  world = await launchWorld();
  world.edit((text) => text.replace(/^(- worktree: .*)$/m, `$1\n${OLDER}`));
}

test('TC-agent-launch-02 the waiting line becomes the line of the agent and is ended by its id, as stalled, recover and next read it', async () => {
  await withOlder();
  const worktree = [{ issue: ISSUE, worktree: world.worktree }];
  const [branch, folder] = world.block();
  const linesNow = () => world.block();

  await world.launch('ops');
  assert.deepEqual(linesNow(), [branch, folder, OLDER, PENDING]);
  assert.deepEqual(await stalled(), []);
  assert.deepEqual(await recovered(), worktree);
  assert.deepEqual(atWork(), { agents: [], odd: [] });
  assert.deepEqual(parseJournal(world.text()).tasks[0].agents, ['a0']);

  await world.launch('ops', '--started', 'a1');
  world.transcript('a1', 31);
  assert.deepEqual(linesNow(), [branch, folder, OLDER, AT_WORK]);
  assert.deepEqual(await stalled(), ['a1']);
  assert.deepEqual(await recovered(), worktree);
  assert.deepEqual(atWork(), { agents: [{ issue: ISSUE, id: 'a1', role: 'ops' }], odd: [] });

  await world.launch('--ended', 'a1', 'done');
  assert.deepEqual(linesNow(), [branch, folder, OLDER, `${AT_WORK} | ended`]);
  assert.deepEqual(await stalled(), []);
  assert.deepEqual(await recovered(), worktree);
  assert.deepEqual(atWork(), { agents: [], odd: [] });
});

test('TC-agent-launch-02 a repeat of the start or of the end changes nothing, and the end of an unknown agent is refused', async () => {
  await withOlder();
  await world.launch('ops');

  for (const args of [['ops', '--started', 'a1'], ['--ended', 'a1', 'done']]) {
    const first = await world.launch(...args);
    const before = world.bytes();
    assert.deepEqual(await world.launch(...args), first);
    assert.deepEqual(world.bytes(), before);
  }

  const before = world.bytes();
  const unknown = await world.launch('--ended', 'a9', 'done');
  assert.equal(unknown.ok, false);
  assert.match(unknown.reason, /a9/);
  assert.deepEqual(world.bytes(), before);
  assert.equal((await world.launch('ops', '--started', 'a1')).ok, true);
  assert.deepEqual(world.bytes(), before);
});

test('an agent beside another keeps its own line: the reviewer and the test designer wait and end apart from the author', async () => {
  world = await launchWorld();
  await world.launch('ops');
  await world.launch('test-designer');
  await world.launch('ops', '--started', 'a1');
  await world.launch('test-designer', '--started', 't1');
  await world.launch('--ended', 't1', 'cut');

  assert.deepEqual(world.block().slice(2), [AT_WORK, `- agent: t1 | test-designer | sonnet | ${NOW} | - | ended`]);
});

test('a start is refused with no waiting launch of its role, over a launch another took the place of, and for an id already there', async () => {
  world = await launchWorld();
  assert.match((await world.launch('ops', '--started', 'a1')).reason, /No launch of ops on task 7301 waits/);
  await world.launch('ops');
  await world.launch('docs');
  assert.deepEqual(world.block().slice(2), [`- launch: docs | sonnet | ${NOW}`]);
  const before = world.bytes();
  assert.match((await world.launch('ops', '--started', 'a1')).reason, /No launch of ops on task 7301 waits/);
  assert.deepEqual(world.bytes(), before);
  await world.launch('docs', '--started', 'a1');
  await world.launch('--ended', 'a1', 'cut');
  await world.launch('docs');
  assert.match((await world.launch('docs', '--started', 'a1')).reason, /a1 is already recorded/);
});

test('an agent recorded as cases can end as done after it was resumed, and one that ended as done stays so', async () => {
  world = await launchWorld();
  await world.pass('a1', { outcome: 'cases' });
  assert.equal((await world.launch('--ended', 'a1', 'done')).ok, true);
  const before = world.bytes();

  assert.equal((await world.launch('--ended', 'a1', 'cut')).ok, false);
  assert.deepEqual(world.bytes(), before);
  assert.match((await world.launch('ops')).reason, /--round/);
});

test('a line written by hand is ended by its id, and a note after its end stays', async () => {
  world = await launchWorld();
  world.edit((text) => text.replace(/^(- worktree: .*)$/m, '$1\n- agent: h1 | ops | sonnet | 2026-12-24T09:00:00Z | 100\n- agent: h2 | ops | sonnet | 2026-12-24T09:00:00Z | 100 | ended (cut)'));

  await world.launch('--ended', 'h1', 'cut');
  await world.launch('--ended', 'h2', 'cut');

  assert.deepEqual(world.block().slice(2), ['- agent: h1 | ops | sonnet | 2026-12-24T09:00:00Z | 100 | ended', '- agent: h2 | ops | sonnet | 2026-12-24T09:00:00Z | 100 | ended (cut)']);
});

test('a start cut between its event and its line gets the line from its repeat, once and only while the agent is not ended', async () => {
  world = await launchWorld({ issue: { body: bodyOf({ model: 'Opus' }) } });
  await world.launch('ops');
  const waiting = world.text();
  await world.launch('ops', '--started', 'a1');
  const { ts } = world.events().at(-1);
  world.edit(() => waiting);

  assert.equal((await world.launch('ops', '--started', 'a1')).ok, true);

  assert.deepEqual(world.block().slice(2), [`- agent: a1 | ops | opus | ${ts} | -`]);
  world.transcript('a1', 31);
  assert.deepEqual(await stalled(), ['a1']);
  const before = world.bytes();
  await world.launch('ops', '--started', 'a1');
  assert.deepEqual(world.bytes(), before);
  await world.launch('--ended', 'a1', 'cut');
  world.edit(() => waiting);
  await world.launch('ops', '--started', 'a1');
  assert.equal(world.text(), waiting);
});

test('a start cut before its line and ended with no repeat leaves the ended line of the agent in place of the waiting one', async () => {
  world = await launchWorld({ issue: { body: bodyOf({ model: 'Opus' }) } });
  await world.launch('ops');
  const waiting = world.text();
  await world.launch('ops', '--started', 'a1');
  const { ts } = world.events().at(-1);
  world.edit(() => waiting);

  assert.equal((await world.launch('--ended', 'a1', 'cut')).ok, true);

  assert.deepEqual(world.block().slice(2), [`- agent: a1 | ops | opus | ${ts} | - | ended`]);
  assert.deepEqual(atWork(), { agents: [], odd: [] });
  const before = world.bytes();
  await world.launch('--ended', 'a1', 'cut');
  assert.deepEqual(world.bytes(), before);
});

test('the end of an agent with no line adds none where nothing waits, and leaves the waiting line of a later launch', async () => {
  world = await launchWorld();
  const begun = world.text();
  await world.launch('ops');
  await world.launch('ops', '--started', 'a1');
  world.edit(() => begun);
  await world.launch('--ended', 'a1', 'cut');
  assert.equal(world.text(), begun);

  await world.launch('ops');
  await world.launch('--ended', 'a1', 'done');
  assert.deepEqual(world.block().slice(2), [PENDING]);
});

test('the lines of an agent are found in every block of the task: a second block holds the line that is ended and the one that waits', async () => {
  world = await launchWorld();
  const HAND = '- agent: h1 | ops | sonnet | 2026-12-24T09:00:00Z | 100';
  const again = (...lines) => (text) => text.replace('## Previous session', `### ${ISSUE} again\n\n${lines.join('\n')}\n\n## Previous session`);
  const linesOf = (word) => world.text().split('\n').filter((line) => line.startsWith(`- ${word}:`));
  world.edit(again(HAND));

  assert.match((await world.launch('ops')).reason, /h1/);
  assert.equal((await world.launch('--ended', 'h1', 'cut')).ok, true);
  assert.deepEqual(linesOf('agent'), [`${HAND} | ended`]);

  await world.launch('ops');
  world.edit((text) => again(PENDING)(text.replace(`${PENDING}\n`, '')));
  await world.launch('ops', '--started', 'a1');
  assert.deepEqual(linesOf('launch'), []);
  assert.deepEqual(linesOf('agent'), [`${HAND} | ended`, AT_WORK]);
  assert.match((await world.launch('ops')).reason, /a1/);
});

test('a late end of an agent does not keep the block of a merged task in the journal, and a new launch does', async () => {
  world = await launchWorld();
  await world.launch('ops');
  await world.launch('ops', '--started', 'a1');
  world.log('merged', { pr: 7401 });
  await world.launch('--ended', 'a1', 'done');
  const withNotes = () => world.edit((text) => text.replace('## This session\n', '## This session\n\nnotes\n'));
  withNotes();
  rotateJournal(world.journal);
  assert.ok(!world.text().includes(`### ${ISSUE}`));

  await world.launch('ops', '--round', 'owner');
  withNotes();
  rotateJournal(world.journal);
  assert.ok(world.text().includes(`### ${ISSUE}`));
});
