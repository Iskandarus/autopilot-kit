import { LINK, world } from './support.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { waitsOf } from '../../../parallel/waits/lines.mjs';
import { readState } from '../../../parallel/waits/state.mjs';

const NOW = Date.parse('2026-12-30T09:00:00Z');

test('only an address after Blocked by: and a line in the first column make a wait', () => {
  const body = [`Blocked by: ${LINK}`, `* Blocked by: ${LINK}/`, `Blocked by: ${'#'}12`, 'Blocked by: the types', `  Blocked by: ${LINK}`, `blocked by: ${LINK}`, `Was blocked by: ${LINK}`, 'Blocked until: 2026-12-31T07:00:00+02:00'].join('\r\n');

  assert.deepEqual(waitsOf(body).map(({ kind, at, mark }) => [kind, at, mark]), [['by', 0, ''], ['by', 1, '* '], ['until', 7, '']]);
});

test('the state of a wait that is no GitHub issue or no zoned moment is unknown, a moment that came is done', () => {
  const { context } = world();
  const body = ['Blocked by: https://example.org/T-1', 'Blocked until: 2026-12-31T07:00:00', 'Blocked until: someday', 'Blocked until: 2026-12-30T11:00:00+02:00', 'Blocked until: 2026-12-30T09:00:01Z'].join('\n');

  assert.deepEqual(waitsOf(body).map((wait) => readState(context.root, wait, NOW).state), ['unknown', 'unknown', 'unknown', 'done', 'open']);
});
