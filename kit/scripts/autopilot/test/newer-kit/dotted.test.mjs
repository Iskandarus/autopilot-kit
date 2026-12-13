import '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { replaceRunner } from '../../shell.mjs';
import { text } from '../../service/texts.mjs';
import { answering } from '../gh-burst/support.mjs';
import { SOURCE, listing, project, writeCache } from './support.mjs';

const opened = [];
const open = async (options) => {
  const found = await project(options);
  opened.push(found);
  return found;
};

afterEach(async () => {
  await Promise.all(opened.splice(0).map(({ service }) => service.close()));
});

const update = (current, latest) => text('startKitUpdate', { current, latest });

for (const [lock, tags, latest] of [
  ['v12', ['v12', 'v12.0.1'], 'v12.0.1'],
  ['v12.0.1', ['v12', 'v12.0.1', 'v12.1'], 'v12.1'],
  ['v12.9', ['v12.9', 'v12.10'], 'v12.10'],
  ['v12.10.3', ['v12.10.3', 'v13'], 'v13'],
  ['v12', ['v12', 'v12.1', 'v12.1^{}'], 'v12.1'],
]) {
  test(`TC-dotted-releases-01 the lock at ${lock} is told of ${latest} among ${tags.join(', ')}, both tags as written`, async () => {
    const { start, notices } = await open({ lock: { tag: lock }, remote: { stdout: listing(...tags) } });

    const result = await start();

    assert.deepEqual(result.kitUpdate, { current: lock, latest, task: null });
    assert.deepEqual(notices(), [`${text('startEditor')}\n${update(lock, latest)}`]);
  });
}

test('TC-dotted-releases-01 an open issue naming the dotted tag is the task', async () => {
  const title = 'Move the installed autopilot kit to v12.1';
  const { start } = await open({ lock: { tag: 'v12' }, remote: { stdout: listing('v12.1') } });
  const previous = replaceRunner(() => null);
  replaceRunner((command, args, options) => (command === 'gh' && args[1]?.startsWith('search/issues') ? answering(JSON.stringify({ total_count: 1, items: [{ number: 900, title }] })) : previous(command, args, options)));

  assert.equal((await start()).kitUpdate.task, 900);
});

for (const [lock, tags] of [
  ['v12.1', ['v11', 'v12', 'v12.0.9']],
  ['v12', ['v12', 'v12.0.0']],
  ['v12.0', ['v12']],
  ['v12', ['nightly', 'v12.1-rc', 'v12.1.2.3', 'v12.']],
  ['main', ['v12.1']],
]) {
  test(`TC-dotted-releases-02 the lock at ${lock} gets no kitUpdate among ${tags.join(', ')}`, async () => {
    const { start, notices } = await open({ lock: { tag: lock }, remote: { stdout: listing(...tags) } });

    const result = await start();

    assert.ok(!('kitUpdate' in result));
    assert.deepEqual(notices(), [text('startEditor')]);
  });
}

test('TC-dotted-releases-02 a cache with v12.1 is used with no call of git and one with v12.1-rc is looked up again', async () => {
  const { start, calls, stateDir } = await open({ lock: { tag: 'v12' }, remote: { stdout: listing('v12.2') } });
  writeCache(stateDir, { source: SOURCE, latest: 'v12.1', checkedAt: Date.now() });

  assert.equal((await start()).kitUpdate.latest, 'v12.1');
  assert.deepEqual(calls(), []);
  writeCache(stateDir, { source: SOURCE, latest: 'v12.1-rc', checkedAt: Date.now() });

  assert.equal((await start()).kitUpdate.latest, 'v12.2');
  assert.equal(calls().length, 1);
});
