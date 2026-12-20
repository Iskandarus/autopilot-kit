// The run of one check through the project's script: called once to run it, ended by the kit past its cap, and called once more to clean up, whatever the end.

import { config } from '../../../../config/active.mjs';
import { endedLine } from '../../../../process-tree/names.mjs';
import { runAsync } from '../../../../shell.mjs';
import { span } from '../../../run.mjs';
import { answerOf, neverStarted } from './reading.mjs';
import { lengthFault, startFault } from './start.mjs';

const MINUTE_MS = 60 * 1000;
const ROOM_MS = 10 * MINUTE_MS;
const END_MS = 5 * MINUTE_MS;
const MARGIN_MS = 5 * MINUTE_MS;
const STOPPED = { refused: 'The run was stopped.' };
const SECRET_NAME = /(?:token|secret|password|passwd|passphrase|credentials?|key)$/i;
const SHORTEST_SECRET = 8;
const GIVEN = [
  'AUTOPILOT_ACTION', 'AUTOPILOT_RUN_ID', 'AUTOPILOT_ARCHIVE', 'AUTOPILOT_ARCHIVE_URL', 'AUTOPILOT_IMAGE', 'AUTOPILOT_CPU', 'AUTOPILOT_MEMORY', 'AUTOPILOT_CONTAINER_VARIABLES',
  'AUTOPILOT_CHECK_FOLDER', 'AUTOPILOT_LIMIT_SECONDS', 'AUTOPILOT_COMMIT', 'AUTOPILOT_OUTPUT_MARK', 'AUTOPILOT_PROOF_MARK',
];

/** The environment of the script: the kit's own, with none of the contract's variables an outer run left in it, and those of `run`. */
function scriptEnvironment({ id, remote, environment }, archive) {
  const own = Object.fromEntries(Object.entries(process.env).filter(([name]) => !GIVEN.includes(name)));
  return {
    ...own,
    AUTOPILOT_RUN_ID: id,
    AUTOPILOT_ARCHIVE: archive,
    ...(remote.image ? { AUTOPILOT_IMAGE: remote.image } : {}),
    AUTOPILOT_CPU: String(remote.cpu),
    AUTOPILOT_MEMORY: String(remote.memory),
    AUTOPILOT_CONTAINER_VARIABLES: Object.keys(environment).join(' '),
    ...environment,
  };
}

/** Hides in every text of the run its mark, the variables the project names as secret and the values of the environment a script may hold a secret in. */
function hideSecrets({ mask, environment }) {
  mask.hide(environment.AUTOPILOT_PROOF_MARK);
  for (const name of config().secretVariables) mask.hide(process.env[name]);
  for (const [name, value] of Object.entries(process.env)) if (SECRET_NAME.test(name) && value.trim().length >= SHORTEST_SECRET) mask.hide(value);
}

/** What the script's clean-up that ended as `result` left to say. */
function endNote(result, mask) {
  const stderr = (result.stderr ?? '').replace(endedLine(result.ended, result.unlisted), '');
  const last = mask.cut(stderr.trim() ? stderr : (result.stdout ?? ''));
  const how = result.timedOut ? `was ended after ${span(END_MS, END_MS)}` : Number.isInteger(result.status) ? `ended with ${result.status}` : 'did not end by itself';
  return `(the clean-up of the script ${how}${last ? `: ${last}` : ''})\n`;
}

/** The calls of the contract for `run`. */
export function openRun(run) {
  const { remote, limitMs, mask, signal } = run;
  const [program, ...words] = remote.run;
  const capMs = limitMs + ROOM_MS;
  const given = [...words, ...run.command];
  let environment = null;
  let leavesNothing = false;
  hideSecrets(run);
  const called = (action, options) => runAsync(program, given, { cwd: run.main(), env: { ...environment, AUTOPILOT_ACTION: action }, endTree: true, once: true, ...options });

  async function ranScript() {
    try {
      return await called('run', { timeoutMs: capMs, signal });
    } catch (error) {
      if (!error.syscall?.startsWith('spawn')) throw error;
      return { ok: false, status: null, timedOut: false, stdout: '', stderr: `${error.message}\n` };
    }
  }

  async function cleanUp() {
    try {
      const result = await called('end', { timeoutMs: END_MS });
      return result.status === 0 ? null : endNote(result, mask);
    } catch (error) {
      return `(the clean-up of the script could not run: ${error.message})\n`;
    }
  }

  return {
    fault: () => startFault(remote.run, given, { cwd: run.main() }) ?? lengthFault([program, ...given]),
    async run() {
      const archive = await run.archive();
      if (signal.aborted) return STOPPED;
      environment = scriptEnvironment(run, archive);
      run.starting(capMs + END_MS + MARGIN_MS);
      run.started(run.id);
      const result = await ranScript();
      leavesNothing = neverStarted(result);
      const answer = answerOf(result, { mark: run.environment.AUTOPILOT_PROOF_MARK, limitMs, capMs, mask });
      if (!signal.aborted) return answer;
      return { ...STOPPED, ...(answer.lines.length > 0 ? { lines: answer.lines } : {}) };
    },
    async end() {
      const fault = environment ? await cleanUp() : null;
      if (fault === null || leavesNothing) return [];
      try {
        run.write(fault);
      } catch {}
      return [run.id];
    },
  };
}
