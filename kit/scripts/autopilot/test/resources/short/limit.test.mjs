import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { MINUTE, eventsOf, readHistory, readState, setup, untilTrue } from '../support.mjs';
import { command, short, states } from './support.mjs';
import { cli, historyOnDisk } from '../../heavy/run/cli.mjs';
import { fakeClock } from '../../support/clock/fake-clock.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openQueue } from '../../../resources/queue.mjs';
import { runLines } from '../history/lines.mjs';

const ARGV = ['run', 'cpu', '--short', '--minutes', '1', '--', 'node', 'x.mjs'];

test('TC-short-runs-beside-heavy-03 a short run that never ends has its tree ended at 3 min, is released failed, answers 124 and stands in the history as overLimit, counted in no limit', async () => {
  const seen = [];
  const run = cli(ARGV, {
    pid: 777,
    deps: {
      endTree: (pid) => {
        const second = openQueue({ dir: run.dir, now: run.clock.now, alive: () => true, watch: null });
        seen.push({ at: run.clock.now(), places: second.evaluate().map((place) => [place.state, place.short]) });
        run.endTree(pid);
      },
    },
  });
  assert.equal(await run.run(), 124);
  assert.deepEqual(run.ended, [777]);
  assert.deepEqual(seen, [{ at: 3 * MINUTE, places: [['holding', true]] }]);
  assert.match(run.err.join('\n'), /ended after 3 min/);
  assert.match(run.err.join('\n'), /without --short/);
  assert.deepEqual(readState(run.dir), []);
  assert.deepEqual(readHistory(run.dir).map((line) => [line.event, line.outcome]), [['joined', undefined], ['admitted', undefined], ['ended', 'failed']]);
  assert.deepEqual(historyOnDisk(run), {});
  const finished = runLines(run.dir).filter(({ event }) => event === 'finished');
  assert.deepEqual(finished.map(({ kind, result, exitCode, ms, short: wasShort, limitMs }) => ({ kind, result, exitCode, ms, short: wasShort, limitMs })), [{ kind: 'run: node x.mjs', result: 'overLimit', exitCode: null, ms: 3 * MINUTE, short: true, limitMs: 3 * MINUTE }]);
  assert.equal(run.history.limit({ kind: 'run: node x.mjs' }, MINUTE), MINUTE);
  assert.deepEqual(run.lessons.list(), []);
});

test('a short run whose timers fire a moment early is still ended at 3 min and not one heartbeat later', async () => {
  const clock = fakeClock();
  const run = cli(ARGV, { pid: 777, deps: { now: clock.now, sleep: (ms, signal) => clock.sleep(Math.max(1, ms - 1), signal) } });
  assert.equal(await run.run(), 124);
  assert.deepEqual(run.ended, [777]);
  assert.equal(clock.now(), 3 * MINUTE);
});

test('TC-short-runs-beside-heavy-03 a short run that exits 0 at 2 min answers 0, is released done and its tree is not ended', async () => {
  const run = cli(ARGV, { pid: 777 });
  const running = run.run();
  await untilTrue(() => run.clock.now() >= 2 * MINUTE, 'two heartbeats');
  run.child.emit('exit', 0);
  assert.equal(await running, 0);
  assert.deepEqual(run.ended, []);
  assert.equal(readHistory(run.dir).at(-1).outcome, 'done');
});

test('TC-short-runs-beside-heavy-03 a joined short place keeps its end at 3 min whatever its heartbeat says and is dropped as stale past 4 min', async () => {
  const parts = setup();
  const { dir, clock, queue } = parts;
  const s1 = queue.enqueue(short('S1', { pid: 2001 }));
  const s2 = queue.enqueue(short('S2', { pid: 2002 }));
  clock.wait(2 * MINUTE);
  assert.equal((await command(['heartbeat', '--key', s1.key, '--minutes', '3'], parts)).code, 0);
  assert.equal(Date.parse(readState(dir)[0].until), 3 * MINUTE);

  clock.wait(2 * MINUTE);
  queue.evaluate();
  assert.deepEqual(states(dir), { S1: 'holding', S2: 'waiting' });
  clock.wait(1);
  queue.evaluate();
  assert.deepEqual(states(dir), { S2: 'holding' });
  assert.equal(eventsOf(dir, s1.key).at(-1).outcome, 'stale');
  assert.equal(eventsOf(dir, s2.key).at(-1).event, 'admitted');

  const ended = [];
  assert.equal((await command(['release', '--key', s1.key], parts, { endTree: (pid) => ended.push(pid) })).code, 1);
  assert.deepEqual(ended, []);
});

test('a holding short place without a since still gets its heartbeat end 3 min after now', async () => {
  const parts = setup();
  const { dir, queue } = parts;
  const s1 = queue.enqueue(short('S1', { pid: 2001 }));
  const state = readState(dir).map(({ since, ...rest }) => rest);
  writeFileSync(join(dir, 'resources-in-use.json'), JSON.stringify(state));
  assert.equal(readState(dir)[0].state, 'holding');
  assert.equal(readState(dir)[0].since, undefined);

  assert.equal((await command(['heartbeat', '--key', s1.key, '--minutes', '3'], parts)).code, 0);
  assert.equal(Date.parse(readState(dir)[0].until), 3 * MINUTE);
});
