import '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { steps } from '../../skill.mjs';
import { fakeGitHub } from '../support/fake-github.mjs';
import { fakeService } from '../support/fake-service.mjs';
import { BRANCH, ISSUE, PR, contextOf } from './support.mjs';

const OTHER = 43;
const BOT_ROUTE = /^\S+ \/api\/(cards|questions|notices|files|reports)\b/;

let service;

afterEach(() => service.close());

test('TC-solo-no-bot-03 a chat alone takes a task from begin to done-here, and opens another in a worktree, without one request to the bot', async () => {
  service = await fakeService({ rows: [{ issue: ISSUE, title: 'Demo', status: 'todo' }, { issue: OTHER, title: 'Other', status: 'todo' }] });
  const github = fakeGitHub({
    board: { [ISSUE]: 'Todo', [OTHER]: 'Todo' },
    failing: ['git rev-parse --verify'],
    pulls: { [PR]: { branch: BRANCH, files: ['scripts/x.mjs'] }, [BRANCH]: { number: PR, closes: [ISSUE], state: 'OPEN' } },
  });
  const context = contextOf(service);

  const results = [];
  results.push(await steps.begin(context, [String(ISSUE), BRANCH, '--here']));
  results.push(await steps.status(context, [String(ISSUE), 'review']));
  results.push(await steps.ready(context, [String(ISSUE), String(PR), '--solo']));
  github.pulls[BRANCH].state = 'MERGED';
  github.issues[ISSUE].state = 'CLOSED';
  results.push(await steps['done-here'](context));
  results.push(await steps.begin(context, [String(OTHER), 'docs/demo-other']));

  assert.deepEqual(results.map(({ ok }) => ok), [true, true, true, true, true]);
  assert.equal(github.board.get(ISSUE), 'Done');
  assert.equal(github.board.get(OTHER), 'In progress');
  assert.ok(service.state.requests.some((request) => request.includes('/api/roadmap')));
  assert.deepEqual(service.state.requests.filter((request) => BOT_ROUTE.test(request)), []);
});
