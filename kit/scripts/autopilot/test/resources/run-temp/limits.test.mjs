import { idleRun, infoOf, runFolders, scratch, treeGone, until } from './support.mjs';
import { MINUTE, readHistory, readState } from '../support.mjs';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { runQueued } from '../../../resources/run.mjs';

const SHORT = { resource: 'cpu', exclusive: false, short: true, holder: 'T', minutes: 3 };
const HERE = { resource: 'cpu', exclusive: true, holder: 'T', minutes: 30 };
const outcomes = (dir) => readHistory(dir).filter((line) => line.event === 'ended').map((line) => line.outcome);

test('TC-run-own-temp-02 a short run ended at 3 minutes leaves neither its folder nor its tree, and the folder is gone before the place is released', async () => {
  const run = idleRun();
  try {
    const running = runQueued({ place: SHORT, ...run.spec, ownTemp: true }, { queue: run.queue, err: () => {} });
    await until(run.started, 'the command to start');
    assert.equal(runFolders().length, 1);
    assert.ok(existsSync(join(infoOf(run.info).temp, 'made')));
    run.clock.advance(3 * MINUTE);
    assert.equal(await running, 124);
    await treeGone(run.info);
    assert.deepEqual(runFolders(), []);
    assert.deepEqual(run.released, [{ outcome: 'failed', folderGone: true }]);
    assert.deepEqual(readState(run.dir), []);
  } finally {
    run.cleanup();
  }
});

test('TC-run-own-temp-03 a run past its limit here has its folder gone before it moves, and the run here again after no verdict gets another folder that goes too', async () => {
  const run = idleRun();
  const again = join(scratch(), 'again.json');
  const second = { command: process.execPath, args: ['-e', `require('node:fs').writeFileSync(${JSON.stringify(again)}, process.env.TEMP)`] };
  const seen = [];
  const moved = async () => {
    seen.push(runFolders());
    return runQueued({ place: HERE, ...second, ownTemp: true }, { queue: run.queue, err: () => {} });
  };
  try {
    const running = runQueued({ place: HERE, ...run.spec, ownTemp: true, localLimit: { ms: () => 5 * MINUTE, moved } }, { queue: run.queue, err: () => {} });
    await until(run.started, 'the command to start');
    run.clock.advance(5 * MINUTE);
    assert.equal(await running, 0);
    await treeGone(run.info);
    assert.deepEqual(seen, [[]]);
    assert.notEqual(readFileSync(again, 'utf8'), infoOf(run.info).temp);
    assert.deepEqual(runFolders(), []);
    assert.deepEqual(outcomes(run.dir), ['stopped', 'done']);
  } finally {
    run.cleanup();
  }
});

test('TC-run-own-temp-04 a run that gets a signal answers 130 with its tree and folder gone and its place stopped', async () => {
  const run = idleRun();
  const signal = new AbortController();
  try {
    const running = runQueued({ place: HERE, ...run.spec, ownTemp: true }, { queue: run.queue, signal: signal.signal, err: () => {} });
    await until(run.started, 'the command to start');
    signal.abort();
    assert.equal(await running, 130);
    await treeGone(run.info);
    assert.deepEqual(runFolders(), []);
    assert.deepEqual(run.released, [{ outcome: 'stopped', folderGone: true }]);
  } finally {
    run.cleanup();
  }
});

test('TC-run-own-temp-04 a run that gets the signal while it waits in the queue makes no folder', async () => {
  const run = idleRun();
  const holder = await run.queue.join({ ...HERE, holder: 'other' });
  const signal = new AbortController();
  const running = runQueued({ place: HERE, ...run.spec, ownTemp: true }, { queue: run.queue, signal: signal.signal, err: () => {} });
  await until(() => readState(run.dir).some((place) => place.state === 'waiting'), 'the run to wait');
  assert.deepEqual(runFolders(), []);
  signal.abort();
  assert.equal(await running, 130);
  assert.deepEqual(runFolders(), []);
  assert.equal(run.started(), false);
  run.queue.release(holder.key, 'done');
});
