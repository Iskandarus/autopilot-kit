import { appendFileSync, existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { missingHandoffNote } from '../../relay/handoff.mjs';
import { logEvent } from '../../run/events.mjs';
import { eventsPathOf, startJournal } from '../../run/journal.mjs';
import { connect } from '../../service/api.mjs';
import { steps } from '../../skill.mjs';
import { fakeGitHub } from '../support/fake-github.mjs';
import { fakeService } from '../support/fake-service.mjs';
import { HOUR_MS, makeRepo, put, touch } from './support.mjs';

let service;
let github;
let repos;
let context;
let journal;

beforeEach(async () => {
  process.env.CLAUDE_CODE_SESSION_ID = 'S2';
  service = await fakeService();
  github = fakeGitHub({ realGit: true });
  repos = makeRepo();
  mkdirSync(join(repos.root, '.git', 'autopilot'), { recursive: true });
  journal = startJournal(repos.root);
  put(join(repos.wt, 'ops-old', 'a.bin'), 1234);
  touch(join(repos.wt, 'ops-old'), HOUR_MS);
  context = { root: repos.root, stateDir: join(repos.root, '.autopilot'), service: connect({ url: service.url, token: service.token }), statuses: () => new Map() };
});

afterEach(async () => {
  delete process.env.CLAUDE_CODE_SESSION_ID;
  await service.close();
});

const leftover = () => join(repos.wt, 'ops-old');
const earlier = (...events) => events.forEach((event) => logEvent(repos.root, event, event === 'session_start' ? { session: 'S1' } : {}, journal));

test('TC-kit-clean-worktrees-04 start after a session that ended with its handoff removes the leftover and answers cleaned', async () => {
  earlier('session_start', 'handoff');

  const answer = await steps.start(context);

  assert.ok(!existsSync(leftover()));
  assert.deepEqual(answer.cleaned, { removed: [leftover()], freedBytes: 1234 });
  assert.equal(answer.cleanPending, undefined);
});

test('TC-kit-clean-worktrees-04 start after a session cut with the handoff missing named in the journal removes nothing and answers cleanPending', async () => {
  earlier('session_start');
  appendFileSync(journal, `\n${missingHandoffNote('S1')}\n`);

  const answer = await steps.start(context);

  assert.ok(existsSync(leftover()));
  assert.deepEqual(answer.handoffMissing, ['S1']);
  assert.deepEqual(answer.cleanPending, { listed: [{ path: leftover(), kind: 'folder', bytes: 1234 }], bytes: 1234 });
  assert.equal(answer.cleaned, undefined);
});

test('TC-kit-clean-worktrees-04 start after a session with a session_start and no handoff removes nothing and answers cleanPending', async () => {
  earlier('session_start');

  const answer = await steps.start(context);

  assert.ok(existsSync(leftover()));
  assert.equal(answer.cleanPending.listed[0].path, leftover());
  assert.equal(answer.cleanPending.bytes, 1234);
  assert.equal(answer.cleaned, undefined);
});

test('TC-kit-clean-worktrees-04 a first start with no earlier session removes nothing and answers neither', async () => {
  const answer = await steps.start(context);

  assert.ok(existsSync(leftover()));
  assert.equal(answer.cleaned, undefined);
  assert.equal(answer.cleanPending, undefined);
});

test('TC-kit-clean-worktrees-04 when git cannot list the worktrees start still answers ok and names cleanFailed', async () => {
  earlier('session_start', 'handoff');
  github.failing.add('git worktree list');

  const answer = await steps.start(context);

  assert.equal(answer.journal, journal);
  assert.match(answer.cleanFailed, /git worktree list failed/);
  assert.ok(existsSync(leftover()));
});

test('TC-kit-clean-worktrees-04 when the journal holds a record the session check cannot read start still answers ok and names cleanFailed', async () => {
  earlier('session_start', 'handoff');
  appendFileSync(eventsPathOf(journal), JSON.stringify(null) + String.fromCharCode(10));

  const answer = await steps.start(context);

  assert.equal(answer.journal, journal);
  assert.equal(typeof answer.cleanFailed, 'string');
  assert.ok(existsSync(leftover()));
});
