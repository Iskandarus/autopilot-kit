import '../../support/temp.mjs';
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { ledgerPath } from '../../../leftovers/ledger.mjs';
import { logEvent } from '../../../run/events.mjs';
import { connect } from '../../../service/api.mjs';
import { replaceRunner } from '../../../shell.mjs';
import { steps } from '../../../skill.mjs';
import { fakeGitHub } from '../../support/fake-github.mjs';
import { fakeService } from '../../support/fake-service.mjs';
import { HOUR_MS, put, touch } from '../support.mjs';
import { OLD, entry, exampleProject, ledgerText, leftover, writeLedger } from './support.mjs';

let service;
let project;
let context;

beforeEach(async () => {
  service = await fakeService();
  fakeGitHub({ realGit: true });
  project = exampleProject([OLD]);
  const { root } = project.repos;
  context = { root, stateDir: join(root, '.autopilot'), service: connect({ url: service.url, token: service.token }), statuses: () => new Map() };
});

afterEach(async () => {
  project.restore();
  replaceRunner(null);
  await service.close();
});

test('TC-clean-leftovers-ledger-04 start after a handed session removes the worktree leftover, leaves the ledger path and answers ledgerPending', async () => {
  const old = leftover(project, 'qa-old', 1200);
  const task = join(project.repos.wt, 'ops-old');
  put(join(task, 'a.bin'), 30);
  touch(task, HOUR_MS);
  writeLedger([entry(old)]);
  logEvent(project.repos.root, 'handoff', {}, project.journal);
  const ledger = ledgerText();

  const answer = await steps.start(context);

  assert.equal(existsSync(join(old, 'data.bin')), true);
  assert.deepEqual(answer.ledgerPending, { listed: [old], bytes: 1200 });
  assert.deepEqual(answer.cleaned, { removed: [task], freedBytes: 30 });
  assert.equal(ledgerText(), ledger);
});

test('TC-clean-leftovers-ledger-04 start after a cut session leaves the ledger path and answers ledgerPending', async () => {
  const old = leftover(project, 'qa-old', 1200);
  writeLedger([entry(old)]);

  const answer = await steps.start(context);

  assert.equal(existsSync(join(old, 'data.bin')), true);
  assert.deepEqual(answer.ledgerPending, { listed: [old], bytes: 1200 });
});

test('TC-clean-leftovers-ledger-04 start with an unreadable ledger still answers and names no ledgerPending', async () => {
  leftover(project, 'qa-old', 1200);
  writeFileSync(ledgerPath(), 'not json');
  logEvent(project.repos.root, 'handoff', {}, project.journal);

  const answer = await steps.start(context);

  assert.equal(answer.ledgerPending, undefined);
  assert.equal(answer.cleanFailed, undefined);
});
