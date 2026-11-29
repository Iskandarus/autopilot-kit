import '../../support/temp.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { main } from '../../../analyze/statistics/read.mjs';
import { connect } from '../../../service/api.mjs';
import { fakeService } from '../../support/fake-service.mjs';
import { cutOffService, files, project, readStatistics } from './support.mjs';

const PERIOD = ['--from', '2026-11-28', '--to', '2026-11-29'];

let service;

afterEach(() => service.close());

async function refusal(args, { url = service.url, token = service.token } = {}) {
  const where = project();
  const before = files(where.cwd);
  const { lines, printed } = await readStatistics(where, args, { url, token });
  assert.equal(lines.length, 1);
  assert.deepEqual(Object.keys(printed).sort(), ['error', 'ok']);
  assert.equal(printed.ok, false);
  assert.deepEqual(files(where.cwd), before);
  return printed.error;
}

test('TC-analyze-from-service-05 a 422 names each refused field with its reason', async () => {
  service = await fakeService({ sessionsAnswer: [422, { detail: [{ field: 'from', reason: 'from is after to' }] }] });

  assert.equal(await refusal(['--from', '2026-11-30', '--to', '2026-11-28']), 'GET /api/sessions answered 422: from: from is after to');
  assert.deepEqual(service.state.urls, ['GET /api/sessions?from=2026-11-30&to=2026-11-28']);
});

test('TC-analyze-from-service-05 a wrong token is answered 401 and said so', async () => {
  service = await fakeService({ sessionsAnswer: { sessions: [{ session_id: 's-1' }] } });

  assert.equal(await refusal(PERIOD, { token: 'wrong-token' }), 'GET /api/sessions answered 401: A bearer token is required.');
});

test('TC-analyze-from-service-05 a 500 gives its detail', async () => {
  service = await fakeService({ sessionsAnswer: [500, { detail: 'store down' }] });

  assert.equal(await refusal(PERIOD), 'GET /api/sessions answered 500: store down');
});

for (const [name, answer] of [['no sessions key', {}], ['sessions that is no list', { sessions: {} }]]) {
  test(`TC-analyze-from-service-05 a 200 with ${name} is no sessions list`, async () => {
    service = await fakeService({ sessionsAnswer: answer });

    assert.equal(await refusal(PERIOD), 'GET /api/sessions answered 200 with no sessions list.');
  });
}

test('TC-analyze-from-service-05 a service that does not answer is named with the code', async () => {
  service = await fakeService();
  const { url } = service;
  await service.close();

  assert.equal(await refusal(PERIOD, { url }), `The service at ${url} does not answer: ECONNREFUSED`);
});

test('TC-analyze-from-service-05 a body cut off after the headers is a service that does not answer', async () => {
  service = await cutOffService();

  assert.equal(await refusal(PERIOD), `The service at ${service.url} does not answer: UND_ERR_SOCKET`);
});

for (const [name, settings] of [['url', (url, token) => ({ url: '', token })], ['token', (url) => ({ url, token: '' })]]) {
  test(`TC-analyze-from-service-05 an empty ${name} names both variables and sends no request`, async () => {
    service = await fakeService({ sessionsAnswer: { sessions: [{ session_id: 's-1' }] } });
    const where = project();

    const printed = await main(PERIOD, { service: connect(settings(service.url, service.token)), commonDir: where.commonDir });

    assert.deepEqual(printed, { ok: false, error: 'AUTOPILOT_API_URL or AUTOPILOT_API_TOKEN is not set.' });
    assert.deepEqual(service.state.urls, []);
  });
}
