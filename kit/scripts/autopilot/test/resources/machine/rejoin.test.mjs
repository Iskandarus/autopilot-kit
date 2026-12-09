import { TEMP, checkoutSource, installed, machine } from './support.mjs';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { fakeClock } from '../../support/clock/fake-clock.mjs';
import { readHistory, readState, settled, turns, untilTrue } from '../support.mjs';

const POLL_MS = 30 * 1000;
const source = checkoutSource();
const place = machine();
installed(place, source);
const { main } = await import(pathToFileURL(place.entry).href);

test('TC-machine-resources-command-06 a place another writer dropped keeps its key and joinedAt through the placed copy and is admitted in its turn', async () => {
  const dir = mkdtempSync(join(TEMP, 'queue-'));
  const clock = fakeClock();
  const deps = (out = []) => ({ dir, now: clock.now, sleep: clock.sleep, alive: () => true, watch: null, out: (text) => out.push(text), err: () => {} });
  const joinAs = (holder, out, extra = []) => main(['join', 'cpu', '--exclusive', '--holder', holder, '--what', `run of ${holder}`, ...extra], deps(out));

  const aOut = [];
  assert.equal(await joinAs('A', aOut, ['--pid', '3001', '--minutes', '600']), 0);
  const a = JSON.parse(aOut[0]);
  const bOut = [];
  const bJoin = settled(joinAs('B', bOut));
  await turns(3);
  const cOut = [];
  const cJoin = settled(joinAs('C', cOut));
  await turns(3);
  const b = readState(dir).find((entry) => entry.holder === 'B');
  assert.deepEqual(readState(dir).map((entry) => entry.holder), ['A', 'B', 'C']);

  const droppedAt = clock.now();
  writeFileSync(join(dir, 'resources-in-use.json'), JSON.stringify(readState(dir).filter((entry) => entry.key !== b.key)));
  await untilTrue(() => readHistory(dir).some((line) => line.event === 'rejoined' && line.key === b.key), 'the rejoin of B');
  assert.ok(clock.now() - droppedAt >= POLL_MS);
  assert.equal(readHistory(dir).filter((line) => line.event === 'rejoined').length, 1);
  const rows = readState(dir);
  assert.deepEqual(rows.map((entry) => entry.holder), ['A', 'B', 'C']);
  assert.deepEqual([rows[1].key, rows[1].joinedAt, rows[1].state], [b.key, b.joinedAt, 'waiting']);
  assert.equal(bJoin.done, false);

  assert.equal(await main(['release', '--key', a.key], deps()), 0);
  assert.equal(await bJoin.promise, 0);
  assert.equal(JSON.parse(bOut[0]).key, b.key);
  await turns(3);
  assert.equal(cJoin.done, false);
  const admitted = readHistory(dir).filter((line) => line.event === 'admitted').map((line) => line.holder);
  assert.deepEqual(admitted, ['A', 'B']);

  assert.equal(await main(['release', '--key', b.key], deps()), 0);
  assert.equal(await cJoin.promise, 0);
  assert.equal(await main(['release', '--key', JSON.parse(cOut[0]).key], deps()), 0);
  assert.deepEqual(readHistory(dir).filter((line) => line.event === 'admitted').map((line) => line.holder), ['A', 'B', 'C']);
  assert.deepEqual(readState(dir), []);
});
