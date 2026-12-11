import { existsSync, lstatSync, readdirSync } from 'node:fs';
import { basename, join } from 'node:path';
import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { STATUS } from '../../parallel/project.mjs';
import { steps } from '../../skill.mjs';
import { HOUR_MS, addWorktree, makeRepo, put, rmQuiet, snapshot, touch, withCaches } from './support.mjs';

const CACHES = ['app/.dart_tool/flutter_build', 'office/.dart_tool/flutter_build'];

let repos;
let qa;
let restore;

beforeEach(() => {
  repos = makeRepo();
  qa = addWorktree(repos, 'qa-desktop');
  ['a', 'b', 'c', 'd'].forEach((name, at) => {
    const entry = join(qa, 'app', '.dart_tool', 'flutter_build', name);
    put(join(entry, 'out.bin'), 100 * (at + 1));
    touch(entry, (5 - at) * HOUR_MS);
  });
  put(join(qa, 'office', '.dart_tool', 'flutter_build', 'only', 'out.bin'), 50);
  put(join(qa, 'app', '.dart_tool', 'other', 'o.bin'), 60);
  put(join(qa, 'app', 'build', 'b.bin'), 70);
  restore = withCaches(CACHES);
});

afterEach(() => restore());

const board = (status) => () => new Map([[1, { itemId: 'item', status }]]);
const cache = (name) => join(qa, 'app', '.dart_tool', 'flutter_build', name);
const run = (statuses) => steps.clean({ ...repos.context, statuses }, ['--yes']);

test('TC-kit-clean-worktrees-03 with no card in In test the old cache entries go and the newest, the other caches and the other folders stay', async () => {
  const answer = await run(board(STATUS.todo));

  assert.deepEqual(['a', 'b', 'c', 'd'].map((name) => existsSync(cache(name))), [false, false, false, true]);
  assert.ok(existsSync(join(qa, 'office', '.dart_tool', 'flutter_build', 'only')));
  assert.ok(existsSync(join(qa, 'app', '.dart_tool', 'other')) && existsSync(join(qa, 'app', 'build')));
  assert.equal(answer.freedBytes, 600);
  assert.deepEqual(answer.pending, []);
});

const blocked = [
  ['a card is in In test', board(STATUS.test), 'a card is in In test'],
  ['the board reader throws', () => { throw new Error('GraphQL limit is spent'); }, 'the board is not readable'],
];

for (const [name, statuses, reason] of blocked) {
  test(`TC-kit-clean-worktrees-03 when ${name} nothing under the QA folder is removed and the 3 entries are pending`, async () => {
    const before = snapshot(qa);

    const answer = await run(statuses);

    assert.equal(snapshot(qa), before);
    assert.equal(answer.pending.length, 3);
    assert.ok(answer.pending.every((entry) => entry.reason === reason));
    assert.deepEqual(answer.removed, []);
  });
}

test('TC-kit-clean-worktrees-03 with no clean.caches in the configuration no cache is touched and the board is not read', async () => {
  restore();
  restore = withCaches([]);
  const before = snapshot(qa);

  const answer = await run(() => { throw new Error('the board must not be read'); });

  assert.equal(snapshot(qa), before);
  assert.deepEqual([answer.listed, answer.pending], [[], []]);
});

test('TC-kit-clean-scan-vanish-02 a cache entry whose stat throws is neither listed nor kept, the older entries are listed, the newest is kept and nothing fails', async () => {
  rmQuiet(cache('d'));
  const entryStat = (path) => {
    if (basename(path) === 'b') throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
    return lstatSync(path);
  };

  const answer = await steps.clean({ ...repos.context, statuses: board(STATUS.todo), entryStat }, []);

  assert.equal(answer.ok, true);
  assert.deepEqual(answer.listed.map(({ path }) => basename(path)), ['a']);
  assert.deepEqual(answer.kept, []);
  assert.deepEqual(answer.pending, []);
  assert.ok(existsSync(cache('b')) && existsSync(cache('c')));
});

test('TC-clean-folder-vanish-02 a cache folder that cannot be read lists nothing and the other cache folder still lists its older entries', async () => {
  const office = (name) => join(qa, 'office', '.dart_tool', 'flutter_build', name);
  rmQuiet(office('only'));
  ['a', 'b', 'c'].forEach((name, at) => {
    put(join(office(name), 'out.bin'), 10);
    touch(office(name), (4 - at) * HOUR_MS);
  });
  const appCache = join(qa, 'app', '.dart_tool', 'flutter_build');
  const readDir = (path) => {
    if (path === appCache) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
    return readdirSync(path);
  };

  const answer = await steps.clean({ ...repos.context, statuses: board(STATUS.todo), readDir }, []);

  assert.equal(answer.ok, true);
  assert.deepEqual(answer.listed.map(({ path }) => basename(path)).sort(), ['a', 'b']);
  assert.ok(answer.listed.every(({ path }) => path.startsWith(join(qa, 'office'))));
  assert.deepEqual(answer.pending, []);
});
