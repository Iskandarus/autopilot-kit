process.env.TZ = 'Asia/Tashkent';
import '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { resetAtText } from '../../parallel/graphql-limit/local-time.mjs';

test('TC-reset-times-local-03 a reset value that is not a date is shown as it is, and a half-hour zone shows its half hour', () => {
  assert.equal(resetAtText('soon'), 'soon');
  assert.equal(resetAtText('2026-10-18T14:00:00.000Z'), '2026-10-18 19:00 (2026-10-18T14:00:00.000Z)');
  process.env.TZ = 'Asia/Kolkata';
  try {
    assert.equal(resetAtText('2026-10-18T14:00:00.000Z'), '2026-10-18 19:30 (2026-10-18T14:00:00.000Z)');
  } finally {
    process.env.TZ = 'Asia/Tashkent';
  }
});
