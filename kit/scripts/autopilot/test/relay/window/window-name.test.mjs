import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { config, useConfig } from '../../../config/active.mjs';
import { windowName } from '../../../relay/session/interactive.mjs';

const ID = '452a3ac6-0000-4000-8000-000000000000';

let previous = null;

afterEach(() => {
  if (previous) useConfig(previous);
  previous = null;
});

test('TC-kit-neutral-text-05 the window and session name is the last segment of repository, relay, number, kind and 8 characters of the id', () => {
  previous = useConfig({ ...config(), repository: 'example-owner/example-project' });

  assert.equal(windowName({ number: 2, kind: 'continue', id: ID }), 'example-project relay 2 continue 452a3ac6');
});

test('TC-kit-neutral-text-05 another repository gives another name', () => {
  previous = useConfig({ ...config(), repository: 'example-owner/other-name' });

  assert.equal(windowName({ number: 1, kind: 'start', id: ID }), 'other-name relay 1 start 452a3ac6');
});
