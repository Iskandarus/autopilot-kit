import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { heldFile } from '../../../parallel/fields/held-values.mjs';
import { steps } from '../../../skill.mjs';
import { OLD_AGENTS, STATUSES, apiBack, arrange, closeService, heldGone } from './arrange.mjs';

const ROW_IN_TEST = [{ issue: 3, title: 'In test', status: 'test' }];
const REST_LIMIT = 'gh: API rate limit exceeded for user ID 1. (HTTP 403)';

afterEach(() => closeService());

test('TC-ready-for-test-status-08 next finishes a cut with no second start, rewrites nothing and then reads the board again', async () => {
  const { github, context } = await arrange('Status', { rows: ROW_IN_TEST });
  github.options.agent = [...OLD_AGENTS];
  github.refuseRestoresFrom = 1;
  await steps.start(context);
  apiBack(github);

  const lists = await steps.next(context);

  assert.deepEqual(Object.fromEntries(github.board), Object.fromEntries(Object.entries(STATUSES).map(([number, name]) => [Number(number), name])));
  assert.equal(lists.valuesLeft, undefined);
  assert.equal(heldGone(context, 'Status'), true);
  assert.deepEqual(github.rewrites.map((rewrite) => rewrite.field), ['Status']);
  assert.ok(github.rowsReads > 0);
  assert.deepEqual(lists.inFlight.map((row) => [row.issue, row.status]), [[3, 'In test']]);
});

test('TC-ready-for-test-status-08 next during a cut that also refuses the issues answers ok false with the reason and what is left, and rewrites nothing', async () => {
  const { github, context } = await arrange('Status', { rows: ROW_IN_TEST });
  github.refuseRestoresFrom = 1;
  await steps.start(context);
  github.restRefusal = REST_LIMIT;

  const lists = await steps.next(context);

  assert.equal(lists.ok, false);
  assert.match(lists.reason, /rate limit/);
  assert.deepEqual(lists.valuesLeft, [{ field: 'Status', left: 5, file: heldFile(context.root, 'Status') }]);
  assert.equal(lists.inFlight, undefined);
  assert.equal(github.board.get(3), '');
  assert.equal(github.rewrites.length, 1);
});

test('TC-ready-for-test-status-08 next during a cut still hands over the owner notes it has taken', async () => {
  const { github, service, context } = await arrange('Status', { rows: ROW_IN_TEST });
  github.refuseRestoresFrom = 1;
  await steps.start(context);
  github.restRefusal = REST_LIMIT;
  service.addEvent('note', { data: { text: 'go on' } });

  const lists = await steps.next(context);

  assert.equal(lists.ok, false);
  assert.deepEqual(lists.notes.map(({ text }) => text), ['go on']);
});

test('TC-ready-for-test-status-08 next whose issue reads fail with no values waiting answers ok false with no valuesLeft', async () => {
  const { github, context } = await arrange('Status', { rows: ROW_IN_TEST });
  github.limitOut = true;
  github.restRefusal = REST_LIMIT;

  const lists = await steps.next(context);

  assert.equal(lists.ok, false);
  assert.match(lists.reason, /rate limit/);
  assert.equal(lists.valuesLeft, undefined);
});

test('TC-ready-for-test-status-08 a next whose writes a read does not show carries what is left', async () => {
  const { github, context } = await arrange('Agent', { rows: ROW_IN_TEST });
  github.refuseRestoresFrom = 1;
  await steps.start(context);
  apiBack(github);
  github.writesLost = true;

  const lists = await steps.next(context);

  assert.deepEqual(lists.valuesLeft, [{ field: 'Agent', left: 5, file: heldFile(context.root, 'Agent') }]);
  assert.match(lists.warning, /does not show these values in place/);
});
