import '../../support/temp.mjs';
import { mkdtempSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { EventEmitter } from 'node:events';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { validConfig } from '../../../config/load.mjs';
import { openQueue } from '../../../resources/queue.mjs';
import { main } from '../../../resources/resources.mjs';
import { fakeClock } from '../../support/clock/fake-clock.mjs';
import { sandboxConfig } from '../../config/support.mjs';

export const MINUTE = 60 * 1000;
export const MAIN_ROOT = 'D:/repo';
export const TEST_ARGS = ['--test', 'kit/scripts/**/*.test.mjs'];

export const tempFolder = () => mkdtempSync(join(tmpdir(), 'run-catalogue-'));

export function catalogueConfig() {
  const raw = sandboxConfig();
  raw.checks = {
    priority: 'belowNormal',
    form: { name: 'check-repo-form', run: ['node', 'kit/scripts/check-repo-form.mjs'] },
    always: [{ name: 'node --test', run: ['node', ...TEST_ARGS], ownTemp: true }],
    areas: [{ label: 'app', folder: 'app/', paths: ['app/'], checks: [{ name: 'flutter test', run: ['flutter', 'test'], timeoutMinutes: 60 }] }],
  };
  return validConfig(raw);
}

export const entryCheck = { name: 'node --test', command: 'node', args: TEST_ARGS };

export function fakeLaunch() {
  const calls = [];
  const launch = (command, args, options) => {
    calls.push({ command, args, cwd: options.cwd });
    const child = new EventEmitter();
    child.pid = 4242;
    setImmediate(() => child.emit('exit', 0));
    return child;
  };
  return { launch, calls };
}

/** Runs `resources` with the catalogue of the sandbox configuration, a fake launcher, a fake clock and a recorded priority. */
export async function runCli(argv, { dir, lessons, history = null, processFolder = '/elsewhere/task', mainRoot = MAIN_ROOT } = {}) {
  const fake = fakeLaunch();
  const clock = fakeClock();
  const out = [];
  const err = [];
  const lowered = [];
  const code = await main(argv, {
    dir,
    watch: null,
    now: clock.now,
    sleep: clock.sleep,
    alive: () => true,
    launch: fake.launch,
    lower: (priority) => lowered.push(priority),
    config: catalogueConfig(),
    mainRoot,
    cwd: processFolder,
    lessons,
    history,
    out: (text) => out.push(text),
    err: (text) => err.push(text),
  });
  return { code, out: out.join('\n'), err: err.join('\n'), calls: fake.calls, lowered };
}

/** Every file under `dir` by its path there, with its text. */
export const snapshotOf = (dir) => Object.fromEntries(readdirSync(dir, { recursive: true }).sort()
  .filter((name) => statSync(join(dir, name)).isFile())
  .map((name) => [name, readFileSync(join(dir, name), 'utf8')]));

/** A queue folder in which another holder already holds the processor. */
export async function seededQueue() {
  const dir = tempFolder();
  const clock = fakeClock();
  const queue = openQueue({ dir, now: clock.now, sleep: clock.sleep, alive: () => true, watch: null });
  await queue.join({ resource: 'cpu', exclusive: true, holder: 'other-holder', what: 'another run', minutes: 30, pid: process.pid });
  return dir;
}
