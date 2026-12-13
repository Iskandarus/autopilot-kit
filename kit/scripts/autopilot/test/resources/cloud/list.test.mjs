import { MINUTE, eventsOf, readState, request, setup } from '../support.mjs';
import { AWS, CLOUD, cloudPlace, isoAt } from './support.mjs';
import { command } from '../short/support.mjs';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

const PC = 'PC-1';

test('TC-cloud-places-01 list names the machine of every place, the waiting ones of a cloud in order with their estimates', async () => {
  const parts = setup({ machine: PC });
  const { dir, queue } = parts;
  writeFileSync(join(dir, 'resources-in-use.json'), JSON.stringify([{ resource: 'cpu', exclusive: true, holder: 'hand', what: 'a build', since: isoAt(0), until: isoAt(20 * MINUTE) }]));
  const [first] = [10, 12, 20].map((minutes, index) => queue.enqueue(cloudPlace(`H${index + 1}`, { minutes })));
  queue.mark(first.key, { until: isoAt(40 * MINUTE) });
  for (const holder of ['W1', 'W2']) queue.enqueue(cloudPlace(holder));

  const lines = (await command(['list'], parts, { machine: PC })).out.split('\n');

  assert.equal(lines.length, 6);
  assert.match(lines[0], /^cpu  1  holding  exclusive  hand  .*  until \S+ \S+  on PC-1  a build$/);
  for (const line of lines.slice(1)) assert.ok(line.startsWith(`${CLOUD}  `) && line.includes(`  on ${AWS}  `), line);
  assert.deepEqual(lines.slice(1).map((line) => line.split('  ')[1]), ['1', '2', '3', '4', '5']);
  assert.deepEqual(lines.slice(4).map((line) => line.match(/ {2}wait ~(\d+) min {2}on /)[1]), ['10', '12']);

  const rows = JSON.parse((await command(['list', '--json'], parts, { machine: PC })).out);
  assert.deepEqual(rows.map(({ machine }) => machine), [PC, AWS, AWS, AWS, AWS, AWS]);
  assert.deepEqual(rows.slice(1).map(({ holder, state, position, waitMs }) => [holder, state, position, waitMs]), [
    ['H1', 'holding', 1, null], ['H2', 'holding', 2, null], ['H3', 'holding', 3, null], ['W1', 'waiting', 4, 10 * MINUTE], ['W2', 'waiting', 5, 12 * MINUTE],
  ]);
});

test('TC-cloud-places-01 the history lines of a place name its machine', () => {
  const { dir, queue } = setup({ machine: PC });
  for (const [place, machine] of [[cloudPlace('C'), AWS], [request('P'), PC]]) {
    const { key } = queue.enqueue(place);
    assert.equal(readState(dir)[0].machine, machine);
    queue.release(key, 'done');
    assert.deepEqual(eventsOf(dir, key).map((line) => [line.event, line.machine]), [['joined', machine], ['admitted', machine], ['ended', machine]]);
  }
});

test('the history line of a hand-written entry dropped as stale names this computer', () => {
  const { dir, dead, queue } = setup({ machine: PC });
  dead.add(2001);
  writeFileSync(join(dir, 'resources-in-use.json'), JSON.stringify([{ resource: 'cpu', exclusive: true, holder: 'hand', pid: 2001, since: isoAt(0) }]));
  queue.evaluate();
  assert.deepEqual(eventsOf(dir, `cpu|hand|${isoAt(0)}|2001|`).map(({ event, outcome, machine }) => [event, outcome, machine]), [['ended', 'stale', PC]]);
});

test('a waiter behind a task that may still run is estimated to its last moment', () => {
  const { queue } = setup();
  const held = queue.enqueue(cloudPlace('H', { capacity: 8 }));
  queue.enqueue(cloudPlace('W', { capacity: 8 }));
  queue.mark(held.key, { cloudTask: 'starting', until: isoAt(40 * MINUTE) });
  assert.equal(queue.list()[1].waitMs, 10 * MINUTE);
  queue.mark(held.key, { left: '--started-by autopilot-example-sandbox' });
  assert.equal(queue.list()[1].waitMs, 40 * MINUTE);
});

for (const argv of [['join', CLOUD], ['run', CLOUD, '--', 'node', '-e', '1']]) {
  test(`${argv[0]} on a cloud is refused with exit 2 and joins nothing`, async () => {
    const parts = setup();
    const { code, err } = await command(argv, parts);
    assert.equal(code, 2);
    assert.match(err, /is taken by the step that runs a check there, not by join or run$/);
    assert.deepEqual(readState(parts.dir), []);
  });
}
