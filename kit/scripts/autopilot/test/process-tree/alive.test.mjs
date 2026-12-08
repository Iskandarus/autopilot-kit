import assert from 'node:assert/strict';
import { test } from 'node:test';
import { alive } from '../../process-tree/end.mjs';

function probing(code) {
  const real = process.kill;
  process.kill = () => {
    if (!code) return true;
    throw Object.assign(new Error(code), { code });
  };
  return () => {
    process.kill = real;
  };
}

for (const [code, answer] of [[null, true], ['ESRCH', false], ['EPERM', true], ['EINVAL', true], ['EACCES', true]]) {
  test(`TC-process-alive a probe that ${code ? `fails with ${code}` : 'succeeds'} says ${answer ? 'alive' : 'gone'}`, () => {
    const restore = probing(code);
    try {
      assert.equal(alive(4242), answer);
    } finally {
      restore();
    }
  });
}
