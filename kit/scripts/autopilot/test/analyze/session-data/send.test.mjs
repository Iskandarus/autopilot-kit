import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { afterEach, test } from 'node:test';
import { loadConfig } from '../../../config/load.mjs';
import { childEnvironment } from '../../support/cli-shim.mjs';
import { SESSION_SCHEMA, fakeService } from '../../support/fake-service.mjs';
import { ANALYZER, PRICES, copyRun } from '../support.mjs';
import { OPUS, SONNET, at, at3, ready, sessionRun, start, taskJournal } from '../sessions/support.mjs';
import { SCHEMA_GET, SESSION, SESSION_POST, reportRequests, sendRun, unnamedPaths } from './support.mjs';

const run = promisify(execFile);
const TOKEN_KEYS = ['input', 'output', 'cache_write', 'cache_read', 'total'];

let service;

afterEach(() => service.close());

async function sendByCommand() {
  const basic = copyRun('basic');
  const child = childEnvironment();
  const { service: names, repository } = loadConfig(child.cwd);
  const env = { ...child.env, [names.urlVariable]: service.url, [names.tokenVariable]: service.token };
  const { stdout } = await run(process.execPath, [ANALYZER, basic.journal, '--send', '--session', SESSION, '--prices', PRICES, '--projects', basic.projects], { env, cwd: child.cwd });
  return { printed: JSON.parse(stdout), repository };
}

const sentBody = () => service.state.sessions.at(-1).body;

test('TC-session-data-send-01 the basic run is sent as one JSON body in the schema, with no file and no caption, and the three files stay', async () => {
  service = await fakeService();

  const { printed, repository } = await sendByCommand();

  assert.deepEqual(reportRequests(service), [SCHEMA_GET, SESSION_POST]);
  assert.equal(service.state.requests.includes('POST /api/reports'), false);
  assert.match(service.state.sessions[0].contentType, /^application\/json/);
  const body = sentBody();
  assert.equal(body.schema_version, 1);
  assert.equal(body.session_id, SESSION);
  assert.equal(body.project, repository);
  assert.equal(body.started_at, '2026-10-16T14:05:00.000Z');
  assert.deepEqual([body.handed, body.merged, body.begun, body.rise_5h, body.rise_7d], [2, 1, 0, 18, 3]);
  assert.deepEqual(Object.keys(body.tasks).sort(), ['7401', '7402']);
  assert.equal(body.tasks['7401'].rounds, 1);
  assert.equal(body.tasks['7402'].rounds, 0);
  for (const task of Object.values(body.tasks)) assert.deepEqual(Object.keys(task.tokens), TOKEN_KEYS);
  assert.deepEqual([body.run.id, body.run.handed, body.run.merged, body.run.limit_5h, body.run.limit_7d, body.run.lead_share], ['2026-10-16', 2, 1, 18, 3, 0.625]);
  assert.equal(JSON.stringify(body).includes('"caption"'), false);
  assert.deepEqual(unnamedPaths(body, SESSION_SCHEMA), []);
  assert.deepEqual(Object.keys(printed).sort(), ['html', 'md', 'metrics', 'ok', 'sent']);
  assert.equal(printed.ok, true);
  assert.equal(printed.sent, true);
  for (const file of [printed.metrics, printed.html, printed.md]) assert.equal(existsSync(file), true, file);
});

const week = (minute, used) => ({ ts: at(minute, 2), event: 'limits', used: { '7d': used }, resets: { '7d': 1761500000 } });
const agent = (id, output) => ({ id, messages: [{ model: SONNET, output }] });
const LEAD = [{ model: OPUS, output: 0 }];

