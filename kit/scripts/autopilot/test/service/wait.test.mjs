import { mainFolder } from '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { connect } from '../../service/api.mjs';
import { steps } from '../../skill.mjs';
import { fakeGitHub } from '../support/fake-github.mjs';
import { fakeService } from '../support/fake-service.mjs';

const WINDOW_MS = 120;
const EVENT_AFTER_MS = 20;
const SLICE_MS = 30;
const WINDOW_MINUTES = String(WINDOW_MS / 60000);

let service;
let context;

beforeEach(async () => {
  service = await fakeService();
  fakeGitHub();
  context = { ...mainFolder(), service: connect({ url: service.url, token: service.token }) };
  mkdirSync(context.stateDir, { recursive: true });
});

afterEach(() => service.close());

async function timedWait() {
  const started = Date.now();
  const result = await steps.wait(context, [WINDOW_MINUTES]);
  return { result, took: Date.now() - started };
}

test('TC-token-economy-05 under a graceful stop wait still returns when the owner acts', async () => {
  writeFileSync(join(context.stateDir, 'STOP'), 'now');
  setTimeout(() => service.addEvent('note', { data: { text: 'Hello.' } }), EVENT_AFTER_MS);

  const { result, took } = await timedWait();

  assert.deepEqual(result, { ownerActed: true });
  assert.ok(took >= EVENT_AFTER_MS - 5 && took < WINDOW_MS, `took ${took} ms`);
});

test('TC-token-economy-05 under a graceful stop wait with no event lasts the whole window', async () => {
  writeFileSync(join(context.stateDir, 'STOP'), 'now');

  const { result, took } = await timedWait();

  assert.deepEqual(result, { ownerActed: false });
  assert.ok(took >= WINDOW_MS - 5, `took ${took} ms`);
});

test('TC-token-economy-05 under stop now wait returns at once whatever the service holds', async () => {
  writeFileSync(join(context.stateDir, 'STOP_NOW'), 'now');
  service.addEvent('note', { data: { text: 'Hello.' } });

  const { result, took } = await timedWait();

  assert.deepEqual(result, { ownerActed: false });
  assert.ok(took < WINDOW_MS / 2, `took ${took} ms`);
});

test('wait leaves no events request open when a slice ends', async () => {
  context.stopCheckMs = SLICE_MS;

  const { result } = await timedWait();

  assert.deepEqual(result, { ownerActed: false });
  assert.ok(service.state.eventsOpenMax >= 1);
  assert.equal(service.state.eventsOpenMax, 1);
});
