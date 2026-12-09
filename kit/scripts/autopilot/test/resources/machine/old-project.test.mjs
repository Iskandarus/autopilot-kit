import { TEMP, checkoutSource, fileBytes, installed, machine, node } from './support.mjs';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { commitAll, run } from '../../kit/support.mjs';
import { writeFiles } from '../../config/support.mjs';

const source = checkoutSource();
const place = machine();
const project = installed(place, source).root;
rmSync(join(project, '..'), { recursive: true, force: true });

const stateFile = join(place.root, 'resources-in-use.json');
const historyFile = join(place.root, 'resources-history.jsonl');
const history = () => readFileSync(historyFile, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line));

function oldProject() {
  const root = join(mkdtempSync(join(TEMP, 'old-project-')), 'old-project');
  writeFiles(root, { 'scripts/autopilot/skill.mjs': 'export const skill = 9;\n' });
  run(['init', '-q'], root);
  commitAll(root, 'v9');
  return root;
}

function plainFolder() {
  const root = join(mkdtempSync(join(TEMP, 'plain-')), 'plain');
  mkdirSync(root);
  return root;
}

const runIn = (cwd, args) => node(place.entry, args, { cwd, env: { AUTOPILOT_RESOURCES_DIR: place.root, AUTOPILOT_HEAVY_DIR: '', GIT_CEILING_DIRECTORIES: TEMP } });
const runCommand = (cwd, code) => runIn(cwd, ['run', 'cpu', '--exclusive', '--holder', 's-old', '--agent', 'author', '--project', 'old', '--what', 'suite', '--minutes', '1', '--', 'node', '-e', `process.exit(${code})`]);

function assertOneUse(before, outcome) {
  assert.deepEqual(JSON.parse(readFileSync(stateFile, 'utf8')), []);
  const lines = history().slice(before);
  const keys = [...new Set(lines.map((line) => line.key))];
  assert.equal(keys.length, 1, JSON.stringify(lines));
  assert.deepEqual(lines.map((line) => line.event), ['joined', 'admitted', 'ended']);
  assert.equal(lines.at(-1).outcome, outcome);
  assert.deepEqual([lines[0].holder, lines[0].agent, lines[0].project, lines[0].what, lines[0].exclusive], ['s-old', 'author', 'old', 'suite', true]);
}

const historyLength = () => (fileBytes(historyFile) ? history().length : 0);

test('TC-machine-resources-command-02 the placed command runs a command from a project with no queue and no configuration, and refuses --run there', () => {
  const root = oldProject();
  const failed = runCommand(root, 3);
  assert.equal(failed.code, 3, failed.stderr);
  assertOneUse(0, 'failed');

  const [state, lines] = [fileBytes(stateFile), fileBytes(historyFile)];
  const named = runIn(root, ['run', 'cpu', '--run', 'test', '--cwd', '.']);
  assert.equal(named.code, 2, named.stderr);
  assert.ok(named.stderr.startsWith('resources run: '), named.stderr);
  assert.deepEqual([fileBytes(stateFile), fileBytes(historyFile)], [state, lines]);

  const before = historyLength();
  const passed = runCommand(root, 0);
  assert.equal(passed.code, 0, passed.stderr);
  assertOneUse(before, 'done');
});

test('TC-machine-resources-command-02 the placed command runs a command from a folder that is not a git repository', () => {
  const before = historyLength();
  const passed = runCommand(plainFolder(), 0);
  assert.equal(passed.code, 0, passed.stderr);
  assertOneUse(before, 'done');
});
