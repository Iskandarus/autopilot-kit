import { mainFolder } from '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { afterEach, beforeEach, test } from 'node:test';
import { connect } from '../../service/api.mjs';
import { steps } from '../../skill.mjs';
import { fakeGitHub } from '../support/fake-github.mjs';
import { fakeService } from '../support/fake-service.mjs';

const ISSUE = 7301;
const OTHER = 7302;
const PR = 7401;
const STATE = '## State\n\n### 7301 Pause an upload\n\n- branch: ops/pause-upload\n- rounds: 0\n- agent: a1 | ops | sonnet | 2026-10-27T08:00:00Z | 40000 | ended\n';

let service;
let context;
let journal;
let events;

const round = (...args) => steps.round(context, args.map(String));
const files = () => [readFileSync(events, 'utf8'), readFileSync(journal, 'utf8')];
const logged = () => readFileSync(events, 'utf8').trim().split('\n').map((line) => JSON.parse(line)).filter(({ event }) => event === 'round').map(({ issue, kind }) => [issue, kind]);

async function threeRounds() {
  for (const kind of ['review', 'fixer', 'qa']) assert.equal((await round(ISSUE, kind)).ok, true);
}

async function ownerActs(kind, data) {
  service.addEvent(kind, { issue: ISSUE, ...(kind === 'send_back' ? { pr: PR } : {}), data });
  await steps.next(context);
}

beforeEach(async () => {
  service = await fakeService({ rows: [{ issue: ISSUE, title: 'Pause an upload', status: 'progress' }] });
  fakeGitHub({ issues: { [ISSUE]: { state: 'OPEN', labels: [] } }, board: { [ISSUE]: 'In progress' } });
  context = { ...mainFolder(), service: connect({ url: service.url, token: service.token }) };
  ({ journal, events } = await steps.start(context));
  writeFileSync(journal, readFileSync(journal, 'utf8').replace('## State\n', STATE));
});

afterEach(() => service.close());

test('TC-round-cap-01 each round is logged with its kind, counted per task and written into the task block of the journal', async () => {
  const results = [await round(ISSUE, 'review'), await round(OTHER, 'qa'), await round(ISSUE, 'fixer')];

  assert.deepEqual(results.map(({ ok, issue, rounds, left }) => ({ ok, issue, rounds, left })), [
    { ok: true, issue: ISSUE, rounds: 1, left: 2 },
    { ok: true, issue: OTHER, rounds: 1, left: 2 },
    { ok: true, issue: ISSUE, rounds: 2, left: 1 },
  ]);
  assert.deepEqual(logged(), [[ISSUE, 'review'], [OTHER, 'qa'], [ISSUE, 'fixer']]);
  const text = readFileSync(journal, 'utf8');
  assert.match(text, /### 7301 Pause an upload\n\n- branch: ops\/pause-upload\n- rounds: 2 \(review, fixer\)\n- agent: a1 /);
  assert.match(text, /\| ended\n\n### 7302\n\n- rounds: 1 \(qa\)\n\n## Previous session\n/);
});

for (const kind of ['review', 'owner']) {
  test(`TC-round-cap-02 a fourth round is refused and nothing is written: ${kind}`, async () => {
    await threeRounds();
    const before = files();

    const result = await round(ISSUE, kind);

    assert.equal(result.ok, false);
    assert.equal(result.capped, true);
    assert.equal(result.rounds, 3);
    assert.match(result.reason, /review, fixer, qa/);
    assert.match(result.reason, /commit and push/);
    assert.match(result.reason, /split the task/);
    assert.match(result.reason, /change of approach/);
    assert.deepEqual(files(), before);
  });
}

for (const [example, kind, data] of [
  ['an answer', 'answer', { option: 1, text: 'Go on with the other parser.' }],
  ['a send back', 'send_back', { text: 'Try the other parser.' }],
]) {
  test(`TC-round-cap-03 the owner allows one more round after the third: ${example}`, async () => {
    await threeRounds();
    await ownerActs(kind, data);

    const fourth = await round(ISSUE, 'owner');
    const fifth = await round(ISSUE, 'review');

    assert.deepEqual({ ok: fourth.ok, rounds: fourth.rounds, left: fourth.left }, { ok: true, rounds: 4, left: 0 });
    assert.deepEqual({ ok: fifth.ok, capped: fifth.capped, rounds: fifth.rounds }, { ok: false, capped: true, rounds: 4 });
    assert.deepEqual(logged().map(([, logged]) => logged), ['review', 'fixer', 'qa', 'owner']);
  });
}

test('TC-round-cap-04 an answer given before the latest round does not allow a fourth', async () => {
  await round(ISSUE, 'review');
  await ownerActs('answer', { option: 0, text: 'Keep the old name.' });
  await round(ISSUE, 'owner');
  await round(ISSUE, 'qa');

  const fourth = await round(ISSUE, 'review');

  assert.deepEqual({ ok: fourth.ok, capped: fourth.capped, rounds: fourth.rounds }, { ok: false, capped: true, rounds: 3 });
});

for (const args of [[ISSUE, 'rebase'], [ISSUE], ['abc', 'review']]) {
  test(`TC-round-cap-05 a wrong call is refused with the kinds and writes nothing: round ${args.join(' ')}`, async () => {
    const before = files();

    const result = await round(...args);

    assert.equal(result.ok, false);
    assert.match(result.reason, /review\|fixer\|qa\|owner\|conflict/);
    assert.deepEqual(files(), before);
  });
}

test('TC-round-cap-05 with no run journal open the step says to run start first', async () => {
  writeFileSync(journal, readFileSync(journal, 'utf8').replace('Status: running', 'Status: finished'));
  const before = files();

  const result = await round(ISSUE, 'review');

  assert.equal(result.ok, false);
  assert.match(result.reason, /run start first/);
  assert.deepEqual(files(), before);
});
