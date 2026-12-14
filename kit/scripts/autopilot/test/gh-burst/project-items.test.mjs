import '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { isRepeatable } from '../../gh-burst/refusal.mjs';
import { run } from '../../shell.mjs';
import { answering, arrange, refusing } from './support.mjs';

let restore = () => {};

afterEach(() => restore());

const PATCH = (path) => ['api', '--method', 'PATCH', path, '--input', '-'];

for (const kind of ['users', 'orgs']) {
  test(`a PATCH of a project item under ${kind} is the same on a repeat and is retried on a burst`, () => {
    assert.equal(isRepeatable(PATCH(`${kind}/example-owner/projectsV2/1/items/507012`), '{"fields":[]}'), true);
    const world = arrange([refusing('was submitted too quickly'), answering('{}')]);
    restore = world.restore;

    const result = run('gh', PATCH(`${kind}/example-owner/projectsV2/1/items/507012`), { input: '{"fields":[]}' });

    assert.equal(result.ok, true);
    assert.equal(world.calls.length, 2);
    assert.deepEqual(world.pauses, [60000]);
  });
}

for (const args of [
  PATCH('repos/o/r/issues/5'),
  PATCH('users/example-owner/projectsV2/1'),
  PATCH('users/example-owner/projectsV2/1/items/507012/archive'),
  ['api', '--method', 'DELETE', 'users/example-owner/projectsV2/1/items/507012'],
  ['api', '--method', 'POST', 'users/example-owner/projectsV2/1/items', '--input', '-'],
]) {
  test(`a call that is not the PATCH of one project item is not retried (${args.slice(1, 4).join(' ')})`, () => {
    assert.equal(isRepeatable(args, '{}'), false);
    const world = arrange([refusing('was submitted too quickly'), answering('{}')]);
    restore = world.restore;

    const result = run('gh', args, { input: '{}' });

    assert.equal(result.ok, false);
    assert.equal(world.calls.length, 1);
  });
}
