import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { afterEach, test } from 'node:test';
import { SESSION_SCHEMA, fakeService } from '../../support/fake-service.mjs';
import { copyRun } from '../support.mjs';
import { SESSION_POST, sendRun } from './support.mjs';

let service;

afterEach(() => service.close());

const filesStay = (printed) => {
  for (const file of [printed.metrics, printed.html, printed.md]) assert.equal(existsSync(file), true, file);
};

const UNREADABLE = [
  ['the schema route answers 404', { sessionSchema: [404, { detail: 'Not Found' }] }, undefined, /GET \/api\/sessions\/schema answered 404: Not Found/],
  ['the schema route answers text that is not JSON', { sessionSchema: 'not json' }, undefined, /GET \/api\/sessions\/schema answered 200 .*schema_version/],
  ['the answer has no schema_version', { sessionSchema: { schema: SESSION_SCHEMA } }, undefined, /GET \/api\/sessions\/schema answered 200 .*schema_version/],
  ['the schema_version is a string', { sessionSchema: { schema_version: '1', schema: SESSION_SCHEMA } }, undefined, /GET \/api\/sessions\/schema answered 200 .*schema_version/],
  ['the schema has no properties', { sessionSchema: { schema_version: 1, schema: {} } }, undefined, /GET \/api\/sessions\/schema answered 200 .*properties/],
  ['--send names no session', {}, [], /--session <id>/],
  ['the session has no line in the events or the transcripts', {}, ['--session', 'S9'], /S9/],
];

for (const [name, options, more, error] of UNREADABLE) {
  test(`TC-session-data-send-03 when ${name}, nothing is sent, the error names the cause and the files stay`, async () => {
    service = await fakeService(options);

    const printed = await sendRun(service, copyRun('basic'), more);

    assert.equal(printed.ok, false);
    assert.equal(printed.retry, false);
    assert.match(printed.error, error);
    assert.equal(service.state.requests.includes(SESSION_POST), false);
    assert.equal(service.state.requests.includes('POST /api/reports'), false);
    filesStay(printed);
  });
}

const REFUSED = [
  { field: 'tasks.7401.rounds', reason: 'Field required' },
  { field: 'run.limit_samples.0.at', reason: 'Input should be a valid datetime' },
];

test('TC-session-data-send-04 a 422 answers ok false and retry false with every refused field, named in the error', async () => {
  service = await fakeService({ sessionAnswers: [[422, { detail: REFUSED }]] });

  const printed = await sendRun(service, copyRun('basic'));

  assert.equal(printed.ok, false);
  assert.equal(printed.retry, false);
  assert.deepEqual(printed.refused, REFUSED);
  assert.ok(printed.error.includes('tasks.7401.rounds: Field required'), printed.error);
  assert.ok(printed.error.includes('run.limit_samples.0.at: Input should be a valid datetime'), printed.error);
});

test('TC-session-data-send-04 a 422 with 40 refused fields keeps all 40', async () => {
  const many = Array.from({ length: 40 }, (_, index) => ({ field: `tasks.${7000 + index}.rounds`, reason: 'Field required' }));
  service = await fakeService({ sessionAnswers: [[422, { detail: many }]] });

  const printed = await sendRun(service, copyRun('basic'));

  assert.equal(printed.refused.length, 40);
  assert.deepEqual(printed.refused, many);
  assert.ok(printed.error.includes('tasks.7039.rounds: Field required'), printed.error);
});

test('TC-session-data-send-04 a 413 answers retry false and names the status', async () => {
  service = await fakeService({ sessionAnswers: [[413, { detail: 'Request body is too large' }]] });

  const printed = await sendRun(service, copyRun('basic'));

  assert.equal(printed.ok, false);
  assert.equal(printed.retry, false);
  assert.match(printed.error, /413/);
});

const FAILING = [
  ['the post answers 502', { sessionAnswers: [[502, { detail: 'Telegram did not take the session report: refused by the test' }]] }, /POST \/api\/sessions answered 502: Telegram did not take the session report/],
  ['the post answers 500', { sessionAnswers: [[500, { detail: 'The service could not keep the session.' }]] }, /POST \/api\/sessions answered 500/],
  ['the schema route answers 503', { sessionSchema: [503, { detail: 'Service Unavailable' }] }, /GET \/api\/sessions\/schema answered 503/],
  ['the service is closed before the run', { closed: true }, /does not answer/],
];

for (const [name, { closed, ...options }, error] of FAILING) {
  test(`TC-session-data-send-05 when ${name}, the send answers ok false and retry true and the files stay`, async () => {
    service = await fakeService(options);
    if (closed) await service.close();

    const printed = await sendRun(service, copyRun('basic'));

    assert.equal(printed.ok, false);
    assert.equal(printed.retry, true);
    assert.match(printed.error, error);
    filesStay(printed);
  });
}
