import { HOME, mainFolder } from '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { connect } from '../../service/api.mjs';
import { steps } from '../../skill.mjs';
import { fakeGitHub } from '../support/fake-github.mjs';
import { fakeService } from '../support/fake-service.mjs';

const THRESHOLDS = join(HOME, '.claude', 'autopilot-thresholds.json');
const saved = () => JSON.parse(readFileSync(THRESHOLDS, 'utf8'));

let service;
let context;

beforeEach(async () => {
  service = await fakeService({ rows: [] });
  fakeGitHub();
  context = { ...mainFolder(), service: connect({ url: service.url, token: service.token }) };
  writeFileSync(THRESHOLDS, JSON.stringify({ threshold: 30 }));
});

afterEach(async () => {
  rmSync(THRESHOLDS, { force: true });
  await service.close();
});

test('TC-limits-per-window-04 limit 7d 70 on a file of one threshold writes one key per window and reports both', async () => {
  const result = await steps.limit(context, ['7d', '70']);

  assert.deepEqual(saved(), { '5h': 30, '7d': 70 });
  assert.equal(result.ok, true);
  assert.deepEqual(result.thresholds, { '5h': 30, '7d': 70 });
  assert.deepEqual(service.state.limits.thresholds, { '5h': 30, '7d': 70 });
});

const setting = [
  { args: ['5h', '25'], want: { '5h': 25, '7d': 70 } },
  { args: ['40'], want: { '5h': 40, '7d': 40 } },
  { args: ['reset'], want: { '5h': 20, '7d': 20 } },
  { args: ['7d', 'reset'], want: { '5h': 25, '7d': 20 } },
];

test('TC-limits-per-window-04 5h 25 changes only 5h, 40 sets both, reset sets both to 20 and 7d reset one', async () => {
  await steps.limit(context, ['7d', '70']);
  for (const { args, want } of setting) {
    if (args[0] === '40') await steps.limit(context, ['7d', '70']);
    if (args[0] === '7d') await steps.limit(context, ['5h', '25']);
    const result = await steps.limit(context, args);
    assert.deepEqual(saved(), want, args.join(' '));
    assert.deepEqual(result.thresholds, want);
  }
});

for (const args of [['7d', '0'], ['5h', '91'], ['7d', '2.5'], ['abc'], ['1h', '30'], ['7d'], ['5h', '30', '40']]) {
  test(`TC-limits-per-window-04 limit ${args.join(' ')} is refused with the range 1 to 90 and the file is unchanged`, async () => {
    const result = await steps.limit(context, args);

    assert.equal(result.ok, false);
    assert.match(result.reason, /1 to 90/);
    assert.deepEqual(saved(), { threshold: 30 });
    assert.equal(service.state.limits, null);
  });
}

for (const args of [['0'], ['91'], ['2.5']]) {
  test(`TC-limits-ask-01 limit ${args.join(' ')} is refused with the range 1 to 90 and writes no file`, async () => {
    rmSync(THRESHOLDS, { force: true });

    const result = await steps.limit(context, args);

    assert.equal(result.ok, false);
    assert.match(result.reason, /1 to 90/);
    assert.equal(existsSync(THRESHOLDS), false);
  });
}

test('TC-limits-per-window-04 the file does not exist before a refused limit on a clean home', async () => {
  rmSync(THRESHOLDS, { force: true });

  await steps.limit(context, ['7d', '0']);

  assert.equal(existsSync(THRESHOLDS), false);
});
