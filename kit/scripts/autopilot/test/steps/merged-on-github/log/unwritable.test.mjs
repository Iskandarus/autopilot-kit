import '../../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { replaceFs } from '../../../service/state/support.mjs';
import { ISSUE, ON_GITHUB, PR, mergedWorld } from '../support.mjs';

const WARNING = /^The merged event of issue 7012 \(PR 7205\) was not written: .*EISDIR.* The task is ended all the same; the figures of the run miss it\.$/s;
let world;

beforeEach(async () => {
  world = await mergedWorld();
});

afterEach(() => world.service.close());

function refuseWrites(t, code = 'EISDIR', text = 'illegal operation on a directory') {
  replaceFs(t, 'appendFileSync', (original) => (path, ...rest) => {
    if (String(path).endsWith('.events.jsonl')) throw Object.assign(new Error(`${code}: ${text}, appendfile`), { code });
    return original(path, ...rest);
  });
}

test('TC-one-event-log-guard-01 a task merged on GitHub is ended with one warning when its merged event cannot be written', async (t) => {
  const warn = t.mock.method(console, 'warn', () => {});
  refuseWrites(t);

  const result = await world.next();

  assert.deepEqual(result.merged, [ON_GITHUB]);
  assert.deepEqual([result.failed, result.removed], [[], []]);
  assert.deepEqual(world.card(), ['Done', null]);
  assert.deepEqual(world.rows(), []);
  assert.equal(world.folderStays(), false);
  assert.equal(warn.mock.calls.length, 1);
  assert.match(warn.mock.calls[0].arguments[0], WARNING);
});

test('TC-one-event-log-guard-02 the next next does not end the task again while the log stays unwritable', async (t) => {
  const warn = t.mock.method(console, 'warn', () => {});
  refuseWrites(t);
  await world.next();

  const again = await world.next();

  assert.deepEqual([again.merged, again.failed, again.removed], [[], [], []]);
  assert.equal(warn.mock.calls.length, 1);
  assert.equal(world.listed(), 1);
  assert.equal(world.pulledMain(), 1);
});

test('TC-one-event-log-guard-03 a task merged on GitHub with a writable log gives the same entry, one merged line and no warning', async (t) => {
  const warn = t.mock.method(console, 'warn', () => {});

  const result = await world.next();

  assert.deepEqual(result.merged, [ON_GITHUB]);
  assert.deepEqual(world.logged(), [[ISSUE, PR]]);
  assert.equal(warn.mock.calls.length, 0);
});

test('TC-one-event-log-guard-04 a row the service does not remove still fails the task while the log is unwritable', async (t) => {
  t.mock.method(console, 'warn', () => {});
  refuseWrites(t);
  world.service.state.unanswered.add(`DELETE /api/roadmap/rows/${ISSUE}`);

  const result = await world.next();

  assert.deepEqual(result.merged, []);
  assert.deepEqual(result.failed.map(({ issue, pr, reason }) => [issue, pr, reason]), [[ISSUE, PR, `The row of issue ${ISSUE} did not leave the roadmap.`]]);
  assert.deepEqual(world.rows(), [ISSUE]);
});

test('TC-one-event-log-guard-05 a task merged on GitHub is ended with the text of a held log', async (t) => {
  const warn = t.mock.method(console, 'warn', () => {});
  refuseWrites(t, 'EBUSY', 'the file is held by another process');

  const result = await world.next();

  assert.deepEqual(result.merged, [ON_GITHUB]);
  assert.deepEqual(warn.mock.calls.map((call) => call.arguments[0]), ['The merged event of issue 7012 (PR 7205) was not written: EBUSY: the file is held by another process, appendfile. The task is ended all the same; the figures of the run miss it.']);
});
