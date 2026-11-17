import '../support/temp.mjs';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { afterEach, test } from 'node:test';
import { ServiceError, connect } from '../../service/api.mjs';
import { checkService } from '../../service/health.mjs';
import { fakeService } from '../support/fake-service.mjs';

const SANDBOX_TOKEN = 'sandbox-token';
const STALE = /has not polled Telegram/;

let service;

afterEach(async () => {
  await service?.close();
  service = null;
});

test('TC-service-many-projects-05 start warns about a stale bot only for the project whose token it holds', async () => {
  service = await fakeService({ otherProjects: [{ token: SANDBOX_TOKEN, polledAt: null }] });

  const own = await checkService(connect({ url: service.url, token: service.token }));
  const sandbox = await checkService(connect({ url: service.url, token: SANDBOX_TOKEN }));

  assert.deepEqual(own, { usable: true, warnings: [] });
  assert.equal(sandbox.usable, true);
  assert.equal(sandbox.warnings.length, 1);
  assert.match(sandbox.warnings[0], STALE);
  assert.match(sandbox.warnings[0], /last never/);
});

test('health gives up after the timeout it is given and answers no status', async () => {
  const hanging = createServer(() => {});
  await new Promise((done) => hanging.listen(0, '127.0.0.1', done));
  const started = Date.now();
  try {
    const error = await connect({ url: `http://127.0.0.1:${hanging.address().port}`, token: SANDBOX_TOKEN }).health({ timeoutMs: 200 }).catch((caught) => caught);

    assert.ok(error instanceof ServiceError, String(error));
    assert.equal(error.status, 0);
    assert.ok(Date.now() - started < 5000, `waited ${Date.now() - started} ms`);
  } finally {
    hanging.closeAllConnections();
    await new Promise((done) => hanging.close(done));
  }
});
