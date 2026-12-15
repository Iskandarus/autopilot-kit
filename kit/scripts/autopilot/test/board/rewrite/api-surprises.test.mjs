process.env.TZ = 'Asia/Tashkent';
import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { steps } from '../../../skill.mjs';
import { AGENTS, STATUSES, apiBack, arrange, asHeld, closeService, heldGone, heldNow } from './arrange.mjs';

const FIELDS = {
  Status: { id: 'TC-ready-for-test-status-01', expected: STATUSES, values: (github) => github.board },
  Agent: { id: 'TC-ready-for-test-status-04', expected: AGENTS, values: (github) => github.agents },
};

const SIXTY_DONE = Object.fromEntries(Array.from({ length: 60 }, (_, index) => [index + 1, 'Done']));

const valuesOf = (github, field) => Object.fromEntries(Object.keys(FIELDS[field].expected).map((number) => [number, FIELDS[field].values(github).get(Number(number))]));
const doneCount = (github) => [...github.board.values()].filter((status) => status === 'Done').length;

afterEach(() => closeService());

for (const [field, { id, expected }] of Object.entries(FIELDS)) {
  test(`${id} values the API clears after the read that follows the rewrite still come back in ${field}`, async () => {
    const { github, context } = await arrange(field);
    github.clearingLagsReads = 1;

    const result = await steps.start(context);

    assert.equal(result.valuesLeft, undefined);
    assert.equal(heldGone(context, field), true);
    assert.deepEqual(valuesOf(github, field), expected);
  });

  test(`${id} a value showing an option id the field no longer has is written again, in ${field}`, async () => {
    const { github, context } = await arrange(field);
    github.clearingLagsReads = 5;

    await steps.start(context);

    assert.deepEqual(github.writeLog, ['batch 5', 'rewrite', 'batch 5']);
    assert.deepEqual(valuesOf(github, field), expected);
  });

  test(`${id} a rewrite that keeps the option ids and the values writes nothing after it and frees the file, in ${field}`, async () => {
    const { github, context } = await arrange(field);
    github.rewriteKeepsAll = true;

    const result = await steps.start(context);

    assert.deepEqual(github.writeLog, ['batch 5', 'rewrite']);
    assert.equal(result.valuesLeft, undefined);
    assert.equal(heldGone(context, field), true);
    assert.deepEqual(valuesOf(github, field), expected);
  });

  test(`${id} writes the API confirms but a read does not show keep the file until a read does, in ${field}`, async () => {
    const { github, context } = await arrange(field);
    github.writesLost = true;

    const lost = await steps.start(context);

    assert.deepEqual(lost.valuesLeft.map(({ left }) => left), [5]);
    assert.deepEqual(heldNow(context, field), asHeld(expected));
    assert.ok(lost.warnings.some((warning) => warning.includes('does not show these values in place')));

    github.writesLost = false;
    const finished = await steps.start(context);

    assert.equal(finished.valuesLeft, undefined);
    assert.equal(heldGone(context, field), true);
    assert.deepEqual(valuesOf(github, field), expected);
  });
}

test('TC-ready-for-test-status-01 the proof is a full batch of current values, sent before the rewrite', async () => {
  const { github, context } = await arrange('Status', { board: SIXTY_DONE });

  await steps.start(context);

  assert.deepEqual(github.writeLog, ['batch 50', 'rewrite', 'batch 50', 'batch 10']);
  assert.equal(doneCount(github), 60);
});

test('TC-ready-for-test-status-01 the gate wants the cards, the proof and the reads, and names the reset when they are not there', async () => {
  const { github, context } = await arrange('Status');
  github.rateLimit = { remaining: 13, resetAt: '2026-11-05T12:00:00Z' };

  const refused = await steps.start(context);

  assert.deepEqual(github.writeLog, []);
  assert.ok(refused.warnings.some((warning) => warning.includes('has 13 points left and the rewrite needs 14') && warning.includes('2026-11-05T12:00:00Z')));

  github.rateLimit = { remaining: 14, resetAt: '2026-11-05T12:00:00Z' };
  await steps.start(context);

  assert.equal(github.rewrites.length, 1);
  assert.deepEqual(valuesOf(github, 'Status'), STATUSES);
});

