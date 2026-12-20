// The container of the run cloud --out cases: the command the step sends, run by node of this computer in a temp folder that holds the uploaded tree, its stdout being the log of the faked task.

import { TEMP } from '../../support/temp.mjs';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fakeAws, json, stoppedTask, untar } from '../../checks/remote/support.mjs';
import { writeFiles } from '../../config/support.mjs';
import { fakeClock } from '../../support/clock/fake-clock.mjs';
import { environmentOf, runCloud } from '../in-cloud/support.mjs';

export const GENERATOR = ['node', 'gen.mjs'];

/** The text of a generator that runs `body` with `fs` and `write(path, data)`, which makes the folders of `path`. */
export const generator = (body) => `import fs from 'node:fs';
import { dirname } from 'node:path';
const write = (path, data) => {
  fs.mkdirSync(dirname(path), { recursive: true });
  fs.writeFileSync(path, data);
};
${body}
`;

export const overrideOf = (fake) => fake.of('ecs run-task').at(-1).parameters[1].containerOverrides[0];

/** Runs the container's command of `fake` on the uploaded tree: `{ code, lines, stderr }`, `lines` being those of its stdout. */
export function container(fake) {
  const folder = mkdtempSync(join(TEMP, 'container-'));
  writeFiles(folder, Object.fromEntries(untar([...fake.uploads.values()].at(-1))));
  const override = overrideOf(fake);
  const { AUTOPILOT_ARCHIVE_URL: hidden, ...environment } = environmentOf(override);
  const [, ...args] = override.command;
  const ran = spawnSync(process.execPath, args, { cwd: join(folder, environment.AUTOPILOT_CHECK_FOLDER), env: { ...process.env, ...environment }, encoding: 'utf8', maxBuffer: 1 << 28, windowsHide: true });
  return { code: ran.status, lines: ran.stdout.split('\n').slice(0, -1), stderr: ran.stderr };
}

const page = (lines) => json({ events: lines.map((message, index) => ({ timestamp: index, message })) });

/** Runs `run cloud --cwd <api>` with the `outs` on a container that does `body`, its log as `logOf(lines, read)` gives it at each read from 0 and `during()` called while the task runs: what `runCloud` answers with the `fake` and the `ran` container. */
export async function runOut(api, outs, body, { logOf = (lines) => lines, script = {}, during = () => {}, words = GENERATOR, signal } = {}) {
  writeFiles(api, { 'gen.mjs': generator(body) });
  const clock = fakeClock();
  let ran = null;
  let reads = 0;
  const onCall = ({ op }, fake) => {
    if (op !== 'ecs describe-tasks' || ran) return;
    ran = container(fake);
    during(fake);
  };
  const fake = fakeAws({
    clock,
    onCall,
    script: {
      'ecs describe-tasks': () => stoppedTask({ exitCode: ran.code }),
      'logs get-log-events': () => page(logOf(ran.lines, reads++)),
      ...script,
    },
  });
  const ended = await runCloud(['--cwd', api, ...outs.flatMap((out) => ['--out', out]), '--', ...words], { clock, signal });
  return { ...ended, fake, ran };
}

export const logOf = ({ last }) => readFileSync(last.match(/, log (.+)\)$/)[1], 'utf8');

/** The text of the file at `path`, or null when there is none. */
export const textAt = (path) => (existsSync(path) ? readFileSync(path, 'utf8') : null);
