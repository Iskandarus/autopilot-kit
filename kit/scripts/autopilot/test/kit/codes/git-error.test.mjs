import assert from 'node:assert/strict';
import { test } from 'node:test';
import { gitFailure } from '../../../kit/git.mjs';

const REFUSED = 'fatal: Could not read from remote repository.';
const HINT = ['Please make sure you have the correct access rights', 'and the repository exists.'];

const failures = [
  { name: 'an error before the closing hint of git', stderr: ["fatal: 'kit.git' does not appear to be a git repository", REFUSED, '', ...HINT], says: `fatal: 'kit.git' does not appear to be a git repository ${REFUSED} ${HINT[0]}` },
  { name: 'the line of ssh behind the error', stderr: ['ssh: Could not resolve hostname kit', REFUSED, '', ...HINT], says: `${REFUSED} ssh: Could not resolve hostname kit ${HINT[0]}` },
  { name: 'the last of many errors', stderr: ['error: one', 'error: two', 'error: three', 'fatal: four'], says: 'error: two error: three fatal: four' },
  { name: 'one error', stderr: ['fatal: bad object'], says: 'fatal: bad object' },
  { name: 'the last lines when none is an error', stderr: ['one', 'two', 'three', 'four'], says: 'two three four' },
];

for (const { name, stderr, says } of failures) {
  test(`the text of a failed git call holds ${name}`, () => {
    assert.equal(gitFailure(['fetch', '-q'], { stderr: stderr.join('\n') }), `git fetch failed: ${says}`);
  });
}
