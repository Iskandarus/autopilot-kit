import '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { replacePause, replaceRunner } from '../../shell.mjs';
import { text } from '../../service/texts.mjs';
import { answering, refusing } from '../gh-burst/support.mjs';
import { CACHE, HOUR, SOURCE, listing, project, writeCache } from './support.mjs';

const opened = [];
const open = async (options) => {
  const found = await project(options);
  opened.push(found);
  return found;
};

afterEach(async () => {
  replacePause(null);
  await Promise.all(opened.splice(0).map(({ service }) => service.close()));
});

const update = (current, latest) => text('startKitUpdate', { current, latest });

test('TC-newer-kit-notice-01 a project behind the newest tag is told both tags in the answer and the notice', async () => {
  const without = await (await open({ lock: null })).start();
  const { start, notices } = await open({ remote: { stdout: listing('v5', 'v6', 'v7') } });

  const result = await start();

  assert.deepEqual(result.kitUpdate, { current: 'v6', latest: 'v7', task: null });
  assert.deepEqual(notices(), [`${text('startEditor')}\n${update('v6', 'v7')}`]);
  assert.equal(result.ok, without.ok);
});

test('TC-newer-kit-notice-01 the start under a host carries the same text', async () => {
  const { start, notices } = await open({ remote: { stdout: listing('v7') }, host: '4242' });

  await start();

  assert.deepEqual(notices(), [`${text('startHost')}\n${update('v6', 'v7')}`]);
});

for (const [name, tags, tag, latest] of [
  ['numeric order', ['v8', 'v9', 'v10'], 'v9', 'v10'],
  ['peeled lines of annotated tags', ['v7', 'v7^{}'], 'v6', 'v7'],
  ['other tags ignored', ['nightly', 'v7-rc', 'v7'], 'v6', 'v7'],
]) {
  test(`TC-newer-kit-notice-01 ${name}`, async () => {
    const { start } = await open({ lock: { tag }, remote: { stdout: listing(...tags) } });

    assert.equal((await start()).kitUpdate.latest, latest);
  });
}

async function assertNoUpdate(options) {
  const baseline = await (await open({ lock: null })).start();
  const found = await open(options);

  const result = await found.start();

  assert.ok(!('kitUpdate' in result));
  assert.equal(result.ok, baseline.ok);
  assert.deepEqual(result.warnings, baseline.warnings);
  assert.deepEqual(found.notices(), [text('startEditor')]);
  return found;
}

for (const [name, options] of [
  ['the lock is on the newest tag', { lock: { tag: 'v7' }, remote: { stdout: listing('v7') } }],
  ['the lock is ahead of the remote', { lock: { tag: 'v8' }, remote: { stdout: listing('v7') } }],
  ['ls-remote exits 128', { remote: { status: 128 } }],
  ['ls-remote runs out of time', { remote: { timedOut: true } }],
  ['the remote has no release tag', { remote: { stdout: listing('nightly', 'v7-rc') } }],
  ['there is no lock', { lock: null, remote: { stdout: listing('v7') } }],
  ['the lock is not JSON', { lock: '{', remote: { stdout: listing('v7') } }],
  ['the lock has no commit', { lock: JSON.stringify({ source: SOURCE, tag: 'v6', files: {} }), remote: { stdout: listing('v7') } }],
]) {
  test(`TC-newer-kit-notice-02 no kitUpdate when ${name}`, async () => {
    await assertNoUpdate(options);
  });
}

test('TC-newer-kit-notice-02 a failed lookup is cut at 10 s without a prompt, writes no cache and is tried again', async () => {
  const { stateDir, start, calls } = await assertNoUpdate({ remote: { status: 128 } });

  await start();

  assert.ok(!existsSync(CACHE(stateDir)));
  assert.equal(calls().length, 2);
  assert.equal(calls()[0].env.GIT_TERMINAL_PROMPT, '0');
  assert.equal(calls()[0].timeoutMs, 10000);
});

