import '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, mock, test } from 'node:test';
import { SPENT_MARK } from '../../gh-burst/probe.mjs';
import { reasonOf } from '../../parallel/card/write.mjs';
import { replacePause, gh } from '../../shell.mjs';
import { steps } from '../../skill.mjs';
import { arrange as arrangeRunner, answering, refusing } from '../gh-burst/support.mjs';
import { fakeGitHub } from '../support/fake-github.mjs';
import { HEADERS_LEFT, HEADERS_SPENT, NORMAL, PROBE_CLOCK, PROBE_RESET, PROBE_SENTENCE } from '../support/rate-limit.mjs';
import { mainFolder } from '../support/sandbox.mjs';
import { BASE_ISSUES, BOARD, setup } from '../steps/unplaced/support.mjs';

const ISSUE = 7701;
const OPAQUE = 'unknown owner type';
const REASON_START = `The board is not readable: ${PROBE_SENTENCE}`;
const PROBE = 'gh api graphql -i -f query={viewer{login}}';

let github;
let service;
let pauses;

mock.timers.enable({ apis: ['Date'], now: PROBE_CLOCK });
afterEach(async () => {
  await service?.close();
  service = null;
  pauses = null;
});

const recordFile = () => join(github.commonDir, 'autopilot', 'graphql-spent.json');
const plantRecord = (reset = PROBE_RESET) => {
  mkdirSync(join(github.commonDir, 'autopilot'), { recursive: true });
  writeFileSync(recordFile(), JSON.stringify({ limit: 5000, used: 5000, reset }));
};
const ghCommands = () => github.commands.filter((line) => line.startsWith('gh '));
const world = (options) => {
  github = fakeGitHub({ board: { [ISSUE]: 'In test' }, issues: { [ISSUE]: { state: 'OPEN', labels: [] } }, rateLimit: NORMAL, probe: HEADERS_SPENT, ...options });
  pauses = [];
  replacePause((ms) => pauses.push(ms));
  return { ...mainFolder(), now: () => PROBE_CLOCK };
};
const take = (options) => steps['test-take'](world({ itemListRefusal: OPAQUE, ...options }), ['desktop']);
const rateLimit = (options) => steps['rate-limit'](world(options), []);
const once = (text) => text.split(SPENT_MARK).length - 1;

test('TC-rate-limit-own-counter-01 test-take refused with unknown owner type names the limit the probe shows, once, and sends one probe', async () => {
  const result = await take({});

  assert.equal(result.ok, false);
  assert.ok(result.reason.startsWith(REASON_START), result.reason);
  assert.equal(once(result.reason), 1);
  assert.match(result.reason, /unknown owner type/);
  assert.equal(ghCommands().filter((line) => line === PROBE).length, 1);
  assert.equal(ghCommands().filter((line) => line.startsWith('gh project item-list')).length, 1);
  assert.equal(ghCommands().some((line) => line.endsWith('rate_limit')), false);
  assert.equal(ghCommands().length, 2);
});

test('TC-rate-limit-own-counter-01 test-done gets the same sentence', async () => {
  const folder = world({ itemReadRefusal: OPAQUE, agents: { [ISSUE]: 'qa-desktop' } });
  github.projectsOn = null;

  const result = await steps['test-done'](folder, ['desktop', String(ISSUE), 'pass']);

  assert.ok(result.reason.startsWith(REASON_START), result.reason);
  assert.equal(once(result.reason), 1);
  assert.equal(ghCommands().filter((line) => line === PROBE).length, 1);
});

test('TC-rate-limit-own-counter-01 unplaced gets the same sentence', async () => {
  const fixture = await setup({ rows: [20], board: BOARD, issues: BASE_ISSUES(), itemListRefusal: OPAQUE, probe: HEADERS_SPENT });
  service = fixture.service;

  const result = await steps.unplaced(fixture.context);

  assert.equal(result.ok, false);
  assert.match(result.reason, new RegExp(`^The project board is not readable: ${SPENT_MARK}.*in 23 minutes\\..*unknown owner type`));
  assert.equal(once(result.reason), 1);
});

