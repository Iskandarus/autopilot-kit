// Tells a run that failed by its method from one whose tests failed; an unknown failure is a test failure.

export const STOPPED_CODE = 130;

const MISSING_TOOL = /command not found|is not recognized as an internal or external command/;
const LEFTOVER = /index\.lock|startup lock|being used by another process|EBUSY/;
const BROKEN_ARGUMENT = /unknown option|unrecognized arguments|Could not find an option/;

const ADVICE = {
  timeout: { why: 'the run outlived its limit and was ended with its process tree', right: 'give the check a longer limit or split it, and look for a hang before running it again' },
  killed: { why: 'something other than the check ended its process, with no owner stop', right: 'find what ended it, such as memory pressure or a second run, and run the check again alone' },
  'wrong-folder': { why: 'the command ran in a folder that is not the one it belongs to', right: 'run the named check in the worktree of the task, never in the main folder' },
  'missing-tool': { why: 'the tool the check starts is not installed or not on the path', right: 'install the tool or fix the path, and check it with its version command before the run' },
  leftover: { why: 'an earlier run left a lock or a file that this run met', right: 'end the process that holds it, remove the leftover and run again' },
  'broken-argument': { why: 'the command was given an option its tool does not know', right: 'read the help of the tool and fix the arguments of the check' },
  'requeued-red': { why: 'the full run was queued again while test files of the last red run were known red', right: 'rerun only the failed test files, one at a time and not exclusive, and queue the full run once they pass alone' },
};

export const KINDS = Object.keys(ADVICE);

export const adviceOf = (kind) => ADVICE[kind];

/** The kind of method failure a run shows, or none when it passed, was stopped or failed its tests. */
export function classify({ ok = false, status = null, timedOut = false, stopped = false, full = false, knownRed = [], stdout = '', stderr = '', error = null, leftovers = [], run = null } = {}) {
  if (stopped || status === STOPPED_CODE) return null;
  if (timedOut) return 'timeout';
  if (full && knownRed.length > 0) return 'requeued-red';
  if (ok) return leftovers.length > 0 ? 'leftover' : null;
  const text = run && run.ran > run.failed ? '' : `${stdout}\n${stderr}`;
  if (error?.code === 'ENOENT' || status === 127 || status === 9009 || MISSING_TOOL.test(text)) return 'missing-tool';
  if (LEFTOVER.test(text) || leftovers.length > 0) return 'leftover';
  if ((status === 2 || status === 64) && BROKEN_ARGUMENT.test(text)) return 'broken-argument';
  if (status === null || status === 137 || status === 143) return 'killed';
  return null;
}
