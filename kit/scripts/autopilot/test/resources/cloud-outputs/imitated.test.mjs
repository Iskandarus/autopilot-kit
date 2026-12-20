import { TEMP } from '../../support/temp.mjs';
import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readdirSync, renameSync, symlinkSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { afterEach, test } from 'node:test';
import { git, restoreRunner } from '../../checks/remote/support.mjs';
import { writeFiles } from '../../config/support.mjs';
import { environmentOf, world } from '../in-cloud/support.mjs';
import { overrideOf, runOut, textAt } from './support.mjs';

afterEach(() => restoreRunner());

const MADE = "write('out.json', 'real');";
const WRONG = `autopilot-output-${'0'.repeat(32)}:0:data:AAAA`;
const OUTSIDE = 'its folder leads outside the repository';

const outsideFolder = () => {
  const outside = mkdtempSync(join(TEMP, 'outside-'));
  writeFiles(outside, { 'out.json': 'outside' });
  return outside;
};
const changesOf = (root) => git(root, 'status', '--porcelain', '-uall').split('\n').map((line) => line.trim().split(' ').at(-1)).sort();
const link = (target, path) => symlinkSync(target, path, 'junction');

test('TC-cloud-run-outputs-05 a line with a wrong mark stays in the log as the command\'s own', async () => {
  const { root, api } = world();
  const before = changesOf(root);

  const ended = await runOut(api, ['out.json'], `console.log('${WRONG}');\n${MADE}`);

  assert.equal(ended.code, 0, ended.stderr.join('\n'));
  assert.ok(ended.stdout.includes(`${WRONG}\n`), ended.stdout);
  assert.equal(textAt(join(api, 'out.json')), 'real');
  assert.deepEqual(changesOf(root), [...before, 'api/gen.mjs', 'api/out.json'].sort());
});

test('TC-cloud-run-outputs-05 a line of the right form that names another path or no output asked for writes nothing', async () => {
  const { root, api } = world();
  const forged = (lines) => {
    const mark = /^(autopilot-output-[0-9a-f]{32}:)/.exec(lines.find((line) => line.startsWith('autopilot-output-')))[1];
    return [`${mark}../../outside.txt:data:AAAA`, `${mark}../../outside.txt:end:3:0`, `${mark}7:data:AAAA`, `${mark}__proto__:data:AAAA`, ...lines];
  };

  const ended = await runOut(api, ['out.json'], MADE, { logOf: forged });

  assert.equal(ended.code, 0, ended.stderr.join('\n'));
  assert.equal(textAt(join(api, 'out.json')), 'real');
  assert.deepEqual([textAt(join(root, 'outside.txt')), textAt(join(dirname(root), 'outside.txt'))], [null, null]);
  assert.equal(ended.stderr.filter((line) => line.includes('brought back')).length, 1);
});

test('TC-cloud-run-outputs-05 the command does not find the mark in its environment', async () => {
  const { api } = world();

  const ended = await runOut(api, ['out.json'], `console.log(process.env.AUTOPILOT_OUTPUT_MARK);\n${MADE}`);

  assert.match(environmentOf(overrideOf(ended.fake)).AUTOPILOT_OUTPUT_MARK, /^[0-9a-f]{32}$/);
  assert.ok(ended.stdout.includes('undefined\n'), ended.stdout);
});

test('TC-cloud-run-outputs-05 an output behind a link to a folder outside the repository is not written', async () => {
  const { api } = world();
  const outside = outsideFolder();
  link(outside, join(api, 'boards'));

  const ended = await runOut(api, ['boards/out.json', 'boards/new/out.json'], "write('boards/out.json', 'real');\nwrite('boards/new/out.json', 'real');");

  assert.equal(ended.code, 1, ended.stderr.join('\n'));
  for (const path of ['api/boards/out.json', 'api/boards/new/out.json']) assert.ok(ended.stderr.includes(`resources run: output ${path} not brought back: ${OUTSIDE}`), ended.stderr.join('\n'));
  assert.equal(textAt(join(outside, 'out.json')), 'outside');
  assert.deepEqual(readdirSync(outside), ['out.json']);
});

test('TC-cloud-run-outputs-05 the run\'s own folder turned into a link outside while the task runs takes no output', async () => {
  const { root, api } = world();
  const outside = outsideFolder();
  const during = () => {
    renameSync(api, join(root, 'moved'));
    link(outside, api);
  };

  const ended = await runOut(api, ['out.json'], MADE, { during });

  assert.equal(ended.code, 1, ended.stderr.join('\n'));
  assert.ok(ended.stderr.includes(`resources run: output api/out.json not brought back: ${OUTSIDE}`), ended.stderr.join('\n'));
  assert.equal(textAt(join(outside, 'out.json')), 'outside');
  assert.deepEqual(readdirSync(outside), ['out.json']);
});

test('an output behind a link into .git is not written, and one behind a link inside the repository is', async () => {
  const { root, api } = world();
  mkdirSync(join(root, 'shared'));
  const during = () => {
    link(join(root, '.git', 'hooks'), join(api, 'hooks'));
    link(join(root, 'shared'), join(api, 'boards'));
  };

  const ended = await runOut(api, ['hooks/pre-commit', 'boards/out.json'], "write('hooks/pre-commit', 'real');\nwrite('boards/out.json', 'real');", { during });

  assert.equal(ended.code, 1, ended.stderr.join('\n'));
  assert.ok(ended.stderr.includes('resources run: output api/hooks/pre-commit not brought back: its folder leads into .git'), ended.stderr.join('\n'));
  assert.equal(textAt(join(root, '.git', 'hooks', 'pre-commit')), null);
  assert.equal(textAt(join(root, 'shared', 'out.json')), 'real');
});

test('an output is not written into a git folder of the repository that has another name', async () => {
  const { root, api } = world();
  git(root, 'init', '-q', '--separate-git-dir', join(root, 'gitdata'));

  const ended = await runOut(api, ['../gitdata/hooks/pre-commit'], "write('../gitdata/hooks/pre-commit', 'real');");

  assert.equal(ended.code, 1, ended.stderr.join('\n'));
  assert.ok(ended.stderr.some((line) => line.endsWith('not brought back: its folder leads into .git')), ended.stderr.join('\n'));
  assert.equal(textAt(join(root, 'gitdata', 'hooks', 'pre-commit')), null);
});
