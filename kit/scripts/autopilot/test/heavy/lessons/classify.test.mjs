import '../../support/temp.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { classify } from '../../../heavy/lessons/classify.mjs';

const failed = (status, text = '', more = {}) => ({ ok: false, status, stdout: '', stderr: text, ...more });

test('TC-method-lessons-02 each method failure is told by its kind', () => {
  const examples = [
    [failed(127, 'flutter: command not found'), 'missing-tool'],
    [failed(1, "'flutter' is not recognized as an internal or external command"), 'missing-tool'],
    [failed(128, "Unable to create 'D:/r/.git/index.lock': File exists."), 'leftover'],
    [{ ok: true, status: 0, stdout: '', stderr: '', leftovers: ['x.tmp'] }, 'leftover'],
    [failed(2, "error: unknown option '--platfrom'"), 'broken-argument'],
    [failed(null), 'killed'],
    [failed(143), 'killed'],
    [failed(null, '', { stopped: true }), null],
  ];
  for (const [result, kind] of examples) assert.equal(classify(result), kind, JSON.stringify(result));
});

test('a timeout, a spawn error, the stop code and the other phrases follow the table', () => {
  assert.equal(classify(failed(null, '', { timedOut: true })), 'timeout');
  assert.equal(classify(failed(null, '', { error: { code: 'ENOENT' } })), 'missing-tool');
  assert.equal(classify(failed(9009)), 'missing-tool');
  assert.equal(classify(failed(130)), null);
  assert.equal(classify(failed(1, 'EBUSY: resource busy')), 'leftover');
  assert.equal(classify(failed(64, 'Could not find an option named "x"')), 'broken-argument');
  assert.equal(classify(failed(137)), 'killed');
});

test('TC-method-lessons-03 a test failure or a pass has no kind', () => {
  assert.equal(classify(failed(1, '3 tests failed')), null);
  assert.equal(classify(failed(1, 'Usage: expected 2 arguments')), null);
  assert.equal(classify(failed(2, 'something broke')), null);
  assert.equal(classify({ ok: true, status: 0, stdout: 'ok', stderr: '' }), null);
});

test('a passing run is judged by its leftovers only, whatever its output says', () => {
  const output = 'TC-machine-load-05 the first rmSync fails with EBUSY\nsh: x: command not found\nunknown option';
  assert.equal(classify({ ok: true, status: 0, stdout: output, stderr: output }), null);
  assert.equal(classify({ ok: true, status: 2, stdout: output, stderr: '' }), null);
  assert.equal(classify({ ok: true, status: 0, stdout: output, leftovers: ['x.tmp'] }), 'leftover');
});
