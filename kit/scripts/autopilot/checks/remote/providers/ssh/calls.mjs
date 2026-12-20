// The calls to the server of a run: `scp` for its folder and `ssh` for each word of `server.sh`, none of which asks a person anything, with the error of one as one line and the state of the container read from its answer.

import { runAsync } from '../../../../shell.mjs';
import { folderOf } from './folder.mjs';
import { withHostName, withShortHome, withShortScp } from './names.mjs';

const MINUTE_MS = 60 * 1000;
const LIMITS_MS = { copy: 20 * MINUTE_MS, start: 20 * MINUTE_MS, look: 5 * MINUTE_MS, stop: 5 * MINUTE_MS, end: 2 * MINUTE_MS, remove: 2 * MINUTE_MS };
const NO_ANSWER = 255;
const MOST_LETTERS = 1000;

/** The longest a start of a container may take, with the pull of its image. */
export const START_MS = LIMITS_MS.start;

/** The longest clean-up from the limit of a check on, or from a look past it that failed: one more look, the stop and the end, with a minute for what lies between them. */
export const CLEAN_UP_MS = LIMITS_MS.look + LIMITS_MS.stop + LIMITS_MS.end + MINUTE_MS;

const OPTIONS = [
  'BatchMode=yes', 'StrictHostKeyChecking=yes', 'ConnectTimeout=10', 'ServerAliveInterval=10', 'ServerAliveCountMax=3', 'ForwardAgent=no', 'ClearAllForwardings=yes',
].flatMap((option) => ['-o', option]);
const SAYS_NOTHING = /^(?:(?:scp: )?(?:Connection closed|lost connection)|(?:See|Run) 'docker .*)$/;

const linesOf = (text) => text.split('\n').map((line) => withShortScp(line.trim())).filter((line) => line && !line.startsWith('autopilot-state '));

/** The last line of a failed call that says what went wrong. */
function reasonOf(word, { status, timedOut, stdout, stderr }, host) {
  if (timedOut) return `The server did not answer "${word}" within ${LIMITS_MS[word] / MINUTE_MS} min.`;
  const lines = linesOf(stderr || stdout || '');
  const said = lines.filter((line) => !SAYS_NOTHING.test(line)).at(-1) ?? lines.at(-1);
  return said ? withShortHome(withHostName(said.slice(0, MOST_LETTERS), host)) : `The call "${word}" of the server ended with ${status}.`;
}

/** True when nobody knows what the server did: no exit status, a timeout, or the 255 of ssh itself. */
const lostAnswer = ({ status, timedOut }) => status === null || timedOut || status === NO_ANSWER;

const instant = (text) => {
  const at = Date.parse(text);
  return at > 0 ? at : null;
};

function outputOf(stdout, name, code) {
  const mark = `\nautopilot-log ${name}\n`;
  const from = stdout.indexOf(mark);
  const body = (from < 0 ? stdout : stdout.slice(from + mark.length)).replace(/\n$/, '');
  return { lines: body === '' ? [] : body.split('\n'), ...(code === '0' ? {} : { unread: `docker logs ended with ${code}` }) };
}

const WORD = /^(?:none|started)$/;
const LIVE = /^(created|running|paused|restarting|removing) \d+ (?:true|false) (\S+) \S+$/;
const ENDED = /^(exited|dead) (\d+) (true|false) (\S+) (\S+) (\d+)$/;

/** What an answer of `server.sh` says of the container `name`, or null when it says nothing or in another form: `{ status, ended }`, for one that ended with its `exitCode`, `outOfMemory`, the moments it `startedAt` and `finishedAt` or null, and its `lines`. */
export function stateIn(stdout, name) {
  const mark = `\nautopilot-state ${name} `;
  const at = stdout.lastIndexOf(mark);
  if (at < 0) return null;
  const said = stdout.slice(at + mark.length).split('\n')[0].trim();
  if (WORD.test(said)) return { status: said, ended: false, startedAt: null };
  const live = said.match(LIVE);
  if (live) return { status: live[1], ended: false, startedAt: instant(live[2]) };
  const end = said.match(ENDED);
  if (!end) return null;
  const [, status, exitCode, outOfMemory, startedAt, finishedAt, logCode] = end;
  return { status, ended: true, exitCode: Number(exitCode), outOfMemory: outOfMemory === 'true', startedAt: instant(startedAt), finishedAt: instant(finishedAt), ...outputOf(stdout.slice(0, at), name, logCode) };
}

/** The caller of the server of `run` for its container `name`; each call answers `{ ok: true, state }` or `{ ok: false, reason, lost, none }`, `none` being whether the server said that there is no container, and ends at once when `signal` aborts. */
export function serverCaller({ remote: { host }, folder, mask }, name) {
  const call = async (word, command, args, signal) => {
    const result = await runAsync(command, args, { cwd: folder, timeoutMs: LIMITS_MS[word], endTree: true, signal });
    const state = stateIn(`\n${result.stdout ?? ''}`, name);
    if (result.ok) return { ok: true, state };
    return { ok: false, reason: mask.cut(reasonOf(word, result, host)), lost: lostAnswer(result), none: state?.status === 'none' };
  };
  const remote = (word, words, signal) => call(word, 'ssh', ['-T', ...OPTIONS, host, ...words], signal);
  return {
    copy: (signal) => call('copy', 'scp', [...OPTIONS, '-r', folderOf(name), `${host}:`], signal),
    ask: (word, signal) => remote(word, ['sh', `${folderOf(name)}/server.sh`, word], signal),
    removeFolder: () => remote('remove', ['rm', '-rf', folderOf(name)]),
  };
}
