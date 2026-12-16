// The container that stopped with an exit code and a log of its own: the step run on the fake `aws`, the log read as `reads` say, the waits the step made after the stop; and the project of one check `probe`, run by a gate.

import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { config, useConfig } from '../../../../config/active.mjs';
import { validConfig } from '../../../../config/load.mjs';
import { checkIn } from '../../../../gates.mjs';
import { placeFields } from '../../../../heavy/run/places.mjs';
import { commitChoice, runHeavyChecks } from '../../../../heavy/run/remote.mjs';
import { fakeClock } from '../../../support/clock/fake-clock.mjs';
import { failed, fakeAws, logPage, remoteConfig, restoreRunner, runStep, stoppedTask, tempLeft, twoCommits } from '../support.mjs';

export const LINES = {
  120: 'autopilot-entrypoint: the archive could not be downloaded (HTTP 403)',
  121: 'autopilot-entrypoint: the archive could not be unpacked (tar: This does not look like a tar archive)',
  122: 'autopilot-entrypoint: the archive holds no folder "api"',
  125: 'autopilot-entrypoint: AUTOPILOT_LIMIT_SECONDS is not a number of seconds above 0',
};

export const UNREADABLE = (code) => `the container ended with ${code} and its log could not be read`;

let previous = null;

export function restoreWorld() {
  restoreRunner();
  if (previous) useConfig(previous);
  previous = null;
}

const UNREACHABLE = 'Could not connect to the endpoint URL: "https://logs.us-east-1.amazonaws.com/"';

/** One read of the log as the fake answers it: an array is the messages of a whole read, 'page2' a first page whose second page fails, 'fail' a read that fails at once. */
export function logReads(reads) {
  let read = -1;
  return (call) => {
    const first = !call.args.includes('--next-token');
    if (first) read += 1;
    const spec = reads[Math.min(read, reads.length - 1)];
    if (spec === 'fail' || (spec === 'page2' && !first)) return failed(255, UNREACHABLE);
    if (spec === 'page2') return logPage(['collected 12 items'], 'f/1');
    return logPage(first ? spec : [], 'f/1');
  };
}

/** The step on a container that stopped with `exitCode` and a log that reads as `reads`: `{ answer, code, fake, waits, text, reads }`, `waits` the sleeps after the first read of the log. */
export async function stoppedWith(exitCode, reads, { script = {}, interrupt = false } = {}) {
  previous = useConfig(validConfig(remoteConfig()));
  const { root, a } = twoCommits();
  const clock = fakeClock();
  let mark = null;
  const signals = new EventEmitter();
  const fake = fakeAws({
    clock,
    script: { 'ecs describe-tasks': [stoppedTask({ exitCode })], 'logs get-log-events': logReads(reads), ...script },
    onCall: (call) => {
      if (call.op !== 'logs get-log-events' || mark !== null) return;
      mark = clock.sleeps.length;
      if (interrupt) signals.emit('SIGINT');
    },
  });
  const { code, json: answer } = await runStep(['pytest -q', a], { root, clock, signals });
  return {
    answer, code, fake, tempLeft: tempLeft(),
    waits: clock.sleeps.slice(mark ?? clock.sleeps.length),
    text: readFileSync(answer.log, 'utf8'),
    reads: fake.of('logs get-log-events').filter((call) => !call.args.includes('--next-token')).length,
  };
}

/** Puts in place the project whose check `probe` runs `run` with `fields`, in `checks.always` or with a `folder` as the one check of an area, beside the section `remote` and the `checks` fields given, at commit `a` of two: `{ root, commit }`. */
export function probeProject(run, { fields = {}, remote, checks = {}, folder = '' } = {}) {
  const raw = remoteConfig(remote);
  const probe = { name: 'probe', run, ...fields };
  Object.assign(raw.checks, checks, folder ? { areas: [{ folder, paths: [`${folder}/`], checks: [probe] }] } : { always: [probe] });
  const replaced = useConfig(validConfig(raw));
  previous ??= replaced;
  const { root, a } = twoCommits();
  return { root, commit: a };
}

/** Runs `probe` of the project through the heavy checks of a gate with `choice`, the commit's by default, `local` running a check here: what the gate answers, with the text of its `log`. */
export async function probeThroughGates({ root, commit }, { choice = commitChoice(commit), local = () => assert.fail('a check ran on this machine') } = {}) {
  const log = join(root, '..', 'gate.log');
  writeFileSync(log, '');
  const clock = { ...fakeClock(), signals: new EventEmitter() };
  const { always, areas } = config().checks;
  const checks = [...always.map(checkIn(root)), ...areas.flatMap((area) => area.checks.filter(({ name }) => name === 'probe').map(checkIn(join(root, area.folder))))];
  const cloud = () => placeFields({ step: 'checks', what: 'probe', minutes: 1 });
  const answer = await runHeavyChecks(checks, { choice, root, log, local, cloud, clock });
  return { ...answer, log: readFileSync(log, 'utf8') };
}

/** The container override of the first `run-task` of `fake`, with its environment as a map. */
export function sentOverride(fake) {
  const [override] = fake.of('ecs run-task')[0].parameters[1].containerOverrides;
  return { ...override, env: Object.fromEntries(override.environment.map(({ name, value }) => [name, value])) };
}
