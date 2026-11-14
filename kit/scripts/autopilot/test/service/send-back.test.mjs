import { mainFolder } from '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { connect } from '../../service/api.mjs';
import { steps } from '../../skill.mjs';
import { fakeGitHub } from '../support/fake-github.mjs';
import { fakeService } from '../support/fake-service.mjs';

const ISSUE = 7012;
const PR = 7205;

let service;
let github;
let context;
let eventsPath;

const logged = () => (existsSync(eventsPath) ? readFileSync(eventsPath, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line)) : []);

beforeEach(async () => {
  service = await fakeService();
  github = fakeGitHub({ issues: { [ISSUE]: { state: 'OPEN', labels: [] } }, board: { [ISSUE]: 'Waiting for owner' } });
  const runs = join(github.commonDir, 'autopilot');
  mkdirSync(runs, { recursive: true });
  writeFileSync(join(runs, 'run-2026-10-18-1100.md'), 'Status: running\n# Autopilot run 2026-10-18 11:00\n\n## Tasks in flight\n\n## Handoff\n');
  eventsPath = join(runs, 'run-2026-10-18-1100.events.jsonl');
  context = { ...mainFolder(), service: connect({ url: service.url, token: service.token }) };
});

afterEach(() => service.close());

test('TC-relay-lead-model-05 carrying out an owner send back writes one sent_back event with the issue', async () => {
  service.addEvent('send_back', { issue: ISSUE, pr: PR, data: { text: 'Rename the button.' } });

  await steps.next(context);

  const sentBack = logged().filter((event) => event.event === 'sent_back');
  assert.equal(sentBack.length, 1);
  assert.equal(sentBack[0].issue, ISSUE);
  assert.equal(typeof sentBack[0].ts, 'string');
});

test('TC-relay-lead-model-05 an answer writes no sent_back event', async () => {
  service.addEvent('answer', { issue: ISSUE, data: { option: 1, text: 'Use the second name.' } });

  await steps.next(context);

  assert.equal(logged().some((event) => event.event === 'sent_back'), false);
});
