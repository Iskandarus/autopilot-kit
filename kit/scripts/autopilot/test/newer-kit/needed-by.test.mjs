import '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { neededBy, replaceRemoval } from '../../newer-kit/needed-by.mjs';
import { replacePause, replaceRunner, systemRun } from '../../shell.mjs';
import { text } from '../../service/texts.mjs';
import { GIT_VARIABLES } from '../support/fake-github.mjs';
import { keptEnvironment } from '../support/environment/kept.mjs';
import { SOURCE, listing, project } from './support.mjs';

const LINE = 'Needed by: projects that use ask --new. Others may wait for the next planned release.';
const FETCH = (tag) => `git fetch -q --depth 1 --no-tags ${SOURCE} +refs/tags/${tag}:refs/tags/${tag}`;
const opened = [];
const restores = [];

afterEach(async () => {
  replacePause(null);
  replaceRemoval(null);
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
  const environments = [];
  const inner = replaceRunner(null);
  restores.push(() => replaceRunner(inner));
  replaceRunner((command, args, options = {}) => {
    const line = [command, ...args].join(' ');
    if (/^git (init|fetch -q --depth|tag -l)/.test(line)) environments.push(keptEnvironment(options.env, GIT_VARIABLES));
    if (line.startsWith('git init')) return systemRun(command, args, options);
    if (line.startsWith('git fetch -q --depth')) {
      fetches.push({ line, cwd: options.cwd, env: keptEnvironment(options.env, GIT_VARIABLES) });
      return { stdout: '', stderr: '', ...fetch };
    }
    if (line === `git tag -l --format=%(contents) ${tag}`) return { ok: true, status: 0, timedOut: false, stdout: message, stderr: '' };
    return inner(command, args, options);
  });
  return { ...found, fetches, environments };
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

const withEnvironment = async (changes, body) => {
  const before = Object.fromEntries(Object.keys(changes).map((name) => [name, process.env[name]]));
  Object.assign(process.env, changes);
  try {
    return await body();
  } finally {
    for (const [name, value] of Object.entries(before)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
};

const KEPT = { current: 'v12', latest: 'v12.1.1', task: null };

test('a temp folder that cannot be made leaves the notice with no neededBy', async () => {
  const { start } = await open({ tag: 'v12.1.1', message: LINE });
  const missing = join(tmpdir(), 'kit-needed-by-missing', 'none');

  const result = await withEnvironment({ TEMP: missing, TMP: missing, TMPDIR: missing }, start);

  assert.deepEqual(result.kitUpdate, KEPT);
  assert.deepEqual(leftovers(), []);
});

test('a removal that fails changes nothing of the answer', async () => {
  const { start } = await open({ tag: 'v12.1.1', message: LINE });
  const folders = [];
  replaceRemoval((folder) => {
    folders.push(folder);
    throw new Error('busy');
  });

  const result = await start();
  replaceRemoval(null);
  for (const folder of folders) rmSync(folder, { recursive: true, force: true });

  assert.deepEqual(result.kitUpdate, { ...KEPT, neededBy: LINE });
  assert.equal(folders.length, 1);
  assert.deepEqual(leftovers(), []);
});

test('a source that begins with a dash is not read and starts no git', async () => {
  const found = await project({ lock: null });
  opened.push(found);
  const { stateDir } = found;
  const calls = [];
  const inner = replaceRunner((command, args) => {
    calls.push([command, ...args].join(' '));
    return { ok: true, status: 0, timedOut: false, stdout: '', stderr: '' };
  });
  restores.push(() => replaceRunner(inner));

  assert.equal(neededBy({ stateDir }, '--upload-pack=touch-x', 'v12.1.1'), undefined);
  assert.deepEqual(calls, []);
  assert.equal(existsSync(join(stateDir, 'kit-needed-by.json')), false);
});

test('the git calls run without the variables that name a repository', async () => {
  const names = ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_COMMON_DIR', 'GIT_OBJECT_DIRECTORY'];
  const { start, environments } = await open({ tag: 'v12.1.1', message: LINE });

  const result = await withEnvironment(Object.fromEntries(names.map((name) => [name, join(tmpdir(), 'elsewhere')])), start);

  assert.equal(result.kitUpdate.neededBy, LINE);
  assert.equal(environments.length, 3);
  for (const environment of environments) {
    for (const name of names) assert.equal(name in environment, false);
    assert.equal(environment.GIT_TERMINAL_PROMPT, '0');
  }
  assert.equal(process.env.GIT_DIR, undefined);
});

test('TC-fakes-keep-no-environment-03 the recorders of the git calls keep no variable they are not asked for', async () => {
  const { start, environments, fetches } = await open({ tag: 'v12.1.1', message: LINE });

  await withEnvironment({ AUTOPILOT_TOKEN: 'planted-token-91bc' }, start);

  assert.equal(environments.length, 3);
  assert.equal(fetches.length, 1);
  assert.ok(!JSON.stringify([environments, fetches]).includes('planted-token-91bc'));
  assert.equal(fetches[0].env.GIT_TERMINAL_PROMPT, '0');
});
