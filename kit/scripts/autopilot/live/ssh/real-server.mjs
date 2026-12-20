#!/usr/bin/env node
// The provider `ssh` on a real server: a check that passes, one that fails, odd words, outputs, the limit, a signal and an image that is not there, then a look for anything left behind.
// Needs a Linux server with Docker that its owner named for this, set up as references/clouds/ssh.md says, and the kit's check image in its Docker; it starts 6 containers of 1 vCPU and 512 MiB there, one at a time, and removes them. Its places go into a queue of its own. Run by name from the repository root:
//   node kit/scripts/autopilot/live/ssh/real-server.mjs <host> <image>
// One line for each step, about 3 minutes in all; the exit code is 0 only when every step did what it says. Give the host as an alias of ~/.ssh/config, since the lines name it.

import { TEMP } from '../../test/support/temp.mjs';
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { runRemote } from '../../checks/remote/remote.mjs';
import { openProject } from '../../config/active.mjs';
import { CONFIG_FILE } from '../../config/load.mjs';
import { main as resources } from '../../resources/resources.mjs';
import { systemRun } from '../../shell.mjs';
import { committedRepo, sandboxConfig } from '../../test/config/support.mjs';

const MINUTE_MS = 60 * 1000;
const PROJECT = 'ssh-live';
const FAMILY = `autopilot-${PROJECT}`;
const WORDS = ["it's", '$HOME', '%PATH%', 'a b', '*', '', 'one\ntwo', '`id`'];
const BYTES = [0, 13, 10, 255, 39, 10];
const RUNS_ON = ['node', '-e', 'setTimeout(() => {}, 600000)'];

const [host, image, ...rest] = process.argv.slice(2);
if (!host || !image || rest.length > 0) {
  console.error('real-server.mjs <host> <image>');
  process.exit(2);
}

const configOf = (name) => JSON.stringify({
  ...sandboxConfig(),
  repository: `example-owner/${PROJECT}`,
  remote: { provider: 'ssh', host, image: name, cpu: 1024, memory: 512 },
});

function project(name) {
  const root = join(TEMP, `live-${name.replace(/\W/g, '-')}`);
  mkdirSync(root);
  return committedRepo(root, { [CONFIG_FILE]: configOf(name), 'api/app.py': 'A' });
}

async function ran(root, run, { limitMs = 5 * MINUTE_MS, signal } = {}) {
  openProject(root);
  const answer = await runRemote({ check: { name: 'live', run, folder: 'api', limitMs }, commit: 'HEAD' }, { root, startedIn: root, ...(signal ? { signal } : {}) });
  return { ...answer, text: answer.log ? readFileSync(answer.log, 'utf8') : '' };
}

async function broughtBack(root) {
  const script = `require('fs').writeFileSync('out.bin', Buffer.from(${JSON.stringify(BYTES)}))`;
  const code = await resources(['run', 'cloud', '--holder', 'live', '--agent', 'core', '--project', PROJECT, '--cwd', join(root, 'api'), '--out', 'out.bin', '--', 'node', '-e', script], { write: () => {}, err: console.error });
  return code === 0 && Buffer.from(BYTES).equals(readFileSync(join(root, 'api', 'out.bin')));
}

function leftOn() {
  const ask = (...words) => systemRun('ssh', ['-T', '-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=yes', '-o', 'ConnectTimeout=10', host, ...words], { timeoutMs: MINUTE_MS });
  const [containers, home] = [ask('docker', 'ps', '--all', '--format', '{{.Names}}'), ask('ls', '-a')];
  if (!containers.ok || !home.ok) return ['the server could not be asked'];
  return `${containers.stdout}\n${home.stdout}`.split('\n').map((line) => line.trim()).filter((line) => line.replace('.autopilot-run-', '').startsWith(FAMILY));
}

const root = project(image);
const STEPS = [
  ['a check passes with its file, its log and its capacity', async () => {
    const answer = await ran(root, ['node', '-e', "process.stdout.write(require('fs').readFileSync('app.py', 'utf8') + String(process.env.AUTOPILOT_ARCHIVE_URL))"]);
    return [answer.result === 'pass' && answer.capacity === 'ssh' && answer.text.includes('\nAundefined\n'), answer];
  }],
  ['a check that ends with 3 fails with 3', async () => {
    const answer = await ran(root, ['node', '-e', 'process.exit(3)']);
    return [answer.result === 'fail' && answer.exitCode === 3, answer];
  }],
  ['odd words reach the command unchanged', async () => {
    const answer = await ran(root, ['node', '-e', 'console.log(JSON.stringify(process.argv.slice(1)))', '--', ...WORDS]);
    return [answer.text.includes(`\n${JSON.stringify(WORDS)}\n`), answer];
  }],
  ['an output comes back byte for byte', async () => [await broughtBack(root), {}]],
  ['a check past its limit of 20 s timed out', async () => {
    const answer = await ran(root, RUNS_ON, { limitMs: 20 * 1000 });
    return [answer.result === 'timedOut' && answer.taskLeft === undefined, answer];
  }],
  ['a stopped check is refused and ended', async () => {
    const stop = new AbortController();
    setTimeout(() => stop.abort('SIGINT'), 15 * 1000);
    const answer = await ran(root, RUNS_ON, { signal: stop.signal });
    return [answer.stopped === true && answer.taskLeft === undefined, answer];
  }],
  ['an image that is not there is refused', async () => {
    const answer = await ran(project('autopilot/not-there:0'), ['node', '--version']);
    return [answer.result === 'refused' && answer.taskLeft === undefined, answer];
  }],
  ['nothing is left on the server', async () => {
    const left = leftOn();
    return [left.length === 0, { reason: left.join(', ') }];
  }],
];

for (const [name, step] of STEPS) {
  const [ok, { result, exitCode, reason, seconds }] = await step();
  const told = Object.entries({ result, exitCode, seconds, reason }).filter(([, value]) => value !== undefined && value !== '' && value !== null).map(([field, value]) => `${field} ${value}`);
  console.log(`${ok ? 'ok' : 'NOT OK'}: ${name}${told.length > 0 ? ` (${told.join(', ')})` : ''}`);
  if (!ok) process.exitCode = 1;
}
