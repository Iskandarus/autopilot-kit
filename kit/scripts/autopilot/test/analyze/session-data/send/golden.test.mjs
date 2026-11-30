import '../../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { afterEach, test } from 'node:test';
import { fakeService } from '../../../support/fake-service.mjs';
import { SESSION_POST, reportRequests, sendByCommand } from '../support.mjs';

const GOLDEN = JSON.parse(readFileSync(new URL('../../fixtures/session-body-basic.json', import.meta.url), 'utf8'));

let service;

afterEach(() => service.close());

test('TC-analyze-from-service-06 the relay call sends the same body as before and prints no html key, and no html file is written', async () => {
  service = await fakeService();

  const { printed, journal } = await sendByCommand(service);

  assert.deepEqual(Object.keys(printed).sort(), ['md', 'metrics', 'ok', 'sent']);
  assert.deepEqual([printed.ok, printed.sent], [true, true]);
  assert.deepEqual(readdirSync(dirname(journal)).filter((name) => name.endsWith('.html')), []);
  assert.deepEqual(reportRequests(service).filter((request) => request === SESSION_POST), [SESSION_POST]);
  assert.deepEqual(service.state.sessions[0].body, GOLDEN);
});
