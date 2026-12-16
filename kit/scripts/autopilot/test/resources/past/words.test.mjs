import assert from 'node:assert/strict';
import { test } from 'node:test';
import { partsOf } from '../../../resources/past/words.mjs';

const CASES = [
  { text: 'cd api && pytest -q', parts: [['cd', 'api'], ['pytest', '-q']] },
  { text: 'a || b; c | d & e', parts: [['a'], ['b'], ['c'], ['d'], ['e']] },
  { text: 'a\nb\r\nc', parts: [['a'], ['b'], ['c']] },
  { text: 'git commit -m "x && pytest -q; y"', parts: [['git', 'commit', '-m', 'x && pytest -q; y']] },
  { text: "echo 'a | b'", parts: [['echo', 'a | b']] },
  { text: '"pytest" -q', parts: [['pytest', '-q']] },
  { text: 'pytest -q 2>&1 | tail -20', parts: [['pytest', '-q'], ['tail', '-20']] },
  { text: 'pytest -q > out.log 2> err.log', parts: [['pytest', '-q']] },
  { text: 'pytest -q >>out.log', parts: [['pytest', '-q']] },
  { text: '(cd api && pytest -q)', parts: [['cd', 'api'], ['pytest', '-q']] },
  { text: 'pytest -q # a comment', parts: [['pytest', '-q']] },
  { text: '# pytest -q\nls', parts: [['ls']] },
  { text: "git commit -F - <<'EOF'\nTitle\n\npytest -q\nEOF\nls", parts: [['git', 'commit', '-F', '-'], ['ls']] },
  { text: 'cat <<-END | wc\n\tpytest -q\n\tEND\npytest -q', parts: [['cat'], ['wc'], ['pytest', '-q']] },
  { text: 'pytest \\\n  -q', parts: [['pytest', '-q']] },
  { text: 'echo a\\;b', parts: [['echo', 'a;b']] },
  { text: 'echo "a \\" b"', parts: [['echo', 'a " b']] },
  { text: 'echo "unclosed', parts: [['echo', 'unclosed']] },
];

for (const { text, parts } of CASES) {
  test(`the Bash text ${JSON.stringify(text)} splits into its parts and words`, () => {
    assert.deepEqual(partsOf(text), parts);
  });
}

test('PowerShell escapes with the backtick and keeps a backslash as it is', () => {
  assert.deepEqual(partsOf('cd C:\\work\\api; pytest -q', '`'), [['cd', 'C:\\work\\api'], ['pytest', '-q']]);
  assert.deepEqual(partsOf('echo "a `" b" `; pytest -q', '`'), [['echo', 'a " b', ';', 'pytest', '-q']]);
});