test('TC-rate-limit-own-counter-01 a card write by gh() carries the sentence in the first 300 characters of its reason', () => {
  const folder = join(mainFolder().root, '.git');
  const runner = arrangeRunner([refusing(OPAQUE), { ...refusing(''), stdout: HEADERS_SPENT.stdout }, answering(folder)]);
  try {
    assert.throws(() => gh(['project', 'item-edit', '--id', 'ITEM-1'], undefined), (error) => {
      const reason = reasonOf(error);
      assert.ok(reason.slice(0, 300).includes(PROBE_SENTENCE), reason);
      assert.match(reason, /unknown owner type/);
      return true;
    });
  } finally {
    runner.restore();
  }
});

test('TC-rate-limit-own-counter-01 a probe that shows the limit spent writes the record', async () => {
  await take({});

  assert.deepEqual(JSON.parse(readFileSync(recordFile(), 'utf8')), { limit: 5000, used: 5000, reset: PROBE_RESET });
});

test('TC-rate-limit-own-counter-02 rate-limit with a record whose reset is ahead answers from the headers of a probe', async () => {
  const folder = world({ probe: HEADERS_SPENT });
  plantRecord();

  const result = await steps['rate-limit'](folder, []);

  assert.deepEqual(result, { ok: true, limit: 5000, remaining: 0, used: 5000, spent: true, resetsAt: { iso: '2026-12-14T12:53:46.000Z', local: '2026-12-14 12:53' }, resetsInSeconds: 1380, source: 'refused call' });
  assert.deepEqual(ghCommands(), ['gh api rate_limit', PROBE]);
  assert.equal(existsSync(recordFile()), true);
});

test('TC-rate-limit-own-counter-03 a probe with points left removes the record and the answer is the rate_limit one', async () => {
  const folder = world({ probe: HEADERS_LEFT });
  plantRecord();

  const result = await steps['rate-limit'](folder, []);

  assert.equal(result.ok, true);
  assert.equal(result.remaining, 4880);
  assert.equal(result.spent, false);
  assert.equal('source' in result, false);
  assert.equal(existsSync(recordFile()), false);
});

test('TC-rate-limit-own-counter-03 a record whose reset is past is removed without a probe', async () => {
  const folder = world({ probe: HEADERS_SPENT });
  plantRecord(PROBE_RESET - 2000);

  const result = await steps['rate-limit'](folder, []);

  assert.equal(result.remaining, 4880);
  assert.equal('source' in result, false);
  assert.equal(existsSync(recordFile()), false);
  assert.deepEqual(ghCommands(), ['gh api rate_limit']);
});

test('TC-rate-limit-own-counter-03 with no record the commands are api rate_limit alone', async () => {
  const result = await rateLimit({});

  assert.equal(result.remaining, 4880);
  assert.deepEqual(github.commands, ['gh api rate_limit']);
});

for (const [name, probe] of [
  ['exit 1 with a connection reset', { exit: 1, stderr: 'gh: connection reset' }],
  ['a 502 status line alone', { exit: 1, stdout: 'HTTP/2.0 502 Bad Gateway\n' }],
  ['a time-out', { timedOut: true }],
]) {
  test(`TC-rate-limit-own-counter-04 a probe with ${name} leaves the old text, writes no record and does not throw`, async () => {
    const result = await take({ probe });

    assert.equal(result.ok, false);
    assert.match(result.reason, /^The board is not readable: gh project item-list .* failed:? ?/);
    assert.equal(result.reason.includes(SPENT_MARK), false);
    assert.equal(existsSync(recordFile()), false);
  });
}

for (const refusal of ['HTTP 404: Not Found', 'API rate limit exceeded']) {
  test(`TC-rate-limit-own-counter-04 a board call failing with ${refusal} sends no probe`, async () => {
    await take({ itemListRefusal: refusal });

    assert.equal(ghCommands().includes(PROBE), false);
    assert.equal(existsSync(recordFile()), false);
  });
}

test('TC-rate-limit-own-counter-04 a probe refused for the limit is not retried', async () => {
  await take({ probe: { exit: 1, stderr: 'GraphQL: API rate limit exceeded' } });

  assert.deepEqual(pauses, []);
  assert.equal(ghCommands().filter((line) => line === PROBE).length, 1);
});
