import { inProgress, runNext, task } from '../support.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';

const nextWith = (mine, theirs) => runNext({ issues: { 8001: task(8001, { files: mine }), 8010: inProgress(8010, { files: theirs }) } });

test('a file at the root shared with a task in flight is a wait, and the marks of the row stay as they were', async () => {
  const files = (own) => ['pubspec.yaml', own];
  const { result, actions } = await nextWith(files('app/a.dart'), files('app/b.dart'));
  assert.deepEqual(actions[8001], { name: 'wait', by: null, reason: 'shares pubspec.yaml with 8010, in flight' });
  assert.deepEqual(result.todo[0].overlaps, []);
});

test('a file at the root shared with a row that begins is a wait', async () => {
  const { actions } = await runNext({ issues: { 8001: task(8001, { files: ['Makefile', 'app/a.dart'] }), 8002: task(8002, { files: ['Makefile', 'app/b.dart'] }) } });
  assert.equal(actions[8001].name, 'begin');
  assert.deepEqual(actions[8002], { name: 'wait', by: null, reason: 'shares Makefile with 8001, which begins first' });
});

test('a task that names only a file at the root is begun', async () => {
  assert.equal((await nextWith(['README.md'], ['app/b.dart'])).actions[8001].name, 'begin');
});

test('the reason names the path of the row and never the one of the other task', async () => {
  const { result, actions } = await nextWith(['app/lib/'], ['app/lib/theirs.dart']);
  assert.equal(actions[8001].reason, 'shares app/lib/ with 8010, in flight');
  assert.deepEqual(result.todo[0].overlaps, [{ issue: 8010, files: ['app/lib/theirs.dart'] }]);
});

const MEETING = [
  ['app/lib', 'app/lib/x.dart'],
  ['app/lib/x.dart', 'app/lib'],
  ['app/**/*.dart', 'app/lib/x.dart'],
  ['app/lib/x.dart', '**/*.dart'],
  ['app\\lib\\x.dart', 'app/lib/x.dart'],
];

for (const [mine, theirs] of MEETING) {
  test(`${mine} meets ${theirs} in flight`, async () => {
    assert.equal((await nextWith([mine], [theirs])).actions[8001].name, 'wait');
  });
}

test('two names of which one only starts like the other do not meet', async () => {
  assert.equal((await nextWith(['app/lib'], ['app/library/x.dart'])).actions[8001].name, 'begin');
});
