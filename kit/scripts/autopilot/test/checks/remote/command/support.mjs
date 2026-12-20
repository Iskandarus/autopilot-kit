// The world of the script provider's cases: a project whose section names a script, the example script read out of its reference, and a script answered in memory that keeps how it was called.

import { readFileSync } from 'node:fs';
import { useConfig } from '../../../../config/active.mjs';
import { validConfig } from '../../../../config/load.mjs';
import { wrapRunner } from '../../../../shell.mjs';
import { keptEnvironment } from '../../../support/environment/kept.mjs';
import { writeFiles } from '../../../config/support.mjs';
import { readState } from '../../../resources/support.mjs';
import { fakeAws, remoteConfig, restoreRunner, runStep, twoCommits } from '../support.mjs';

export const SCRIPT = 'tools/cloud-check.mjs';
export const COMMAND = { provider: 'command', run: ['node', SCRIPT], cpu: 8192, memory: 16384 };
export const PLACE = 'cloud:command/example-sandbox';
export const MINUTE = 60 * 1000;

const REFERENCE = new URL('../../../../../../.claude/skills/autopilot/references/clouds/command.md', import.meta.url);
const PRINT_APP = ['node', '-e', "process.stdout.write(require('node:fs').readFileSync('app.py', 'utf8'))"];

/** The example script of the reference, `extra` added at its end. */
export const exampleScript = (extra = '') => `${readFileSync(REFERENCE, 'utf8').replace(/\r\n/g, '\n').match(/```js\n([\s\S]*?)```/)[1]}${extra}`;

/** What a script ends with: its `status` and its two streams. */
export const ended = (status, stdout = '', stderr = '') => ({ ok: status === 0, status, timedOut: false, stdout, stderr });

/** What the supervisor answers for a script it ended at its time. */
export const cutOff = (stdout = '', stderr = '') => ({
  ...ended(null, stdout, `${stderr}the tree of the check was ended on its time limit: process group 42\n`),
  timedOut: true,
  ended: [{ pid: 42, group: true }],
});

/** The marked lines of the run a script was called for: `start`, and `end(code)`. */
export function proofOf({ env }) {
  const line = (rest) => `autopilot-proof-${env.AUTOPILOT_PROOF_MARK}:${rest}\n`;
  return { start: line('start'), end: (code) => line(`end:${code}:180000`) };
}

const places = () => readState(process.env.AUTOPILOT_RESOURCES_DIR);

export const SCRIPT_VARIABLES = ['AUTOPILOT_ACTION', 'AUTOPILOT_RUN_ID', 'AUTOPILOT_PROOF_MARK', 'AUTOPILOT_LIMIT_SECONDS', 'AUTOPILOT_CPU', 'AUTOPILOT_MEMORY', 'AUTOPILOT_IMAGE', 'AUTOPILOT_CHECK_FOLDER', 'AUTOPILOT_COMMIT', 'AUTOPILOT_CONTAINER_VARIABLES'];

/** Records every call of the script in order, with the variables of `SCRIPT_VARIABLES` and those of `read`; with `answers` each is answered by the function of its action, a clean-up with none by 0, and nothing is started. */
export function watchScript(answers = null, read = []) {
  const calls = [];
  const unwrap = wrapRunner((next, command, args, options) => {
    if (command !== 'node' || args[0] !== SCRIPT) return next(command, args, options);
    const { cwd, timeoutMs, signal } = options;
    const env = keptEnvironment(options.env, [...SCRIPT_VARIABLES, ...read]);
    const call = { action: env.AUTOPILOT_ACTION, args, env, cwd, timeoutMs, signal, places: places() };
    calls.push(call);
    if (!answers) return next(command, args, options);
    return (answers[call.action] ?? (() => ended(0)))(call);
  });
  return { calls, unwrap };
}

let previous = null;
let watched = null;

export function restoreWorld() {
  watched?.unwrap();
  watched = null;
  restoreRunner();
  if (previous) useConfig(previous);
  previous = null;
}

/** Runs the check `probe` of the folder `api`, with the fields of `check`, its configuration changed by `change`, at commit `a` of a project whose section is `remote` and whose script is `script`, or is answered by `answers`: the step's line, the text of its log, the calls of the script and of `aws`, and the places that stay. */
export async function probed({ run = PRINT_APP, check = {}, remote = COMMAND, script = exampleScript(), answers = null, change = () => {}, signals, read = [] } = {}) {
  const raw = remoteConfig(remote);
  raw.checks.areas = [{ folder: 'api', paths: ['api/'], checks: [{ name: 'probe', run, ...check }] }];
  change(raw);
  const replaced = useConfig(validConfig(raw));
  previous ??= replaced;
  const { root, a } = twoCommits();
  writeFiles(root, { [SCRIPT]: script });
  const aws = fakeAws();
  watched?.unwrap();
  watched = watchScript(answers, read);
  const stayed = places().map(({ key }) => key);
  const { code, json } = await runStep(['probe', a], { root, signals });
  return {
    root, code, json, aws: aws.calls, calls: watched.calls, commit: a,
    log: json.log && readFileSync(json.log, 'utf8'),
    left: places().filter(({ key }) => !stayed.includes(key)),
  };
}
