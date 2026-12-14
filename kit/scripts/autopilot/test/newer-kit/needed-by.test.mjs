import '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { replacePause, replaceRunner, systemRun } from '../../shell.mjs';
import { text } from '../../service/texts.mjs';
import { SOURCE, listing, project } from './support.mjs';

const LINE = 'Needed by: projects that use ask --new. Others may wait for the next planned release.';
const FETCH = (tag) => `git fetch -q --depth 1 --no-tags ${SOURCE} +refs/tags/${tag}:refs/tags/${tag}`;
const opened = [];
const restores = [];

afterEach(async () => {
  replacePause(null);
  while (restores.length) restores.pop()();
  await Promise.all(opened.splice(0).map(({ service }) => service.close()));
});

const baseline = async () => {
  const found = await project({ lock: null });
  opened.push(found);
  return found.start();
};

const leftovers = () => readdirSync(tmpdir()).filter((name) => name.startsWith('kit-needed-by-'));

async function open({ tag, message, fetch = { ok: true, status: 0, timedOut: false } }) {
  const found = await project({ lock: { tag: 'v12' }, remote: { stdout: listing('v12', tag) } });
  opened.push(found);
  const fetches = [];
  const inner = replaceRunner(null);
  restores.push(() => replaceRunner(inner));
  replaceRunner((command, args, options = {}) => {
    const line = [command, ...args].join(' ');
    if (line.startsWith('git init')) return systemRun(command, args, options);
    if (line.startsWith('git fetch -q --depth')) {
      fetches.push({ line, cwd: options.cwd, env: options.env });
      return { stdout: '', stderr: '', ...fetch };
    }
    if (line === `git tag -l --format=%(contents) ${tag}`) return { ok: true, status: 0, timedOut: false, stdout: message, stderr: '' };
    return inner(command, args, options);
  });
  return { ...found, fetches };
}

test('TC-tag-says-for-whom-01 start prints the Needed by line of the newest tag and fetches it outside the project', async () => {
  const without = await baseline();
  const { start, notices, fetches, root } = await open({ tag: 'v12.1.1', message: `Fix a lost answer\n\n${LINE}\n` });

  const result = await start();

  assert.deepEqual(result.kitUpdate, { current: 'v12', latest: 'v12.1.1', task: null, neededBy: LINE });
  assert.deepEqual(notices(), [`${text('startEditor')}\n${text('startKitUpdate', { current: 'v12', latest: 'v12.1.1' })}`]);
  assert.equal(result.ok, without.ok);
  assert.deepEqual(result.warnings, without.warnings);
  assert.deepEqual(fetches.map(({ line }) => line), [FETCH('v12.1.1')]);
  assert.notEqual(fetches[0].cwd, root);
  assert.equal(fetches[0].env.GIT_TERMINAL_PROMPT, '0');
  assert.deepEqual(leftovers(), []);
});

test('TC-tag-says-for-whom-01 the line is cut at 300 characters', async () => {
  const { start } = await open({ tag: 'v12.1.1', message: `Needed by: ${'x'.repeat(400)}\n` });

  assert.equal((await start()).kitUpdate.neededBy.length, 300);
});

test('TC-tag-says-for-whom-02 a tag with no such line has no neededBy key and is fetched once', async () => {
  const { start, fetches } = await open({ tag: 'v13', message: 'Plan v13\n' });

  const first = await start();
  const second = await start();

  assert.deepEqual(first.kitUpdate, { current: 'v12', latest: 'v13', task: null });
  assert.deepEqual(second.kitUpdate, { current: 'v12', latest: 'v13', task: null });
  assert.equal(fetches.length, 1);
  assert.equal(JSON.parse(readFile()).neededBy, null);
  assert.deepEqual(leftovers(), []);
});

const readFile = () => readFileSync(join(opened[0].stateDir, 'kit-needed-by.json'), 'utf8');

for (const [name, fetch] of [
  ['status 128', { ok: false, status: 128, timedOut: false }],
  ['a timeout', { ok: false, status: null, timedOut: true }],
]) {
  test(`TC-tag-says-for-whom-03 a fetch with ${name} leaves no neededBy, writes nothing and is tried again`, async () => {
    const without = await baseline();
    const { start, fetches, stateDir } = await open({ tag: 'v12.1.1', message: LINE, fetch });

    const first = await start();
    const second = await start();

    for (const result of [first, second]) {
      assert.deepEqual(result.kitUpdate, { current: 'v12', latest: 'v12.1.1', task: null });
      assert.equal(result.ok, without.ok);
      assert.deepEqual(result.warnings, without.warnings);
    }
    assert.equal(existsSync(join(stateDir, 'kit-needed-by.json')), false);
    assert.equal(fetches.length, 2);
    assert.deepEqual(leftovers(), []);
  });
}