test('TC-session-data-send-01 the tasks of S2 are sent with the shares of S2 only, and task 5 of S1 is not', async () => {
  service = await fakeService();
  const events = [
    start('S1', 0), week(1, 30), at3('begin', 5, { issue: 5, branch: 'a/5', worktree: 'w5' }), ready(5, 20), week(40, 33), at3('handoff', 50, { reason: 'batch', handedOver: 1 }),
    start('S2', 60), week(61, 50), at3('begin', 62, { issue: 7, branch: 'a/7', worktree: 'w7' }), ready(7, 70), ready(8, 71), week(90, 60), at3('handoff', 100, { reason: 'batch', handedOver: 2 }),
  ];
  const journal = taskJournal([{ issue: 5, agents: ['a5'] }, { issue: 7, agents: ['a7'] }, { issue: 8, agents: ['a8'] }]);
  const spec = { sessions: [{ id: 'S1', lead: LEAD, agents: [agent('a5', 9000)] }, { id: 'S2', lead: LEAD, agents: [agent('a7', 3000), agent('a8', 1000)] }], events, journal };

  const printed = await sendRun(service, sessionRun(spec), ['--session', 'S2']);

  assert.equal(printed.sent, true);
  const body = sentBody();
  assert.deepEqual(Object.keys(body.tasks).sort(), ['7', '8']);
  assert.equal(body.tasks['7'].share_7d, 7.5);
  assert.equal(body.tasks['8'].share_7d, 2.5);
  assert.equal(body.started_at, at(60));
});

for (const [name, where] of [['its events', 'events'], ['its transcript', 'transcript']]) {
  test(`TC-session-data-send-01 a session with no session_start takes started_at from the earliest line of ${name}`, async () => {
    service = await fakeService();
    const events = [start('S1', 0), ...(where === 'events' ? [ready(7, 40, { session: 'S3' }), ready(8, 30, { session: 'S3' })] : [])];
    const built = sessionRun({ sessions: [{ id: 'S1', lead: LEAD }], events });
    const lines = [{ type: 'user', timestamp: at(45), message: { content: 'Run.' } }, { type: 'user', timestamp: at(35), message: { content: 'Go on.' } }];
    if (where === 'transcript') writeFileSync(join(built.projects, 'S3.jsonl'), lines.map((line) => JSON.stringify(line)).join('\n'));

    const printed = await sendRun(service, built, ['--session', 'S3']);

    assert.equal(printed.sent, true);
    assert.equal(sentBody().session_id, 'S3');
    assert.equal(sentBody().started_at, where === 'events' ? at(30, 1) : at(35));
  });
}

const withoutRunCounts = () => {
  const schema = structuredClone(SESSION_SCHEMA);
  delete schema.$defs.Run.properties.skipped_lines;
  delete schema.$defs.Run.properties.interruptions;
  return { schema_version: 2, schema };
};

test('TC-session-data-send-02 a changed schema changes the body: its version is sent and the Run keys it drops are not', async () => {
  service = await fakeService({ sessionSchema: withoutRunCounts() });

  await sendRun(service, copyRun('basic'));

  const body = sentBody();
  assert.equal(body.schema_version, 2);
  assert.equal('skipped_lines' in body.run, false);
  assert.equal('interruptions' in body.run, false);
});

test('TC-session-data-send-02 the metrics keys take the schema names and the keys it does not name stay out, loose rows aside', async () => {
  service = await fakeService();

  const printed = await sendRun(service, copyRun('basic'));

  const metrics = JSON.parse(readFileSync(printed.metrics, 'utf8'));
  const body = sentBody();
  assert.equal(body.run.interruptions, 0);
  assert.equal(body.run.limit_5h, metrics.limit5h);
  assert.equal(body.lead_share_5h, metrics.sessions[0].leadShare5h);
  assert.equal(body.run.limit_samples[0].used_5h, metrics.limitSamples[0].used5h);
  assert.equal(body.run.tokens.cache_write, metrics.tokens.cacheWrite);
  assert.deepEqual(body.run.wake_ups, metrics.wakeUps);
  assert.equal(body.run.sessions[0].used5h, metrics.sessions[0].used5h);
  assert.deepEqual(body.run.sessions[0].handedTasks, metrics.sessions[0].handedTasks);
  assert.equal('weight' in body.tasks['7401'], false);
  assert.equal('duration_min' in body || 'durationMin' in body, false);
  assert.equal('limit5h' in body.run || 'wakeUps' in body.run, false);
});
