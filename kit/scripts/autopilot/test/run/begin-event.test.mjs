import { mainFolder, worktreeFolder } from '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { afterEach, beforeEach, test } from 'node:test';
import { runFolder } from '../../run/journal.mjs';
import { connect } from '../../service/api.mjs';
import { steps } from '../../skill.mjs';
import { fakeGitHub } from '../support/fake-github.mjs';
import { fakeService } from '../support/fake-service.mjs';

const ISSUE = 293;
const BRANCH = 'ops/demo-task';

let service;
let context;

beforeEach(async () => {
  service = await fakeService({ rows: [{ issue: ISSUE, title: 'Demo', status: 'todo' }] });
  fakeGitHub({ issues: { [ISSUE]: { state: 'OPEN', labels: [] } }, board: { [ISSUE]: 'Todo' } });
  context = { ...mainFolder(), service: connect({ url: service.url, token: service.token }) };
});

afterEach(() => service.close());

const begun = (events) => readFileSync(events, 'utf8').trim().split('\n').map((line) => JSON.parse(line)).filter(({ event }) => event === 'begin');

test('TC-analyze-by-worktree-01 begin on a new worktree logs one begin event with the issue, the branch and the worktree path', async () => {
  const { events } = await steps.start(context);

  const result = await steps.begin(context, [String(ISSUE), BRANCH]);

  assert.equal(result.ok, true);
  assert.equal(result.created, true);
  const lines = begun(events);
  assert.equal(lines.length, 1);
  assert.deepEqual({ ...lines[0], ts: undefined }, { event: 'begin', issue: ISSUE, branch: BRANCH, worktree: result.path, ts: undefined });
});

test('TC-analyze-by-worktree-01 begin on an existing worktree still logs, and the result says it was not created', async () => {
  const { events } = await steps.start(context);
  const path = worktreeFolder(context.root, BRANCH);

  const result = await steps.begin(context, [String(ISSUE), BRANCH]);

  assert.equal(result.created, false);
  assert.equal(result.path, path);
  assert.deepEqual(begun(events).map(({ issue, branch, worktree }) => ({ issue, branch, worktree })), [{ issue: ISSUE, branch: BRANCH, worktree: path }]);
});

test('TC-analyze-by-worktree-01 begin with no open journal answers ok and logs nothing', async () => {
  const result = await steps.begin(context, [String(ISSUE), BRANCH]);

  assert.equal(result.ok, true);
  assert.equal(result.created, true);
  assert.equal(existsSync(runFolder(context.root)), false);
});
