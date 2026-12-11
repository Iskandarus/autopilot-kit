import '../../support/temp.mjs';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { afterEach, test } from 'node:test';
import { ServiceError, connect } from '../../../service/api.mjs';
import { checkService } from '../../../service/health.mjs';
import { fakeClock } from '../../support/clock/fake-clock.mjs';
import { fakeService } from '../../support/fake-service.mjs';

const SANDBOX_TOKEN = 'sandbox-token';
const STALE = /has not polled Telegram/;

let service;

afterEach(async () => {
  await service?.close();
  service = null;
});

async function hangingServer(use) {
  const hanging = createServer(() => {});
  await new Promise((done) => hanging.listen(0, '127.0.0.1', done));
  try {
    await use(`http://127.0.0.1:${hanging.address().port}`);
  } finally {
    hanging.closeAllConnections();
    await new Promise((done) => hanging.close(done));
  }
}

const timeouts = () => process.getActiveResourcesInfo().filter((kind) => kind === 'Timeout').length;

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

test('TC-fake-clock-owner-wait-05 health gives up after the timeout it is given and answers no status', async () => {
  await hangingServer(async (url) => {
    const clock = fakeClock();

    const error = await connect({ url, token: SANDBOX_TOKEN, clock }).health({ timeoutMs: 200 }).catch((caught) => caught);

    assert.ok(error instanceof ServiceError, String(error));
    assert.equal(error.status, 0);
    assert.equal(error.message, `The service at ${url} does not answer: TimeoutError`);
    assert.equal(clock.now(), 200);
  });
});

test('TC-fake-clock-owner-wait-05 start finds a service that does not answer unusable after the request timeout', async () => {
  await hangingServer(async (url) => {
    const clock = fakeClock();

    const checked = await checkService(connect({ url, token: SANDBOX_TOKEN, clock }));

    assert.deepEqual(checked, { usable: false, warnings: [`The autopilot service does not answer: The service at ${url} does not answer: TimeoutError`] });
    assert.equal(clock.now(), 20000);
  });
});

test('TC-fake-clock-owner-wait-06 a request on the real clock leaves no timeout timer behind', async () => {
  service = await fakeService();
  const before = timeouts();

  const health = await connect({ url: service.url, token: service.token }).health();

  assert.equal(typeof health, 'object');
  assert.ok(timeouts() <= before, `${timeouts()} timeouts after the request, ${before} before`);
});
