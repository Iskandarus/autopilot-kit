import '../support/temp.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { connect } from '../../service/api.mjs';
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