test('TC-newer-kit-notice-03 one lookup a day: the second start and a start 23 h 59 min later use the cache', async () => {
  const { start, calls, stateDir, hub } = await open({ remote: { stdout: listing('v7') } });

  await start();
  const second = await start();

  assert.equal(calls().length, 1);
  const cache = JSON.parse(readFileSync(CACHE(stateDir), 'utf8'));
  assert.deepEqual(Object.keys(cache).sort(), ['checkedAt', 'latest', 'source']);
  assert.equal(cache.source, SOURCE);
  assert.equal(cache.latest, 'v7');
  assert.equal(typeof cache.checkedAt, 'number');
  assert.equal(second.kitUpdate.latest, 'v7');
  writeCache(stateDir, { source: SOURCE, latest: 'v7', checkedAt: Date.now() - 24 * HOUR + 60 * 1000 });
  hub.lsRemote = { stdout: listing('v8') };

  const third = await start();

  assert.equal(calls().length, 1);
  assert.equal(third.kitUpdate.latest, 'v7');
});

for (const [name, cache] of [
  ['older than a day', { source: SOURCE, latest: 'v7', checkedAt: Date.now() - 24 * HOUR - 60 * 1000 }],
  ['for another source', { source: 'https://example.test/other.git', latest: 'v7', checkedAt: Date.now() }],
  ['corrupt text', '{'],
  ['an empty list', '[]'],
]) {
  test(`TC-newer-kit-notice-04 a cache ${name} is looked up again and rewritten`, async () => {
    const { start, calls, stateDir } = await open({ remote: { stdout: listing('v8') } });
    writeCache(stateDir, cache);

    const result = await start();

    assert.equal(calls().length, 1);
    assert.equal(result.kitUpdate.latest, 'v8');
    const kept = JSON.parse(readFileSync(CACHE(stateDir), 'utf8'));
    assert.deepEqual([kept.source, kept.latest], [SOURCE, 'v8']);
    assert.ok(Date.now() - kept.checkedAt < HOUR);
  });
}

test('TC-newer-kit-notice-04 a fresh cache with the lock moved to the cached tag gives no kitUpdate and no call', async () => {
  const { start, calls, stateDir } = await open({ lock: { tag: 'v7' }, remote: { stdout: listing('v9') } });
  writeCache(stateDir, { source: SOURCE, latest: 'v7', checkedAt: Date.now() });

  const result = await start();

  assert.ok(!('kitUpdate' in result));
  assert.deepEqual(calls(), []);
});

const REAL_LOOKUP_CUT_MS = 300000;

