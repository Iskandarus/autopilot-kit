import '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { test } from 'node:test';
import { steps } from '../../skill.mjs';
import { childEnvironment } from '../support/cli-shim.mjs';
import { fakeGitHub } from '../support/fake-github.mjs';
import { CLOCK, NORMAL, RESET_ISO, RESET_LOCAL, SPENT, SPENT_PAST } from '../support/rate-limit.mjs';
import { mainFolder } from '../support/sandbox.mjs';

const SKILL = fileURLToPath(new URL('../../skill.mjs', import.meta.url));
const SETTINGS = fileURLToPath(new URL('../../settings.json', import.meta.url));
const run = promisify(execFile);

const RESETS_AT = { iso: RESET_ISO, local: RESET_LOCAL };

function step(options) {
  const github = fakeGitHub(options);
  const context = { ...mainFolder(), now: () => CLOCK };
  return { github, result: steps['rate-limit'](context, []) };
}

test('TC-rate-limit-step-01 a normal answer gives the GraphQL numbers, the reset in both forms and the seconds to it, from api rate_limit only', async () => {
  const { github, result } = step({ rateLimit: NORMAL });

  assert.deepEqual(await result, { ok: true, limit: 5000, remaining: 4880, used: 120, spent: false, resetsAt: RESETS_AT, resetsInSeconds: 3600 });
  assert.equal(RESET_ISO, '2026-11-13T21:00:00.000Z');
  assert.deepEqual(github.commands, ['gh api rate_limit']);
});

test('TC-rate-limit-step-02 a spent limit says spent with the same reset', async () => {
  const { result } = step({ rateLimit: SPENT });

  assert.deepEqual(await result, { ok: true, limit: 5000, remaining: 0, used: 5000, spent: true, resetsAt: RESETS_AT, resetsInSeconds: 3600 });
});

test('TC-rate-limit-step-02 a reset in the past with points left is printed as it is with zero seconds', async () => {
  const { result } = step({ rateLimit: SPENT_PAST });

  const read = await result;

  assert.equal(read.ok, true);
  assert.equal(read.remaining, 12);
  assert.equal(read.spent, false);
  assert.equal(read.resetsInSeconds, 0);
});

for (const [name, rateLimit, reason] of [
  ['gh exiting 1', { exit: 1, stderr: 'gh: authentication required\nsecond line' }, /gh api rate_limit failed: gh: authentication required.$/],
  ['an html page', '<html>', /answered no GraphQL numbers: <html>/],
  ['an empty object', '{}', /answered no GraphQL numbers: \{\}/],
]) {
  test(`TC-rate-limit-step-03 ${name} answers ok false with the failed read and does not throw`, async () => {
    const { result } = step({ rateLimit });

    const read = await result;

    assert.equal(read.ok, false);
    assert.match(read.reason, /^The GitHub GraphQL limit is not readable: /);
    assert.match(read.reason, reason);
  });
}

async function skill(extra) {
  const { cwd, env } = childEnvironment(extra);
  try {
    const { stdout } = await run(process.execPath, [SKILL, 'rate-limit'], { cwd, env });
    return { stdout, code: 0 };
  } catch (error) {
    return { stdout: error.stdout, code: error.code };
  }
}

test('TC-rate-limit-step-04 the step run as a child process prints one JSON line, and fails with ok false and exit 1 when gh fails', async () => {
  const spent = await skill({ FAKE_RATE_LIMIT: JSON.stringify(SPENT) });

  assert.equal(spent.code, 0);
  assert.equal(spent.stdout.trim().split('\n').length, 1);
  const line = JSON.parse(spent.stdout);
  assert.deepEqual({ limit: line.limit, remaining: line.remaining, used: line.used, resetsAt: line.resetsAt }, { limit: 5000, remaining: 0, used: 5000, resetsAt: RESETS_AT });

  const failed = await skill({});

  assert.equal(failed.code, 1);
  assert.equal(failed.stdout.trim().split('\n').length, 1);
  assert.equal(JSON.parse(failed.stdout).ok, false);
});

test('TC-rate-limit-step-04 the relay settings still deny gh api', () => {
  assert.ok(JSON.parse(readFileSync(SETTINGS, 'utf8')).permissions.deny.includes('Bash(gh api *)'));
});
