import { runNext, task } from '../support.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';

const NOT_SMALL = [['app/lib'], ['app'], ['app/*.dart'], ['app/lib/**'], ['app/{a,b}.dart'], ['app/.config'], ['app/a.dart', 'app/lib']];

for (const files of NOT_SMALL) {
  test(`a task with no cases that names ${files.join(' and ')} is not small`, async () => {
    const { actions } = await runNext({ issues: { 8001: task(8001, { cases: null, files: ['app/x.dart', ...files].slice(-2) }) } });
    assert.deepEqual([actions[8001].name, actions[8001].by], ['design', 'test-designer']);
  });
}

test('a folder or a glob is not small with Suggested model Haiku either, and a name with no path in it does not count there', async () => {
  const nameFor = async (files) => (await runNext({ issues: { 8001: task(8001, { cases: null, model: 'Haiku', files }) } })).actions[8001].name;
  assert.equal(await nameFor(['app/lib/']), 'design');
  assert.equal(await nameFor(['app/*.dart']), 'design');
  assert.equal(await nameFor(['app/a.dart', '*.md']), 'design');
  assert.equal(await nameFor(['app/a.dart', '{a,b}.md']), 'design');
  assert.equal(await nameFor(['app/...']), 'design');
  assert.equal(await nameFor(['app/a.dart', 'PauseButton']), 'begin');
});