function bareRepository(refs) {
  const base = mkdtempSync(join(tmpdir(), 'autopilot-kit-remote-'));
  const bare = join(base, 'kit.git');
  const work = join(base, 'work');
  const git = (cwd, ...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.test', '-c', 'commit.gpgsign=false', '-c', 'tag.gpgsign=false', ...args], { cwd, stdio: 'pipe' });
  git(base, 'init', '--bare', bare);
  git(base, 'init', work);
  git(work, 'commit', '--allow-empty', '-m', 'first');
  for (const [kind, name] of refs) git(work, ...(kind === 'annotated' ? ['tag', '-a', name, '-m', name] : kind === 'branch' ? ['branch', name] : ['tag', name]));
  git(work, 'push', bare, '--all');
  git(work, 'push', bare, '--tags');
  return { bare, base };
}

test('TC-load-proof-time-bounds-05 TC-newer-kit-notice-05 real git reads the tags of a bare repository, and a missing source changes nothing', async () => {
  const { bare, base } = bareRepository([['tag', 'v6'], ['tag', 'v7'], ['annotated', 'v10'], ['branch', 'nightly']]);
  try {
    const found = await open({ lock: { source: bare, tag: 'v7' }, github: { realLsRemote: REAL_LOOKUP_CUT_MS } });

    const result = await found.start();

    assert.deepEqual(result.kitUpdate, { current: 'v7', latest: 'v10', task: null });
    const missing = await open({ lock: { source: join(base, 'absent.git'), tag: 'v7' }, github: { realLsRemote: REAL_LOOKUP_CUT_MS } });
    assert.ok(!('kitUpdate' in await missing.start()));
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

const TITLE = (tag) => `Move the installed autopilot kit to ${tag}`;

const SEARCH_ANSWER = JSON.stringify({ total_count: 2, items: [{ number: 813, title: TITLE('v70') }, { number: 812, title: TITLE('v7') }] });

async function withSearch(answers) {
  const found = await open({ remote: { stdout: listing('v7') } });
  const commands = [];
  const pauses = [];
  const previous = replaceRunner(() => null);
  replaceRunner((command, args, options) => {
    commands.push([command, ...args]);
    if (command === 'gh' && args[0] === 'api' && args[1]?.startsWith('search/issues')) return answers[Math.min(commands.filter((line) => line[2]?.startsWith('search/issues')).length - 1, answers.length - 1)];
    return previous(command, args, options);
  });
  replacePause((ms) => pauses.push(ms));
  return { ...found, commands, pauses };
}

test('TC-newer-kit-notice-06 an open issue with the exact title is the task of every session', async () => {
  const { start } = await withSearch([answering(JSON.stringify({ total_count: 1, items: [{ number: 812, title: TITLE('v7') }] }))]);

  assert.equal((await start()).kitUpdate.task, 812);
  assert.equal((await start()).kitUpdate.task, 812);
});

for (const [name, issues, failing] of [
  ['no such issue', {}, []],
  ['a closed issue and an open one for another tag', { 800: { state: 'CLOSED', labels: [], title: TITLE('v7') }, 801: { state: 'OPEN', labels: [], title: TITLE('v6') } }, []],
  ['a failing REST search', { 812: { state: 'OPEN', labels: [], title: TITLE('v7') } }, ['gh api search/issues']],
]) {
  test(`TC-newer-kit-notice-06 task is null with ${name}`, async () => {
    const { start } = await open({ remote: { stdout: listing('v7') }, github: { issues, failing } });

    const result = await start();

    assert.deepEqual(result.kitUpdate, { current: 'v6', latest: 'v7', task: null });
  });
}

test('TC-rest-kit-update-search-01 the open task is found through the REST search by the exact title', async () => {
  const { start, commands } = await withSearch([answering(SEARCH_ANSWER)]);

  const result = await start();

  assert.deepEqual(result.kitUpdate, { current: 'v6', latest: 'v7', task: 812 });
  const searches = commands.filter((line) => line[1] === 'api' && line[2]?.startsWith('search/issues'));
  assert.equal(searches.length, 1);
  assert.equal(searches[0].length, 3);
  const query = new URL(`https://api.example.test/${searches[0][2]}`).searchParams;
  assert.equal(query.get('q'), `repo:example-owner/example-project is:issue is:open in:title "${TITLE('v7')}"`);
  assert.ok(!commands.some((line) => line.join(' ').startsWith('gh issue ')));
});

test('the search endpoint argument survives cmd.exe unquoted', async () => {
  const { start, commands } = await withSearch([answering(SEARCH_ANSWER)]);

  await start();

  const endpoint = commands.find((line) => line[1] === 'api' && line[2]?.startsWith('search/issues'))[2];
  assert.doesNotMatch(endpoint, /[&|<>^"\s]/);
  assert.equal(endpoint, `search/issues?q=repo:example-owner/example-project+is:issue+is:open+in:title+%22${TITLE('v7').split(' ').join('+')}%22`);
  assert.deepEqual(endpoint.match(/%[0-9A-Fa-f]{2}/g), ['%22', '%22']);
});

for (const [name, answers, expected] of [
  ['a validation refusal', [refusing('gh: Validation Failed (HTTP 422)')], []],
  ['a burst on all three tries', [refusing('API rate limit exceeded')], [60000, 120000]],
]) {
  test(`TC-rest-kit-update-search-02 ${name} leaves task null and start answers as without the task`, async () => {
    const baseline = await (await open({ remote: { stdout: listing('v7') } })).start();
    const { start, pauses } = await withSearch(answers);

    const result = await start();

    assert.deepEqual(result.kitUpdate, { current: 'v6', latest: 'v7', task: null });
    assert.equal(result.ok, baseline.ok);
    assert.deepEqual(result.warnings, baseline.warnings);
    assert.deepEqual(pauses, expected);
  });
}
