import '../../support/temp.mjs';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { hostname } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { runChecks } from '../../../gates.mjs';
import { runOneAsync } from '../../../checks/run.mjs';
import { checksConfigHash } from '../../../checks/record.mjs';
import { historyKey, openHistory } from '../../../heavy/history/store.mjs';
import { runsByCheck } from '../../resources/history/lines.mjs';
import { MINUTE, check, entry, fakeRunner, fixedNow, recordRun, tempFolder } from './support.mjs';

const folder = tempFolder();
after(() => rmSync(folder, { recursive: true, force: true }));

const dirOf = (name) => join(folder, name);
const logOf = (name) => join(folder, `${name}.log`);

test('TC-run-history-01 a run gets the limit that follows its passing history', () => {
  const history = openHistory({ dir: dirOf('one') });
  const node = check('node --test');
  for (const minutes of [20, 25, 28, 22, 26]) recordRun(history, node, entry('passed', minutes));
  const { runner, calls } = fakeRunner([{ ok: true, status: 0, durationMs: 1000 }]);
  runChecks([node], logOf('one'), { runner, history, now: fixedNow() });
  assert.equal(calls[0].timeoutMs, 2100000);
});

test('TC-run-history-04 each real run is recorded, a skipped check is not, and the config hash stays', () => {
  const before = checksConfigHash();
  const history = openHistory({ dir: dirOf('four') });
  const checks = [check('a', 30), check('b', 30), check('c', 10), check('d', 30)];
  const { runner } = fakeRunner([
    { ok: true, status: 0, durationMs: 1260000 },
    { ok: false, status: 1, durationMs: 90000 },
    { ok: false, status: null, timedOut: true, durationMs: 600000 },
  ]);
  const now = fixedNow();
  runChecks(checks, logOf('four'), { runner, history, now, skip: new Set(['d']) });
  const at = new Date(now()).toISOString();
  const all = runsByCheck(dirOf('four'));
  assert.deepEqual(Object.values(all).flat(), [{ outcome: 'passed', ms: 1260000, at }, { outcome: 'failed', ms: 90000, at }, { outcome: 'timedOut', ms: 600000, at }]);
  assert.equal(Object.keys(all).length, 3);
  assert.match(readFileSync(logOf('four'), 'utf8'), /=> c timed out after 10 min \(limit 10 min\)/);
  assert.equal(checksConfigHash(), before);
});

const brokenLine = JSON.stringify({ at: '2026-12-08T00:00:00.000Z', event: 'finished', key: 'run|0123456789ab', kind: 'x', command: 'node --test', machine: hostname(), result: 'passed', ms: 'long' });

for (const [label, content] of [['not json', '{not json'], ['an array', '[1, 2]'], ['ms a string', brokenLine]]) {
  test(`TC-run-history-05 a history whose line is ${label} never stops a run: the broken line is passed over and the new entry is read`, () => {
    const dir = dirOf(`five-${label.replace(/\W/g, '')}`);
    const month = join(dir, 'resources-history', '2026-12.jsonl');
    mkdirSync(join(dir, 'resources-history'), { recursive: true });
    writeFileSync(month, content);
    const node = check('x');
    const { runner, calls } = fakeRunner([{ ok: true, status: 0, durationMs: 5000 }]);
    runChecks([node], logOf('five'), { runner, history: openHistory({ dir }), now: fixedNow() });
    assert.equal(calls[0].timeoutMs, 30 * MINUTE);
    assert.deepEqual(runsByCheck(dir)[historyKey(node)].map((each) => each.ms), [5000]);
    assert.equal(readFileSync(month, 'utf8').split('\n')[0], content);
  });
}

test('a missing history file never stops a run', () => {
  const { runner, calls } = fakeRunner([{ ok: true, status: 0, durationMs: 5000 }]);
  runChecks([check('m')], logOf('missing'), { runner, history: openHistory({ dir: join(folder, 'no', 'such') }), now: fixedNow() });
  assert.equal(calls[0].timeoutMs, 30 * MINUTE);
});

test('a run a signal ended is a failure that leaves no row and no timeout', async () => {
  const history = openHistory({ dir: dirOf('stopped') });
  const stopping = new AbortController();
  const runner = async (command, args, { signal }) => {
    stopping.abort('SIGINT');
    return { ok: false, status: null, timedOut: signal.aborted, stdout: '', stderr: '' };
  };
  const { failed, timedOut } = await runOneAsync(check('s'), logOf('stopped'), { runner, history, now: fixedNow(), signal: stopping.signal });
  assert.deepEqual([failed, timedOut], [true, false]);
  assert.deepEqual(history.keys(), []);
  assert.match(readFileSync(logOf('stopped'), 'utf8'), /=> s stopped by a signal\n/);
});
