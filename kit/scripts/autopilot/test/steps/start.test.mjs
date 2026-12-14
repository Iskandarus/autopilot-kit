import { mainFolder } from '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { connect } from '../../service/api.mjs';
import { text } from '../../service/texts.mjs';
import { steps } from '../../skill.mjs';
import { processRow, processTable } from '../lock/process-table.mjs';
import { fakeGitHub } from '../support/fake-github.mjs';
import { fakeService } from '../support/fake-service.mjs';

const SERVICE_WORDS = /service|AUTOPILOT_API|Telegram|notices/;

let service;

async function start(connection) {
  fakeGitHub();
  const context = { ...mainFolder(), service: connect(connection) };
  const result = await steps.start(context);
  return { ...result, serviceWarnings: result.warnings.filter((warning) => SERVICE_WORDS.test(warning)), context };
}

afterEach(async () => {
  await service?.close();
  service = null;
});

test('start says when the service address or token is not set', async () => {
  const { ok, serviceWarnings } = await start({ url: '', token: '' });

  assert.equal(ok, false);
  assert.deepEqual(serviceWarnings, ['AUTOPILOT_API_URL or AUTOPILOT_API_TOKEN is not set: the owner gets no cards and the roadmap is not readable.']);
});

test('start says when the service does not answer', async () => {
  const gone = await fakeService();
  await gone.close();

  const { serviceWarnings } = await start({ url: gone.url, token: gone.token });

  assert.equal(serviceWarnings.length, 1);
  assert.match(serviceWarnings[0], /autopilot service does not answer/);
});

test('start says when the bot has stopped polling Telegram, and still uses the API', async () => {
  service = await fakeService({ polledAt: null });
  service.addEvent('stop', { data: { mode: 'graceful' } });

  const { serviceWarnings } = await start({ url: service.url, token: service.token });

  assert.equal(serviceWarnings.length, 1);
  assert.match(serviceWarnings[0], /has not polled Telegram/);
  assert.equal(service.state.events[0].acked, true);
});

test('start says when the service refuses the token', async () => {
  service = await fakeService();

  const { serviceWarnings } = await start({ url: service.url, token: 'wrong-token' });

  assert.deepEqual(serviceWarnings, ['The service refuses AUTOPILOT_API_TOKEN.']);
});

test('with the service healthy, start tells the owner and drops the stop requests made before it', async () => {
  service = await fakeService();
  service.addEvent('stop', { data: { mode: 'now' } });
  service.addEvent('note', { data: { text: 'Hello.' } });
  const { root, stateDir } = mainFolder();
  mkdirSync(stateDir, { recursive: true });
  writeFileSync(join(stateDir, 'STOP'), 'old');
  fakeGitHub();

  const result = await steps.start({ root, stateDir, service: service.client() });

  assert.deepEqual(result.warnings.filter((warning) => SERVICE_WORDS.test(warning)), []);
  assert.deepEqual(service.state.notices.map((notice) => notice.text), [text('startEditor')]);
  assert.deepEqual(service.state.events.map((event) => [event.kind, event.acked]), [['stop', true], ['note', false]]);
  assert.ok(!existsSync(join(stateDir, 'STOP')));
  assert.deepEqual(service.state.limits.thresholds, { '5h': 20, '7d': 20 });
});

test('a service without the notices route is named in a warning and start goes on', async () => {
  service = await fakeService({ noticesRoute: false });

  const { serviceWarnings } = await start({ url: service.url, token: service.token });

  assert.deepEqual(serviceWarnings, ['The service has no /api/notices yet, so notices do not reach the owner: redeploy it.']);
});

test('under the relay start leaves the stop requests to the relay and words its notice for the relay', async () => {
  service = await fakeService();
  service.addEvent('stop', { data: { mode: 'graceful' } });
  const { root, stateDir } = mainFolder();
  mkdirSync(stateDir, { recursive: true });
  writeFileSync(join(stateDir, 'STOP'), 'from a session');
  fakeGitHub();

  await steps.start({ root, stateDir, relay: '4242', service: service.client() });

  assert.deepEqual(service.state.notices.map((notice) => notice.text), [text('startRelay')]);
  assert.deepEqual(service.state.events.map((event) => [event.kind, event.acked]), [['stop', false]]);
  assert.ok(existsSync(join(stateDir, 'STOP')));
});

function relayLock(stateDir, pid) {
  mkdirSync(stateDir, { recursive: true });
  writeFileSync(join(stateDir, 'lock.json'), JSON.stringify({ holder: 'relay', pid, at: '2026-10-18T11:00:00.000Z' }));
}

test('start refuses while a live relay holds the lock, and takes over the lock of a relay that is gone', async () => {
  service = await fakeService();
  const { root, stateDir } = mainFolder();
  fakeGitHub();
  const processes = processTable([processRow(process.pid, '2026-10-18T10:59:00.000Z')]);
  const context = { root, stateDir, service: service.client(), processes };
  relayLock(stateDir, process.pid);
  writeFileSync(join(stateDir, 'STOP'), 'for the relay');

  const refused = await steps.start(context);

  assert.equal(refused.ok, false);
  assert.match(refused.reason, /^Not started: the relay holds the autopilot lock \(pid \d+, since 2026-10-18T11:00:00.000Z\)/);
  assert.deepEqual(service.state.notices, []);
  assert.ok(existsSync(join(stateDir, 'STOP')));
  relayLock(stateDir, spawnSync(process.execPath, ['-e', '']).pid);

  await steps.start(context);

  assert.equal(JSON.parse(readFileSync(join(stateDir, 'lock.json'), 'utf8')).holder, 'chat');
  assert.deepEqual(service.state.notices.map((notice) => notice.text), [text('startEditor')]);
});
