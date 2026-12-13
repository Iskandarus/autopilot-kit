import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compareReleases, parseRelease } from '../../newer-kit/release.mjs';

test('TC-dotted-releases-01 a tag of one, two or three numbers is a release and a part left out is 0', () => {
  assert.deepEqual(parseRelease('v12'), [12, 0, 0]);
  assert.deepEqual(parseRelease('v12.1'), [12, 1, 0]);
  assert.deepEqual(parseRelease('v12.10.3'), [12, 10, 3]);
});

test('TC-dotted-releases-02 any other text is no release', () => {
  for (const tag of ['nightly', 'v12-rc', 'v12.1-rc', 'v12.', 'v12.1.2.3', '12.1', 'v', 'v.1', 'v12..1', '', null, undefined]) assert.equal(parseRelease(tag), null, String(tag));
});

test('TC-dotted-releases-01 releases are compared part by part as numbers', () => {
  const ordered = ['v12', 'v12.0.1', 'v12.1', 'v12.10', 'v13'];
  for (const [index, older] of ordered.entries()) {
    for (const newer of ordered.slice(index + 1)) {
      assert.ok(compareReleases(older, newer) < 0, `${older} < ${newer}`);
      assert.ok(compareReleases(newer, older) > 0, `${newer} > ${older}`);
    }
  }
  assert.ok(compareReleases('v12.9', 'v12.10') < 0);
});

test('TC-dotted-releases-02 one release written in another form compares equal and a non-release compares to nothing', () => {
  assert.equal(compareReleases('v12', 'v12.0.0'), 0);
  assert.equal(compareReleases('v12.0', 'v12'), 0);
  assert.equal(compareReleases('v12', 'v12-rc'), null);
  assert.equal(compareReleases(null, 'v12'), null);
});
