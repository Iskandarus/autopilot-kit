import { inProgress, runNext, task } from '../support.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';

async function actionOf(parts, change = (body) => body) {
  const issue = task(8001, parts);
  return (await runNext({ issues: { 8001: { ...issue, body: change(issue.body) } } })).actions[8001];
}

const before = (line) => (body) => `${line}\n${body}`;

const ODD_ROLES = ['**Role:** docs', '- Role: docs', ' Role: docs', 'role: docs', '`Role: docs`', '**Role**: docs', '| Role | docs |', '## Role'];

for (const line of ODD_ROLES) {
  test(`TC-next-action-07 the line "${line}" over files of app/ gives the Lead the row and names it`, async () => {
    const { name, by, reason } = await actionOf({ role: null, files: ['app/a.dart'] }, before(line));
    assert.deepEqual([name, by], ['lead', 'lead']);
    assert.ok(reason.endsWith(line.trim()), reason);
  });
}

const ODD_SLUGS = ['**Slug:** pause', '- Slug: pause', 'slug: pause'];

for (const line of ODD_SLUGS) {
  test(`the line "${line}" gives the Lead the row and names it, of a small task too`, async () => {
    const { name, reason } = await actionOf({ slug: null }, before(line));
    assert.equal(name, 'lead');
    assert.ok(reason.endsWith(line), reason);
  });
}

test('a Slug line whose value is no slug goes to the Lead and a Role line that names no role is shown', async () => {
  assert.deepEqual(await actionOf({ slug: 'Pause It' }), { name: 'lead', by: 'lead', reason: 'its Slug line has another form than `Slug: <slug>`: Slug: Pause It' });
  assert.match((await actionOf({ role: 'design' })).reason, /Role: design$/);
});

test('a line in the form of the kit is read whatever other line names the Role, and prose on roles names none', async () => {
  assert.equal((await actionOf({ role: 'core' }, before('- Role: docs'))).by, 'core');
  assert.equal((await actionOf({ role: null, files: ['docs/a.md'] }, before('Roles: see the docs. The role of it: none.'))).by, 'docs');
  assert.equal((await actionOf({ role: null, files: ['docs/a.md'] }, before('```\n- Role: core\n```'))).by, 'docs');
});

test('TC-next-action-07 no Role line and the files app/a.dart and README.md gives the Lead the row and names README.md', async () => {
  assert.deepEqual(await actionOf({ role: null, files: ['app/a.dart', 'README.md'] }), { name: 'lead', by: 'lead', reason: 'no role fits: README.md is in the folders of no role' });
  assert.match((await actionOf({ role: null, files: ['app/a.dart', 'LICENSE'] })).reason, /LICENSE/);
  assert.deepEqual(await actionOf({ role: null, files: ['app/a.dart', '*.md'] }), { name: 'lead', by: 'lead', reason: 'no role fits: *.md is in the folders of no role' });
});

test('TC-next-action-07 a task in flight with no Files / modules, or none that names a file, gives the Lead the row and names the task', async () => {
  for (const files of [null, ['PauseButton']]) {
    const { actions } = await runNext({ issues: { 8001: task(8001), 8010: inProgress(8010, { files }) } });
    assert.deepEqual([actions[8001].name, actions[8001].by], ['lead', 'lead']);
    assert.match(actions[8001].reason, /8010, in flight, is not known/);
  }
});

test('one criterion with a child in a plain sentence leaves the row free, and one on the child issues does not', async () => {
  assert.equal((await actionOf({ doneWhen: '- The child process ends with its parent.' })).name, 'begin');
  assert.equal((await actionOf({ doneWhen: '- Children under 13 see no ads.' })).name, 'begin');
  assert.equal((await actionOf({ doneWhen: '- [ ] All child issues are closed' })).name, 'lead');
  assert.equal((await actionOf({ doneWhen: '- All children are closed' })).name, 'lead');
});