test('TC-reset-times-local-02 the refusal of a rewrite names the reset in local time with the value in brackets', async () => {
  const { github, context } = await arrange('Status');
  github.rateLimit = { remaining: 13, resetAt: '2026-11-05T12:00:00Z' };

  const refused = await steps.start(context);

  assert.ok(refused.warnings.some((warning) => warning.includes('the GraphQL limit has 13 points left and the rewrite needs 14; it resets at 2026-11-05 17:00 (2026-11-05T12:00:00Z)')));
});

test('TC-ready-for-test-status-08 a batch size the API refuses is halved before the rewrite and the restore uses the size that worked', async () => {
  const { github, context } = await arrange('Status', { board: SIXTY_DONE });
  github.batchRefusedOver = 20;

  const result = await steps.start(context);

  assert.deepEqual(github.writeLog.slice(0, 3), ['refused 50', 'refused 25', 'batch 12']);
  assert.deepEqual(github.writeLog.slice(github.writeLog.indexOf('rewrite') + 1), Array(5).fill('batch 12'));
  assert.equal(result.valuesLeft, undefined);
  assert.equal(doneCount(github), 60);
  assert.equal(heldGone(context, 'Status'), true);
});

test('TC-ready-for-test-status-08 a batch whose answer is lost to a timeout before the rewrite is not taken as done', async () => {
  const { github, context } = await arrange('Status', { board: SIXTY_DONE });
  github.batchTimesOutOver = 20;

  await steps.start(context);

  assert.deepEqual(github.writeLog.slice(0, 3), ['timed out 50', 'timed out 25', 'batch 12']);
  assert.equal(doneCount(github), 60);
  assert.equal(heldGone(context, 'Status'), true);
});

test('TC-ready-for-test-status-08 a batch whose answer is lost to a timeout in a restore is halved and every card comes back', async () => {
  const { github, context } = await arrange('Status', { board: SIXTY_DONE });
  github.refuseRestoresFrom = 1;
  await steps.start(context);
  apiBack(github);
  github.batchTimesOutOver = 20;
  github.writeLog.length = 0;

  const finished = await steps.start(context);

  assert.deepEqual(github.writeLog.slice(0, 3), ['timed out 50', 'timed out 25', 'batch 12']);
  assert.equal(finished.valuesLeft, undefined);
  assert.equal(doneCount(github), 60);
  assert.equal(heldGone(context, 'Status'), true);
});

for (const [part, named] of [['project', 'project'], ['rateLimit', 'rateLimit'], ['optionId', 'a value optionId']]) {
  test(`TC-ready-for-test-status-08 a read with no ${part} stops start before anything is held or rewritten`, async () => {
    const { github, context } = await arrange('Status');
    github.readWithout = part;

    const result = await steps.start(context);

    assert.deepEqual(github.rewrites, []);
    assert.deepEqual(valuesOf(github, 'Status'), STATUSES);
    assert.equal(heldGone(context, 'Status'), true);
    assert.ok(result.warnings.some((warning) => warning.includes(`without ${named}`)));
  });
}

test('TC-ready-for-test-status-08 a read with no project while values wait drops none of them', async () => {
  const { github, context } = await arrange('Status');
  github.refuseRestoresFrom = 1;
  await steps.start(context);
  apiBack(github);
  github.readWithout = 'project';

  const broken = await steps.start(context);

  assert.deepEqual(broken.valuesLeft.map(({ left }) => left), [5]);
  assert.deepEqual(heldNow(context, 'Status'), asHeld(STATUSES));

  github.readWithout = null;
  await steps.start(context);

  assert.deepEqual(valuesOf(github, 'Status'), STATUSES);
  assert.equal(heldGone(context, 'Status'), true);
});

test('TC-ready-for-test-status-08 a read of zero items refuses the rewrite', async () => {
  const { github, context } = await arrange('Status');
  github.readShowsNoCards = true;

  const result = await steps.start(context);

  assert.deepEqual(github.rewrites, []);
  assert.ok(result.warnings.some((warning) => warning.includes('left as it is') && warning.includes('no cards')));
});

test('TC-ready-for-test-status-08 a read of zero items while values wait keeps the file and names why', async () => {
  const { github, context } = await arrange('Status');
  github.refuseRestoresFrom = 1;
  await steps.start(context);
  apiBack(github);
  github.readShowsNoCards = true;

  const result = await steps.start(context);

  assert.deepEqual(result.valuesLeft.map(({ left }) => left), [5]);
  assert.ok(result.warnings.some((warning) => warning.includes('no cards')));

  github.readShowsNoCards = false;
  await steps.start(context);

  assert.deepEqual(valuesOf(github, 'Status'), STATUSES);
});
