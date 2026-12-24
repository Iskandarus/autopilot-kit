import { runNext, task } from './support.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validConfig } from '../../../config/load.mjs';
import { sandboxConfig } from '../../config/support.mjs';

const FREE = 'nothing stands in its way';
const CASES_FIRST = `${FREE}; it is small, so its author writes the cases first`;
const THREE = ['app/a.dart', 'app/b.dart', 'app/c.dart'];

test('TC-next-action-01 a reopened and a Todo row with a role, a slug and cases are begun by their role', async () => {
  const { result, actions } = await runNext({ issues: { 8001: task(8001), 8009: task(8009, {}, ['reopened']) } });

  assert.deepEqual(result.reopened.map(({ issue }) => issue), [8009]);
  assert.deepEqual(result.places, { atOnce: 3, source: 'configuration', held: 0, free: 3 });
  assert.deepEqual(actions, { 8009: { name: 'begin', by: 'core', reason: FREE }, 8001: { name: 'begin', by: 'core', reason: FREE } });
});

test('TC-next-action-01 a row with no cases goes to the test-designer, and to its role when it is small', async () => {
  const { actions } = await runNext({ issues: { 8002: task(8002, { cases: null, files: THREE }), 8003: task(8003, { cases: null }) } });

  assert.deepEqual(actions, {
    8002: { name: 'design', by: 'test-designer', reason: 'it has no test cases and is not small' },
    8003: { name: 'begin', by: 'core', reason: CASES_FIRST },
  });
  for (const { reason } of Object.values(actions)) assert.doesNotMatch(reason, /\n/);
});

const SIZES = [
  ['two files are small', { files: THREE.slice(0, 2) }, 'begin'],
  ['a folder is not small', { files: ['app/lib/'] }, 'design'],
  ['two files and one at the root are not small', { files: ['app/a.dart', 'app/b.dart', 'README.md'] }, 'design'],
  ['three files with Suggested model Haiku are small', { files: THREE, model: 'Haiku' }, 'begin'],
];

for (const [name, parts, expected] of SIZES) {
  test(`a task with no cases: ${name}`, async () => {
    const { actions } = await runNext({ issues: { 8001: task(8001, { cases: null, ...parts }) } });
    assert.equal(actions[8001].name, expected);
  });
}

test('a task with cases and no Slug line, or the one of the template, goes to the test-designer, and a small one has the line written first', async () => {
  const { actions } = await runNext({
    atOnce: 5,
    issues: { 8001: task(8001, { slug: null, files: THREE }), 8002: task(8002, { slug: '`<slug>` (branch `<role>/<slug>`)', files: THREE }), 8003: task(8003, { slug: null }), 8004: task(8004, { slug: '`pause` (branch `core/pause`)', files: ['app/x/'] }) },
  });

  assert.deepEqual(actions[8001], { name: 'design', by: 'test-designer', reason: 'it has no Slug line and is not small' });
  assert.equal(actions[8002].name, 'design');
  assert.equal(actions[8003].reason, `${FREE}; write its Slug line first`);
  assert.equal(actions[8004].reason, FREE);
});

const ROLE_CASES = [
  ['no Role line and files of one role', { role: null, files: ['docs/a.md'] }, { name: 'begin', by: 'docs' }],
  ['a Role line over the folders of its files', { role: 'docs', files: ['app/a.dart'] }, { name: 'begin', by: 'docs' }],
  ['a Role line that names no role', { role: 'design' }, { name: 'lead', by: 'lead' }],
  ['no Role line and a path of no role', { role: null, files: ['app/a.dart', 'tools/b.mjs'] }, { name: 'lead', by: 'lead' }],
  ['no Role line and files of two roles', { role: null, files: ['app/a.dart', 'docs/b.md'] }, { name: 'lead', by: 'lead' }],
];

for (const [name, parts, expected] of ROLE_CASES) {
  test(`the role of a task: ${name} -> ${expected.name}, ${expected.by}`, async () => {
    const { actions } = await runNext({ issues: { 8001: task(8001, parts) } });
    const { reason, ...action } = actions[8001];
    assert.deepEqual(action, expected);
    assert.ok(reason.length > 0);
  });
}

test('TC-next-action-05 flow.next is off unless it is true, and another value is refused with its field named', () => {
  const load = (flow) => validConfig({ ...sandboxConfig(), flow });
  assert.equal(validConfig(sandboxConfig()).flow.next, false);
  assert.deepEqual(load({ next: true }).flow, { review: false, next: true });
  assert.throws(() => load({ next: 1 }), { message: 'autopilot.config.json: flow.next must be true or false.' });
});

test('TC-next-action-01 each action has exactly name, by and reason', async () => {
  const { actions } = await runNext({ issues: { 8009: task(8009, {}, ['reopened']) } });
  assert.deepEqual(Object.keys(actions[8009]), ['name', 'by', 'reason']);
});
