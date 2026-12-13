import { HOME, mainFolder } from '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { steps } from '../../../skill.mjs';
import { replaceFs } from '../../service/state/support.mjs';
import { fakeGitHub } from '../../support/fake-github.mjs';
import { fakeService } from '../../support/fake-service.mjs';

const MERGED_ISSUE = 7401;
const PR = 7451;
const ROW = 7402;
const NOTE = 'slower, please';
const LIMITS = join(HOME, '.claude', 'autopilot-limits.json');
const ROW_LISTS = ['reopened', 'todo', 'backlog', 'blocked', 'noCard', 'inFlight', 'waiting', 'removed', 'testersToStart'];

let service;
let context;
let events;

beforeEach(async () => {
  service = await fakeService({ rows: [{ issue: MERGED_ISSUE, title: 'Pause an upload', status: 'owner' }, { issue: ROW, title: 'Resume an upload', status: 'progress' }] });
  fakeGitHub({
    issues: { [MERGED_ISSUE]: { state: 'OPEN', labels: [] }, [ROW]: { state: 'OPEN', labels: [] } },
    board: { [MERGED_ISSUE]: 'Waiting for owner', [ROW]: 'Todo' },
    pulls: { [PR]: { branch: 'core/pause-upload', closes: [MERGED_ISSUE] } },
  });
  context = { ...mainFolder(), service: service.client() };
  events = [
    service.addEvent('merge', { issue: MERGED_ISSUE, pr: PR, data: { ok: true, sha: 'abc1234', refusal: null, reason: null } }),
    service.addEvent('note', { data: { text: NOTE } }),
  ];
});

afterEach(async () => {
  rmSync(LIMITS, { force: true });
  await service.close();
});

const acks = () => service.state.requests.filter((request) => request.endsWith('/ack'));
const ACKED_ONCE = ['POST /api/events/1/ack', 'POST /api/events/2/ack'];

function unanswered(route) {
  service.state.unanswered.add(route);
  return () => service.state.unanswered.delete(route);
}

function unreadableBoardValues(t) {
  let failing = true;
  replaceFs(t, 'existsSync', (original) => (path) => {
    if (failing && String(path).includes('field-values-')) throw new Error('the card values are not readable');
    return original(path);
  });
  return () => { failing = false; };
}

function refusedSync(t) {
  const mend = unanswered(`PATCH /api/roadmap/rows/${ROW}`);
  const warn = t.mock.method(console, 'warn', (line) => { throw new Error(line); });
  return () => {
    warn.mock.restore();
    mend();
  };
}

function unreadableLimits() {
  writeFileSync(LIMITS, 'null');
  return () => rmSync(LIMITS);
}

function assertOwnerKept(result) {
  assert.equal(result.ok, false);
  assert.deepEqual(result.merged.map(({ issue, pr }) => [issue, pr]), [[MERGED_ISSUE, PR]]);
  assert.deepEqual(result.notes, [{ at: events[1].at, issue: null, text: NOTE }]);
  assert.deepEqual([result.notMerged, result.answered, result.skipped, result.failed], [[], [], [], []]);
  assert.deepEqual(acks(), ACKED_ONCE);
}

test('TC-next-keeps-events-01 next answers with what the owner did when the service does not answer the read of the roadmap', async () => {
  unanswered('GET /api/roadmap');

  const result = await steps.next(context);

  assertOwnerKept(result);
  assert.match(result.reason, /^The rows of the roadmap could not be gathered: GET \/api\/roadmap answered 503/);
});

for (const { name, fail, reason } of [
  { name: 'the read of the roadmap', fail: () => unanswered('GET /api/roadmap'), reason: /GET \/api\/roadmap answered 503/ },
  { name: 'the read of the board cards that waited', fail: unreadableBoardValues, reason: /the card values are not readable/ },
  { name: 'the sync of the rows to the service', fail: refusedSync, reason: new RegExp(`PATCH /api/roadmap/rows/${ROW} answered 503`) },
  { name: 'the report of the limits', fail: unreadableLimits, reason: /^The plan limits could not be reported: / },
]) {
  test(`TC-next-keeps-events-02 after ${name} failed the answer holds no rows, and the next next lists them without the events`, async (t) => {
    const mend = fail(t);

    const failed = await steps.next(context);

    assertOwnerKept(failed);
    assert.match(failed.reason, reason);
    assert.deepEqual(ROW_LISTS.filter((list) => list in failed), []);

    mend();
    const result = await steps.next(context);

    assert.notEqual(result.ok, false);
    assert.deepEqual([result.merged, result.notes], [[], []]);
    assert.deepEqual(result.todo.map(({ issue }) => issue), [ROW]);
    assert.deepEqual(acks(), ACKED_ONCE);
  });
}

test('an answer without rows still names the card values left on disk', async () => {
  mkdirSync(context.stateDir, { recursive: true });
  writeFileSync(join(context.stateDir, 'field-values-Status.json'), 'cut');
  unanswered('GET /api/roadmap');

  const result = await steps.next(context);

  assert.match(result.reason, /GET \/api\/roadmap answered 503/);
  assert.deepEqual(result.valuesLeft.map(({ field }) => field), ['Status']);
});
