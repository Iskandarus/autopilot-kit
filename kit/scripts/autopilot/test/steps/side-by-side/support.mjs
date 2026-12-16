// The fixture of the side-by-side cases: the run-on world with `node --test e2e` as a third heavy check and 8 vCPU a run, a fake cloud whose tasks run for scripted minutes of the queue's one clock, checks here that take minutes of it too, and a drive of that clock from one end of a wait to the next.

import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { useConfig } from '../../../config/active.mjs';
import { openState } from '../../../service/state.mjs';
import { replaceRunner } from '../../../shell.mjs';
import { answered, described, json, logPage, started, stoppedTask, taskState } from '../../checks/remote/support.mjs';
import { CLOUD } from '../../resources/cloud/support.mjs';
import { readHistory, readState, settled, turn, turns } from '../../resources/support.mjs';
import { HOLDER, ISSUE, MINUTE } from '../ready/support.mjs';
import { NODE_TEST, PYTEST } from '../remote-gates/support.mjs';
import { checksWorld } from '../remote-checks/support.mjs';
import { modeConfig } from '../run-on/support.mjs';

export const E2E = 'node --test e2e';
export const SLOW = 'node --test slow';
export const HEAVY = [PYTEST, NODE_TEST, E2E];
export const RUFF = 'ruff check .';
export const FORM = 'check-repo-form';

/** The checks of a record or of a reuse but the form check, which every gate runs first. */
export const butForm = (checks) => checks.filter(({ name }) => name !== FORM);
export const MINUTES = { [PYTEST]: 15, [NODE_TEST]: 12, [E2E]: 9 };
export const VCPU_LIMIT = "You've reached the limit on the number of vCPUs you can run concurrently";
export const QUOTA = json({ tasks: [], failures: [{ reason: VCPU_LIMIT }] });
export const PULL_FAILED = 'CannotPullContainerError: the image could not be pulled';

const TASKS = 'arn:aws:ecs:us-east-1:123456789012:task/autopilot-checks/';

/** The configuration of the cases: `ruff check .` cheap, then `pytest -q`, `node --test` and the checks of `extra`, in the mode `runOn` with `cloudAtOnce` set to `atOnce` unless it is undefined, 8 vCPU a run and room for `vcpuAtOnce`. */
export function sideConfig({ atOnce, runOn = 'cloud', vcpuAtOnce = 24, extra = [E2E], local = [] } = {}) {
  return modeConfig({ runOn, vcpuAtOnce, local, change: (raw) => {
    Object.assign(raw.remote, { cpu: 8192, memory: 16384 });
    raw.checks.areas[0].checks.push(...extra.map((name) => ({ run: name.split(' ') })));
    if (atOnce !== undefined) raw.checks.cloudAtOnce = atOnce;
  } });
}

const nameOf = (call) => call.parameters.find((parameter) => parameter.containerOverrides)?.containerOverrides[0].command.join(' ');

/** A promise the test settles by `release()`, for an answer of the fake cloud to be held on. */
export const hold = () => {
  const { promise, resolve } = Promise.withResolvers();
  return { promise, release: resolve };
};

/** A fake cloud whose task runs for its `minutes` and stops with its code of `exits` (one a run, the last repeating) or after `noVerdict` minutes with none, `refuse` answering a run-task, `holds` (`{ op, nth, name, until }`) answering the `nth` call of `op` (a run-task, a describe-task-definition or an s3 cp), or the run-task of `name`, only when its `until` promise is released; `tasks` holds the tasks started and `seen` the places at each call. */
function fakeCloud(world, { minutes = MINUTES, exits = {}, noVerdict = {}, refuse = {}, holds = [] }) {
  const tasks = [];
  const seen = [];
  const clock = () => world.queued.clock.now();
  const taskOf = (arn) => tasks.find((task) => task.arn === arn);
  const exitOf = (task) => {
    const given = exits[task.name] ?? 0;
    return Array.isArray(given) ? given[Math.min(task.run, given.length - 1)] : given;
  };
  const describe = (call) => {
    const task = taskOf(call.args[call.args.indexOf('--tasks') + 1]);
    const ranMs = clock() - task.at;
    if (noVerdict[task.name] !== undefined && ranMs >= noVerdict[task.name] * MINUTE) return taskState('STOPPED', { taskArn: task.arn, stopCode: 'TaskFailedToStart', stoppedReason: PULL_FAILED });
    if (ranMs >= minutes[task.name] * MINUTE) return stoppedTask({ exitCode: exitOf(task), taskArn: task.arn });
    return taskState('RUNNING', { taskArn: task.arn });
  };
  const runTask = (call) => {
    const name = nameOf(call);
    if (refuse[name]) return refuse[name];
    const arn = `${TASKS}${String(tasks.length + 1).padStart(32, '0')}`;
    tasks.push({ arn, name, at: clock(), run: tasks.filter((task) => task.name === name).length });
    return started(arn);
  };
  const logEvents = (call) => {
    const task = tasks.find(({ arn }) => call.args.some((arg) => arg.endsWith(arn.split('/').at(-1))));
    return call.args.includes('--next-token') ? logPage([], 'f/1') : logPage([`${task?.name} said its part`], 'f/1');
  };
  const counts = new Map();
  const held = (call, answer) => {
    const number = (counts.get(call.op) ?? 0) + 1;
    counts.set(call.op, number);
    const found = holds.find((one) => one.op === call.op && (one.nth === number || (one.name !== undefined && one.name === nameOf(call))));
    if (!found) return answer;
    return found.until.then(() => answer);
  };
  const script = {
    '*': (call) => {
      seen.push({ at: clock(), op: call.op, places: readState(world.queued.dir) });
      return null;
    },
    'ecs run-task': (call) => held(call, runTask(call)),
    'ecs describe-task-definition': (call, fake) => held(call, described(fake)),
    's3 cp': (call, fake) => {
      fake.uploads.set(call.args[3], readFileSync(call.args[2]));
      return held(call, answered());
    },
    'ecs describe-tasks': describe,
    'logs get-log-events': logEvents,
  };
  return { tasks, seen, script };
}

