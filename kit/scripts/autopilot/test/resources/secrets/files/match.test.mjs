import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { secretFileMatcher } from '../../../../resources/secrets/files.mjs';

const MODULE = new URL('../../../../resources/secrets/files.mjs', import.meta.url).href;
const LIMIT_MS = 10_000;
const MATCH_ALL = `
  import { readFileSync } from 'node:fs';
  import { secretFileMatcher } from ${JSON.stringify(MODULE)};
  const { entries, paths } = JSON.parse(readFileSync(0, 'utf8'));
  const names = secretFileMatcher(entries);
  process.stdout.write(JSON.stringify(paths.filter((path) => names(Buffer.from(path, 'utf8').toString('latin1')))));
`;

/** The paths of `paths` that `entries` name, matched in a process of its own that is ended at the limit. */
function keptWithinLimit(entries, paths) {
  const { status, signal, stdout, stderr, error } = spawnSync(process.execPath, ['--input-type=module', '--eval', MATCH_ALL], {
    input: JSON.stringify({ entries, paths }), encoding: 'utf8', timeout: LIMIT_MS, killSignal: 'SIGKILL', windowsHide: true, maxBuffer: 1 << 26,
  });
  assert.equal(error?.code ?? signal ?? status, 0, `the match did not end well within ${LIMIT_MS} ms: ${stderr}`);
  return JSON.parse(stdout);
}

const letterAt = (index) => String.fromCodePoint(0x430 + (index % 32));
const cyrillicName = (at) => Array.from({ length: 40 }, (_, index) => letterAt(index * at + Math.floor(at / 32))).join('');

const NAMES = Array.from({ length: 300 }, (_, at) => cyrillicName(at));
const LONG = 'a'.repeat(200);
const DEEP = 'd/'.repeat(100);
const UNNAMED = [...NAMES, LONG, ...['u', 'v', 'w', 'y', 'z'].map((name) => `${DEEP}${name}.pem`)];

const ENTRIES = {
  [`**/${'?'.repeat(40)}.key`]: [`${NAMES[1]}.key`, `d/${NAMES[2]}.key/s`],
  '*a*a*a*a*a*b': [`${LONG}b`],
  '*/*/*/*/*/*/x.pem': [`${DEEP}x.pem`],
};

for (const [entry, named] of Object.entries(ENTRIES)) {
  test(`TC-secret-pattern-folders-10 many wildcards in one entry end within the limit: ${entry}`, () => {
    assert.deepEqual(keptWithinLimit([entry], [...UNNAMED, ...named]), named);
  });
}

test('TC-secret-pattern-folders-10 the entries together end within the limit and keep back only what they name', () => {
  const named = Object.values(ENTRIES).flat();

  assert.deepEqual(keptWithinLimit(Object.keys(ENTRIES), [...UNNAMED, ...named]), named);
});

const bytesOf = (text) => Buffer.from(text, 'utf8').toString('latin1');

const ZHE = bytesOf('\u0436');
const EURO = bytesOf('\u20ac');

const READINGS = [
  ['?', [ZHE, EURO, 'a', '\n', '\x80', '\xff', 'a/s'], ['ab', `${ZHE}a`]],
  ['??', [ZHE, EURO, 'ab', `a${ZHE}`], ['a', `${ZHE}ab`]],
  ['???', [EURO, `${ZHE}a`], [ZHE, 'ab']],
  ['k?z', ['k\nz', `k${EURO}z`, 'K/Z', 'k\x80z'], ['kz', 'k\n\nz']],
  ['*.pem', ['a\nb.pem', '\xff.PEM', '.pem', 'd/k.pem/s'], ['a.pem\n', 'apem']],
  ['[!a]z', ['bz', `${EURO}z`, '[!A]z', 'az'], ['z', 'bbz']],
  ['[\u0436]', [ZHE, EURO, '[\xd0\xb6]'], ['a', `${ZHE}${ZHE}`]],
  ['[Z-_]', ['z', 'Z', '^', '[z-_]'], ['y', '-', ZHE]],
  ['**/a/**/b', ['a/b', 'x/A/y/b/s'], ['ab', 'xa/b', 'a/xb']],
  ['\u0436', [ZHE, `${ZHE}/s`], ['\xf0\xb6', bytesOf('\u0416')]],
];

for (const [entry, named, unnamed] of READINGS) {
  test(`the entry ${entry} names exactly the paths it reads as`, () => {
    const names = secretFileMatcher([entry]);

    assert.deepEqual([...named, ...unnamed].filter(names), named);
  });
}

test('an entry names its files beside entries that share no text with them', () => {
  const names = secretFileMatcher(['keys', '??', '*.pem']);

  assert.deepEqual(['keys/s', 'ab', 'd/k.pem', 'key', 'abc'].filter(names), ['keys/s', 'ab', 'd/k.pem']);
});
