// The container that stopped with an exit code and a log of its own: the step run on the fake `aws`, the log read as `reads` say, the waits the step made after the stop.

import { EventEmitter } from 'node:events';
import { readFileSync } from 'node:fs';
import { useConfig } from '../../../../config/active.mjs';
import { validConfig } from '../../../../config/load.mjs';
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