/** Makes each check of `here` take its minutes of the world's clock on this computer, a stop ending it at once; answers the lines run here in order. */
function checksHere(world, here) {
  const lines = [];
  const inner = replaceRunner((command, args, options = {}) => {
    const line = [command, ...args].join(' ');
    if (here[line] === undefined) return inner(command, args, options);
    lines.push(line);
    return world.sleep(here[line] * MINUTE, options.signal).then(
      async () => ({ ...(await inner(command, args, options)), durationMs: here[line] * MINUTE }),
      () => ({ ok: false, status: null, timedOut: false, stdout: '', stderr: '', durationMs: 0 }),
    );
  });
  return lines;
}

/** The world of the cases under `sideConfig(mode)` on the one clock of the queue, with the fake cloud of `cloud` and the checks of `here` on this computer. */
export async function sideWorld(mode, { cloud = {}, here = {} } = {}) {
  let world = null;
  const fake = fakeCloud({ get queued() { return world.queued; } }, cloud);
  world = await checksWorld({ script: fake.script, oneClock: true });
  useConfig(sideConfig(mode));
  const { clock } = world.queued;
  const timers = new Set();
  world.sleep = (ms, signal) => {
    const timer = { end: clock.now() + ms };
    timers.add(timer);
    return clock.sleep(ms, signal).finally(() => timers.delete(timer));
  };
  world.context.remoteClock.sleep = world.sleep;
  world.nextWake = () => (timers.size === 0 ? null : Math.min(...[...timers].map(({ end }) => end)));
  const state = () => openState(world.context.stateDir).data;
  return Object.assign(world, { tasks: fake.tasks, seen: fake.seen, state, hereLines: checksHere(world, here) });
}

/** How many archives of the gate are made and not uploaded: the temp folder of a job that holds its `commit.tar` and whose `commit.tar.gz` no `s3 cp` has taken yet; a job ended before its upload removes its folder. */
function packingArchives(world) {
  const uploaded = new Set(world.fake.of('s3 cp').map((call) => call.args[2]));
  return readdirSync(tmpdir()).filter((name) => name.startsWith('autopilot-remote-'))
    .map((name) => join(tmpdir(), name))
    .filter((folder) => existsSync(join(folder, 'commit.tar')) && !uploaded.has(join(folder, 'commit.tar.gz'))).length;
}

/** Turns the loop until no archive of a run is being packed and the loop has nothing more to do now; the real archive work takes as long as it takes. */
async function quiet(world) {
  await turns(20);
  while (packingArchives(world) > 0) {
    await new Promise((resolve) => setImmediate(resolve));
    await turns(20);
  }
}

/** Turns the event loop while nothing waits on the clock and the gate runs on: what is left is real work (a stream, a file) that ends in its own time. */
async function realWork(world, ran, until) {
  while (!ran.done && world.nextWake() === null && !until?.()) await turn();
}

/** Moves the clock from one end of a wait to the next until `running` settles, or until `until()` holds; answers the value, or null when `until` stopped it. */
export async function drive(world, running, { until = null } = {}) {
  const ran = settled(running);
  for (let step = 0; step < 20000; step += 1) {
    await quiet(world);
    if (ran.done) return ran.promise;
    if (until?.()) return null;
    const next = world.nextWake();
    if (next === null) await realWork(world, ran, until);
    else world.queued.clock.advance(next - world.queued.clock.now());
  }
  throw new Error('the gate did not end');
}

/** The places of the gate of `prefix` in the queue of the cloud in `places`. */
export const gatePlaces = (places, prefix = `checks ${ISSUE}: `) => places.filter((place) => place.resource === CLOUD && place.holder === HOLDER && place.what.startsWith(prefix));

export const heldVcpu = (places) => places.filter((place) => place.resource === CLOUD && place.state === 'holding').reduce((sum, place) => sum + place.vcpu, 0);

export const cloudLines = (world) => readHistory(world.queued.dir).filter((line) => line.resource === CLOUD);

/** The log of each heavy check of the gate whose log is `log`, in configuration order, by the files beside it. */
export function ownLogs(log) {
  const folder = dirname(log);
  const prefix = `${basename(log, '.log')}-`;
  const numberOf = (name) => Number(name.slice(prefix.length).split('-')[0]);
  return readdirSync(folder).filter((name) => name.startsWith(prefix)).sort((one, other) => numberOf(one) - numberOf(other)).map((name) => readFileSync(join(folder, name), 'utf8'));
}

export const readText = (path) => (existsSync(path) ? readFileSync(path, 'utf8') : null);
