import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { connect, ServiceError } from '../../../service/api.mjs';
import { fakeService } from '../../support/fake-service.mjs';

let service;
let client;

beforeEach(async () => {
  service = await fakeService();
  client = connect({ url: service.url, token: service.token });
});

afterEach(async () => {
  await service.close();
});

const unanswered = (error) => {
  assert.ok(error instanceof ServiceError);
  assert.equal(error.status, 0);
  assert.ok(error.message.startsWith(`The service at ${service.url} does not answer: `), error.message);
  return true;
};

test('TC-abort-closes-connection-01 an aborted events request rejects and the service sees its connection close', async () => {
  const controller = new AbortController();
  const poll = client.events({ after: 0, wait: 50, signal: controller.signal });
  const rejected = assert.rejects(poll, unanswered);
  await service.arrivals(1);
  assert.equal(service.state.aborted, 0);
  controller.abort();
  await rejected;
  await service.aborts(1);
  assert.equal(service.state.aborted, 1);
  assert.equal(service.state.arrived, 1);
});

test('TC-abort-closes-connection-02 a signal aborted before the call opens no connection', async () => {
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(client.events({ wait: 50, signal: controller.signal }), unanswered);
  assert.deepEqual(service.state.requests, []);
  assert.equal(service.state.arrived, 0);
});

test('TC-abort-closes-connection-03 aborting one long poll leaves the other open', async () => {
  const [first, second] = [new AbortController(), new AbortController()];
  const firstPoll = client.events({ wait: 50, signal: first.signal });
  const secondPoll = client.events({ wait: 50, signal: second.signal });
  let settled = false;
  secondPoll.then(() => { settled = true; }, () => { settled = true; });
  const rejected = assert.rejects(firstPoll, unanswered);
  await service.arrivals(2);
  first.abort();
  await rejected;
  await service.aborts(1);
  assert.equal(service.state.aborted, 1);
  assert.equal(settled, false);
  service.addEvent('note');
  const events = await secondPoll;
  assert.deepEqual(events.map((event) => [event.id, event.kind]), [[1, 'note']]);
  assert.equal(service.state.aborted, 1);
});
